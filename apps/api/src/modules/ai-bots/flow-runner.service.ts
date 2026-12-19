import { Injectable } from '@nestjs/common';
import { and, eq, sql } from 'drizzle-orm';
import { PinoLogger } from 'nestjs-pino';
import { DatabaseService } from '../../database/database.service';
import {
  commerceOrders,
  contacts,
  salesDeals,
  waFlows,
  waFlowSubmissions,
  type WaFlowStep,
} from '../../database/schema';
import { RedisService } from '../redis/redis.service';

interface ActiveFlowState {
  flowId: string;
  currentStepIndex: number;
  answers: Record<string, string>;
}

export interface FlowHandleResult {
  handled: boolean;
  replyText?: string;
  flowName?: string;
  completed?: boolean;
  nativeFlow?: {
    metaFlowId: string;
    headerText: string;
    bodyText: string;
    ctaText: string;
  };
}

@Injectable()
export class FlowRunnerService {
  constructor(
    private readonly databaseService: DatabaseService,
    private readonly redisService: RedisService,
    private readonly logger: PinoLogger,
  ) {
    this.logger.setContext(FlowRunnerService.name);
  }

  private getStateKey(tenantId: string, contactId: string): string {
    return `wa_flow_state:${tenantId}:${contactId}`;
  }

  async processInbound(params: {
    tenantId: string;
    contactId: string;
    conversationId: string;
    contactName?: string | null;
    inboundText: string;
    engineType?: string;
    forcedFlowId?: string | null;
    nfmResponseJson?: Record<string, unknown>;
  }): Promise<FlowHandleResult> {
    const stateKey = this.getStateKey(params.tenantId, params.contactId);

    // 1. Handle Native Meta Cloud API Flow response (nfm_reply)
    if (params.nfmResponseJson && Object.keys(params.nfmResponseJson).length > 0) {
      return this.completeNativeFlowSubmission(params, params.nfmResponseJson);
    }

    // 2. Check existing active conversational flow in Redis
    const rawState = await this.redisService.client.get(stateKey);
    if (rawState) {
      const state = JSON.parse(rawState) as ActiveFlowState;
      const trimmed = params.inboundText.trim();

      if (/^(batal|cancel|keluar|stop\s*form)$/i.test(trimmed)) {
        await this.redisService.client.del(stateKey);
        return {
          handled: true,
          replyText: 'Baik Kak, pengisian formulir telah dibatalkan. Ada lagi yang bisa kami bantu?',
        };
      }

      const flow = await this.databaseService.runInTenantTransaction(params.tenantId, async (tx) => {
        const [row] = await tx
          .select()
          .from(waFlows)
          .where(and(eq(waFlows.id, state.flowId), eq(waFlows.isActive, true)))
          .limit(1);
        return row;
      });

      if (!flow || !flow.steps.length) {
        await this.redisService.client.del(stateKey);
        return { handled: false };
      }

      const currentStep = flow.steps[state.currentStepIndex];
      if (!currentStep) {
        await this.redisService.client.del(stateKey);
        return { handled: false };
      }

      const validated = this.validateStepAnswer(currentStep, trimmed);
      if (!validated.valid) {
        return {
          handled: true,
          flowName: flow.name,
          replyText: `${validated.errorMessage}\n\n${this.formatStepPrompt(currentStep, state.currentStepIndex + 1, flow.steps.length)}`,
        };
      }

      const nextAnswers = { ...state.answers, [currentStep.key]: validated.value! };
      const nextIndex = state.currentStepIndex + 1;

      if (nextIndex < flow.steps.length) {
        await this.redisService.client.set(
          stateKey,
          JSON.stringify({
            flowId: flow.id,
            currentStepIndex: nextIndex,
            answers: nextAnswers,
          } satisfies ActiveFlowState),
          'EX',
          7200,
        );

        const nextStep = flow.steps[nextIndex];
        return {
          handled: true,
          flowName: flow.name,
          replyText: this.formatStepPrompt(nextStep, nextIndex + 1, flow.steps.length),
        };
      }

      // All steps completed!
      await this.redisService.client.del(stateKey);
      const completionText = await this.finalizeSubmission({
        tenantId: params.tenantId,
        flow,
        contactId: params.contactId,
        conversationId: params.conversationId,
        contactName: params.contactName,
        answers: nextAnswers,
      });

      return {
        handled: true,
        flowName: flow.name,
        completed: true,
        replyText: completionText,
      };
    }

    // 3. Check if a new Flow is triggered (by CTWA forcedFlowId or triggerKeywords)
    const matchedFlow = await this.databaseService.runInTenantTransaction(
      params.tenantId,
      async (tx) => {
        const activeFlows = await tx
          .select()
          .from(waFlows)
          .where(eq(waFlows.isActive, true));

        if (params.forcedFlowId) {
          const forced = activeFlows.find((f) => f.id === params.forcedFlowId);
          if (forced) return forced;
        }

        const lower = params.inboundText.trim().toLowerCase();
        return activeFlows.find((flow) =>
          (flow.triggerKeywords ?? []).some((kw) => {
            const k = kw.trim().toLowerCase();
            return k.length > 0 && (lower === k || lower.includes(k));
          }),
        );
      },
    );

    if (!matchedFlow) {
      return { handled: false };
    }

    // Native Meta Flow mode (only if channel is Cloud API & metaFlowId is set)
    if (
      params.engineType === 'WHATSAPP_CLOUD' &&
      matchedFlow.mode === 'native_cloud_flow' &&
      matchedFlow.metaFlowId
    ) {
      return {
        handled: true,
        flowName: matchedFlow.name,
        nativeFlow: {
          metaFlowId: matchedFlow.metaFlowId,
          headerText: matchedFlow.name,
          bodyText:
            matchedFlow.description ||
            `Silakan lengkapi ${matchedFlow.name} melalui tombol di bawah ini ya Kak.`,
          ctaText: 'Isi Formulir',
        },
      };
    }

    if (!matchedFlow.steps.length) {
      return { handled: false };
    }

    // Start conversational flow at step 0
    await this.redisService.client.set(
      stateKey,
      JSON.stringify({
        flowId: matchedFlow.id,
        currentStepIndex: 0,
        answers: {},
      } satisfies ActiveFlowState),
      'EX',
      7200,
    );

    const firstPrompt = this.formatStepPrompt(matchedFlow.steps[0], 1, matchedFlow.steps.length, matchedFlow.name);
    return {
      handled: true,
      flowName: matchedFlow.name,
      replyText: firstPrompt,
    };
  }

