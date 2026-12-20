import { Injectable, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Worker } from 'bullmq';
import { eq, sql } from 'drizzle-orm';
import { PinoLogger } from 'nestjs-pino';
import {
  BroadcastLogStatus,
  EngineType,
  QUEUE_OUTBOUND_BROADCAST,
  RoutingPurpose,
  type CtaAction,
  type CtaFallbackMode,
} from '@crm/shared';
import { DatabaseService } from '../../database/database.service';
import { broadcastCampaigns, broadcastLogs, contacts } from '../../database/schema';
import { ChannelRouterService } from '../messaging/channel-router.service';
import type { BroadcastJobData } from './broadcasts.service';
import { computeCampaignFinalStatus } from './campaign-status.util';
import { renderBroadcastMessage } from './spintax.util';

@Injectable()
export class BroadcastWorker implements OnModuleInit, OnModuleDestroy {
  private worker?: Worker<BroadcastJobData>;

  constructor(
    private readonly configService: ConfigService,
    private readonly databaseService: DatabaseService,
    private readonly channelRouter: ChannelRouterService,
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
          ...(this.configService.get<string>('REDIS_PASSWORD') ? { password: this.configService.get<string>('REDIS_PASSWORD') } : {}),
        },
        concurrency: 2,
      },
    );
  }

  async processBroadcastItem(data: BroadcastJobData): Promise<void> {
    const campaign = await this.databaseService.runInTenantTransaction(data.tenantId, async (tx) => {
      const [row] = await tx
        .select()
        .from(broadcastCampaigns)
        .where(eq(broadcastCampaigns.id, data.campaignId))
        .limit(1);
      return row;
    });

    if (!campaign) {
      return;
    }

    const renderedText = renderBroadcastMessage(campaign.templateContent, {
      name: data.contactName,
      phone: data.phone,
      custom_attributes: data.contactMetadata,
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

      // Apply smart anti-ban throttling for Baileys
      if (channel.engineType === EngineType.WHATSAPP_BAILEYS) {
        const minDelay = channel.delayConfig?.minDelayMs ?? campaign.throttleConfig?.minDelayMs ?? 15000;
        const maxDelay = channel.delayConfig?.maxDelayMs ?? campaign.throttleConfig?.maxDelayMs ?? 45000;
        const pauseEvery =
          channel.delayConfig?.restEveryCount ?? campaign.throttleConfig?.batchPauseEvery ?? 50;
        const pauseMs =
          channel.delayConfig?.restDurationMs ?? campaign.throttleConfig?.batchPauseMs ?? 60000;

        const jitter =
          minDelay + Math.floor(Math.random() * Math.max(1, maxDelay - minDelay + 1));
        await this.sleep(jitter);

        if (data.indexInBatch > 0 && data.indexInBatch % pauseEvery === 0) {
          await this.sleep(pauseMs);
        }
      }

      await this.markLogResult(data.tenantId, data.campaignId, data.logId, BroadcastLogStatus.SENT);
    } catch (err) {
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

      const stats = await tx
        .select({
          pending: sql<number>`count(*) filter (where status = 'pending')::int`,
          sent: sql<number>`count(*) filter (where status = 'sent')::int`,
          failed: sql<number>`count(*) filter (where status = 'failed')::int`,
          total: sql<number>`count(*)::int`,
        })
        .from(broadcastLogs)
        .where(eq(broadcastLogs.campaignId, campaignId));

      const row = stats[0];
      if (!row) return;

      const updateFields: Record<string, unknown> = {
        sentCount: row.sent,
        failedCount: row.failed,
        updatedAt: new Date(),
      };

      if (row.pending === 0) {
        updateFields.status = computeCampaignFinalStatus({
          totalTargets: row.total,
          sentCount: row.sent,
          failedCount: row.failed,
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
