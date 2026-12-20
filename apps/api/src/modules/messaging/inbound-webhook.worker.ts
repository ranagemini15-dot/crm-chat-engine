import { Injectable, OnModuleDestroy, OnModuleInit, Optional } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Worker } from 'bullmq';
import { eq } from 'drizzle-orm';
import { PinoLogger } from 'nestjs-pino';
import {
  extractCtwaReferralFromWebhook,
  QUEUE_INBOUND_REALTIME,
  RoutingPurpose,
  type InboundQueueJob,
} from '@crm/shared';
import { safeOutboundFetch } from '../../common/ssrf-guard.util';
import { DatabaseService } from '../../database/database.service';
import { waChannels } from '../../database/schema';
import { AiAdvisorService } from '../ai-advisor/ai-advisor.service';
import { BotOrchestratorService } from '../ai-bots/bot-orchestrator.service';
import { RedisService } from '../redis/redis.service';
import { ChannelRouterService } from './channel-router.service';

@Injectable()
export class InboundWebhookWorker implements OnModuleInit, OnModuleDestroy {
  private worker?: Worker<InboundQueueJob>;

  constructor(
    private readonly configService: ConfigService,
    private readonly databaseService: DatabaseService,
    private readonly redisService: RedisService,
    private readonly botOrchestrator: BotOrchestratorService,
    private readonly logger: PinoLogger,
    @Optional() private readonly aiAdvisorService?: AiAdvisorService,
    @Optional() private readonly channelRouter?: ChannelRouterService,
  ) {
    this.logger.setContext(InboundWebhookWorker.name);
  }

  onModuleInit(): void {
    this.worker = new Worker<InboundQueueJob>(
      QUEUE_INBOUND_REALTIME,
      async (job) => {
        await this.processJob(job.data);
      },
      {
        connection: {
          host: this.configService.get<string>('REDIS_HOST', 'localhost'),
          port: Number(this.configService.get<string>('REDIS_PORT', '6379')),
          db: Number(this.configService.get<string>('REDIS_BULLMQ_DB', '0')),
          ...(this.configService.get<string>('REDIS_PASSWORD') ? { password: this.configService.get<string>('REDIS_PASSWORD') } : {}),
        },
        concurrency: 10,
      },
    );

    this.worker.on('failed', (job, err) => {
      this.logger.error(
        {
          jobId: job?.id,
          traceId: job?.data?.traceId,
          tenantId: job?.data?.tenantId,
          error: err.message,
        },
        'InboundWebhookWorker failed to process job',
      );
    });
  }

