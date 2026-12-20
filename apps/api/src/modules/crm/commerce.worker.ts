import { Injectable, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Cron, CronExpression } from '@nestjs/schedule';
import { Worker } from 'bullmq';
import { and, eq, isNull, lte, sql } from 'drizzle-orm';
import { PinoLogger } from 'nestjs-pino';
import {
  formatAbandonedCartWhatsAppText,
  QUEUE_COMMERCE_JOBS,
  RoutingPurpose,
} from '@crm/shared';
import { DatabaseService } from '../../database/database.service';
import { commerceOrders, commercePaymentConfigs, tenants } from '../../database/schema';
import { ChannelRouterService } from '../messaging/channel-router.service';
import { RedisService } from '../redis/redis.service';
import {
  CommerceService,
  isCommerceMissingSchemaError,
  type CommerceJobQueuePayload,
} from './commerce.service';

@Injectable()
export class CommerceWorker implements OnModuleInit, OnModuleDestroy {
  private worker?: Worker<CommerceJobQueuePayload>;

  constructor(
    private readonly configService: ConfigService,
    private readonly databaseService: DatabaseService,
    private readonly commerceService: CommerceService,
    private readonly channelRouter: ChannelRouterService,
    private readonly redisService: RedisService,
    private readonly logger: PinoLogger,
  ) {
    this.logger.setContext(CommerceWorker.name);
  }

  onModuleInit(): void {
    this.worker = new Worker<CommerceJobQueuePayload>(
      QUEUE_COMMERCE_JOBS,
      async (job) => {
        if (job.data.jobType === 'sync-syspro') {
          await this.commerceService.runSysproCatalogSync(job.data.tenantId);
        }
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
      },
    );
  }

  /**
   * Periodic maintenance every 5 minutes (safe for multi-replica via Redis lock):
   * 1. Auto-expire unpaid orders & atomically release locked stock
   * 2. Send Abandoned Cart / Unpaid Order reminders via WhatsApp
   * 3. Enqueue scheduled SYSPRO ERP catalog sync for tenants with auto-sync enabled
   */
  @Cron(CronExpression.EVERY_5_MINUTES)
  async handleScheduledCommerceMaintenance(): Promise<void> {
    const acquired = await this.redisService.client
      .set('commerce:cron:lock', '1', 'EX', 240, 'NX')
      .catch(() => null);
    if (!acquired) return;

    try {
      const activeTenants = await this.databaseService.db
        .select({ id: tenants.id })
        .from(tenants)
        .where(eq(tenants.isActive, true));

      for (const tenant of activeTenants) {
        await this.processTenantMaintenance(tenant.id);
      }
    } catch (err) {
      if (!isCommerceMissingSchemaError(err)) {
        this.logger.warn(
          { err: err instanceof Error ? err.message : 'cron_err' },
          'Commerce maintenance cron error',
        );
      }
    }
  }

  private async processTenantMaintenance(tenantId: string): Promise<void> {
    try {
      // 1. Auto-expire unpaid orders past expires_at
      const expiredRows = await this.databaseService.runInTenantTransaction(tenantId, async (tx) =>
        tx
          .select({ id: commerceOrders.id })
          .from(commerceOrders)
          .where(
            and(
              eq(commerceOrders.paymentStatus, 'unpaid'),
              isNull(commerceOrders.stockReleasedAt),
              sql`${commerceOrders.expiresAt} IS NOT NULL`,
              lte(commerceOrders.expiresAt, new Date()),
            ),
          )
          .limit(25),
      );

      for (const row of expiredRows) {
        await this.commerceService
          .cancelOrExpireOrder(tenantId, row.id, {
            reason: 'Batas waktu pembayaran berakhir (auto-expire)',
            isAutoExpire: true,
            notifyWa: true,
          })
          .catch(() => undefined);
      }

      // 2. Load tenant automation settings
      const [cfg] = await this.databaseService.runInTenantTransaction(tenantId, async (tx) =>
        tx.select().from(commercePaymentConfigs).limit(1),
      );

      if (!cfg) return;

      // 3. Abandoned cart / unpaid order reminder
      if (cfg.autoNotifyWa && cfg.abandonedReminderMinutes > 0) {
        const threshold = new Date(Date.now() - cfg.abandonedReminderMinutes * 60 * 1000);
        const toRemind = await this.databaseService.runInTenantTransaction(tenantId, async (tx) =>
          tx
            .select()
            .from(commerceOrders)
            .where(
              and(
                eq(commerceOrders.paymentStatus, 'unpaid'),
                isNull(commerceOrders.abandonedReminderSentAt),
                isNull(commerceOrders.stockReleasedAt),
                lte(commerceOrders.createdAt, threshold),
                sql`(${commerceOrders.expiresAt} IS NULL OR ${commerceOrders.expiresAt} > NOW())`,
              ),
            )
            .limit(15),
        );

        for (const order of toRemind) {
          const claimed = await this.databaseService.runInTenantTransaction(tenantId, async (tx) =>
            tx
              .update(commerceOrders)
              .set({ abandonedReminderSentAt: new Date(), updatedAt: new Date() })
              .where(
                and(
                  eq(commerceOrders.id, order.id),
                  isNull(commerceOrders.abandonedReminderSentAt),
                ),
              )
              .returning({ id: commerceOrders.id }),
          );
          if (claimed.length === 0) continue;

          const text = formatAbandonedCartWhatsAppText({
            orderCode: order.orderCode,
            customerName: order.customerName,
            totalAmount: order.totalAmount,
            paymentUrl: order.paymentUrl,
          });
          await this.channelRouter
            .sendMessage({
              tenantId,
              recipientPhone: order.customerPhone,
              purpose: RoutingPurpose.SALES_CONVERSATION,
              preferredChannelId: order.channelId ?? undefined,
              text,
            })
            .catch(() => undefined);
        }
      }

      // 4. Scheduled SYSPRO ERP catalog sync
      if (cfg.erpAutoSync && cfg.erpSyncIntervalMinutes > 0) {
        const dueMs = cfg.erpSyncIntervalMinutes * 60 * 1000;
        const lastMs = cfg.erpLastSyncAt ? cfg.erpLastSyncAt.getTime() : 0;
        if (Date.now() - lastMs >= dueMs) {
          await this.commerceService.enqueueSysproCatalogSync(tenantId);
        }
      }
    } catch (err) {
      if (!isCommerceMissingSchemaError(err)) {
        this.logger.warn(
          { tenantId, err: err instanceof Error ? err.message : 'tenant_maint_err' },
          'Commerce tenant maintenance error',
        );
      }
    }
  }

  async onModuleDestroy(): Promise<void> {
    if (this.worker) {
      await this.worker.close();
    }
  }
}
