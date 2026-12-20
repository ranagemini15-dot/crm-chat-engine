import { randomBytes } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { and, desc, eq, isNull, sql } from 'drizzle-orm';
import { PinoLogger } from 'nestjs-pino';
import { buildFlowToken, parseFlowToken } from '@crm/shared';
import { CryptoService } from '../../common/crypto.service';
import { safeOutboundFetch } from '../../common/ssrf-guard.util';
import { DatabaseService } from '../../database/database.service';
import {
  commerceOrders,
  contacts,
  conversations,
  salesDeals,
  waFlows,
  waFlowSubmissions,
  type WaFlowStep,
} from '../../database/schema';
import { RedisService } from '../redis/redis.service';
import { BotSessionService } from './bot-session.service';
import { HandoverService } from './handover.service';

export interface FlowHandleResult {
  handled: boolean;
  replyText?: string;
  flowId?: string;
  flowName?: string;
  submissionId?: string;
  dealId?: string | null;
  answers?: Record<string, string>;
  source?: 'conversational' | 'native_nfm';
  duplicate?: boolean;
  completed?: boolean;
  handedOver?: boolean;
  handoverReason?: string;
  retryExhausted?: boolean;
  nativeFlow?: {
    metaFlowId: string;
    headerText: string;
    bodyText: string;
    ctaText: string;
    flowToken?: string;
  };
  interactiveButtons?: {
    bodyText: string;
    buttons: Array<{ id: string; title: string }>;
  };
  interactiveList?: {
    title: string;
    description: string;
    buttonText: string;
    sections: Array<{
      title: string;
      rows: Array<{ title: string; description?: string; rowId: string }>;
    }>;
  };
}

const DEFAULT_SESSION_TTL_MIN = 30;
const DEFAULT_MAX_RETRIES = 3;
const DEFAULT_MAX_STEPS_PER_SESSION = 30;
const MAX_AUTO_NODES_PER_MESSAGE = 5;

const AUTO_STEP_TYPES = new Set(['update_contact', 'call_webhook', 'assign_agent']);

@Injectable()
export class FlowRunnerService {
  constructor(
    private readonly databaseService: DatabaseService,
    private readonly redisService: RedisService,
    private readonly botSessionService: BotSessionService,
    private readonly handoverService: HandoverService,
    private readonly cryptoService: CryptoService,
    private readonly logger: PinoLogger,
  ) {
    this.logger.setContext(FlowRunnerService.name);
  }

  private getLegacyStateKey(tenantId: string, contactId: string): string {
    return `wa_flow_state:${tenantId}:${contactId}`;
  }

  private interpolateVars(template: string, answers: Record<string, string>, contactName?: string | null): string {
    let out = template;
    for (const [k, v] of Object.entries(answers)) {
      out = out.replace(new RegExp(`\\{\\{\\s*${k}\\s*\\}\\}`, 'gi'), v);
    }
    return out.replace(/\{\{\s*name\s*\}\}/gi, answers.nama || answers.name || contactName || 'Kak');
  }