  async findActiveOrderFlow(tenantId: string, preferredFlowId?: string | null) {
    return this.databaseService.runInTenantTransaction(tenantId, async (tx) => {
      const activeFlows = await tx
        .select()
        .from(waFlows)
        .where(eq(waFlows.isActive, true));

      if (!activeFlows.length) return null;

      if (preferredFlowId) {
        const preferred = activeFlows.find((f) => f.id === preferredFlowId);
        if (preferred) return preferred;
      }

      const orderKeyword = /(order|pesan|checkout|beli|formulir)/i;
      return (
        activeFlows.find(
          (f) =>
            orderKeyword.test(f.name) ||
            (f.triggerKeywords ?? []).some((kw) => orderKeyword.test(kw)),
        ) ??
        activeFlows.find((f) => f.createDeal) ??
        activeFlows[0]
      );
    });
  }

  async startOrderFlowFromBot(params: {
    tenantId: string;
    contactId: string;
    engineType?: string;
    preferredFlowId?: string | null;
    prefill?: { productName?: string; qty?: number; notes?: string };
  }): Promise<FlowHandleResult> {
    const matchedFlow = await this.findActiveOrderFlow(params.tenantId, params.preferredFlowId);
    if (!matchedFlow) {
      return { handled: false };
    }

    if (
      params.engineType === 'WHATSAPP_CLOUD' &&
      matchedFlow.mode === 'native_cloud_flow' &&
      matchedFlow.metaFlowId
    ) {
      return {
        handled: true,
        flowName: matchedFlow.name,
        nativeFlow: {
          metaFlowId: matchedFlow.metaFlowId,
          headerText: matchedFlow.name,
          bodyText:
            matchedFlow.description ||
            `Silakan lengkapi ${matchedFlow.name} melalui tombol di bawah ini ya Kak.`,
          ctaText: 'Isi Formulir',
        },
      };
    }

    if (!matchedFlow.steps.length) {
      return { handled: false };
    }

    const prefillAnswers: Record<string, string> = {};
    for (const step of matchedFlow.steps) {
      const keyAndLabel = `${step.key} ${step.label}`.toLowerCase();
      if (
        params.prefill?.productName &&
        /(produk|product|item|barang|paket|judul|quran|buku)/.test(keyAndLabel)
      ) {
        if (step.fieldType === 'select' && step.options && step.options.length > 0) {
          const target = params.prefill.productName.toLowerCase();
          const matchedOption = step.options.find(
            (opt) => opt.toLowerCase().includes(target) || target.includes(opt.toLowerCase()),
          );
          if (!matchedOption) {
            return { handled: false };
          }
          prefillAnswers[step.key] = matchedOption;
        } else {
          prefillAnswers[step.key] = params.prefill.productName;
        }
      } else if (
        params.prefill?.qty &&
        /(jumlah|qty|quantity|banyak|eksemplar|pcs)/.test(keyAndLabel)
      ) {
        prefillAnswers[step.key] = String(params.prefill.qty);
      } else if (params.prefill?.notes && /(catatan|note|keterangan)/.test(keyAndLabel)) {
        prefillAnswers[step.key] = params.prefill.notes;
      }
    }

    const firstUnfilledIdx = matchedFlow.steps.findIndex((s) => !prefillAnswers[s.key]);
    const startIdx = firstUnfilledIdx >= 0 ? firstUnfilledIdx : 0;

    await this.redisService.client.set(
      this.getStateKey(params.tenantId, params.contactId),
      JSON.stringify({
        flowId: matchedFlow.id,
        currentStepIndex: startIdx,
        answers: prefillAnswers,
      } satisfies ActiveFlowState),
      'EX',
      7200,
    );

    const intro =
      Object.keys(prefillAnswers).length > 0
        ? `Baik Kak, pesanan awal sudah kami siapkan (${Object.values(prefillAnswers).join(', ')}). Yuk lengkapi data pemesanannya lewat formulir singkat berikut:\n\n`
        : '';

    return {
      handled: true,
      flowName: matchedFlow.name,
      replyText: `${intro}${this.formatStepPrompt(
        matchedFlow.steps[startIdx],
        startIdx + 1,
        matchedFlow.steps.length,
        matchedFlow.name,
      )}`,
    };
  }

