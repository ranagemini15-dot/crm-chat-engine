import { Injectable, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Worker } from 'bullmq';
import { eq, sql } from 'drizzle-orm';
import { PinoLogger } from 'nestjs-pino';
import {
  BroadcastLogStatus,
  CampaignStatus,
  EngineType,
  QUEUE_OUTBOUND_BROADCAST,
  RoutingPurpose,
  type CtaAction,
  type CtaFallbackMode,
} from '@crm/shared';
import { DatabaseService } from '../../database/database.service';
import { broadcastCampaigns, broadcastLogs, contacts, waChannels } from '../../database/schema';
import { ChannelRouterService } from '../messaging/channel-router.service';
import { RedisService } from '../redis/redis.service';
import type { BroadcastJobData } from './broadcasts.service';
import { computeCampaignFinalStatus } from './campaign-status.util';
import { renderBroadcastMessage } from './spintax.util';

const IDEM_SENT_TTL_SEC = 86400; // 24 jam
const DAILY_QUOTA_TTL_SEC = 172800; // 48 jam
const BLACKLIST_TAGS = new Set(['blacklist', 'unsubscribed', 'opt-out', 'opt_out', 'dnd']);

@Injectable()
export class BroadcastWorker implements OnModuleInit, OnModuleDestroy {
  private worker?: Worker<BroadcastJobData>;

  constructor(
    private readonly configService: ConfigService,
    private readonly databaseService: DatabaseService,
    private readonly channelRouter: ChannelRouterService,
    private readonly redisService: RedisService,
    private readonly logger: PinoLogger,
  ) {
    this.logger.setContext(BroadcastWorker.name);
  }

  onModuleInit(): void {
    this.worker = new Worker<BroadcastJobData>(
      QUEUE_OUTBOUND_BROADCAST,
      async (job) => {
        await this.processBroadcastItem(job.data);
      },
      {
        connection: {
          host: this.configService.get<string>('REDIS_HOST', 'localhost'),
          port: Number(this.configService.get<string>('REDIS_PORT', '6379')),
          db: Number(this.configService.get<string>('REDIS_BULLMQ_DB', '0')),
          ...(this.configService.get<string>('REDIS_PASSWORD')
            ? { password: this.configService.get<string>('REDIS_PASSWORD') }
            : {}),
        },
        concurrency: 2,
        lockDuration: 120000,
      },
    );
  }