  async processJob(job: InboundQueueJob): Promise<{ actionId?: string }> {
    const phone = this.extractPhone(job.payload.data);

    if (phone) {
      // Refresh 24h WhatsApp Cloud API session window
      await this.redisService.client.set(`wa_window_24h:${job.tenantId}:${phone}`, '1', 'EX', 86400);
    }

    const rawInboundSelection = this.extractInboundTextOrPollSelection(job.payload.data);
    const referral = this.extractCtwaReferral(job.payload.data);
    const inboundSelection =
      rawInboundSelection || (referral ? '[Pesan dari Iklan CTWA]' : undefined);
    let resolvedActionId: string | undefined;

    if (phone && rawInboundSelection) {
      resolvedActionId = await this.resolveInboundCtaAction(
        job.tenantId,
        phone,
        rawInboundSelection,
      );
      if (resolvedActionId) {
        this.logger.info(
          {
            traceId: job.traceId,
            tenantId: job.tenantId,
            channelId: job.channelId,
            phone,
            actionId: resolvedActionId,
          },
          'Resolved inbound CTA fallback action',
        );
      }
    }

    // Non-blocking Webhook Forward if configured on channel
    const channel = await this.databaseService.runInTenantTransaction(job.tenantId, async (tx) => {
      const [row] = await tx
        .select({ webhookForwardUrl: waChannels.webhookForwardUrl })
        .from(waChannels)
        .where(eq(waChannels.instanceName, job.instanceName))
        .limit(1);
      return row;
    });

    if (channel?.webhookForwardUrl) {
      void this.forwardWebhookAsync(channel.webhookForwardUrl, job);
    }

    // Forward inbound message to AI Bot Orchestrator (support both "messages.upsert" and "MESSAGES_UPSERT")
    const normalizedEvent = job.event.toUpperCase().replace(/\./g, '_');
    const isFromMe = this.isFromMeMessage(job.payload.data);
    const waMessageId = this.extractMessageId(job.payload.data);
    const dedupKey = waMessageId ? `wa_msg_dedup:${job.tenantId}:${waMessageId}` : undefined;

    if (normalizedEvent.includes('MESSAGES_UPSERT')) {
      if (dedupKey) {
        const acquired = await this.redisService.client.set(
          dedupKey,
          '1',
          'EX',
          86400,
          'NX',
        );
        if (!acquired) {
          this.logger.info(
            { traceId: job.traceId, tenantId: job.tenantId, waMessageId },
            'Skipping duplicate Evolution MESSAGES_UPSERT webhook',
          );
          return {};
        }
      }

      this.logger.info(
        {
          traceId: job.traceId,
          tenantId: job.tenantId,
          channelId: job.channelId,
          phone,
          waMessageId,
          hasText: Boolean(inboundSelection),
          isFromMe,
        },
        'Processing inbound MESSAGES_UPSERT event',
      );
    }

    if (
      phone &&
      normalizedEvent.includes('MESSAGES_UPSERT') &&
      isFromMe
    ) {
      const channelRow = await this.databaseService.runInTenantTransaction(
        job.tenantId,
        async (tx) => {
          const [ch] = await tx
            .select({ id: waChannels.id })
            .from(waChannels)
            .where(eq(waChannels.instanceName, job.instanceName))
            .limit(1);
          return ch;
        },
      );

      if (channelRow) {
        const cleanDigits = phone.replace(/[^0-9]/g, '');
        const [byId, byRecent] = await Promise.all([
          waMessageId
            ? this.redisService.client
                .get(`sys_outbound_id:${job.tenantId}:${waMessageId}`)
                .catch(() => null)
            : Promise.resolve(null),
          this.redisService.client
            .get(`sys_outbound_recent:${job.tenantId}:${channelRow.id}:${cleanDigits}`)
            .catch(() => null),
        ]);

        if (!byId && !byRecent) {
          try {
            await this.botOrchestrator.handleManualHumanOutbound({
              tenantId: job.tenantId,
              channelId: channelRow.id,
              phone,
              text: rawInboundSelection || '[Pesan Manual Admin dari WhatsApp]',
              externalMessageId: waMessageId,
            });
          } catch (err) {
            if (dedupKey) {
              await this.redisService.client.del(dedupKey).catch(() => null);
            }
            throw err;
          }
        }
      }
      return { actionId: resolvedActionId };
    }

    if (
      phone &&
      inboundSelection &&
      normalizedEvent.includes('MESSAGES_UPSERT') &&
      !isFromMe
    ) {
      const channelRow = await this.databaseService.runInTenantTransaction(
        job.tenantId,
        async (tx) => {
          const [ch] = await tx
            .select({ id: waChannels.id })
            .from(waChannels)
            .where(eq(waChannels.instanceName, job.instanceName))
            .limit(1);
          return ch;
        },
      );

      if (channelRow) {
        if (
          inboundSelection &&
          inboundSelection.trim().toUpperCase() === 'SETUJU BOT' &&
          this.aiAdvisorService
        ) {
          const approved = await this.aiAdvisorService.approveAllBotDirectivesFromWhatsapp(
            job.tenantId,
            phone,
          );
          if (approved.approvedCount > 0 && this.channelRouter) {
            await this.channelRouter
              .sendMessage({
                tenantId: job.tenantId,
                recipientPhone: phone,
                purpose: RoutingPurpose.SALES_CONVERSATION,
                preferredChannelId: channelRow.id,
                text: `✅ Terima kasih ${approved.managerName || 'Manager'}. ${approved.approvedCount} arahan taktis harian AI Bot (Sales, Marketing & CS) telah diaktifkan untuk 24 jam ke depan.`,
              })
              .catch(() => null);
            return { actionId: resolvedActionId };
          }
        }

        const nfmResponseJson = this.extractNfmFlowResponse(job.payload.data);
        try {
          await this.botOrchestrator.handleInboundMessage({
            tenantId: job.tenantId,
            channelId: channelRow.id,
            phone,
            text: inboundSelection,
            actionId: resolvedActionId,
            referral,
            nfmResponseJson,
            externalMessageId: waMessageId,
          });
        } catch (err) {
          // Lepas kunci dedup saat gagal transien agar retry BullMQ tetap dapat diproses
          if (dedupKey) {
            await this.redisService.client.del(dedupKey).catch(() => null);
          }
          throw err;
        }
      }
    }

    return { actionId: resolvedActionId };
  }