  private async completeNativeFlowSubmission(
    params: {
      tenantId: string;
      contactId: string;
      conversationId: string;
      contactName?: string | null;
    },
    nfmData: Record<string, unknown>,
  ): Promise<FlowHandleResult> {
    const flow = await this.databaseService.runInTenantTransaction(params.tenantId, async (tx) => {
      const [row] = await tx
        .select()
        .from(waFlows)
        .where(and(eq(waFlows.isActive, true), eq(waFlows.mode, 'native_cloud_flow')))
        .limit(1);
      return row;
    });

    if (!flow) {
      return { handled: false };
    }

    const stringAnswers: Record<string, string> = {};
    for (const [k, v] of Object.entries(nfmData)) {
      stringAnswers[k] = typeof v === 'string' ? v : JSON.stringify(v);
    }

    const completionText = await this.finalizeSubmission({
      tenantId: params.tenantId,
      flow,
      contactId: params.contactId,
      conversationId: params.conversationId,
      contactName: params.contactName,
      answers: stringAnswers,
    });

    return {
      handled: true,
      flowName: flow.name,
      completed: true,
      replyText: completionText,
    };
  }

  private async finalizeSubmission(params: {
    tenantId: string;
    flow: typeof waFlows.$inferSelect;
    contactId: string;
    conversationId: string;
    contactName?: string | null;
    answers: Record<string, string>;
  }): Promise<string> {
    return this.databaseService.runInTenantTransaction(params.tenantId, async (tx) => {
      let createdDealId: string | null = null;
      const displayName =
        params.answers.nama ||
        params.answers.name ||
        params.contactName ||
        'Pelanggan';

      if (params.flow.createDeal) {
        const title = (params.flow.dealTitleTemplate || 'Order dari {{name}}').replace(
          /\{\{\s*name\s*\}\}/gi,
          displayName,
        );
        const [deal] = await tx
          .insert(salesDeals)
          .values({
            tenantId: params.tenantId,
            contactId: params.contactId,
            title,
            stage: 'new',
            notes: `Dari WhatsApp Flow "${params.flow.name}":\n${Object.entries(params.answers)
              .map(([k, v]) => `- ${k}: ${v}`)
              .join('\n')}`,
          })
          .returning({ id: salesDeals.id });
        createdDealId = deal?.id ?? null;
      }

      await tx.insert(waFlowSubmissions).values({
        tenantId: params.tenantId,
        flowId: params.flow.id,
        contactId: params.contactId,
        conversationId: params.conversationId,
        answers: params.answers,
        dealId: createdDealId,
        status: 'completed',
      });

      await tx
        .update(waFlows)
        .set({
          submissionsCount: sql`${waFlows.submissionsCount} + 1`,
          updatedAt: new Date(),
        })
        .where(eq(waFlows.id, params.flow.id));

      const [contactRow] = await tx
        .select({
          name: contacts.name,
          phone: contacts.phone,
          email: contacts.email,
          tags: contacts.tags,
          metadata: contacts.metadata,
        })
        .from(contacts)
        .where(eq(contacts.id, params.contactId))
        .limit(1);

      const answerEntries = Object.entries(params.answers);
      const productEntry = answerEntries.find(([k]) =>
        /(produk|product|item|barang|paket|judul)/i.test(k),
      );
      const qtyEntry = answerEntries.find(([k]) => /(jumlah|qty|quantity|banyak|pcs)/i.test(k));
      const isOrderLikeFlow = Boolean(
        productEntry || qtyEntry || /(order|pesan|checkout|beli)/i.test(params.flow.name),
      );

      if (isOrderLikeFlow && contactRow?.phone) {
        const itemName = productEntry?.[1] || params.flow.name;
        const parsedQty = Math.max(1, Number(String(qtyEntry?.[1] ?? '1').replace(/\D/g, '')) || 1);
        const orderCode = `ORD-${Date.now().toString().slice(-6)}`;
        const summaryNotes = answerEntries.map(([k, v]) => `${k}: ${v}`).join(' | ');

        await tx.insert(commerceOrders).values({
          tenantId: params.tenantId,
          orderCode,
          contactId: params.contactId,
          customerName: displayName,
          customerPhone: contactRow.phone,
          items: [{ name: itemName, qty: parsedQty, price: 0 }],
          totalAmount: 0,
          paymentStatus: 'unpaid',
          orderStatus: 'pending',
          notes: `Dari WhatsApp Flow "${params.flow.name}": ${summaryNotes}`,
        });
      }

      if (contactRow) {
        const nextTags = new Set(contactRow.tags ?? []);
        if (params.flow.autoTag) {
          nextTags.add(params.flow.autoTag);
        }

        await tx
          .update(contacts)
          .set({
            name: params.answers.nama || params.answers.name || contactRow.name,
            email: params.answers.email || contactRow.email,
            tags: Array.from(nextTags),
            metadata: {
              ...(contactRow.metadata ?? {}),
              lastFlowId: params.flow.id,
              lastFlowAnswers: params.answers,
            },
            updatedAt: new Date(),
          })
          .where(eq(contacts.id, params.contactId));
      }

      let msg = params.flow.completionMessage;
      for (const [k, v] of Object.entries(params.answers)) {
        msg = msg.replace(new RegExp(`\\{\\{\\s*${k}\\s*\\}\\}`, 'gi'), v);
      }
      return msg.replace(/\{\{\s*name\s*\}\}/gi, displayName);
    });
  }