  async processBroadcastItem(data: BroadcastJobData): Promise<void> {
    // 1. Fast-path Redis check for paused/cancelled campaigns
    const stateFlag = await this.redisService.client
      .get(`bc:state:${data.tenantId}:${data.campaignId}`)
      .catch(() => null);
    if (stateFlag === 'paused' || stateFlag === 'cancelled') {
      return;
    }

    // 2. Load campaign + log status + fresh contact compliance status from DB
    const { campaign, logRow, preferredChannel, freshContact } =
      await this.databaseService.runInTenantTransaction(data.tenantId, async (tx) => {
        const [camp] = await tx
          .select()
          .from(broadcastCampaigns)
          .where(eq(broadcastCampaigns.id, data.campaignId))
          .limit(1);

        const [log] = await tx
          .select()
          .from(broadcastLogs)
          .where(eq(broadcastLogs.id, data.logId))
          .limit(1);

        let channelRow: typeof waChannels.$inferSelect | undefined;
        if (camp?.channelId) {
          const [ch] = await tx
            .select()
            .from(waChannels)
            .where(eq(waChannels.id, camp.channelId))
            .limit(1);
          channelRow = ch;
        }

        let contactRow:
          | {
              optInBroadcast: boolean;
              isActive: boolean;
              deletedAt: Date | null;
              tags: string[];
              name: string | null;
              email: string | null;
              metadata: Record<string, unknown>;
            }
          | undefined;
        if (data.contactId) {
          const [c] = await tx
            .select({
              optInBroadcast: contacts.optInBroadcast,
              isActive: contacts.isActive,
              deletedAt: contacts.deletedAt,
              tags: contacts.tags,
              name: contacts.name,
              email: contacts.email,
              metadata: contacts.metadata,
            })
            .from(contacts)
            .where(eq(contacts.id, data.contactId))
            .limit(1);
          contactRow = c;
        }

        return { campaign: camp, logRow: log, preferredChannel: channelRow, freshContact: contactRow };
      });

    if (!campaign || !logRow) {
      return;
    }

    if (
      campaign.status === CampaignStatus.PAUSED ||
      campaign.status === 'cancelled'
    ) {
      return;
    }

    // Ensure log is still pending (never double-send already sent/cancelled items)
    if (logRow.status !== BroadcastLogStatus.PENDING) {
      return;
    }

    // Real-time Opt-Out / Blacklist / Inactive guard right before sending
    if (freshContact) {
      const isBlacklisted = (freshContact.tags ?? []).some((t) =>
        BLACKLIST_TAGS.has(t.trim().toLowerCase()),
      );
      if (
        freshContact.deletedAt !== null ||
        !freshContact.isActive ||
        !freshContact.optInBroadcast ||
        isBlacklisted
      ) {
        await this.markLogResult(
          data.tenantId,
          data.campaignId,
          data.logId,
          BroadcastLogStatus.FAILED,
          'Dilewati otomatis: kontak telah berhenti berlangganan (Opt-Out), nonaktif, atau masuk daftar blokir.',
        );
        return;
      }
    }

    // 3. Per-recipient idempotency lock in Redis
    const recipientKey = data.contactId ?? data.phone;
    const sentIdemKey = `bc:sent:${data.tenantId}:${data.campaignId}:${recipientKey}`;
    let claimedLock = true;
    try {
      const res = await this.redisService.client.set(
        sentIdemKey,
        data.logId,
        'EX',
        IDEM_SENT_TTL_SEC,
        'NX',
      );
      claimedLock = res === 'OK';
    } catch {
      // Fail open if Redis momentarily unreachable (DB pending status still protects)
      claimedLock = true;
    }

    if (!claimedLock) {
      this.logger.info(
        { tenantId: data.tenantId, campaignId: data.campaignId, logId: data.logId },
        'Skipping duplicate broadcast job (idempotency lock active)',
      );
      return;
    }

    // 4. Check daily warmup quota & apply distributed pacing BEFORE sending
    const todayKey = new Date().toISOString().slice(0, 10);
    if (preferredChannel) {
      const isBaileys = preferredChannel.engineType === EngineType.WHATSAPP_BAILEYS;
      const dailyLimit =
        preferredChannel.warmupDailyLimit ?? (isBaileys ? 100 : 1000);
      const dailyKey = `bc:daily:${data.tenantId}:${preferredChannel.id}:${todayKey}`;

      const currentCountRaw = await this.redisService.client.get(dailyKey).catch(() => null);
      const currentCount = currentCountRaw ? Number(currentCountRaw) : 0;

      if (dailyLimit > 0 && currentCount >= dailyLimit) {
        await this.redisService.client.del(sentIdemKey).catch(() => undefined);
        await this.markLogResult(
          data.tenantId,
          data.campaignId,
          data.logId,
          BroadcastLogStatus.FAILED,
          `Batas pengiriman harian nomor pengirim (${dailyLimit} pesan/hari) telah tercapai untuk mencegah blokir. Lanjutkan besok atau gunakan nomor lain.`,
        );
        return;
      }

      const minDelay = isBaileys
        ? Math.max(
            10000,
            preferredChannel.delayConfig?.minDelayMs ??
              campaign.throttleConfig?.minDelayMs ??
              15000,
          )
        : Math.max(
            300,
            preferredChannel.delayConfig?.minDelayMs ??
              campaign.throttleConfig?.minDelayMs ??
              300,
          );
      const maxDelay = isBaileys
        ? Math.max(
            minDelay + 5000,
            preferredChannel.delayConfig?.maxDelayMs ??
              campaign.throttleConfig?.maxDelayMs ??
              45000,
          )
        : Math.max(
            minDelay,
            preferredChannel.delayConfig?.maxDelayMs ??
              campaign.throttleConfig?.maxDelayMs ??
              1000,
          );
      const pauseEvery =
        preferredChannel.delayConfig?.restEveryCount ??
        campaign.throttleConfig?.batchPauseEvery ??
        50;
      const pauseMs =
        preferredChannel.delayConfig?.restDurationMs ??
        campaign.throttleConfig?.batchPauseMs ??
        60000;

      const jitter =
        minDelay + Math.floor(Math.random() * Math.max(1, maxDelay - minDelay + 1));
      const extraPause =
        isBaileys && data.indexInBatch > 0 && data.indexInBatch % pauseEvery === 0
          ? pauseMs
          : 0;

      await this.waitDistributedPacingSlot(preferredChannel.id, jitter + extraPause);

      // Re-check paused/cancelled state after waiting in pacing slot
      const postWaitState = await this.redisService.client
        .get(`bc:state:${data.tenantId}:${data.campaignId}`)
        .catch(() => null);
      if (postWaitState === 'paused' || postWaitState === 'cancelled') {
        await this.redisService.client.del(sentIdemKey).catch(() => undefined);
        return;
      }
    }

    // 5. Render personalized message with fallback support (including email & customFields)
    const renderedText = renderBroadcastMessage(campaign.templateContent, {
      name: freshContact?.name ?? data.contactName,
      phone: data.phone,
      email: freshContact?.email ?? null,
      custom_attributes: freshContact?.metadata ?? data.contactMetadata,
    });

    const ctas = (campaign.ctaPayload?.ctas as CtaAction[] | undefined) ?? undefined;
    const ctaFallbackMode =
      (campaign.ctaPayload?.mode as CtaFallbackMode | undefined) ?? 'NUMBERED_TEXT';
    const media = campaign.ctaPayload?.media as
      | { base64: string; mimeType: string; fileName: string }
      | undefined;

    try {
      const { channel } = await this.channelRouter.sendMessage({
        tenantId: data.tenantId,
        purpose: RoutingPurpose.MARKETING_BROADCAST,
        recipientPhone: data.phone,
        preferredChannelId: campaign.channelId ?? undefined,
        text: renderedText,
        ctas,
        ctaFallbackMode,
        broadcastLogId: data.logId,
        media: media
          ? {
              base64: media.base64,
              mimeType: media.mimeType,
              fileName: media.fileName,
              caption: renderedText,
            }
          : undefined,
      });

      const usedDailyKey = `bc:daily:${data.tenantId}:${channel.id}:${todayKey}`;
      await this.redisService.client
        .multi()
        .incr(usedDailyKey)
        .expire(usedDailyKey, DAILY_QUOTA_TTL_SEC)
        .exec()
        .catch(() => undefined);

      await this.markLogResult(
        data.tenantId,
        data.campaignId,
        data.logId,
        BroadcastLogStatus.SENT,
      );
    } catch (err) {
      await this.redisService.client.del(sentIdemKey).catch(() => undefined);
      const reason = err instanceof Error ? err.message : 'Gagal mengirim pesan broadcast';
      this.logger.warn(
        { tenantId: data.tenantId, campaignId: data.campaignId, logId: data.logId, reason },
        'Broadcast delivery failed',
      );
      await this.markLogResult(
        data.tenantId,
        data.campaignId,
        data.logId,
        BroadcastLogStatus.FAILED,
        reason,
      );
    }
  }