  async resolveInboundCtaAction(
    tenantId: string,
    phone: string,
    selection: string,
  ): Promise<string | undefined> {
    const mapKey = `cta_fallback_map:${tenantId}:${phone}`;
    const rawMap = await this.redisService.client.get(mapKey);
    if (!rawMap) {
      return undefined;
    }

    const mapping = JSON.parse(rawMap) as Record<string, string>;
    const normalized = selection.trim();
    const actionId = mapping[normalized];
    if (!actionId) {
      return undefined;
    }

    await this.redisService.client.del(mapKey);
    return actionId;
  }

  private extractPhone(data: Record<string, unknown>): string | undefined {
    const key = data.key as Record<string, unknown> | undefined;
    const remoteJid = typeof key?.remoteJid === 'string' ? key.remoteJid : undefined;
    const remoteJidAlt = typeof key?.remoteJidAlt === 'string' ? key.remoteJidAlt : undefined;
    const targetJid =
      remoteJid && remoteJid.endsWith('@lid') && remoteJidAlt ? remoteJidAlt : remoteJid;
    if (!targetJid) return undefined;
    if (targetJid.endsWith('@g.us') || targetJid === 'status@broadcast') return undefined;
    const digits = targetJid.split('@')[0].replace(/[^0-9]/g, '');
    return digits || undefined;
  }