  private toStringAnswers(raw: Record<string, unknown>): Record<string, string> {
    const out: Record<string, string> = {};
    for (const [k, v] of Object.entries(raw ?? {})) {
      if (v === undefined || v === null) continue;
      out[k] = typeof v === 'string' ? v : JSON.stringify(v);
    }
    return out;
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
    nfmFlowToken?: string;
    externalMessageId?: string;
    channelId?: string;
    phone?: string;
    botRole?: string;
    ttlMinutes?: number;
    maxStepsPerSession?: number;
  }): Promise<FlowHandleResult> {
    const ttlMinutes = params.ttlMinutes ?? DEFAULT_SESSION_TTL_MIN;
    const maxStepsPerSession = params.maxStepsPerSession ?? DEFAULT_MAX_STEPS_PER_SESSION;

    // 1. Handle Native Meta Cloud API Flow response (nfm_reply)
    if (params.nfmResponseJson && Object.keys(params.nfmResponseJson).length > 0) {
      return this.completeNativeFlowSubmission(params, params.nfmResponseJson);
    }

    // 2. Cek sesi flow aktif di BotSessionService (persisten per conversationId)
    const session = await this.botSessionService.getOrCreateSession({
      tenantId: params.tenantId,
      conversationId: params.conversationId,
      contactId: params.contactId,
      botRole: params.botRole ?? null,
      ttlMinutes,
    });

    if (session.flowId) {
      const trimmed = params.inboundText.trim();
      if (/^(batal|cancel|keluar|stop\s*form)$/i.test(trimmed)) {
        await this.botSessionService.updateSession({
          tenantId: params.tenantId,
          conversationId: params.conversationId,
          contactId: params.contactId,
          clearFlow: true,
          collectedVariables: {},
          resetRetry: true,
          ttlMinutes,
        });
        await this.redisService.client
          .del(this.getLegacyStateKey(params.tenantId, params.contactId))
          .catch(() => null);
        return {
          handled: true,
          replyText: 'Baik Kak, pengisian formulir telah dibatalkan. Ada lagi yang bisa kami bantu?',
        };
      }

      if (session.stepCount >= maxStepsPerSession) {
        const reason = `Batas maksimal langkah flow tercapai (${maxStepsPerSession} langkah)`;
        await this.triggerFlowHandover({
          tenantId: params.tenantId,
          conversationId: params.conversationId,
          contactId: params.contactId,
          channelId: params.channelId,
          phone: params.phone,
          botRole: params.botRole,
          reason,
        });
        return {
          handled: true,
          handedOver: true,
          handoverReason: reason,
          replyText:
            'Mohon maaf Kak, agar lebih cepat dan akurat, percakapan ini langsung kami sambungkan ke Admin/CS kami ya.',
        };
      }

      const flow = await this.databaseService.runInTenantTransaction(params.tenantId, async (tx) => {
        const [row] = await tx
          .select()
          .from(waFlows)
          .where(and(eq(waFlows.id, session.flowId!), eq(waFlows.isActive, true), isNull(waFlows.deletedAt)))
          .limit(1);
        return row;
      });

      const currentIndex = Math.max(0, Number(session.currentNode ?? '0') || 0);
      if (!flow || !flow.steps.length || !flow.steps[currentIndex]) {
        await this.botSessionService.updateSession({
          tenantId: params.tenantId,
          conversationId: params.conversationId,
          contactId: params.contactId,
          clearFlow: true,
          resetRetry: true,
          ttlMinutes,
        });
        return { handled: false };
      }

      const currentStep = flow.steps[currentIndex];
      const validated = this.validateStepAnswer(currentStep, trimmed);

      if (!validated.valid) {
        const maxRetries = Math.min(Math.max(Number(currentStep.maxRetries ?? DEFAULT_MAX_RETRIES), 1), 6);
        const updatedSession = await this.botSessionService.updateSession({
          tenantId: params.tenantId,
          conversationId: params.conversationId,
          contactId: params.contactId,
          retryIncrement: 1,
          stepIncrement: 1,
          ttlMinutes,
        });

        if (updatedSession.retryCount >= maxRetries) {
          const reason = `Gagal validasi input flow "${flow.name}" pada langkah "${currentStep.label}" sebanyak ${updatedSession.retryCount}x`;
          await this.triggerFlowHandover({
            tenantId: params.tenantId,
            conversationId: params.conversationId,
            contactId: params.contactId,
            channelId: params.channelId,
            phone: params.phone,
            botRole: params.botRole,
            reason,
          });
          return {
            handled: true,
            flowName: flow.name,
            handedOver: true,
            retryExhausted: true,
            handoverReason: reason,
            replyText:
              'Mohon maaf Kak, sepertinya format jawaban masih belum sesuai. Agar lebih mudah, saya sambungkan langsung ke Admin/CS kami ya.',
          };
        }

        const attemptInfo = `_(Percobaan ${updatedSession.retryCount}/${maxRetries})_`;
        const promptObj = this.buildStepResponse(flow, currentStep, currentIndex, params.engineType);
        return {
          handled: true,
          flowName: flow.name,
          replyText: `${validated.errorMessage} ${attemptInfo}\n\n${promptObj.replyText}`,
          interactiveButtons: promptObj.interactiveButtons,
          interactiveList: promptObj.interactiveList,
        };
      }

      const nextAnswers = {
        ...this.toStringAnswers(session.collectedVariables),
        [currentStep.key]: validated.value!,
      };

      return this.advanceFromIndex({
        params,
        flow,
        startIndex: currentIndex + 1,
        answers: nextAnswers,
        ttlMinutes,
      });
    }

    // 3. Cek trigger Flow baru (CTWA forcedFlowId atau triggerKeywords)
    const matchedFlow = await this.databaseService.runInTenantTransaction(
      params.tenantId,
      async (tx) => {
        const activeFlows = await tx
          .select()
          .from(waFlows)
          .where(and(eq(waFlows.isActive, true), isNull(waFlows.deletedAt)));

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

    if (
      params.engineType === 'WHATSAPP_CLOUD' &&
      matchedFlow.mode === 'native_cloud_flow' &&
      matchedFlow.metaFlowId
    ) {
      const flowToken = buildFlowToken(
        matchedFlow.id,
        params.conversationId ?? params.contactId,
        randomBytes(4).toString('hex'),
      );
      await this.redisService.client
        .set(
          `wa_flow_token:${params.tenantId}:${flowToken}`,
          JSON.stringify({
            flowId: matchedFlow.id,
            conversationId: params.conversationId,
            contactId: params.contactId,
          }),
          'EX',
          7 * 86_400,
        )
        .catch(() => null);

      return {
        handled: true,
        flowId: matchedFlow.id,
        flowName: matchedFlow.name,
        nativeFlow: {
          metaFlowId: matchedFlow.metaFlowId,
          headerText: matchedFlow.name,
          bodyText:
            matchedFlow.description ||
            `Silakan lengkapi ${matchedFlow.name} melalui tombol di bawah ini ya Kak.`,
          ctaText: 'Isi Formulir',
          flowToken,
        },
      };
    }

    if (!matchedFlow.steps.length) {
      return { handled: false };
    }

    return this.advanceFromIndex({
      params,
      flow: matchedFlow,
      startIndex: 0,
      answers: {},
      ttlMinutes,
      includeHeader: true,
    });
  }

  private async advanceFromIndex(args: {
    params: {
      tenantId: string;
      contactId: string;
      conversationId: string;
      contactName?: string | null;
      engineType?: string;
      channelId?: string;
      phone?: string;
      botRole?: string;
      externalMessageId?: string;
    };
    flow: typeof waFlows.$inferSelect;
    startIndex: number;
    answers: Record<string, string>;
    ttlMinutes: number;
    includeHeader?: boolean;
  }): Promise<FlowHandleResult> {
    const { params, flow, ttlMinutes } = args;
    let idx = args.startIndex;
    const answers = { ...args.answers };
    let autoExecuted = 0;

    while (idx < flow.steps.length && AUTO_STEP_TYPES.has(flow.steps[idx].fieldType)) {
      if (autoExecuted >= MAX_AUTO_NODES_PER_MESSAGE) {
        this.logger.warn(
          { tenantId: params.tenantId, flowId: flow.id, idx },
          'Flow auto-node loop protection triggered',
        );
        break;
      }
      autoExecuted++;
      const step = flow.steps[idx];

      if (step.fieldType === 'update_contact') {
        await this.executeUpdateContactNode(params.tenantId, params.contactId, step, answers, params.contactName);
      } else if (step.fieldType === 'call_webhook') {
        await this.executeWebhookNode(params.tenantId, params.conversationId, params.contactId, flow, step, answers);
      } else if (step.fieldType === 'assign_agent') {
        const reason = step.prompt?.trim() || `Alih tugas dari Flow "${flow.name}"`;
        await this.triggerFlowHandover({
          tenantId: params.tenantId,
          conversationId: params.conversationId,
          contactId: params.contactId,
          channelId: params.channelId,
          phone: params.phone,
          botRole: params.botRole,
          reason,
          assignedAgentId: step.assignAgentId || null,
          assignedTeam: step.assignTeam || null,
        });
        return {
          handled: true,
          flowName: flow.name,
          handedOver: true,
          handoverReason: reason,
          replyText:
            step.validationHint?.trim() ||
            'Terima kasih Kak, informasi sudah kami catat dan percakapan langsung kami sambungkan ke Admin/CS kami.',
        };
      }
      idx++;
    }

    if (idx < flow.steps.length) {
      await this.botSessionService.updateSession({
        tenantId: params.tenantId,
        conversationId: params.conversationId,
        contactId: params.contactId,
        botRole: params.botRole ?? null,
        flowId: flow.id,
        currentNode: String(idx),
        collectedVariables: answers,
        stepIncrement: 1 + autoExecuted,
        resetRetry: true,
        ttlMinutes,
      });

      const nextStep = flow.steps[idx];
      const promptObj = this.buildStepResponse(
        flow,
        nextStep,
        idx,
        params.engineType,
        args.includeHeader,
      );
      return {
        handled: true,
        flowName: flow.name,
        replyText: promptObj.replyText,
        interactiveButtons: promptObj.interactiveButtons,
        interactiveList: promptObj.interactiveList,
      };
    }

    // Semua langkah selesai
    await this.botSessionService.updateSession({
      tenantId: params.tenantId,
      conversationId: params.conversationId,
      contactId: params.contactId,
      clearFlow: true,
      collectedVariables: answers,
      stepIncrement: 1 + autoExecuted,
      resetRetry: true,
      status: 'completed',
      ttlMinutes,
    });
    await this.redisService.client
      .del(this.getLegacyStateKey(params.tenantId, params.contactId))
      .catch(() => null);

    const finalized = await this.finalizeSubmission({
      tenantId: params.tenantId,
      flow,
      contactId: params.contactId,
      conversationId: params.conversationId,
      contactName: params.contactName,
      answers,
      waMessageId: params.externalMessageId,
      source: 'conversational',
    });

    return {
      handled: true,
      flowId: flow.id,
      flowName: flow.name,
      submissionId: finalized.submissionId,
      dealId: finalized.dealId,
      answers,
      source: 'conversational',
      duplicate: finalized.duplicate,
      completed: !finalized.duplicate,
      replyText: finalized.duplicate ? undefined : finalized.replyText,
    };
  }

  private async executeUpdateContactNode(
    tenantId: string,
    contactId: string,
    step: WaFlowStep,
    answers: Record<string, string>,
    contactName?: string | null,
  ): Promise<void> {
    const rawVal = step.prompt?.trim() ? this.interpolateVars(step.prompt.trim(), answers, contactName) : (answers[step.key] ?? '').trim();
    if (!rawVal) return;

    const field = step.contactField ?? 'tag';
    await this.databaseService.runInTenantTransaction(tenantId, async (tx) => {
      if (field === 'name') {
        await tx.update(contacts).set({ name: rawVal, updatedAt: new Date() }).where(eq(contacts.id, contactId));
      } else if (field === 'email') {
        await tx.update(contacts).set({ email: rawVal, updatedAt: new Date() }).where(eq(contacts.id, contactId));
      } else if (field === 'companyName') {
        await tx
          .update(contacts)
          .set({
            metadata: sql`COALESCE(metadata, '{}'::jsonb) || jsonb_build_object('companyName', ${rawVal})`,
            updatedAt: new Date(),
          })
          .where(eq(contacts.id, contactId));
      } else {
        await tx
          .update(contacts)
          .set({
            tags: sql`CASE WHEN NOT (${rawVal} = ANY(tags)) THEN array_append(tags, ${rawVal}) ELSE tags END`,
            updatedAt: new Date(),
          })
          .where(eq(contacts.id, contactId));
      }
    });
  }

  private decryptFlowHeaders(encryptedSecrets?: string | null): Record<string, string> {
    if (!encryptedSecrets) return {};
    try {
      const raw = this.cryptoService.decrypt(encryptedSecrets);
      const parsed = JSON.parse(raw) as {
        headers?: Record<string, unknown>;
        authHeaderName?: string;
        authHeaderValue?: string;
      };
      const out: Record<string, string> = {};
      if (parsed.headers && typeof parsed.headers === 'object') {
        for (const [k, v] of Object.entries(parsed.headers)) {
          if (k.trim() && typeof v === 'string' && v.trim()) {
            out[k.trim()] = v.trim();
          }
        }
      }
      if (parsed.authHeaderName?.trim() && parsed.authHeaderValue?.trim()) {
        out[parsed.authHeaderName.trim()] = parsed.authHeaderValue.trim();
      }
      return out;
    } catch {
      this.logger.warn('Failed to decrypt wa_flow secrets');
      return {};
    }
  }

  private async executeWebhookNode(
    tenantId: string,
    conversationId: string,
    contactId: string,
    flow: typeof waFlows.$inferSelect,
    step: WaFlowStep,
    answers: Record<string, string>,
  ): Promise<void> {
    const url = step.webhookUrl?.trim();
    if (!url) return;
    const method = step.webhookMethod === 'GET' ? 'GET' : 'POST';
    try {
      const secretHeaders = this.decryptFlowHeaders(flow.encryptedSecrets);
      const res = await safeOutboundFetch(url, {
        method,
        headers: { 'Content-Type': 'application/json', ...secretHeaders },
        body:
          method === 'POST'
            ? JSON.stringify({
                flowId: flow.id,
                flowName: flow.name,
                stepKey: step.key,
                tenantId,
                conversationId,
                contactId,
                answers,
              })
            : undefined,
        timeoutMs: 8000,
        maxRedirects: 2,
      });

      if (res.ok) {
        const contentType = res.headers.get('content-type') || '';
        if (contentType.includes('application/json')) {
          const rawText = (await res.text()).slice(0, 4096);
          try {
            const parsed = JSON.parse(rawText) as unknown;
            if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
              for (const [k, v] of Object.entries(parsed as Record<string, unknown>).slice(0, 10)) {
                if (typeof v === 'string' || typeof v === 'number' || typeof v === 'boolean') {
                  answers[`${step.key}_${k}`] = String(v).slice(0, 500);
                }
              }
            } else if (
              typeof parsed === 'string' ||
              typeof parsed === 'number' ||
              typeof parsed === 'boolean'
            ) {
              answers[step.key] = String(parsed).slice(0, 500);
            }
          } catch {
            // Non-JSON or truncated payload is safe to ignore
          }
        }
      }
    } catch (err) {
      this.logger.warn(
        { tenantId, flowId: flow.id, stepKey: step.key, error: err instanceof Error ? err.message : 'Webhook failed' },
        'Flow webhook node blocked or failed (non-fatal)',
      );
    }
  }

  private async triggerFlowHandover(args: {
    tenantId: string;
    conversationId: string;
    contactId: string;
    channelId?: string;
    phone?: string;
    botRole?: string;
    reason: string;
    assignedAgentId?: string | null;
    assignedTeam?: string | null;
  }): Promise<void> {
    await this.botSessionService
      .closeSession(args.tenantId, args.conversationId, 'handover', args.contactId)
      .catch(() => null);

    if (args.channelId && args.phone) {
      await this.handoverService.requestHandover({
        tenantId: args.tenantId,
        conversationId: args.conversationId,
        phone: args.phone,
        channelId: args.channelId,
        contactId: args.contactId,
        botRole: args.botRole,
        reason: args.reason,
        notifyCustomer: false,
        assignedAgentId: args.assignedAgentId ?? null,
        assignedTeam: args.assignedTeam ?? null,
      });
    }
  }

  async findActiveOrderFlow(tenantId: string, preferredFlowId?: string | null) {
    return this.databaseService.runInTenantTransaction(tenantId, async (tx) => {
      const activeFlows = await tx
        .select()
        .from(waFlows)
        .where(and(eq(waFlows.isActive, true), isNull(waFlows.deletedAt)));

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
    conversationId?: string;
    engineType?: string;
    preferredFlowId?: string | null;
    prefill?: { productName?: string; qty?: number; notes?: string };
    ttlMinutes?: number;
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
      const flowToken = buildFlowToken(
        matchedFlow.id,
        params.conversationId ?? params.contactId,
        randomBytes(4).toString('hex'),
      );
      await this.redisService.client
        .set(
          `wa_flow_token:${params.tenantId}:${flowToken}`,
          JSON.stringify({
            flowId: matchedFlow.id,
            conversationId: params.conversationId,
            contactId: params.contactId,
          }),
          'EX',
          7 * 86_400,
        )
        .catch(() => null);

      return {
        handled: true,
        flowId: matchedFlow.id,
        flowName: matchedFlow.name,
        nativeFlow: {
          metaFlowId: matchedFlow.metaFlowId,
          headerText: matchedFlow.name,
          bodyText:
            matchedFlow.description ||
            `Silakan lengkapi ${matchedFlow.name} melalui tombol di bawah ini ya Kak.`,
          ctaText: 'Isi Formulir',
          flowToken,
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
        if (
          (step.fieldType === 'select' || step.fieldType === 'buttons' || step.fieldType === 'list') &&
          step.options &&
          step.options.length > 0
        ) {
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

    let conversationId = params.conversationId;
    if (!conversationId) {
      conversationId = await this.databaseService.runInTenantTransaction(params.tenantId, async (tx) => {
        const [latest] = await tx
          .select({ id: conversations.id })
          .from(conversations)
          .where(eq(conversations.contactId, params.contactId))
          .orderBy(desc(conversations.lastMessageAt))
          .limit(1);
        return latest?.id;
      });
    }

    if (conversationId) {
      await this.botSessionService.updateSession({
        tenantId: params.tenantId,
        conversationId,
        contactId: params.contactId,
        flowId: matchedFlow.id,
        currentNode: String(startIdx),
        collectedVariables: prefillAnswers,
        stepIncrement: 1,
        resetRetry: true,
        ttlMinutes: params.ttlMinutes ?? DEFAULT_SESSION_TTL_MIN,
      });
    } else {
      await this.redisService.client.set(
        this.getLegacyStateKey(params.tenantId, params.contactId),
        JSON.stringify({
          flowId: matchedFlow.id,
          currentStepIndex: startIdx,
          answers: prefillAnswers,
        }),
        'EX',
        (params.ttlMinutes ?? DEFAULT_SESSION_TTL_MIN) * 60,
      );
    }

    const intro =
      Object.keys(prefillAnswers).length > 0
        ? `Baik Kak, pesanan awal sudah kami siapkan (${Object.values(prefillAnswers).join(', ')}). Yuk lengkapi data pemesanannya lewat formulir singkat berikut:\n\n`
        : '';

    const promptObj = this.buildStepResponse(
      matchedFlow,
      matchedFlow.steps[startIdx],
      startIdx,
      params.engineType,
      true,
    );

    return {
      handled: true,
      flowName: matchedFlow.name,
      replyText: `${intro}${promptObj.replyText}`,
      interactiveButtons: promptObj.interactiveButtons,
      interactiveList: promptObj.interactiveList,
    };
  }

  private async completeNativeFlowSubmission(
    params: {
      tenantId: string;
      contactId: string;
      conversationId: string;
      contactName?: string | null;
      nfmFlowToken?: string;
      externalMessageId?: string;
    },
    nfmData: Record<string, unknown>,
  ): Promise<FlowHandleResult> {
    const rawToken =
      params.nfmFlowToken ||
      (typeof nfmData.flow_token === 'string' ? nfmData.flow_token : undefined);

    let resolvedFlowId: string | null = parseFlowToken(rawToken)?.flowId ?? null;
    if (!resolvedFlowId && rawToken) {
      const cached = await this.redisService.client
        .get(`wa_flow_token:${params.tenantId}:${rawToken}`)
        .catch(() => null);
      if (cached) {
        try {
          const parsed = JSON.parse(cached) as { flowId?: string };
          if (parsed.flowId) resolvedFlowId = parsed.flowId;
        } catch {
          // ignore
        }
      }
    }

    const flow = await this.databaseService.runInTenantTransaction(params.tenantId, async (tx) => {
      if (resolvedFlowId) {
        const [byId] = await tx
          .select()
          .from(waFlows)
          .where(and(eq(waFlows.id, resolvedFlowId), isNull(waFlows.deletedAt)))
          .limit(1);
        if (byId) return byId;
      }
      const [fallback] = await tx
        .select()
        .from(waFlows)
        .where(
          and(
            eq(waFlows.isActive, true),
            eq(waFlows.mode, 'native_cloud_flow'),
            isNull(waFlows.deletedAt),
          ),
        )
        .limit(1);
      return fallback;
    });

    if (!flow) {
      return { handled: false };
    }

    const stringAnswers = this.toStringAnswers(nfmData);
    const finalized = await this.finalizeSubmission({
      tenantId: params.tenantId,
      flow,
      contactId: params.contactId,
      conversationId: params.conversationId,
      contactName: params.contactName,
      answers: stringAnswers,
      waMessageId: params.externalMessageId,
      flowToken: rawToken,
      source: 'native_nfm',
    });

    return {
      handled: true,
      flowId: flow.id,
      flowName: flow.name,
      submissionId: finalized.submissionId,
      dealId: finalized.dealId,
      answers: stringAnswers,
      source: 'native_nfm',
      duplicate: finalized.duplicate,
      completed: !finalized.duplicate,
      replyText: finalized.duplicate ? undefined : finalized.replyText,
    };
  }

  private async finalizeSubmission(params: {
    tenantId: string;
    flow: typeof waFlows.$inferSelect;
    contactId: string;
    conversationId: string;
    contactName?: string | null;
    answers: Record<string, string>;
    waMessageId?: string;
    flowToken?: string;
    source?: 'conversational' | 'native_nfm';
  }): Promise<{
    replyText: string;
    submissionId?: string;
    dealId: string | null;
    duplicate: boolean;
  }> {
    return this.databaseService.runInTenantTransaction(params.tenantId, async (tx) => {
      const cleanWaMsgId = params.waMessageId?.trim() || null;

      // 1. Idempotency check before creating duplicate submission / deal / order
      if (cleanWaMsgId) {
        const [existingSub] = await tx
          .select({ id: waFlowSubmissions.id, dealId: waFlowSubmissions.dealId })
          .from(waFlowSubmissions)
          .where(eq(waFlowSubmissions.waMessageId, cleanWaMsgId))
          .limit(1);
        if (existingSub) {
          this.logger.info(
            { tenantId: params.tenantId, flowId: params.flow.id, waMessageId: cleanWaMsgId },
            'Skipped duplicate WhatsApp Flow submission (idempotent)',
          );
          return {
            replyText: '',
            submissionId: existingSub.id,
            dealId: existingSub.dealId ?? null,
            duplicate: true,
          };
        }
      }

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

      const [insertedSub] = await tx
        .insert(waFlowSubmissions)
        .values({
          tenantId: params.tenantId,
          flowId: params.flow.id,
          contactId: params.contactId,
          conversationId: params.conversationId,
          answers: params.answers,
          dealId: createdDealId,
          status: 'completed',
          waMessageId: cleanWaMsgId,
          flowToken: params.flowToken?.trim() || null,
          source: params.source ?? 'conversational',
        })
        .returning({ id: waFlowSubmissions.id });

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
        const orderIdemKey = cleanWaMsgId
          ? `flow_ord_${cleanWaMsgId}`.slice(0, 120)
          : `flow_ord_${insertedSub.id}`.slice(0, 120);

        await tx
          .insert(commerceOrders)
          .values({
            tenantId: params.tenantId,
            orderCode,
            idempotencyKey: orderIdemKey,
            contactId: params.contactId,
            customerName: displayName,
            customerPhone: contactRow.phone,
            items: [{ name: itemName, qty: parsedQty, price: 0 }],
            totalAmount: 0,
            paymentStatus: 'unpaid',
            orderStatus: 'pending',
            notes: `Dari WhatsApp Flow "${params.flow.name}": ${summaryNotes}`,
          })
          .onConflictDoNothing();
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
              lastFlowSubmissionId: insertedSub.id,
            },
            updatedAt: new Date(),
          })
          .where(eq(contacts.id, params.contactId));
      }

      return {
        replyText: this.interpolateVars(params.flow.completionMessage, params.answers, displayName),
        submissionId: insertedSub.id,
        dealId: createdDealId,
        duplicate: false,
      };
    });
  }

  private buildStepResponse(
    flow: typeof waFlows.$inferSelect,
    step: WaFlowStep,
    index: number,
    engineType?: string,
    includeHeader = false,
  ): {
    replyText: string;
    interactiveButtons?: FlowHandleResult['interactiveButtons'];
    interactiveList?: FlowHandleResult['interactiveList'];
  } {
    const replyText = this.formatStepPrompt(
      step,
      index + 1,
      flow.steps.length,
      includeHeader ? flow.name : undefined,
    );

    if (step.fieldType === 'buttons' && step.options?.length && engineType === 'WHATSAPP_CLOUD') {
      return {
        replyText,
        interactiveButtons: {
          bodyText: step.prompt,
          buttons: step.options.slice(0, 3).map((opt, idx) => ({
            id: `flow_btn_${idx + 1}`,
            title: opt.trim().slice(0, 20),
          })),
        },
      };
    }

    if (step.fieldType === 'list' && step.options?.length) {
      return {
        replyText,
        interactiveList: {
          title: (step.headerText || flow.name).slice(0, 60),
          description: step.prompt.slice(0, 500),
          buttonText: (step.buttonText || 'Pilih Opsi').slice(0, 20),
          sections: [
            {
              title: (step.label || 'Pilihan').slice(0, 24),
              rows: step.options.slice(0, 10).map((opt, idx) => ({
                title: opt.trim().slice(0, 24),
                rowId: `flow_row_${idx + 1}`,
              })),
            },
          ],
        },
      };
    }

    return { replyText };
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
    if (
      (step.fieldType === 'select' || step.fieldType === 'buttons' || step.fieldType === 'list') &&
      step.options?.length
    ) {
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

    if (
      (step.fieldType === 'select' || step.fieldType === 'buttons' || step.fieldType === 'list') &&
      step.options?.length
    ) {
      const idMatch = /^flow_(?:btn|row)_(\d+)$/i.exec(input);
      if (idMatch) {
        const idx = Number(idMatch[1]);
        if (idx >= 1 && idx <= step.options.length) {
          return { valid: true, value: step.options[idx - 1] };
        }
      }

      const numIdx = Number(input);
      if (Number.isInteger(numIdx) && numIdx >= 1 && numIdx <= step.options.length) {
        return { valid: true, value: step.options[numIdx - 1] };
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

    if (step.fieldType === 'phone') {
      const digits = input.replace(/[^\d+]/g, '').replace(/^\+/, '');
      if (!/^\d{8,15}$/.test(digits)) {
        return {
          valid: false,
          errorMessage:
            step.validationHint || 'Format nomor HP belum valid. Contoh: 081234567890 atau 6281234567890',
        };
      }
      const normalized = digits.startsWith('0') ? `62${digits.slice(1)}` : digits;
      return { valid: true, value: normalized };
    }

    if (step.fieldType === 'date') {
      let y = 0;
      let m = 0;
      let d = 0;
      const iso = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(input);
      const idFmt = /^(\d{1,2})[\/-](\d{1,2})[\/-](\d{4})$/.exec(input);
      if (iso) {
        y = Number(iso[1]);
        m = Number(iso[2]);
        d = Number(iso[3]);
      } else if (idFmt) {
        d = Number(idFmt[1]);
        m = Number(idFmt[2]);
        y = Number(idFmt[3]);
      } else {
        return {
          valid: false,
          errorMessage:
            step.validationHint || 'Format tanggal belum valid. Contoh: 25/12/2026 atau 2026-12-25',
        };
      }
      const dt = new Date(Date.UTC(y, m - 1, d));
      if (
        y < 1900 ||
        y > 2100 ||
        dt.getUTCFullYear() !== y ||
        dt.getUTCMonth() !== m - 1 ||
        dt.getUTCDate() !== d
      ) {
        return {
          valid: false,
          errorMessage: step.validationHint || 'Tanggal yang dimasukkan tidak valid pada kalender.',
        };
      }
      const padded = `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
      return { valid: true, value: padded };
    }

    return { valid: true, value: input };
  }
}