  private async waitDistributedPacingSlot(channelId: string, spacingMs: number): Promise<void> {
    const paceKey = `bc:pace:${channelId}`;
    const safeSpacing = Math.max(0, Math.min(spacingMs, 90000));
    if (safeSpacing === 0) return;

    try {
      const now = Date.now();
      const rawNext = await this.redisService.client.get(paceKey);
      const currentNext = rawNext ? Number(rawNext) : 0;
      const scheduledAt = Math.max(now, currentNext);
      const newNext = scheduledAt + safeSpacing;
      await this.redisService.client.set(paceKey, String(newNext), 'EX', 300);

      const waitMs = Math.min(Math.max(0, scheduledAt - now), 85000);
      if (waitMs > 0) {
        await this.sleep(waitMs);
      }
    } catch {
      await this.sleep(Math.min(safeSpacing, 15000));
    }
  }

  private async markLogResult(
    tenantId: string,
    campaignId: string,
    logId: string,
    status: BroadcastLogStatus,
    errorReason?: string,
  ): Promise<void> {
    await this.databaseService.runInTenantTransaction(tenantId, async (tx) => {
      const [updatedLog] = await tx
        .update(broadcastLogs)
        .set({
          status,
          errorReason: errorReason ?? null,
          sentAt: status === BroadcastLogStatus.SENT ? new Date() : null,
        })
        .where(eq(broadcastLogs.id, logId))
        .returning({ contactId: broadcastLogs.contactId });

      if (updatedLog?.contactId) {
        if (status === BroadcastLogStatus.SENT) {
          await tx
            .update(contacts)
            .set({ consecutiveFailCount: 0, updatedAt: new Date() })
            .where(eq(contacts.id, updatedLog.contactId));
        } else if (status === BroadcastLogStatus.FAILED) {
          const [c] = await tx
            .select({ consecutiveFailCount: contacts.consecutiveFailCount })
            .from(contacts)
            .where(eq(contacts.id, updatedLog.contactId))
            .limit(1);
          if (c) {
            const nextFail = (c.consecutiveFailCount ?? 0) + 1;
            await tx
              .update(contacts)
              .set({
                consecutiveFailCount: nextFail,
                ...(nextFail >= 3
                  ? {
                      isActive: false,
                      inactiveReason: `Gagal kirim beruntun (${nextFail}x)${errorReason ? `: ${errorReason.slice(0, 80)}` : ''}`,
                    }
                  : {}),
                updatedAt: new Date(),
              })
              .where(eq(contacts.id, updatedLog.contactId));
          }
        }
      }

      const [stats] = await tx
        .select({
          pending: sql<number>`count(*) filter (where status = 'pending')::int`,
          sent: sql<number>`count(*) filter (where status in ('sent','delivered','read','replied','cta_clicked'))::int`,
          failed: sql<number>`count(*) filter (where status = 'failed')::int`,
          total: sql<number>`count(*)::int`,
        })
        .from(broadcastLogs)
        .where(eq(broadcastLogs.campaignId, campaignId));

      const [campRow] = await tx
        .select({ status: broadcastCampaigns.status })
        .from(broadcastCampaigns)
        .where(eq(broadcastCampaigns.id, campaignId))
        .limit(1);

      if (!stats || !campRow) return;

      const updateFields: Record<string, unknown> = {
        sentCount: stats.sent,
        failedCount: stats.failed,
        updatedAt: new Date(),
      };

      const isStopped =
        campRow.status === CampaignStatus.PAUSED || campRow.status === 'cancelled';

      if (stats.pending === 0 && !isStopped) {
        updateFields.status = computeCampaignFinalStatus({
          totalTargets: stats.total,
          sentCount: stats.sent,
          failedCount: stats.failed,
        });
        updateFields.completedAt = new Date();
      }

      await tx
        .update(broadcastCampaigns)
        .set(updateFields)
        .where(eq(broadcastCampaigns.id, campaignId));
    });
  }

  private sleep(ms: number): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }

  async onModuleDestroy(): Promise<void> {
    if (this.worker) {
      await this.worker.close();
    }
  }
}