  private formatStepPrompt(
    step: WaFlowStep,
    stepNum: number,
    totalSteps: number,
    flowTitle?: string,
  ): string {
    const header = flowTitle ? `📋 *${flowTitle}*\n\n` : '';
    const progress = `_(Langkah ${stepNum}/${totalSteps})_\n`;
    let body = `${step.prompt}`;
    if (step.fieldType === 'select' && step.options?.length) {
      const list = step.options.map((opt, idx) => `${idx + 1}. ${opt}`).join('\n');
      body += `\n\n${list}\n_(Balas dengan angka atau nama pilihan)_`;
    }
    return `${header}${progress}${body}\n\n_Ketik *batal* kapan saja untuk keluar._`;
  }

  private validateStepAnswer(
    step: WaFlowStep,
    rawInput: string,
  ): { valid: boolean; value?: string; errorMessage?: string } {
    const input = rawInput.trim();
    if (!input && step.required) {
      return { valid: false, errorMessage: 'Mohon isi jawaban terlebih dahulu ya Kak.' };
    }

    if (step.fieldType === 'select' && step.options?.length) {
      const idx = Number(input);
      if (Number.isInteger(idx) && idx >= 1 && idx <= step.options.length) {
        return { valid: true, value: step.options[idx - 1] };
      }
      const matched = step.options.find(
        (opt) => opt.toLowerCase() === input.toLowerCase(),
      );
      if (matched) {
        return { valid: true, value: matched };
      }
      return {
        valid: false,
        errorMessage: `Pilihan belum sesuai. Mohon balas dengan angka 1-${step.options.length}.`,
      };
    }

    if (step.fieldType === 'number') {
      const cleaned = input.replace(/[^0-9.,-]/g, '');
      if (!cleaned || Number.isNaN(Number(cleaned.replace(',', '.')))) {
        return {
          valid: false,
          errorMessage: step.validationHint || 'Mohon masukkan angka yang valid ya Kak.',
        };
      }
      return { valid: true, value: cleaned };
    }

    if (step.fieldType === 'email') {
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(input)) {
        return {
          valid: false,
          errorMessage: 'Format email belum valid. Contoh: nama@email.com',
        };
      }
      return { valid: true, value: input };
    }

    return { valid: true, value: input };
  }
}