  private extractInboundTextOrPollSelection(data: Record<string, unknown>): string | undefined {
    const message = data.message as Record<string, unknown> | undefined;
    if (!message) return undefined;

    if (typeof message.conversation === 'string') {
      return message.conversation;
    }

    const extended = message.extendedTextMessage as Record<string, unknown> | undefined;
    if (typeof extended?.text === 'string') {
      return extended.text;
    }

    const buttonsResponse = message.buttonsResponseMessage as Record<string, unknown> | undefined;
    if (typeof buttonsResponse?.selectedButtonId === 'string' && buttonsResponse.selectedButtonId.trim()) {
      return buttonsResponse.selectedButtonId.trim();
    }
    if (typeof buttonsResponse?.selectedDisplayText === 'string' && buttonsResponse.selectedDisplayText.trim()) {
      return buttonsResponse.selectedDisplayText.trim();
    }

    const listResponse = message.listResponseMessage as Record<string, unknown> | undefined;
    const singleSelect = listResponse?.singleSelectReply as Record<string, unknown> | undefined;
    if (typeof singleSelect?.selectedRowId === 'string' && singleSelect.selectedRowId.trim()) {
      return singleSelect.selectedRowId.trim();
    }
    if (typeof listResponse?.title === 'string' && listResponse.title.trim()) {
      return listResponse.title.trim();
    }

    const templateReply = message.templateButtonReplyMessage as Record<string, unknown> | undefined;
    if (typeof templateReply?.selectedId === 'string' && templateReply.selectedId.trim()) {
      return templateReply.selectedId.trim();
    }
    if (typeof templateReply?.selectedDisplayText === 'string' && templateReply.selectedDisplayText.trim()) {
      return templateReply.selectedDisplayText.trim();
    }

    const pollUpdate = data.pollUpdates as Array<Record<string, unknown>> | undefined;
    const firstVote = pollUpdate?.[0]?.votes as string[] | undefined;
    if (firstVote?.[0]) {
      return firstVote[0];
    }

    const interactive = message.interactiveResponseMessage as Record<string, unknown> | undefined;
    const nativeFlow = interactive?.nativeFlowResponseMessage as Record<string, unknown> | undefined;
    if (typeof nativeFlow?.paramsJson === 'string') {
      return '[WhatsApp Flow Submitted]';
    }

    const imgMsg = message.imageMessage as Record<string, unknown> | undefined;
    if (typeof imgMsg?.caption === 'string' && imgMsg.caption.trim()) {
      return imgMsg.caption.trim();
    }

    const vidMsg = message.videoMessage as Record<string, unknown> | undefined;
    if (typeof vidMsg?.caption === 'string' && vidMsg.caption.trim()) {
      return vidMsg.caption.trim();
    }

    return undefined;
  }

  private extractCtwaReferral(data: Record<string, unknown>) {
    return extractCtwaReferralFromWebhook(data);
  }

  private extractNfmFlowResponse(data: Record<string, unknown>): Record<string, unknown> | undefined {
    const message = data.message as Record<string, unknown> | undefined;
    const interactive = message?.interactiveResponseMessage as Record<string, unknown> | undefined;
    const nativeFlow = interactive?.nativeFlowResponseMessage as Record<string, unknown> | undefined;
    if (typeof nativeFlow?.paramsJson === 'string') {
      try {
        return JSON.parse(nativeFlow.paramsJson) as Record<string, unknown>;
      } catch {
        return undefined;
      }
    }
    return undefined;
  }

  private async forwardWebhookAsync(url: string, job: InboundQueueJob): Promise<void> {
    try {
      await safeOutboundFetch(url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Trace-Id': job.traceId,
        },
        body: JSON.stringify(job.payload),
        timeoutMs: 5000,
        maxRedirects: 2,
      });
    } catch (err) {
      this.logger.warn(
        {
          traceId: job.traceId,
          tenantId: job.tenantId,
          channelId: job.channelId,
          forwardUrl: url,
          error: err instanceof Error ? err.message : 'Forward failed',
        },
        'Webhook forward failed (non-blocking)',
      );
    }
  }

  private extractMessageId(data: Record<string, unknown>): string | undefined {
    const directKey = data.key as Record<string, unknown> | undefined;
    if (typeof directKey?.id === 'string' && directKey.id.trim()) {
      return directKey.id.trim();
    }
    const messagesArr = data.messages as Array<Record<string, unknown>> | undefined;
    const firstKey = messagesArr?.[0]?.key as Record<string, unknown> | undefined;
    if (typeof firstKey?.id === 'string' && firstKey.id.trim()) {
      return firstKey.id.trim();
    }
    return undefined;
  }

  private isFromMeMessage(data: Record<string, unknown>): boolean {
    const directKey = data.key as Record<string, unknown> | undefined;
    if (directKey?.fromMe === true) {
      return true;
    }
    const messagesArr = data.messages as Array<Record<string, unknown>> | undefined;
    const firstKey = messagesArr?.[0]?.key as Record<string, unknown> | undefined;
    return firstKey?.fromMe === true;
  }

  async onModuleDestroy(): Promise<void> {
    if (this.worker) {
      await this.worker.close();
    }
  }
}
