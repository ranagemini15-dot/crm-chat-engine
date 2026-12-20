import { Injectable, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Cron, CronExpression } from '@nestjs/schedule';
import { Worker } from 'bullmq';
import { and, asc, eq, gt, isNull, lte, sql } from 'drizzle-orm';
import { PinoLogger } from 'nestjs-pino';
import {
  formatLoyaltyExpiryWarningWhatsAppText,
  QUEUE_LOYALTY_JOBS,
  RoutingPurpose,
} from '@crm/shared';
import { DatabaseService } from '../../database/database.service';
import {
  contacts,
  loyaltyTransactions,
  tenants,
} from '../../database/schema';
import { ChannelRouterService } from '../messaging/channel-router.service';
import { RedisService } from '../redis/redis.service';
import {
  isLoyaltyMissingSchemaError,
  LoyaltyService,
  type LoyaltyJobQueuePayload,
  type PostCommitEvent,
} from './loyalty.service';

function getWibMonthDayYear(date: Date): { month: number; day: number; year: number; ymd: string } {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Jakarta',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(date);
  const year = Number(parts.find((p) => p.type === 'year')?.value ?? date.getUTCFullYear());
  const month = Number(parts.find((p) => p.type === 'month')?.value ?? date.getUTCMonth() + 1);
  const day = Number(parts.find((p) => p.type === 'day')?.value ?? date.getUTCDate());
  const ymd = `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
  return { month, day, year, ymd };
}

@Injectable()
export class LoyaltyWorker implements OnModuleInit, OnModuleDestroy {
  private worker?: Worker<LoyaltyJobQueuePayload>;

  constructor(
    private readonly configService: ConfigService,
    private readonly databaseService: DatabaseService,
    private readonly loyaltyService: LoyaltyService,
    private readonly channelRouter: ChannelRouterService,
    private readonly redisService: RedisService,
    private readonly logger: PinoLogger,
  ) {
    this.logger.setContext(LoyaltyWorker.name);
  }

  onModuleInit(): void {
    this.worker = new Worker<LoyaltyJobQueuePayload>(
      QUEUE_LOYALTY_JOBS,
      async (job) => {
        const data = job.data;
        if (data.jobType === 'sync-syspro') {
          await this.loyaltyService.runSysproSalesOrderSync(data.tenantId);
          return;
        }
        if (data.jobType === 'push-webhook') {
          await this.loyaltyService.deliverOutboundWebhook(data.tenantId, {
            eventType: data.eventType,
            idempotencyKey: data.idempotencyKey,
            contactId: data.contactId,
            referenceCode: data.referenceCode,
            payload: data.payload,
          });
          return;
        }
        if (data.jobType === 'notify-wa') {
          await this.processWaNotification(data);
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
        concurrency: 3,
      },
    );
  }

  private async processWaNotification(
    data: Extract<LoyaltyJobQueuePayload, { jobType: 'notify-wa' }>,
  ): Promise<void> {
    // 1. Re-check opt-out & active status right before sending
    const check = await this.databaseService.runInTenantTransaction(data.tenantId, async (tx) => {
      const [contact] = await tx
        .select({
          id: contacts.id,
          phone: contacts.phone,
          optInBroadcast: contacts.optInBroadcast,
          isActive: contacts.isActive,
          deletedAt: contacts.deletedAt,
        })
        .from(contacts)
        .where(eq(contacts.id, data.contactId))
        .limit(1);

      const cfg = await this.loyaltyService.getOrInitConfigTx(tx, data.tenantId);
      return { contact, dailyLimit: Math.max(1, cfg.notifyDailyLimitPerContact || 3) };
    });

    if (!check.contact || check.contact.deletedAt || !check.contact.isActive || !check.contact.optInBroadcast) {
      return;
    }

    // 2. Per-contact daily rate limit (anti-spam)
    const { ymd } = getWibMonthDayYear(new Date());
    const rateKey = `loyalty:wa:limit:${data.tenantId}:${data.contactId}:${ymd}`;
    try {
      const count = await this.redisService.client.incr(rateKey);
      if (count === 1) {
        await this.redisService.client.expire(rateKey, 86_400);
      }
      if (count > check.dailyLimit) {
        this.logger.info(
          { tenantId: data.tenantId, contactId: data.contactId, eventType: data.eventType, count },
          'Loyalty WA notification skipped due to daily rate-limit',
        );
        return;
      }
    } catch {
      // Redis rate-limit fallback: continue gracefully
    }

    await this.channelRouter
      .sendMessage({
        tenantId: data.tenantId,
        recipientPhone: check.contact.phone || data.recipientPhone,
        purpose: RoutingPurpose.SALES_CONVERSATION,
        text: data.text,
      })
      .catch((err) => {
        this.logger.warn(
          {
            tenantId: data.tenantId,
            contactId: data.contactId,
            eventType: data.eventType,
            err: err instanceof Error ? err.message : 'wa_send_err',
          },
          'Failed to send Loyalty WhatsApp notification',
        );
      });
  }

  /**
   * Hourly Docker background maintenance (safe across multi-replicas via Redis distributed lock):
   * 1. Expire overdue point lots (FIFO-tracked remaining_points > 0 & expires_at <= NOW())
   * 2. Send H-7 and H-3 expiry warning WhatsApp notifications (idempotent flags)
   * 3. Award birthday bonus points & greeting once per year (WIB date)
   * 4. Enqueue scheduled SYSPRO ERP sales order sync when enabled
   */
  @Cron(CronExpression.EVERY_HOUR)
  async handleScheduledLoyaltyMaintenance(): Promise<void> {
    const acquired = await this.redisService.client
      .set('loyalty:cron:lock', '1', 'EX', 3000, 'NX')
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
      if (!isLoyaltyMissingSchemaError(err)) {
        this.logger.warn(
          { err: err instanceof Error ? err.message : 'loyalty_cron_err' },
          'Loyalty scheduled maintenance error',
        );
      }
    }
  }

  private async processTenantMaintenance(tenantId: string): Promise<void> {
    try {
      const cfg = await this.databaseService.runInTenantTransaction(tenantId, async (tx) =>
        this.loyaltyService.getOrInitConfigTx(tx, tenantId),
      );
      if (!cfg.isEnabled) return;

      // 1. Expire overdue point lots
      await this.expireOverdueLots(tenantId, cfg.externalWebhookEnabled && Boolean(cfg.externalWebhookUrl));

      // 2. H-7 and H-3 Expiry Warning notifications
      const warningDays = Array.isArray(cfg.notifyExpiryWarningDays)
        ? cfg.notifyExpiryWarningDays
        : [7, 3];
      if (warningDays.includes(3)) {
        await this.sendExpiryWarningsForWindow(tenantId, 3);
      }
      if (warningDays.includes(7)) {
        await this.sendExpiryWarningsForWindow(tenantId, 7);
      }

      // 3. Birthday Bonus (once per year in WIB)
      if (cfg.birthdayBonusPoints > 0) {
        await this.processBirthdayBonuses(tenantId, cfg.birthdayBonusPoints);
      }

      // 4. Scheduled SYSPRO ERP Sales Order sync
      if (cfg.erpAutoSyncSalesOrders && cfg.erpSyncIntervalMinutes > 0) {
        const dueMs = cfg.erpSyncIntervalMinutes * 60 * 1000;
        const lastMs = cfg.erpLastSyncAt ? cfg.erpLastSyncAt.getTime() : 0;
        if (Date.now() - lastMs >= dueMs) {
          await this.loyaltyService.enqueueSysproSalesOrderSync(tenantId);
        }
      }
    } catch (err) {
      if (!isLoyaltyMissingSchemaError(err)) {
        this.logger.warn(
          { tenantId, err: err instanceof Error ? err.message : 'tenant_loyalty_maint_err' },
          'Loyalty tenant maintenance error',
        );
      }
    }
  }

  private async expireOverdueLots(tenantId: string, pushWebhook: boolean): Promise<void> {
    const overdueLots = await this.databaseService.runInTenantTransaction(tenantId, async (tx) =>
      tx
        .select({
          id: loyaltyTransactions.id,
          contactId: loyaltyTransactions.contactId,
          remainingPoints: loyaltyTransactions.remainingPoints,
          expiresAt: loyaltyTransactions.expiresAt,
        })
        .from(loyaltyTransactions)
        .where(
          and(
            gt(loyaltyTransactions.remainingPoints, 0),
            sql`${loyaltyTransactions.expiresAt} IS NOT NULL`,
            lte(loyaltyTransactions.expiresAt, new Date()),
          ),
        )
        .orderBy(asc(loyaltyTransactions.expiresAt))
        .limit(100),
    );

    const events: PostCommitEvent[] = [];

    for (const lot of overdueLots) {
      const result = await this.databaseService.runInTenantTransaction(tenantId, async (tx) => {
        const [contact] = await tx
          .select()
          .from(contacts)
          .where(eq(contacts.id, lot.contactId))
          .for('update')
          .limit(1);
        if (!contact) return null;

        const [lockedLot] = await tx
          .select()
          .from(loyaltyTransactions)
          .where(
            and(
              eq(loyaltyTransactions.id, lot.id),
              gt(loyaltyTransactions.remainingPoints, 0),
            ),
          )
          .for('update')
          .limit(1);
        if (!lockedLot) return null;

        const expireKey = `expire:${lockedLot.id}`;
        const [alreadyExpired] = await tx
          .select({ id: loyaltyTransactions.id })
          .from(loyaltyTransactions)
          .where(eq(loyaltyTransactions.idempotencyKey, expireKey))
          .limit(1);
        if (alreadyExpired) return null;

        const toExpire = Math.min(lockedLot.remainingPoints, Math.max(0, contact.loyaltyPoints ?? 0));
        const nextBalance = Math.max(0, (contact.loyaltyPoints ?? 0) - toExpire);

        await tx
          .update(loyaltyTransactions)
          .set({
            remainingPoints: 0,
            expiredAt: new Date(),
          })
          .where(eq(loyaltyTransactions.id, lockedLot.id));

        if (toExpire > 0) {
          await tx
            .update(contacts)
            .set({
              loyaltyPoints: nextBalance,
              updatedAt: new Date(),
            })
            .where(eq(contacts.id, contact.id));

          await tx.insert(loyaltyTransactions).values({
            tenantId,
            contactId: contact.id,
            pointsDelta: -toExpire,
            txType: 'expire',
            referenceId: lockedLot.id,
            idempotencyKey: expireKey,
            balanceAfter: nextBalance,
            remainingPoints: 0,
            source: 'worker',
            note: `Poin kedaluwarsa otomatis (lot ${lockedLot.expiresAt?.toISOString().slice(0, 10) ?? ''})`,
          });
        }

        return { contact, toExpire, nextBalance, lotId: lockedLot.id };
      });

      if (result && result.toExpire > 0 && pushWebhook) {
        events.push({
          kind: 'push-webhook',
          job: {
            tenantId,
            jobType: 'push-webhook',
            eventType: 'loyalty.points_expired',
            idempotencyKey: `expire:${result.lotId}`,
            contactId: result.contact.id,
            referenceCode: result.lotId,
            payload: {
              event: 'loyalty.points_expired',
              contactId: result.contact.id,
              phone: result.contact.phone,
              erpPartnerCode: result.contact.erpPartnerCode,
              externalMemberId: result.contact.externalMemberId,
              pointsDelta: -result.toExpire,
              balanceAfter: result.nextBalance,
              tier: result.contact.loyaltyTier,
              source: 'worker',
              timestamp: new Date().toISOString(),
            },
          },
        });
      }
    }

    if (events.length > 0) {
      await this.loyaltyService.dispatchPostCommitEvents(tenantId, events);
    }
  }

  private async sendExpiryWarningsForWindow(tenantId: string, days: 3 | 7): Promise<void> {
    const now = new Date();
    const upper = new Date(now.getTime() + days * 86_400_000);
    const lower = days === 7 ? new Date(now.getTime() + 3 * 86_400_000) : now;
    const warnedCol = days === 3 ? loyaltyTransactions.expiryWarned3dAt : loyaltyTransactions.expiryWarned7dAt;

    const candidates = await this.databaseService.runInTenantTransaction(tenantId, async (tx) =>
      tx
        .select({
          lotId: loyaltyTransactions.id,
          contactId: loyaltyTransactions.contactId,
          remainingPoints: loyaltyTransactions.remainingPoints,
          expiresAt: loyaltyTransactions.expiresAt,
          contactName: contacts.name,
          contactPhone: contacts.phone,
          loyaltyPoints: contacts.loyaltyPoints,
          optInBroadcast: contacts.optInBroadcast,
          isActive: contacts.isActive,
        })
        .from(loyaltyTransactions)
        .innerJoin(contacts, eq(loyaltyTransactions.contactId, contacts.id))
        .where(
          and(
            gt(loyaltyTransactions.remainingPoints, 0),
            isNull(warnedCol),
            isNull(contacts.deletedAt),
            sql`${loyaltyTransactions.expiresAt} > ${lower}`,
            lte(loyaltyTransactions.expiresAt, upper),
          ),
        )
        .limit(200),
    );

    if (candidates.length === 0) return;

    const grouped = new Map<
      string,
      {
        lotIds: string[];
        expiringPoints: number;
        earliestExpiry: Date | null;
        name: string | null;
        phone: string;
        currentBalance: number;
        canNotify: boolean;
      }
    >();

    for (const row of candidates) {
      const existing = grouped.get(row.contactId);
      const expDate = row.expiresAt ? new Date(row.expiresAt) : null;
      if (existing) {
        existing.lotIds.push(row.lotId);
        existing.expiringPoints += row.remainingPoints;
        if (expDate && (!existing.earliestExpiry || expDate < existing.earliestExpiry)) {
          existing.earliestExpiry = expDate;
        }
      } else {
        grouped.set(row.contactId, {
          lotIds: [row.lotId],
          expiringPoints: row.remainingPoints,
          earliestExpiry: expDate,
          name: row.contactName,
          phone: row.contactPhone,
          currentBalance: row.loyaltyPoints ?? 0,
          canNotify: Boolean(row.optInBroadcast && row.isActive),
        });
      }
    }

    const events: PostCommitEvent[] = [];
    for (const [contactId, info] of grouped.entries()) {
      // Mark warned atomically inside tenant tx
      await this.databaseService.runInTenantTransaction(tenantId, async (tx) => {
        await tx
          .update(loyaltyTransactions)
          .set(days === 3 ? { expiryWarned3dAt: now } : { expiryWarned7dAt: now })
          .where(sql`${loyaltyTransactions.id} = ANY(${sql`ARRAY[${sql.join(info.lotIds.map((id) => sql`${id}::uuid`), sql`, `)}]::uuid[]`})`);
      });

      if (info.canNotify && info.expiringPoints > 0) {
        events.push({
          kind: 'notify-wa',
          job: {
            tenantId,
            jobType: 'notify-wa',
            contactId,
            recipientPhone: info.phone,
            eventType: 'expiry_warning',
            text: formatLoyaltyExpiryWarningWhatsAppText({
              customerName: info.name,
              expiringPoints: info.expiringPoints,
              daysRemaining: days,
              earliestExpiry: info.earliestExpiry,
              currentBalance: info.currentBalance,
            }),
          },
        });
      }
    }

    if (events.length > 0) {
      await this.loyaltyService.dispatchPostCommitEvents(tenantId, events);
    }
  }

  private async processBirthdayBonuses(tenantId: string, bonusPoints: number): Promise<void> {
    const { month, day, year } = getWibMonthDayYear(new Date());
    const birthdayContacts = await this.databaseService.runInTenantTransaction(tenantId, async (tx) =>
      tx
        .select({ id: contacts.id })
        .from(contacts)
        .where(
          and(
            isNull(contacts.deletedAt),
            eq(contacts.isActive, true),
            sql`${contacts.birthDate} IS NOT NULL`,
            sql`EXTRACT(MONTH FROM ${contacts.birthDate}) = ${month}`,
            sql`EXTRACT(DAY FROM ${contacts.birthDate}) = ${day}`,
          ),
        )
        .limit(100),
    );

    for (const c of birthdayContacts) {
      await this.loyaltyService
        .earnPoints(tenantId, {
          contactId: c.id,
          overridePoints: bonusPoints,
          skipMultiplier: true,
          txType: 'bonus_birthday',
          source: 'worker',
          idempotencyKey: `birthday:${c.id}:${year}`,
          note: `Bonus ulang tahun member tahun ${year}`,
        })
        .catch(() => undefined);
    }
  }

  async onModuleDestroy(): Promise<void> {
    if (this.worker) {
      await this.worker.close();
    }
  }
}
