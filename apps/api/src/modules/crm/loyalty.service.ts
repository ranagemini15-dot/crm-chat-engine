import { createHmac, randomBytes } from 'node:crypto';
import {
  BadRequestException,
  ConflictException,
  forwardRef,
  Inject,
  Injectable,
  NotFoundException,
  OnModuleDestroy,
  Optional,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Queue } from 'bullmq';
import {
  and,
  asc,
  desc,
  eq,
  gt,
  gte,
  isNull,
  lte,
  or,
  sql,
  type SQL,
} from 'drizzle-orm';
import { PinoLogger } from 'nestjs-pino';
import {
  calculateEarnedPoints,
  DEFAULT_LOYALTY_TIERS,
  evaluateLoyaltyTier,
  formatLoyaltyBirthdayWhatsAppText,
  formatLoyaltyEarnWhatsAppText,
  formatLoyaltyRedeemWhatsAppText,
  formatLoyaltyTierUpWhatsAppText,
  normalizePhoneE164,
  normalizeTierRules,
  QUEUE_LOYALTY_JOBS,
  tierRank,
  type LoyaltySource,
  type LoyaltyTierEvaluationMode,
  type LoyaltyTierRule,
  type LoyaltyTxType,
} from '@crm/shared';
import { CryptoService } from '../../common/crypto.service';
import { AuditLogService } from '../../database/audit-log.service';
import { DatabaseService } from '../../database/database.service';
import {
  commerceVouchers,
  contacts,
  loyaltyProgramConfigs,
  loyaltyRedemptions,
  loyaltyRewards,
  loyaltySyncLogs,
  loyaltyTransactions,
} from '../../database/schema';
import { SysproErpClientService } from '../ai-advisor/syspro-erp-client.service';
import { WorkflowEngineService } from '../ai-bots/workflow-engine.service';

export type TenantTx = Parameters<Parameters<DatabaseService['runInTenantTransaction']>[1]>[0];

export type LoyaltyJobQueuePayload =
  | {
      tenantId: string;
      jobType: 'notify-wa';
      contactId: string;
      recipientPhone: string;
      eventType: 'earn' | 'tier_up' | 'redeem' | 'expiry_warning' | 'birthday';
      text: string;
      referenceCode?: string;
    }
  | {
      tenantId: string;
      jobType: 'push-webhook';
      eventType: string;
      idempotencyKey: string;
      contactId?: string;
      referenceCode?: string;
      payload: Record<string, unknown>;
    }
  | {
      tenantId: string;
      jobType: 'sync-syspro';
      requestedBy?: string;
    };

export interface PostCommitEvent {
  kind: 'notify-wa' | 'push-webhook';
  job: LoyaltyJobQueuePayload;
}

export interface LoyaltyActor {
  userId?: string | null;
  email?: string | null;
}

export interface EarnPointsParams {
  contactId: string;
  orderAmount?: number;
  overridePoints?: number;
  skipMultiplier?: boolean;
  countTowardsTier?: boolean;
  txType: LoyaltyTxType;
  source: LoyaltySource;
  idempotencyKey?: string | null;
  referenceId?: string | null;
  externalReference?: string | null;
  note?: string | null;
  actorUserId?: string | null;
  metadata?: Record<string, unknown>;
  suppressNotify?: boolean;
}

export interface RedeemRewardParams {
  contactId: string;
  rewardId: string;
  source?: LoyaltySource;
  idempotencyKey?: string | null;
  externalReference?: string | null;
  actorUserId?: string | null;
  note?: string | null;
  suppressNotify?: boolean;
}

export interface AdjustPointsParams {
  contactId: string;
  pointsDelta: number;
  note?: string | null;
  idempotencyKey?: string | null;
  countTowardsTier?: boolean;
  source?: LoyaltySource;
  externalReference?: string | null;
  txType?: LoyaltyTxType;
}

export interface ReversePointsParams {
  contactId: string;
  pointsToReverse: number;
  orderAmount?: number;
  idempotencyKey?: string | null;
  referenceId?: string | null;
  externalReference?: string | null;
  source?: LoyaltySource;
  note?: string | null;
  actorUserId?: string | null;
  metadata?: Record<string, unknown>;
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isLoyaltyMissingSchemaError(err: unknown): boolean {
  const e = err as { code?: string; message?: string; cause?: { code?: string; message?: string } };
  const code = e?.code ?? e?.cause?.code;
  const msg = String(e?.message ?? e?.cause?.message ?? '');
  return (
    code === '42P01' ||
    code === '42703' ||
    /loyalty_program_configs|loyalty_redemptions|loyalty_sync_logs|loyalty_lifetime_points|balance_after|remaining_points/i.test(
      msg,
    )
  );
}

function encodeTimeCursor(ts: Date | string | null | undefined, id: string): string | null {
  if (!ts || !UUID_RE.test(id)) return null;
  const d = ts instanceof Date ? ts : new Date(ts);
  if (Number.isNaN(d.getTime())) return null;
  return Buffer.from(JSON.stringify({ ts: d.toISOString(), id }), 'utf8').toString('base64url');
}

function decodeTimeCursor(raw?: string | null): { ts: string; id: string } | null {
  if (!raw || typeof raw !== 'string') return null;
  try {
    const parsed = JSON.parse(Buffer.from(raw, 'base64url').toString('utf8')) as {
      ts?: string;
      id?: string;
    };
    if (!parsed.ts || !parsed.id) return null;
    if (Number.isNaN(Date.parse(parsed.ts)) || !UUID_RE.test(parsed.id)) return null;
    return { ts: new Date(parsed.ts).toISOString(), id: parsed.id };
  } catch {
    return null;
  }
}

function encodeScoreCursor(score: number, id: string): string | null {
  if (!UUID_RE.test(id) || !Number.isFinite(score)) return null;
  return Buffer.from(JSON.stringify({ score: Math.trunc(score), id }), 'utf8').toString('base64url');
}

function decodeScoreCursor(raw?: string | null): { score: number; id: string } | null {
  if (!raw || typeof raw !== 'string') return null;
  try {
    const parsed = JSON.parse(Buffer.from(raw, 'base64url').toString('utf8')) as {
      score?: number;
      id?: string;
    };
    if (typeof parsed.score !== 'number' || !parsed.id || !UUID_RE.test(parsed.id)) return null;
    return { score: Math.trunc(parsed.score), id: parsed.id };
  } catch {
    return null;
  }
}

function isUniqueViolation(err: unknown): boolean {
  const e = err as { code?: string; cause?: { code?: string } };
  return (e?.code ?? e?.cause?.code) === '23505';
}

function formatYmdWib(date: Date): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Jakarta',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(date);
  const y = parts.find((p) => p.type === 'year')?.value ?? '2026';
  const m = parts.find((p) => p.type === 'month')?.value ?? '01';
  const d = parts.find((p) => p.type === 'day')?.value ?? '01';
  return `${y}-${m}-${d}`;
}

@Injectable()
export class LoyaltyService implements OnModuleDestroy {
  private readonly loyaltyQueue: Queue<LoyaltyJobQueuePayload>;

  constructor(
    private readonly databaseService: DatabaseService,
    private readonly configService: ConfigService,
    private readonly cryptoService: CryptoService,
    private readonly auditLogService: AuditLogService,
    private readonly sysproClient: SysproErpClientService,
    private readonly logger: PinoLogger,
    @Optional()
    @Inject(forwardRef(() => WorkflowEngineService))
    private readonly workflowEngine?: WorkflowEngineService,
  ) {
    this.logger.setContext(LoyaltyService.name);
    this.loyaltyQueue = new Queue<LoyaltyJobQueuePayload>(QUEUE_LOYALTY_JOBS, {
      connection: {
        host: this.configService.get<string>('REDIS_HOST', 'localhost'),
        port: Number(this.configService.get<string>('REDIS_PORT', '6379')),
        db: Number(this.configService.get<string>('REDIS_BULLMQ_DB', '0')),
        ...(this.configService.get<string>('REDIS_PASSWORD')
          ? { password: this.configService.get<string>('REDIS_PASSWORD') }
          : {}),
      },
    });
  }

  async onModuleDestroy(): Promise<void> {
    await this.loyaltyQueue.close().catch(() => undefined);
  }

  private decryptSafe(cipher?: string | null): string {
    if (!cipher) return '';
    try {
      return this.cryptoService.decrypt(cipher);
    } catch {
      return '';
    }
  }

  private sourceDisplayLabel(source: LoyaltySource): string {
    switch (source) {
      case 'commerce':
        return 'Pesanan Commerce';
      case 'pos':
        return 'Transaksi POS';
      case 'syspro':
        return 'SYSPRO ERP';
      case 'worker':
        return 'Bonus Otomatis';
      case 'bot':
        return 'Interaksi WhatsApp';
      default:
        return 'Admin CRM';
    }
  }

  private defaultConfigShape(tenantId: string) {
    return {
      tenantId,
      isEnabled: true,
      currencyPerPoint: 10000,
      pointsPerUnit: 1,
      minOrderAmountForPoints: 0,
      signupBonusPoints: 0,
      birthdayBonusPoints: 0,
      interactionBonusPoints: 0,
      pointExpiryDays: 365 as number | null,
      tierEvaluationMode: 'lifetime_points' as LoyaltyTierEvaluationMode,
      tiers: DEFAULT_LOYALTY_TIERS.map((t) => ({ ...t })),
      notifyOnEarn: true,
      notifyOnTierUp: true,
      notifyOnRedeem: true,
      notifyExpiryWarningDays: [7, 3],
      notifyDailyLimitPerContact: 3,
      erpAutoSyncSalesOrders: false,
      erpSyncIntervalMinutes: 60,
      erpSyncLookbackDays: 7,
      erpLastSyncAt: null as Date | null,
      erpLastSyncSummary: null as Record<string, unknown> | null,
      externalWebhookEnabled: false,
      externalWebhookUrl: null as string | null,
      encryptedWebhookSecret: null as string | null,
    };
  }

  public sanitizeConfigForClient(cfg: ReturnType<LoyaltyService['defaultConfigShape']> & { id?: string; updatedAt?: Date | null }) {
    return {
      isEnabled: cfg.isEnabled,
      currencyPerPoint: cfg.currencyPerPoint,
      pointsPerUnit: cfg.pointsPerUnit,
      minOrderAmountForPoints: Number(cfg.minOrderAmountForPoints ?? 0),
      signupBonusPoints: cfg.signupBonusPoints,
      birthdayBonusPoints: cfg.birthdayBonusPoints,
      interactionBonusPoints: cfg.interactionBonusPoints,
      pointExpiryDays: cfg.pointExpiryDays ?? null,
      tierEvaluationMode: (cfg.tierEvaluationMode === 'total_spend'
        ? 'total_spend'
        : 'lifetime_points') as LoyaltyTierEvaluationMode,
      tiers: normalizeTierRules(cfg.tiers),
      notifyOnEarn: cfg.notifyOnEarn,
      notifyOnTierUp: cfg.notifyOnTierUp,
      notifyOnRedeem: cfg.notifyOnRedeem,
      notifyExpiryWarningDays: Array.isArray(cfg.notifyExpiryWarningDays)
        ? cfg.notifyExpiryWarningDays
            .map((d) => Math.max(1, Math.min(90, Math.floor(Number(d) || 0))))
            .filter((d) => d > 0)
            .sort((a, b) => b - a)
        : [7, 3],
      notifyDailyLimitPerContact: Math.max(1, Math.min(20, cfg.notifyDailyLimitPerContact || 3)),
      erpAutoSyncSalesOrders: cfg.erpAutoSyncSalesOrders,
      erpSyncIntervalMinutes: cfg.erpSyncIntervalMinutes,
      erpSyncLookbackDays: cfg.erpSyncLookbackDays,
      erpLastSyncAt: cfg.erpLastSyncAt ? cfg.erpLastSyncAt.toISOString() : null,
      erpLastSyncSummary: cfg.erpLastSyncSummary ?? null,
      externalWebhookEnabled: cfg.externalWebhookEnabled,
      externalWebhookUrl: cfg.externalWebhookUrl ?? '',
      hasWebhookSecret: Boolean(cfg.encryptedWebhookSecret),
      updatedAt: cfg.updatedAt ? cfg.updatedAt.toISOString() : null,
    };
  }

  async getOrInitConfigTx(tx: TenantTx, tenantId: string) {
    const [existing] = await tx
      .select()
      .from(loyaltyProgramConfigs)
      .where(eq(loyaltyProgramConfigs.tenantId, tenantId))
      .limit(1);

    if (existing) {
      return {
        ...existing,
        tiers: normalizeTierRules(existing.tiers),
        minOrderAmountForPoints: Number(existing.minOrderAmountForPoints ?? 0),
        tierEvaluationMode: (existing.tierEvaluationMode === 'total_spend'
          ? 'total_spend'
          : 'lifetime_points') as LoyaltyTierEvaluationMode,
      };
    }

    const [created] = await tx
      .insert(loyaltyProgramConfigs)
      .values({
        tenantId,
        tiers: DEFAULT_LOYALTY_TIERS,
      })
      .onConflictDoNothing()
      .returning();

    if (created) {
      return {
        ...created,
        tiers: normalizeTierRules(created.tiers),
        minOrderAmountForPoints: Number(created.minOrderAmountForPoints ?? 0),
        tierEvaluationMode: (created.tierEvaluationMode === 'total_spend'
          ? 'total_spend'
          : 'lifetime_points') as LoyaltyTierEvaluationMode,
      };
    }

    const [refetched] = await tx
      .select()
      .from(loyaltyProgramConfigs)
      .where(eq(loyaltyProgramConfigs.tenantId, tenantId))
      .limit(1);

    return refetched
      ? {
          ...refetched,
          tiers: normalizeTierRules(refetched.tiers),
          minOrderAmountForPoints: Number(refetched.minOrderAmountForPoints ?? 0),
          tierEvaluationMode: (refetched.tierEvaluationMode === 'total_spend'
            ? 'total_spend'
            : 'lifetime_points') as LoyaltyTierEvaluationMode,
        }
      : this.defaultConfigShape(tenantId);
  }

  async getProgramConfig(tenantId: string) {
    const cfg = await this.databaseService.runInTenantTransaction(tenantId, async (tx) =>
      this.getOrInitConfigTx(tx, tenantId),
    );
    return this.sanitizeConfigForClient(cfg);
  }

  async updateProgramConfig(
    tenantId: string,
    actor: LoyaltyActor,
    input: {
      isEnabled?: boolean;
      currencyPerPoint?: number;
      pointsPerUnit?: number;
      minOrderAmountForPoints?: number;
      signupBonusPoints?: number;
      birthdayBonusPoints?: number;
      interactionBonusPoints?: number;
      pointExpiryDays?: number | null;
      tierEvaluationMode?: LoyaltyTierEvaluationMode;
      tiers?: LoyaltyTierRule[];
      notifyOnEarn?: boolean;
      notifyOnTierUp?: boolean;
      notifyOnRedeem?: boolean;
      notifyExpiryWarningDays?: number[];
      notifyDailyLimitPerContact?: number;
      erpAutoSyncSalesOrders?: boolean;
      erpSyncIntervalMinutes?: number;
      erpSyncLookbackDays?: number;
      externalWebhookEnabled?: boolean;
      externalWebhookUrl?: string | null;
      webhookSecret?: string | null;
      clearWebhookSecret?: boolean;
    },
  ) {
    const sanitizedWebhookUrl = input.externalWebhookUrl?.trim() || null;
    if (sanitizedWebhookUrl && !/^https?:\/\//i.test(sanitizedWebhookUrl)) {
      throw new BadRequestException('URL Webhook harus diawali http:// atau https://.');
    }

    const updated = await this.databaseService.runInTenantTransaction(tenantId, async (tx) => {
      const current = await this.getOrInitConfigTx(tx, tenantId);
      const nextTiers = input.tiers ? normalizeTierRules(input.tiers) : normalizeTierRules(current.tiers);

      const nextWarningDays = Array.isArray(input.notifyExpiryWarningDays)
        ? Array.from(
            new Set(
              input.notifyExpiryWarningDays
                .map((d) => Math.max(1, Math.min(90, Math.floor(Number(d) || 0))))
                .filter((d) => d > 0),
            ),
          ).sort((a, b) => b - a)
        : undefined;

      let nextEncryptedSecret = current.encryptedWebhookSecret ?? null;
      if (input.clearWebhookSecret) {
        nextEncryptedSecret = null;
      } else if (input.webhookSecret && input.webhookSecret.trim().length > 0) {
        nextEncryptedSecret = this.cryptoService.encrypt(input.webhookSecret.trim());
      }

      const [saved] = await tx
        .update(loyaltyProgramConfigs)
        .set({
          ...(input.isEnabled !== undefined ? { isEnabled: input.isEnabled } : {}),
          ...(input.currencyPerPoint !== undefined ? { currencyPerPoint: input.currencyPerPoint } : {}),
          ...(input.pointsPerUnit !== undefined ? { pointsPerUnit: input.pointsPerUnit } : {}),
          ...(input.minOrderAmountForPoints !== undefined
            ? { minOrderAmountForPoints: input.minOrderAmountForPoints }
            : {}),
          ...(input.signupBonusPoints !== undefined
            ? { signupBonusPoints: input.signupBonusPoints }
            : {}),
          ...(input.birthdayBonusPoints !== undefined
            ? { birthdayBonusPoints: input.birthdayBonusPoints }
            : {}),
          ...(input.interactionBonusPoints !== undefined
            ? { interactionBonusPoints: input.interactionBonusPoints }
            : {}),
          ...(input.pointExpiryDays !== undefined
            ? { pointExpiryDays: input.pointExpiryDays && input.pointExpiryDays > 0 ? input.pointExpiryDays : null }
            : {}),
          ...(input.tierEvaluationMode !== undefined
            ? { tierEvaluationMode: input.tierEvaluationMode }
            : {}),
          tiers: nextTiers,
          ...(input.notifyOnEarn !== undefined ? { notifyOnEarn: input.notifyOnEarn } : {}),
          ...(input.notifyOnTierUp !== undefined ? { notifyOnTierUp: input.notifyOnTierUp } : {}),
          ...(input.notifyOnRedeem !== undefined ? { notifyOnRedeem: input.notifyOnRedeem } : {}),
          ...(nextWarningDays !== undefined ? { notifyExpiryWarningDays: nextWarningDays } : {}),
          ...(input.notifyDailyLimitPerContact !== undefined
            ? { notifyDailyLimitPerContact: input.notifyDailyLimitPerContact }
            : {}),
          ...(input.erpAutoSyncSalesOrders !== undefined
            ? { erpAutoSyncSalesOrders: input.erpAutoSyncSalesOrders }
            : {}),
          ...(input.erpSyncIntervalMinutes !== undefined
            ? { erpSyncIntervalMinutes: input.erpSyncIntervalMinutes }
            : {}),
          ...(input.erpSyncLookbackDays !== undefined
            ? { erpSyncLookbackDays: input.erpSyncLookbackDays }
            : {}),
          ...(input.externalWebhookEnabled !== undefined
            ? { externalWebhookEnabled: input.externalWebhookEnabled }
            : {}),
          ...(input.externalWebhookUrl !== undefined
            ? { externalWebhookUrl: sanitizedWebhookUrl }
            : {}),
          encryptedWebhookSecret: nextEncryptedSecret,
          updatedAt: new Date(),
        })
        .where(eq(loyaltyProgramConfigs.tenantId, tenantId))
        .returning();

      await this.auditLogService.log(tx, {
        tenantId,
        actorUserId: actor.userId ?? undefined,
        actorEmail: actor.email ?? undefined,
        action: 'loyalty_config.updated',
        targetType: 'loyalty_program_config',
        targetId: saved.id,
        metadata: {
          currencyPerPoint: saved.currencyPerPoint,
          pointsPerUnit: saved.pointsPerUnit,
          pointExpiryDays: saved.pointExpiryDays,
          tierEvaluationMode: saved.tierEvaluationMode,
          erpAutoSyncSalesOrders: saved.erpAutoSyncSalesOrders,
          externalWebhookEnabled: saved.externalWebhookEnabled,
        },
      });

      return saved;
    });

    return this.sanitizeConfigForClient({
      ...updated,
      tiers: normalizeTierRules(updated.tiers),
      minOrderAmountForPoints: Number(updated.minOrderAmountForPoints ?? 0),
      tierEvaluationMode: (updated.tierEvaluationMode === 'total_spend'
        ? 'total_spend'
        : 'lifetime_points') as LoyaltyTierEvaluationMode,
    });
  }

  // =========================================================================
  // POST-COMMIT ASYNC DISPATCH (WA NOTIFICATIONS & POS/ERP WEBHOOKS)
  // =========================================================================

  async dispatchPostCommitEvents(tenantId: string, events: PostCommitEvent[]): Promise<void> {
    if (!events.length) return;
    for (const evt of events) {
      try {
        await this.loyaltyQueue.add(evt.job.jobType, evt.job, {
          attempts: evt.kind === 'push-webhook' ? 3 : 2,
          backoff: { type: 'exponential', delay: 3000 },
          removeOnComplete: 200,
          removeOnFail: 200,
        });
      } catch (err) {
        this.logger.warn(
          { tenantId, jobType: evt.job.jobType, err: err instanceof Error ? err.message : 'enqueue_err' },
          'Failed to enqueue loyalty background job',
        );
      }
    }
  }

  async enqueueSysproSalesOrderSync(tenantId: string, requestedBy?: string) {
    await this.loyaltyQueue.add(
      'sync-syspro',
      { tenantId, jobType: 'sync-syspro', requestedBy },
      {
        jobId: `loyalty-syspro-${tenantId}-${Math.floor(Date.now() / 15000)}`,
        removeOnComplete: 100,
        removeOnFail: 100,
      },
    );
    return {
      ok: true,
      queued: true,
      message: 'Sinkronisasi transaksi SYSPRO ERP untuk poin Loyalty sedang berjalan di latar belakang.',
    };
  }

  // =========================================================================
  // ACID IMMUTABLE LEDGER ENGINE
  // =========================================================================

  async deductPointsFifoInTx(tx: TenantTx, contactId: string, amountToDeduct: number): Promise<number> {
    let remainingToDeduct = Math.max(0, Math.floor(amountToDeduct));
    if (remainingToDeduct === 0) return 0;

    const lots = await tx
      .select({
        id: loyaltyTransactions.id,
        remainingPoints: loyaltyTransactions.remainingPoints,
      })
      .from(loyaltyTransactions)
      .where(
        and(
          eq(loyaltyTransactions.contactId, contactId),
          gt(loyaltyTransactions.remainingPoints, 0),
        ),
      )
      .orderBy(sql`${loyaltyTransactions.expiresAt} ASC NULLS LAST`, asc(loyaltyTransactions.createdAt))
      .for('update');

    let consumed = 0;
    for (const lot of lots) {
      if (remainingToDeduct <= 0) break;
      const take = Math.min(lot.remainingPoints, remainingToDeduct);
      if (take <= 0) continue;
      await tx
        .update(loyaltyTransactions)
        .set({ remainingPoints: lot.remainingPoints - take })
        .where(eq(loyaltyTransactions.id, lot.id));
      remainingToDeduct -= take;
      consumed += take;
    }

    return consumed;
  }

  async earnPointsInTx(
    tx: TenantTx,
    tenantId: string,
    params: EarnPointsParams,
  ): Promise<{
    duplicated: boolean;
    pointsDelta: number;
    balanceAfter: number;
    previousTier: string;
    tier: string;
    tierUpgraded: boolean;
    multiplier: number;
    expiresAt: Date | null;
    transactionId: string | null;
    events: PostCommitEvent[];
  }> {
    const cleanKey = params.idempotencyKey?.trim() || null;

    // 1. Lock contact first (consistent lock ordering to prevent deadlocks)
    const [contact] = await tx
      .select()
      .from(contacts)
      .where(and(eq(contacts.id, params.contactId), isNull(contacts.deletedAt)))
      .for('update')
      .limit(1);

    if (!contact) {
      throw new NotFoundException('Kontak tidak ditemukan.');
    }

    // 2. Idempotency check (after contact lock so concurrent retries serialize cleanly)
    if (cleanKey) {
      const [existingTx] = await tx
        .select()
        .from(loyaltyTransactions)
        .where(eq(loyaltyTransactions.idempotencyKey, cleanKey))
        .limit(1);
      if (existingTx) {
        return {
          duplicated: true,
          pointsDelta: existingTx.pointsDelta,
          balanceAfter: existingTx.balanceAfter ?? contact.loyaltyPoints,
          previousTier: contact.loyaltyTier,
          tier: contact.loyaltyTier,
          tierUpgraded: false,
          multiplier: 1,
          expiresAt: existingTx.expiresAt ?? null,
          transactionId: existingTx.id,
          events: [],
        };
      }
    }

    const cfg = await this.getOrInitConfigTx(tx, tenantId);
    if (!cfg.isEnabled) {
      return {
        duplicated: false,
        pointsDelta: 0,
        balanceAfter: contact.loyaltyPoints ?? 0,
        previousTier: contact.loyaltyTier,
        tier: contact.loyaltyTier,
        tierUpgraded: false,
        multiplier: 1,
        expiresAt: null,
        transactionId: null,
        events: [],
      };
    }

    const currentPoints = contact.loyaltyPoints ?? 0;
    const currentLifetime = Math.max(contact.loyaltyLifetimePoints ?? 0, Math.max(currentPoints, 0));
    const currentSpend = Number(contact.loyaltyTotalSpend ?? 0);
    const tierMetricNow = cfg.tierEvaluationMode === 'total_spend' ? currentSpend : currentLifetime;
    const currentTierEval = evaluateLoyaltyTier(tierMetricNow, cfg.tiers);
    const appliedMultiplier = params.skipMultiplier ? 1 : currentTierEval.multiplier;

    const orderAmount = Math.max(0, Math.round(Number(params.orderAmount) || 0));
    let pointsDelta = 0;
    if (typeof params.overridePoints === 'number') {
      pointsDelta = Math.max(0, Math.floor(params.overridePoints));
    } else if (orderAmount > 0) {
      pointsDelta = calculateEarnedPoints({
        orderAmount,
        currencyPerPoint: cfg.currencyPerPoint,
        pointsPerUnit: cfg.pointsPerUnit,
        minOrderAmount: cfg.minOrderAmountForPoints,
        multiplier: appliedMultiplier,
      });
    }

    const countTowardsTier = params.countTowardsTier !== false;
    const nextSpend = currentSpend + orderAmount;
    const nextPoints = currentPoints + pointsDelta;
    const nextLifetime = currentLifetime + (countTowardsTier ? pointsDelta : 0);

    // Even if pointsDelta is 0, record totalSpend increase if there was a paid order
    if (pointsDelta <= 0) {
      if (orderAmount > 0) {
        const nextMetricZero = cfg.tierEvaluationMode === 'total_spend' ? nextSpend : nextLifetime;
        const evalZero = evaluateLoyaltyTier(nextMetricZero, cfg.tiers);
        const upgradedZero =
          tierRank(evalZero.tier, cfg.tiers) > tierRank(contact.loyaltyTier, cfg.tiers);
        await tx
          .update(contacts)
          .set({
            loyaltyTotalSpend: nextSpend,
            loyaltyTier: upgradedZero ? evalZero.tier : contact.loyaltyTier,
            ...(upgradedZero ? { loyaltyTierUpdatedAt: new Date() } : {}),
            updatedAt: new Date(),
          })
          .where(eq(contacts.id, contact.id));
      }
      return {
        duplicated: false,
        pointsDelta: 0,
        balanceAfter: currentPoints,
        previousTier: contact.loyaltyTier,
        tier: contact.loyaltyTier,
        tierUpgraded: false,
        multiplier: appliedMultiplier,
        expiresAt: null,
        transactionId: null,
        events: [],
      };
    }

    const nextMetric = cfg.tierEvaluationMode === 'total_spend' ? nextSpend : nextLifetime;
    const nextTierEval = evaluateLoyaltyTier(nextMetric, cfg.tiers);
    const prevRank = tierRank(contact.loyaltyTier, cfg.tiers);
    const nextRank = tierRank(nextTierEval.tier, cfg.tiers);
    const tierUpgraded = nextRank > prevRank;
    const resolvedTier = tierUpgraded ? nextTierEval.tier : contact.loyaltyTier;

    const expiryDays = cfg.pointExpiryDays && cfg.pointExpiryDays > 0 ? cfg.pointExpiryDays : null;
    const expiresAt = expiryDays ? new Date(Date.now() + expiryDays * 86_400_000) : null;

    const [txRow] = await tx
      .insert(loyaltyTransactions)
      .values({
        tenantId,
        contactId: contact.id,
        pointsDelta,
        txType: params.txType,
        referenceId: params.referenceId ?? null,
        idempotencyKey: cleanKey,
        balanceAfter: nextPoints,
        remainingPoints: pointsDelta,
        expiresAt,
        source: params.source,
        externalReference: params.externalReference ?? null,
        actorUserId: params.actorUserId ?? null,
        metadata: {
          ...(params.metadata ?? {}),
          multiplier: appliedMultiplier,
          orderAmount,
          previousTier: contact.loyaltyTier,
          newTier: resolvedTier,
        },
        note: params.note?.trim() || `Perolehan poin (${this.sourceDisplayLabel(params.source)})`,
      })
      .returning();

    await tx
      .update(contacts)
      .set({
        loyaltyPoints: nextPoints,
        loyaltyLifetimePoints: nextLifetime,
        loyaltyTotalSpend: nextSpend,
        loyaltyTier: resolvedTier,
        ...(tierUpgraded ? { loyaltyTierUpdatedAt: new Date() } : {}),
        updatedAt: new Date(),
      })
      .where(eq(contacts.id, contact.id));

    const events: PostCommitEvent[] = [];

    if (!params.suppressNotify && contact.optInBroadcast && contact.isActive) {
      if (params.txType === 'bonus_birthday') {
        events.push({
          kind: 'notify-wa',
          job: {
            tenantId,
            jobType: 'notify-wa',
            contactId: contact.id,
            recipientPhone: contact.phone,
            eventType: 'birthday',
            text: formatLoyaltyBirthdayWhatsAppText({
              customerName: contact.name,
              bonusPoints: pointsDelta,
              balanceAfter: nextPoints,
              tier: resolvedTier,
            }),
            referenceCode: params.externalReference ?? undefined,
          },
        });
      } else if (cfg.notifyOnEarn) {
        events.push({
          kind: 'notify-wa',
          job: {
            tenantId,
            jobType: 'notify-wa',
            contactId: contact.id,
            recipientPhone: contact.phone,
            eventType: 'earn',
            text: formatLoyaltyEarnWhatsAppText({
              customerName: contact.name,
              pointsEarned: pointsDelta,
              balanceAfter: nextPoints,
              tier: resolvedTier,
              sourceLabel: this.sourceDisplayLabel(params.source),
              referenceCode: params.externalReference,
              expiresAt,
            }),
            referenceCode: params.externalReference ?? undefined,
          },
        });
      }

      if (tierUpgraded && cfg.notifyOnTierUp) {
        events.push({
          kind: 'notify-wa',
          job: {
            tenantId,
            jobType: 'notify-wa',
            contactId: contact.id,
            recipientPhone: contact.phone,
            eventType: 'tier_up',
            text: formatLoyaltyTierUpWhatsAppText({
              customerName: contact.name,
              previousTier: contact.loyaltyTier,
              newTier: resolvedTier,
              multiplier: nextTierEval.multiplier,
              balanceAfter: nextPoints,
            }),
          },
        });
      }
    }

    if (cfg.externalWebhookEnabled && cfg.externalWebhookUrl) {
      events.push({
        kind: 'push-webhook',
        job: {
          tenantId,
          jobType: 'push-webhook',
          eventType: tierUpgraded ? 'loyalty.tier_upgraded' : 'loyalty.points_earned',
          idempotencyKey: cleanKey ?? `evt:${txRow.id}`,
          contactId: contact.id,
          referenceCode: params.externalReference ?? txRow.id,
          payload: {
            event: tierUpgraded ? 'loyalty.tier_upgraded' : 'loyalty.points_earned',
            transactionId: txRow.id,
            contactId: contact.id,
            phone: contact.phone,
            erpPartnerCode: contact.erpPartnerCode,
            externalMemberId: contact.externalMemberId,
            txType: params.txType,
            source: params.source,
            pointsDelta,
            balanceAfter: nextPoints,
            lifetimePoints: nextLifetime,
            totalSpend: nextSpend,
            previousTier: contact.loyaltyTier,
            tier: resolvedTier,
            expiresAt: expiresAt ? expiresAt.toISOString() : null,
            reference: params.externalReference ?? null,
            timestamp: new Date().toISOString(),
          },
        },
      });
    }

    return {
      duplicated: false,
      pointsDelta,
      balanceAfter: nextPoints,
      previousTier: contact.loyaltyTier,
      tier: resolvedTier,
      tierUpgraded,
      multiplier: appliedMultiplier,
      expiresAt,
      transactionId: txRow.id,
      events,
    };
  }

  async earnPoints(tenantId: string, params: EarnPointsParams) {
    const result = await this.databaseService.runInTenantTransaction(tenantId, async (tx) =>
      this.earnPointsInTx(tx, tenantId, params),
    );
    await this.dispatchPostCommitEvents(tenantId, result.events);
    if (result.tierUpgraded && this.workflowEngine) {
      void this.workflowEngine.emitEvent({
        tenantId,
        triggerType: 'loyalty_tier_upgraded',
        contactId: params.contactId,
        newTier: result.tier,
        triggerPayload: {
          previousTier: result.previousTier,
          newTier: result.tier,
          balanceAfter: result.balanceAfter,
        },
      });
    }
    return result;
  }

  async awardSignupBonusIfEnabled(tenantId: string, contactId: string): Promise<void> {
    try {
      const cfg = await this.getProgramConfig(tenantId);
      if (!cfg.isEnabled || cfg.signupBonusPoints <= 0) return;
      await this.earnPoints(tenantId, {
        contactId,
        overridePoints: cfg.signupBonusPoints,
        skipMultiplier: true,
        txType: 'bonus_signup',
        source: 'worker',
        idempotencyKey: `signup:${contactId}`,
        note: 'Bonus poin pendaftaran member baru',
      });
    } catch (err) {
      if (!isLoyaltyMissingSchemaError(err)) {
        this.logger.warn(
          { tenantId, contactId, err: err instanceof Error ? err.message : 'signup_bonus_err' },
          'Signup bonus award skipped',
        );
      }
    }
  }

  async redeemReward(tenantId: string, params: RedeemRewardParams) {
    const cleanKey = params.idempotencyKey?.trim() || null;

    const outcome = await this.databaseService.runInTenantTransaction(tenantId, async (tx) => {
      // Lock contact first (consistent lock ordering)
      const [contact] = await tx
        .select()
        .from(contacts)
        .where(and(eq(contacts.id, params.contactId), isNull(contacts.deletedAt)))
        .for('update')
        .limit(1);
      if (!contact) throw new NotFoundException('Kontak tidak ditemukan.');

      // Idempotency check
      if (cleanKey) {
        const [existingRedemption] = await tx
          .select()
          .from(loyaltyRedemptions)
          .where(eq(loyaltyRedemptions.idempotencyKey, cleanKey))
          .limit(1);
        if (existingRedemption) {
          return {
            duplicated: true,
            response: {
              ok: true,
              duplicated: true,
              redemptionId: existingRedemption.id,
              remainingPoints: contact.loyaltyPoints,
              tier: contact.loyaltyTier,
              voucherCode: existingRedemption.voucherCode,
              expiresAt: existingRedemption.expiresAt,
              rewardTitle: existingRedemption.rewardTitle,
              pointsSpent: existingRedemption.pointsSpent,
            },
            events: [] as PostCommitEvent[],
          };
        }
      }

      // Lock reward row second
      const [reward] = await tx
        .select()
        .from(loyaltyRewards)
        .where(and(eq(loyaltyRewards.id, params.rewardId), isNull(loyaltyRewards.deletedAt)))
        .for('update')
        .limit(1);

      if (!reward || !reward.isActive) {
        throw new NotFoundException('Hadiah tidak ditemukan atau sedang nonaktif.');
      }

      const cfg = await this.getOrInitConfigTx(tx, tenantId);
      const userTierRank = tierRank(contact.loyaltyTier, cfg.tiers);
      const requiredTierRank = tierRank(reward.minTier || 'Silver', cfg.tiers);
      if (userTierRank < requiredTierRank) {
        throw new BadRequestException(
          `Hadiah ini khusus member minimal tier ${reward.minTier}. Tier pelanggan saat ini: ${contact.loyaltyTier}.`,
        );
      }

      if (reward.stockQty <= 0) {
        throw new BadRequestException('Stok hadiah sudah habis.');
      }

      if (reward.maxPerContact && reward.maxPerContact > 0) {
        const [countRow] = await tx
          .select({ cnt: sql<number>`count(*)::int` })
          .from(loyaltyRedemptions)
          .where(
            and(
              eq(loyaltyRedemptions.contactId, contact.id),
              eq(loyaltyRedemptions.rewardId, reward.id),
              sql`${loyaltyRedemptions.status} <> 'cancelled'`,
            ),
          );
        if ((countRow?.cnt ?? 0) >= reward.maxPerContact) {
          throw new BadRequestException(
            `Pelanggan sudah mencapai batas maksimal penukaran (${reward.maxPerContact}x) untuk hadiah ini.`,
          );
        }
      }

      const currentPoints = contact.loyaltyPoints ?? 0;
      if (currentPoints < reward.pointsRequired) {
        throw new BadRequestException(
          `Poin pelanggan (${currentPoints}) belum mencukupi untuk menukar hadiah ini (${reward.pointsRequired} poin).`,
        );
      }

      // FIFO deduction of earn lots
      await this.deductPointsFifoInTx(tx, contact.id, reward.pointsRequired);

      // Atomic stock decrement with guard
      const [stockUpdated] = await tx
        .update(loyaltyRewards)
        .set({
          stockQty: sql`${loyaltyRewards.stockQty} - 1`,
          updatedAt: new Date(),
        })
        .where(and(eq(loyaltyRewards.id, reward.id), gt(loyaltyRewards.stockQty, 0)))
        .returning({ id: loyaltyRewards.id, stockQty: loyaltyRewards.stockQty });

      if (!stockUpdated) {
        throw new ConflictException('Stok hadiah baru saja habis. Silakan coba hadiah lain.');
      }

      const nextPoints = currentPoints - reward.pointsRequired;
      const validDays = Math.max(1, reward.validDays || 30);
      const rewardExpiresAt = new Date(Date.now() + validDays * 86_400_000);

      // Auto-generate unique voucher in commerce_vouchers when applicable
      let finalVoucherCode = reward.voucherCode?.trim() || null;
      let commerceVoucherId: string | null = null;
      const isVoucherType =
        reward.rewardType === 'voucher_discount' || reward.rewardType === 'free_shipping';

      if (reward.autoGenerateVoucher && isVoucherType) {
        const prefix = reward.voucherCode
          ? reward.voucherCode.trim().toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8)
          : 'LYL';
        const suffix = randomBytes(3).toString('hex').toUpperCase();
        finalVoucherCode = `${prefix}-${suffix}`;
        const [v] = await tx
          .insert(commerceVouchers)
          .values({
            tenantId,
            code: finalVoucherCode,
            name: `[Loyalty] ${reward.title}`,
            discountType: reward.discountType === 'percent' ? 'percent' : 'fixed',
            discountValue: Math.max(0, Number(reward.discountValue ?? 0)),
            minOrderAmount: Math.max(0, Number(reward.minOrderAmount ?? 0)),
            usageLimit: 1,
            usedCount: 0,
            startsAt: new Date(),
            endsAt: rewardExpiresAt,
            isActive: true,
          })
          .returning({ id: commerceVouchers.id });
        commerceVoucherId = v?.id ?? null;
      }

      // IMPORTANT: Never downgrade loyaltyTier on redeem (tier is evaluated from lifetime points / total spend)
      await tx
        .update(contacts)
        .set({
          loyaltyPoints: nextPoints,
          updatedAt: new Date(),
        })
        .where(eq(contacts.id, contact.id));

      const source: LoyaltySource = params.source ?? 'crm';

      const [ledgerTx] = await tx
        .insert(loyaltyTransactions)
        .values({
          tenantId,
          contactId: contact.id,
          pointsDelta: -reward.pointsRequired,
          txType: 'redeem_reward',
          referenceId: reward.id,
          idempotencyKey: cleanKey,
          balanceAfter: nextPoints,
          remainingPoints: 0,
          source,
          externalReference: params.externalReference ?? finalVoucherCode,
          actorUserId: params.actorUserId ?? null,
          metadata: {
            rewardTitle: reward.title,
            rewardType: reward.rewardType,
            voucherCode: finalVoucherCode,
            commerceVoucherId,
          },
          note: params.note?.trim() || `Tukar hadiah: ${reward.title}`,
        })
        .returning();

      const [redemption] = await tx
        .insert(loyaltyRedemptions)
        .values({
          tenantId,
          contactId: contact.id,
          rewardId: reward.id,
          transactionId: ledgerTx.id,
          idempotencyKey: cleanKey,
          pointsSpent: reward.pointsRequired,
          rewardTitle: reward.title,
          rewardType: reward.rewardType,
          voucherCode: finalVoucherCode,
          commerceVoucherId,
          status: 'issued',
          source,
          expiresAt: rewardExpiresAt,
          metadata: {
            externalReference: params.externalReference ?? null,
          },
        })
        .returning();

      const events: PostCommitEvent[] = [];

      if (!params.suppressNotify && cfg.notifyOnRedeem && contact.optInBroadcast && contact.isActive) {
        events.push({
          kind: 'notify-wa',
          job: {
            tenantId,
            jobType: 'notify-wa',
            contactId: contact.id,
            recipientPhone: contact.phone,
            eventType: 'redeem',
            text: formatLoyaltyRedeemWhatsAppText({
              customerName: contact.name,
              rewardTitle: reward.title,
              pointsSpent: reward.pointsRequired,
              balanceAfter: nextPoints,
              voucherCode: finalVoucherCode,
              expiresAt: rewardExpiresAt,
            }),
            referenceCode: finalVoucherCode ?? redemption.id,
          },
        });
      }

      if (cfg.externalWebhookEnabled && cfg.externalWebhookUrl) {
        events.push({
          kind: 'push-webhook',
          job: {
            tenantId,
            jobType: 'push-webhook',
            eventType: 'loyalty.reward_redeemed',
            idempotencyKey: cleanKey ?? `redeem:${redemption.id}`,
            contactId: contact.id,
            referenceCode: finalVoucherCode ?? redemption.id,
            payload: {
              event: 'loyalty.reward_redeemed',
              redemptionId: redemption.id,
              transactionId: ledgerTx.id,
              contactId: contact.id,
              phone: contact.phone,
              erpPartnerCode: contact.erpPartnerCode,
              externalMemberId: contact.externalMemberId,
              rewardId: reward.id,
              rewardTitle: reward.title,
              rewardType: reward.rewardType,
              pointsSpent: reward.pointsRequired,
              balanceAfter: nextPoints,
              tier: contact.loyaltyTier,
              voucherCode: finalVoucherCode,
              expiresAt: rewardExpiresAt.toISOString(),
              source,
              timestamp: new Date().toISOString(),
            },
          },
        });
      }

      return {
        duplicated: false,
        response: {
          ok: true,
          duplicated: false,
          redemptionId: redemption.id,
          remainingPoints: nextPoints,
          tier: contact.loyaltyTier,
          voucherCode: finalVoucherCode,
          expiresAt: rewardExpiresAt,
          rewardTitle: reward.title,
          pointsSpent: reward.pointsRequired,
        },
        events,
      };
    });

    await this.dispatchPostCommitEvents(tenantId, outcome.events);
    return outcome.response;
  }

  async adjustPoints(tenantId: string, actor: LoyaltyActor, params: AdjustPointsParams) {
    if (!Number.isInteger(params.pointsDelta) || params.pointsDelta === 0) {
      throw new BadRequestException('Perubahan poin harus berupa bilangan bulat selain 0.');
    }
    const cleanKey = params.idempotencyKey?.trim() || null;

    const outcome = await this.databaseService.runInTenantTransaction(tenantId, async (tx) => {
      const [contact] = await tx
        .select()
        .from(contacts)
        .where(and(eq(contacts.id, params.contactId), isNull(contacts.deletedAt)))
        .for('update')
        .limit(1);
      if (!contact) throw new NotFoundException('Kontak tidak ditemukan.');

      if (cleanKey) {
        const [existingTx] = await tx
          .select()
          .from(loyaltyTransactions)
          .where(eq(loyaltyTransactions.idempotencyKey, cleanKey))
          .limit(1);
        if (existingTx) {
          return { updated: contact, duplicated: true, events: [] as PostCommitEvent[] };
        }
      }

      const cfg = await this.getOrInitConfigTx(tx, tenantId);
      const currentPoints = contact.loyaltyPoints ?? 0;
      const nextPoints = currentPoints + params.pointsDelta;
      if (nextPoints < 0) {
        throw new BadRequestException(
          `Saldo poin tidak mencukupi. Saldo saat ini ${currentPoints} poin, tidak bisa dikurangi ${Math.abs(params.pointsDelta)} poin.`,
        );
      }

      const currentLifetime = Math.max(contact.loyaltyLifetimePoints ?? 0, Math.max(currentPoints, 0));
      const countTowardsTier = params.countTowardsTier !== false;
      let nextLifetime = currentLifetime;
      let expiresAt: Date | null = null;
      let remainingPoints = 0;

      if (params.pointsDelta > 0) {
        remainingPoints = params.pointsDelta;
        const expiryDays = cfg.pointExpiryDays && cfg.pointExpiryDays > 0 ? cfg.pointExpiryDays : null;
        expiresAt = expiryDays ? new Date(Date.now() + expiryDays * 86_400_000) : null;
        if (countTowardsTier) {
          nextLifetime = currentLifetime + params.pointsDelta;
        }
      } else {
        await this.deductPointsFifoInTx(tx, contact.id, Math.abs(params.pointsDelta));
      }

      const metricVal =
        cfg.tierEvaluationMode === 'total_spend' ? Number(contact.loyaltyTotalSpend ?? 0) : nextLifetime;
      const nextTierEval = evaluateLoyaltyTier(metricVal, cfg.tiers);
      const prevRank = tierRank(contact.loyaltyTier, cfg.tiers);
      const nextRank = tierRank(nextTierEval.tier, cfg.tiers);
      const tierUpgraded = nextRank > prevRank;
      const resolvedTier = tierUpgraded ? nextTierEval.tier : contact.loyaltyTier;

      const [updated] = await tx
        .update(contacts)
        .set({
          loyaltyPoints: nextPoints,
          loyaltyLifetimePoints: nextLifetime,
          loyaltyTier: resolvedTier,
          ...(tierUpgraded ? { loyaltyTierUpdatedAt: new Date() } : {}),
          updatedAt: new Date(),
        })
        .where(eq(contacts.id, contact.id))
        .returning();

      const source: LoyaltySource = params.source ?? 'crm';
      const txType: LoyaltyTxType = params.txType ?? 'manual_adjust';

      const [ledgerTx] = await tx
        .insert(loyaltyTransactions)
        .values({
          tenantId,
          contactId: contact.id,
          pointsDelta: params.pointsDelta,
          txType,
          idempotencyKey: cleanKey,
          balanceAfter: nextPoints,
          remainingPoints,
          expiresAt,
          source,
          externalReference: params.externalReference ?? null,
          actorUserId: actor.userId ?? null,
          note: params.note?.trim() || 'Penyesuaian poin manual oleh Admin',
          metadata: {
            previousBalance: currentPoints,
            newBalance: nextPoints,
            previousTier: contact.loyaltyTier,
            newTier: resolvedTier,
          },
        })
        .returning();

      await this.auditLogService.log(tx, {
        tenantId,
        actorUserId: actor.userId ?? undefined,
        actorEmail: actor.email ?? undefined,
        action: 'loyalty.points_adjusted',
        targetType: 'contact',
        targetId: contact.id,
        metadata: {
          pointsDelta: params.pointsDelta,
          balanceAfter: nextPoints,
          note: params.note ?? null,
          source,
        },
      });

      const events: PostCommitEvent[] = [];
      if (params.pointsDelta > 0 && cfg.notifyOnEarn && contact.optInBroadcast && contact.isActive) {
        events.push({
          kind: 'notify-wa',
          job: {
            tenantId,
            jobType: 'notify-wa',
            contactId: contact.id,
            recipientPhone: contact.phone,
            eventType: 'earn',
            text: formatLoyaltyEarnWhatsAppText({
              customerName: contact.name,
              pointsEarned: params.pointsDelta,
              balanceAfter: nextPoints,
              tier: resolvedTier,
              sourceLabel: this.sourceDisplayLabel(source),
              expiresAt,
            }),
          },
        });
      }
      if (tierUpgraded && cfg.notifyOnTierUp && contact.optInBroadcast && contact.isActive) {
        events.push({
          kind: 'notify-wa',
          job: {
            tenantId,
            jobType: 'notify-wa',
            contactId: contact.id,
            recipientPhone: contact.phone,
            eventType: 'tier_up',
            text: formatLoyaltyTierUpWhatsAppText({
              customerName: contact.name,
              previousTier: contact.loyaltyTier,
              newTier: resolvedTier,
              multiplier: nextTierEval.multiplier,
              balanceAfter: nextPoints,
            }),
          },
        });
      }
      if (cfg.externalWebhookEnabled && cfg.externalWebhookUrl) {
        events.push({
          kind: 'push-webhook',
          job: {
            tenantId,
            jobType: 'push-webhook',
            eventType: 'loyalty.points_adjusted',
            idempotencyKey: cleanKey ?? `adj:${ledgerTx.id}`,
            contactId: contact.id,
            referenceCode: params.externalReference ?? ledgerTx.id,
            payload: {
              event: 'loyalty.points_adjusted',
              transactionId: ledgerTx.id,
              contactId: contact.id,
              phone: contact.phone,
              erpPartnerCode: contact.erpPartnerCode,
              externalMemberId: contact.externalMemberId,
              pointsDelta: params.pointsDelta,
              balanceAfter: nextPoints,
              tier: resolvedTier,
              source,
              timestamp: new Date().toISOString(),
            },
          },
        });
      }

      return {
        updated,
        duplicated: false,
        events,
        tierUpgraded,
        previousTier: contact.loyaltyTier,
        newTier: resolvedTier,
        balanceAfter: nextPoints,
      };
    });

    await this.dispatchPostCommitEvents(tenantId, outcome.events);
    if (
      'tierUpgraded' in outcome &&
      outcome.tierUpgraded &&
      this.workflowEngine
    ) {
      void this.workflowEngine.emitEvent({
        tenantId,
        triggerType: 'loyalty_tier_upgraded',
        contactId: params.contactId,
        phone: outcome.updated.phone,
        contactName: outcome.updated.name,
        newTier: outcome.newTier,
        triggerPayload: {
          previousTier: outcome.previousTier,
          newTier: outcome.newTier,
          balanceAfter: outcome.balanceAfter,
        },
      });
    }
    return outcome.updated;
  }

  async reversePoints(tenantId: string, params: ReversePointsParams) {
    const cleanKey = params.idempotencyKey?.trim() || null;
    const outcome = await this.databaseService.runInTenantTransaction(tenantId, async (tx) => {
      const [contact] = await tx
        .select()
        .from(contacts)
        .where(and(eq(contacts.id, params.contactId), isNull(contacts.deletedAt)))
        .for('update')
        .limit(1);
      if (!contact) throw new NotFoundException('Kontak tidak ditemukan.');

      if (cleanKey) {
        const [existingTx] = await tx
          .select()
          .from(loyaltyTransactions)
          .where(eq(loyaltyTransactions.idempotencyKey, cleanKey))
          .limit(1);
        if (existingTx) {
          return {
            duplicated: true,
            pointsReversed: Math.abs(existingTx.pointsDelta),
            balanceAfter: existingTx.balanceAfter ?? contact.loyaltyPoints,
            tier: contact.loyaltyTier,
            events: [] as PostCommitEvent[],
          };
        }
      }

      const currentPoints = contact.loyaltyPoints ?? 0;
      const requested = Math.max(0, Math.floor(params.pointsToReverse));
      const actualReverse = Math.min(currentPoints, requested);
      const nextPoints = currentPoints - actualReverse;
      const nextLifetime = Math.max(0, (contact.loyaltyLifetimePoints ?? 0) - requested);
      const nextSpend = Math.max(0, Number(contact.loyaltyTotalSpend ?? 0) - Math.max(0, Math.round(params.orderAmount ?? 0)));

      if (actualReverse > 0) {
        await this.deductPointsFifoInTx(tx, contact.id, actualReverse);
      }

      const cfg = await this.getOrInitConfigTx(tx, tenantId);
      const metric = cfg.tierEvaluationMode === 'total_spend' ? nextSpend : nextLifetime;
      const nextTierEval = evaluateLoyaltyTier(metric, cfg.tiers);

      const [ledgerTx] = await tx
        .insert(loyaltyTransactions)
        .values({
          tenantId,
          contactId: contact.id,
          pointsDelta: -actualReverse,
          txType: 'reversal',
          referenceId: params.referenceId ?? null,
          idempotencyKey: cleanKey,
          balanceAfter: nextPoints,
          remainingPoints: 0,
          source: params.source ?? 'crm',
          externalReference: params.externalReference ?? null,
          actorUserId: params.actorUserId ?? null,
          metadata: {
            ...(params.metadata ?? {}),
            requestedReverse: requested,
            actualReverse,
          },
          note: params.note?.trim() || 'Pembatalan / refund transaksi',
        })
        .returning();

      await tx
        .update(contacts)
        .set({
          loyaltyPoints: nextPoints,
          loyaltyLifetimePoints: nextLifetime,
          loyaltyTotalSpend: nextSpend,
          loyaltyTier: nextTierEval.tier,
          updatedAt: new Date(),
        })
        .where(eq(contacts.id, contact.id));

      const events: PostCommitEvent[] = [];
      if (cfg.externalWebhookEnabled && cfg.externalWebhookUrl) {
        events.push({
          kind: 'push-webhook',
          job: {
            tenantId,
            jobType: 'push-webhook',
            eventType: 'loyalty.points_reversed',
            idempotencyKey: cleanKey ?? `rev:${ledgerTx.id}`,
            contactId: contact.id,
            referenceCode: params.externalReference ?? ledgerTx.id,
            payload: {
              event: 'loyalty.points_reversed',
              transactionId: ledgerTx.id,
              contactId: contact.id,
              phone: contact.phone,
              erpPartnerCode: contact.erpPartnerCode,
              externalMemberId: contact.externalMemberId,
              pointsDelta: -actualReverse,
              balanceAfter: nextPoints,
              tier: nextTierEval.tier,
              source: params.source ?? 'crm',
              timestamp: new Date().toISOString(),
            },
          },
        });
      }

      return {
        duplicated: false,
        pointsReversed: actualReverse,
        balanceAfter: nextPoints,
        tier: nextTierEval.tier,
        events,
      };
    });

    await this.dispatchPostCommitEvents(tenantId, outcome.events);
    return {
      ok: true,
      duplicated: outcome.duplicated,
      pointsReversed: outcome.pointsReversed,
      balanceAfter: outcome.balanceAfter,
      tier: outcome.tier,
    };
  }

  async reconcileContactBalance(tenantId: string, contactId: string) {
    return this.databaseService.runInTenantTransaction(tenantId, async (tx) => {
      const [contact] = await tx
        .select()
        .from(contacts)
        .where(and(eq(contacts.id, contactId), isNull(contacts.deletedAt)))
        .limit(1);
      if (!contact) throw new NotFoundException('Kontak tidak ditemukan.');

      const in7Days = new Date(Date.now() + 7 * 86_400_000);
      const [stats] = await tx
        .select({
          ledgerSum: sql<number>`COALESCE(SUM(${loyaltyTransactions.pointsDelta}), 0)::int`,
          txCount: sql<number>`COUNT(*)::int`,
          activeLotSum: sql<number>`COALESCE(SUM(${loyaltyTransactions.remainingPoints}) FILTER (WHERE ${loyaltyTransactions.remainingPoints} > 0), 0)::int`,
          expiringIn7Days: sql<number>`COALESCE(SUM(${loyaltyTransactions.remainingPoints}) FILTER (WHERE ${loyaltyTransactions.remainingPoints} > 0 AND ${loyaltyTransactions.expiresAt} IS NOT NULL AND ${loyaltyTransactions.expiresAt} <= ${in7Days}), 0)::int`,
        })
        .from(loyaltyTransactions)
        .where(eq(loyaltyTransactions.contactId, contact.id));

      const cachedBalance = contact.loyaltyPoints ?? 0;
      const ledgerSum = stats?.ledgerSum ?? 0;
      const difference = cachedBalance - ledgerSum;

      return {
        contactId: contact.id,
        name: contact.name,
        phone: contact.phone,
        cachedBalance,
        ledgerSum,
        difference,
        isConsistent: difference === 0,
        transactionCount: stats?.txCount ?? 0,
        activeLotSum: stats?.activeLotSum ?? 0,
        expiringIn7Days: stats?.expiringIn7Days ?? 0,
        checkedAt: new Date().toISOString(),
      };
    });
  }

  // =========================================================================
  // QUERIES (SUMMARY, LEADERBOARD, LEDGER, REDEMPTIONS, CONTACT DETAIL)
  // =========================================================================

  async getSummary(tenantId: string) {
    return this.databaseService.runInTenantTransaction(tenantId, async (tx) => {
      const cfg = await this.getOrInitConfigTx(tx, tenantId);
      const in7Days = new Date(Date.now() + 7 * 86_400_000);
      const monthStart = new Date();
      monthStart.setDate(1);
      monthStart.setHours(0, 0, 0, 0);

      const [members, rewards, transactions, tierCountsRows, metricRows, expiringRows, redeemRows] =
        await Promise.all([
          tx
            .select({
              id: contacts.id,
              name: contacts.name,
              phone: contacts.phone,
              loyaltyPoints: contacts.loyaltyPoints,
              loyaltyLifetimePoints: contacts.loyaltyLifetimePoints,
              loyaltyTotalSpend: contacts.loyaltyTotalSpend,
              loyaltyTier: contacts.loyaltyTier,
              erpPartnerCode: contacts.erpPartnerCode,
              externalMemberId: contacts.externalMemberId,
            })
            .from(contacts)
            .where(isNull(contacts.deletedAt))
            .orderBy(desc(contacts.loyaltyPoints), desc(contacts.id))
            .limit(25),
          tx
            .select()
            .from(loyaltyRewards)
            .where(isNull(loyaltyRewards.deletedAt))
            .orderBy(asc(loyaltyRewards.pointsRequired), desc(loyaltyRewards.createdAt)),
          tx
            .select({
              id: loyaltyTransactions.id,
              contactId: loyaltyTransactions.contactId,
              pointsDelta: loyaltyTransactions.pointsDelta,
              balanceAfter: loyaltyTransactions.balanceAfter,
              txType: loyaltyTransactions.txType,
              source: loyaltyTransactions.source,
              externalReference: loyaltyTransactions.externalReference,
              expiresAt: loyaltyTransactions.expiresAt,
              note: loyaltyTransactions.note,
              createdAt: loyaltyTransactions.createdAt,
              contactName: contacts.name,
              contactPhone: contacts.phone,
            })
            .from(loyaltyTransactions)
            .leftJoin(contacts, eq(loyaltyTransactions.contactId, contacts.id))
            .orderBy(desc(loyaltyTransactions.createdAt), desc(loyaltyTransactions.id))
            .limit(25),
          tx
            .select({
              silver: sql<number>`count(*) filter (where loyalty_tier = 'Silver')::int`,
              gold: sql<number>`count(*) filter (where loyalty_tier = 'Gold')::int`,
              platinum: sql<number>`count(*) filter (where loyalty_tier = 'Platinum')::int`,
            })
            .from(contacts)
            .where(isNull(contacts.deletedAt)),
          tx
            .select({
              totalMembers: sql<number>`count(*)::int`,
              totalPointsCirculating: sql<number>`COALESCE(SUM(GREATEST(${contacts.loyaltyPoints}, 0)), 0)::bigint`,
            })
            .from(contacts)
            .where(isNull(contacts.deletedAt)),
          tx
            .select({
              expiringPoints7d: sql<number>`COALESCE(SUM(${loyaltyTransactions.remainingPoints}), 0)::bigint`,
            })
            .from(loyaltyTransactions)
            .where(
              and(
                gt(loyaltyTransactions.remainingPoints, 0),
                sql`${loyaltyTransactions.expiresAt} IS NOT NULL`,
                lte(loyaltyTransactions.expiresAt, in7Days),
              ),
            ),
          tx
            .select({
              monthlyRedemptions: sql<number>`count(*)::int`,
            })
            .from(loyaltyRedemptions)
            .where(gte(loyaltyRedemptions.createdAt, monthStart)),
        ]);

      return {
        tierCounts: tierCountsRows[0] ?? { silver: 0, gold: 0, platinum: 0 },
        members: members.map((m) => ({
          ...m,
          loyaltyTotalSpend: Number(m.loyaltyTotalSpend ?? 0),
        })),
        rewards: rewards.map((r) => ({
          ...r,
          discountValue: r.discountValue !== null ? Number(r.discountValue) : null,
          minOrderAmount: Number(r.minOrderAmount ?? 0),
        })),
        transactions,
        metrics: {
          totalMembers: Number(metricRows[0]?.totalMembers ?? 0),
          totalPointsCirculating: Number(metricRows[0]?.totalPointsCirculating ?? 0),
          expiringPoints7d: Number(expiringRows[0]?.expiringPoints7d ?? 0),
          monthlyRedemptions: Number(redeemRows[0]?.monthlyRedemptions ?? 0),
        },
        config: this.sanitizeConfigForClient(cfg),
      };
    });
  }

  async listMembers(
    tenantId: string,
    opts: { search?: string; tier?: string; cursor?: string; limit?: number },
  ) {
    const limit = Math.min(Math.max(Number(opts.limit) || 25, 1), 100);
    const decoded = decodeScoreCursor(opts.cursor);

    return this.databaseService.runInTenantTransaction(tenantId, async (tx) => {
      const conditions: SQL[] = [isNull(contacts.deletedAt)];
      if (opts.tier && opts.tier !== 'all') {
        conditions.push(eq(contacts.loyaltyTier, opts.tier));
      }
      if (opts.search?.trim()) {
        const q = `%${opts.search.trim().toLowerCase()}%`;
        conditions.push(
          or(
            sql`lower(COALESCE(${contacts.name}, '')) LIKE ${q}`,
            sql`lower(${contacts.phone}) LIKE ${q}`,
            sql`lower(COALESCE(${contacts.erpPartnerCode}, '')) LIKE ${q}`,
            sql`lower(COALESCE(${contacts.externalMemberId}, '')) LIKE ${q}`,
          )!,
        );
      }
      if (decoded) {
        conditions.push(
          sql`(${contacts.loyaltyPoints}, ${contacts.id}) < (${decoded.score}, ${decoded.id}::uuid)`,
        );
      }

      const rows = await tx
        .select({
          id: contacts.id,
          name: contacts.name,
          phone: contacts.phone,
          loyaltyPoints: contacts.loyaltyPoints,
          loyaltyLifetimePoints: contacts.loyaltyLifetimePoints,
          loyaltyTotalSpend: contacts.loyaltyTotalSpend,
          loyaltyTier: contacts.loyaltyTier,
          birthDate: contacts.birthDate,
          erpPartnerCode: contacts.erpPartnerCode,
          externalMemberId: contacts.externalMemberId,
          optInBroadcast: contacts.optInBroadcast,
        })
        .from(contacts)
        .where(and(...conditions))
        .orderBy(desc(contacts.loyaltyPoints), desc(contacts.id))
        .limit(limit + 1);

      const hasMore = rows.length > limit;
      const items = (hasMore ? rows.slice(0, limit) : rows).map((m) => ({
        ...m,
        loyaltyTotalSpend: Number(m.loyaltyTotalSpend ?? 0),
      }));
      const tail = items[items.length - 1];
      const nextCursor = hasMore && tail ? encodeScoreCursor(tail.loyaltyPoints, tail.id) : null;

      return { items, nextCursor, hasMore };
    });
  }

  async listTransactions(
    tenantId: string,
    opts: { contactId?: string; txType?: string; source?: string; cursor?: string; limit?: number },
  ) {
    const limit = Math.min(Math.max(Number(opts.limit) || 30, 1), 100);
    const decoded = decodeTimeCursor(opts.cursor);

    return this.databaseService.runInTenantTransaction(tenantId, async (tx) => {
      const conditions: SQL[] = [];
      if (opts.contactId && UUID_RE.test(opts.contactId)) {
        conditions.push(eq(loyaltyTransactions.contactId, opts.contactId));
      }
      if (opts.txType && opts.txType !== 'all') {
        conditions.push(eq(loyaltyTransactions.txType, opts.txType));
      }
      if (opts.source && opts.source !== 'all') {
        conditions.push(eq(loyaltyTransactions.source, opts.source));
      }
      if (decoded) {
        conditions.push(
          sql`(${loyaltyTransactions.createdAt}, ${loyaltyTransactions.id}) < (${decoded.ts}::timestamptz, ${decoded.id}::uuid)`,
        );
      }

      const rows = await tx
        .select({
          id: loyaltyTransactions.id,
          contactId: loyaltyTransactions.contactId,
          pointsDelta: loyaltyTransactions.pointsDelta,
          balanceAfter: loyaltyTransactions.balanceAfter,
          remainingPoints: loyaltyTransactions.remainingPoints,
          txType: loyaltyTransactions.txType,
          source: loyaltyTransactions.source,
          externalReference: loyaltyTransactions.externalReference,
          expiresAt: loyaltyTransactions.expiresAt,
          expiredAt: loyaltyTransactions.expiredAt,
          note: loyaltyTransactions.note,
          createdAt: loyaltyTransactions.createdAt,
          contactName: contacts.name,
          contactPhone: contacts.phone,
        })
        .from(loyaltyTransactions)
        .leftJoin(contacts, eq(loyaltyTransactions.contactId, contacts.id))
        .where(conditions.length > 0 ? and(...conditions) : undefined)
        .orderBy(desc(loyaltyTransactions.createdAt), desc(loyaltyTransactions.id))
        .limit(limit + 1);

      const hasMore = rows.length > limit;
      const items = hasMore ? rows.slice(0, limit) : rows;
      const tail = items[items.length - 1];
      const nextCursor = hasMore && tail ? encodeTimeCursor(tail.createdAt, tail.id) : null;

      return { items, nextCursor, hasMore };
    });
  }

  async listRedemptions(
    tenantId: string,
    opts: { contactId?: string; status?: string; cursor?: string; limit?: number },
  ) {
    const limit = Math.min(Math.max(Number(opts.limit) || 25, 1), 100);
    const decoded = decodeTimeCursor(opts.cursor);

    return this.databaseService.runInTenantTransaction(tenantId, async (tx) => {
      const conditions: SQL[] = [];
      if (opts.contactId && UUID_RE.test(opts.contactId)) {
        conditions.push(eq(loyaltyRedemptions.contactId, opts.contactId));
      }
      if (opts.status && opts.status !== 'all') {
        conditions.push(eq(loyaltyRedemptions.status, opts.status));
      }
      if (decoded) {
        conditions.push(
          sql`(${loyaltyRedemptions.createdAt}, ${loyaltyRedemptions.id}) < (${decoded.ts}::timestamptz, ${decoded.id}::uuid)`,
        );
      }

      const rows = await tx
        .select({
          id: loyaltyRedemptions.id,
          contactId: loyaltyRedemptions.contactId,
          rewardId: loyaltyRedemptions.rewardId,
          pointsSpent: loyaltyRedemptions.pointsSpent,
          rewardTitle: loyaltyRedemptions.rewardTitle,
          rewardType: loyaltyRedemptions.rewardType,
          voucherCode: loyaltyRedemptions.voucherCode,
          status: loyaltyRedemptions.status,
          source: loyaltyRedemptions.source,
          expiresAt: loyaltyRedemptions.expiresAt,
          fulfilledAt: loyaltyRedemptions.fulfilledAt,
          createdAt: loyaltyRedemptions.createdAt,
          contactName: contacts.name,
          contactPhone: contacts.phone,
        })
        .from(loyaltyRedemptions)
        .leftJoin(contacts, eq(loyaltyRedemptions.contactId, contacts.id))
        .where(conditions.length > 0 ? and(...conditions) : undefined)
        .orderBy(desc(loyaltyRedemptions.createdAt), desc(loyaltyRedemptions.id))
        .limit(limit + 1);

      const hasMore = rows.length > limit;
      const items = hasMore ? rows.slice(0, limit) : rows;
      const tail = items[items.length - 1];
      const nextCursor = hasMore && tail ? encodeTimeCursor(tail.createdAt, tail.id) : null;

      return { items, nextCursor, hasMore };
    });
  }

  async updateRedemptionStatus(
    tenantId: string,
    redemptionId: string,
    status: 'issued' | 'used' | 'fulfilled' | 'cancelled' | 'expired',
  ) {
    return this.databaseService.runInTenantTransaction(tenantId, async (tx) => {
      const [updated] = await tx
        .update(loyaltyRedemptions)
        .set({
          status,
          ...(status === 'fulfilled' || status === 'used' ? { fulfilledAt: new Date() } : {}),
          updatedAt: new Date(),
        })
        .where(eq(loyaltyRedemptions.id, redemptionId))
        .returning();

      if (!updated) throw new NotFoundException('Riwayat penukaran tidak ditemukan.');
      return updated;
    });
  }

  async getContactLoyaltyProfile(tenantId: string, contactId: string) {
    return this.databaseService.runInTenantTransaction(tenantId, async (tx) => {
      const [contact] = await tx
        .select()
        .from(contacts)
        .where(and(eq(contacts.id, contactId), isNull(contacts.deletedAt)))
        .limit(1);
      if (!contact) throw new NotFoundException('Kontak tidak ditemukan.');

      const cfg = await this.getOrInitConfigTx(tx, tenantId);
      const metricVal =
        cfg.tierEvaluationMode === 'total_spend'
          ? Number(contact.loyaltyTotalSpend ?? 0)
          : Math.max(contact.loyaltyLifetimePoints ?? 0, contact.loyaltyPoints ?? 0);
      const tierProgress = evaluateLoyaltyTier(metricVal, cfg.tiers);

      const in7Days = new Date(Date.now() + 7 * 86_400_000);
      const in30Days = new Date(Date.now() + 30 * 86_400_000);

      const [expStats, recentTx, activeRedemptions] = await Promise.all([
        tx
          .select({
            expiring7d: sql<number>`COALESCE(SUM(${loyaltyTransactions.remainingPoints}) FILTER (WHERE ${loyaltyTransactions.remainingPoints} > 0 AND ${loyaltyTransactions.expiresAt} IS NOT NULL AND ${loyaltyTransactions.expiresAt} <= ${in7Days}), 0)::int`,
            expiring30d: sql<number>`COALESCE(SUM(${loyaltyTransactions.remainingPoints}) FILTER (WHERE ${loyaltyTransactions.remainingPoints} > 0 AND ${loyaltyTransactions.expiresAt} IS NOT NULL AND ${loyaltyTransactions.expiresAt} <= ${in30Days}), 0)::int`,
            earliestExpiry: sql<Date | null>`MIN(${loyaltyTransactions.expiresAt}) FILTER (WHERE ${loyaltyTransactions.remainingPoints} > 0 AND ${loyaltyTransactions.expiresAt} IS NOT NULL)`,
          })
          .from(loyaltyTransactions)
          .where(eq(loyaltyTransactions.contactId, contact.id)),
        tx
          .select({
            id: loyaltyTransactions.id,
            pointsDelta: loyaltyTransactions.pointsDelta,
            balanceAfter: loyaltyTransactions.balanceAfter,
            txType: loyaltyTransactions.txType,
            source: loyaltyTransactions.source,
            externalReference: loyaltyTransactions.externalReference,
            expiresAt: loyaltyTransactions.expiresAt,
            note: loyaltyTransactions.note,
            createdAt: loyaltyTransactions.createdAt,
          })
          .from(loyaltyTransactions)
          .where(eq(loyaltyTransactions.contactId, contact.id))
          .orderBy(desc(loyaltyTransactions.createdAt), desc(loyaltyTransactions.id))
          .limit(15),
        tx
          .select()
          .from(loyaltyRedemptions)
          .where(eq(loyaltyRedemptions.contactId, contact.id))
          .orderBy(desc(loyaltyRedemptions.createdAt))
          .limit(10),
      ]);

      return {
        contact: {
          id: contact.id,
          name: contact.name,
          phone: contact.phone,
          loyaltyPoints: contact.loyaltyPoints ?? 0,
          loyaltyLifetimePoints: contact.loyaltyLifetimePoints ?? 0,
          loyaltyTotalSpend: Number(contact.loyaltyTotalSpend ?? 0),
          loyaltyTier: contact.loyaltyTier,
          birthDate: contact.birthDate,
          erpPartnerCode: contact.erpPartnerCode,
          externalMemberId: contact.externalMemberId,
        },
        tierProgress,
        evaluationMode: cfg.tierEvaluationMode,
        expiring7d: expStats[0]?.expiring7d ?? 0,
        expiring30d: expStats[0]?.expiring30d ?? 0,
        earliestExpiry: expStats[0]?.earliestExpiry ?? null,
        recentTransactions: recentTx,
        recentRedemptions: activeRedemptions,
      };
    });
  }

  async listSyncLogs(tenantId: string, limit = 30) {
    const safeLimit = Math.min(Math.max(Number(limit) || 30, 1), 100);
    return this.databaseService.runInTenantTransaction(tenantId, async (tx) =>
      tx
        .select({
          id: loyaltySyncLogs.id,
          direction: loyaltySyncLogs.direction,
          systemType: loyaltySyncLogs.systemType,
          eventType: loyaltySyncLogs.eventType,
          contactId: loyaltySyncLogs.contactId,
          referenceCode: loyaltySyncLogs.referenceCode,
          idempotencyKey: loyaltySyncLogs.idempotencyKey,
          status: loyaltySyncLogs.status,
          httpStatus: loyaltySyncLogs.httpStatus,
          errorMessage: loyaltySyncLogs.errorMessage,
          createdAt: loyaltySyncLogs.createdAt,
        })
        .from(loyaltySyncLogs)
        .orderBy(desc(loyaltySyncLogs.createdAt), desc(loyaltySyncLogs.id))
        .limit(safeLimit),
    );
  }

  // =========================================================================
  // EXTERNAL POS & SYSPRO ERP SYNC
  // =========================================================================

  async resolveOrCreateExternalContact(
    tx: TenantTx,
    tenantId: string,
    identity: {
      phone?: string | null;
      name?: string | null;
      erpPartnerCode?: string | null;
      externalMemberId?: string | null;
      birthDate?: string | null;
    },
    autoCreate = false,
  ) {
    const erpCode = identity.erpPartnerCode?.trim() || null;
    const extId = identity.externalMemberId?.trim() || null;
    const rawPhone = identity.phone?.trim() || '';
    const norm = rawPhone ? normalizePhoneE164(rawPhone) : null;
    const cleanPhone = norm?.valid ? norm.normalized : rawPhone.replace(/[^0-9]/g, '');

    if (extId) {
      const [found] = await tx
        .select()
        .from(contacts)
        .where(and(eq(contacts.externalMemberId, extId), isNull(contacts.deletedAt)))
        .limit(1);
      if (found) return found;
    }

    if (erpCode) {
      const [found] = await tx
        .select()
        .from(contacts)
        .where(and(eq(contacts.erpPartnerCode, erpCode), isNull(contacts.deletedAt)))
        .limit(1);
      if (found) return found;
    }

    if (cleanPhone.length >= 8) {
      const [found] = await tx
        .select()
        .from(contacts)
        .where(and(eq(contacts.phone, cleanPhone), isNull(contacts.deletedAt)))
        .limit(1);
      if (found) {
        if ((extId && !found.externalMemberId) || (erpCode && !found.erpPartnerCode)) {
          const [patched] = await tx
            .update(contacts)
            .set({
              ...(extId && !found.externalMemberId ? { externalMemberId: extId } : {}),
              ...(erpCode && !found.erpPartnerCode ? { erpPartnerCode: erpCode } : {}),
              updatedAt: new Date(),
            })
            .where(eq(contacts.id, found.id))
            .returning();
          return patched;
        }
        return found;
      }
    }

    if (!autoCreate) return null;
    if (cleanPhone.length < 8) {
      throw new BadRequestException('Member tidak ditemukan. Sertakan nomor HP valid untuk mendaftarkan member baru.');
    }

    const [created] = await tx
      .insert(contacts)
      .values({
        tenantId,
        phone: cleanPhone,
        name: identity.name?.trim() || null,
        erpPartnerCode: erpCode,
        externalMemberId: extId,
        birthDate: identity.birthDate?.trim() || null,
        optInBroadcast: true,
        isActive: true,
      })
      .returning();

    return created;
  }

  async lookupExternalMember(
    tenantId: string,
    query: { phone?: string; erpPartnerCode?: string; externalMemberId?: string },
  ) {
    if (!query.phone && !query.erpPartnerCode && !query.externalMemberId) {
      throw new BadRequestException('Sertakan minimal satu parameter: phone, erpPartnerCode, atau externalMemberId.');
    }

    return this.databaseService.runInTenantTransaction(tenantId, async (tx) => {
      const contact = await this.resolveOrCreateExternalContact(tx, tenantId, query, false);
      if (!contact) throw new NotFoundException('Member tidak ditemukan.');

      const cfg = await this.getOrInitConfigTx(tx, tenantId);
      const metric =
        cfg.tierEvaluationMode === 'total_spend'
          ? Number(contact.loyaltyTotalSpend ?? 0)
          : Math.max(contact.loyaltyLifetimePoints ?? 0, contact.loyaltyPoints ?? 0);
      const tierProgress = evaluateLoyaltyTier(metric, cfg.tiers);
      const in30Days = new Date(Date.now() + 30 * 86_400_000);

      const [expRow, rewards, activeVouchers] = await Promise.all([
        tx
          .select({
            expiring30d: sql<number>`COALESCE(SUM(${loyaltyTransactions.remainingPoints}), 0)::int`,
          })
          .from(loyaltyTransactions)
          .where(
            and(
              eq(loyaltyTransactions.contactId, contact.id),
              gt(loyaltyTransactions.remainingPoints, 0),
              sql`${loyaltyTransactions.expiresAt} IS NOT NULL`,
              lte(loyaltyTransactions.expiresAt, in30Days),
            ),
          ),
        tx
          .select({
            id: loyaltyRewards.id,
            title: loyaltyRewards.title,
            rewardType: loyaltyRewards.rewardType,
            pointsRequired: loyaltyRewards.pointsRequired,
            minTier: loyaltyRewards.minTier,
            stockQty: loyaltyRewards.stockQty,
          })
          .from(loyaltyRewards)
          .where(
            and(
              eq(loyaltyRewards.isActive, true),
              isNull(loyaltyRewards.deletedAt),
              gt(loyaltyRewards.stockQty, 0),
              lte(loyaltyRewards.pointsRequired, contact.loyaltyPoints ?? 0),
            ),
          )
          .orderBy(asc(loyaltyRewards.pointsRequired))
          .limit(10),
        tx
          .select({
            id: loyaltyRedemptions.id,
            rewardTitle: loyaltyRedemptions.rewardTitle,
            voucherCode: loyaltyRedemptions.voucherCode,
            expiresAt: loyaltyRedemptions.expiresAt,
            status: loyaltyRedemptions.status,
          })
          .from(loyaltyRedemptions)
          .where(
            and(
              eq(loyaltyRedemptions.contactId, contact.id),
              eq(loyaltyRedemptions.status, 'issued'),
            ),
          )
          .orderBy(desc(loyaltyRedemptions.createdAt))
          .limit(10),
      ]);

      return {
        member: {
          contactId: contact.id,
          name: contact.name,
          phone: contact.phone,
          erpPartnerCode: contact.erpPartnerCode,
          externalMemberId: contact.externalMemberId,
          loyaltyPoints: contact.loyaltyPoints ?? 0,
          loyaltyLifetimePoints: contact.loyaltyLifetimePoints ?? 0,
          loyaltyTotalSpend: Number(contact.loyaltyTotalSpend ?? 0),
          tier: contact.loyaltyTier,
          multiplier: tierProgress.multiplier,
          nextTier: tierProgress.nextTier,
          pointsToNextTier: tierProgress.pointsToNextTier,
          expiringPoints30d: expRow[0]?.expiring30d ?? 0,
        },
        eligibleRewards: rewards,
        activeVouchers,
      };
    });
  }

  async syncExternalMembersBatch(
    tenantId: string,
    items: Array<{
      phone?: string;
      name?: string;
      erpPartnerCode?: string;
      externalMemberId?: string;
      birthDate?: string;
      pointsDelta?: number;
      targetBalance?: number;
      orderAmount?: number;
      referenceCode?: string;
      idempotencyKey?: string;
      note?: string;
    }>,
    systemType: 'pos' | 'syspro' = 'pos',
  ) {
    let processed = 0;
    let adjusted = 0;
    let skipped = 0;
    const errors: Array<{ index: number; message: string }> = [];

    for (let i = 0; i < items.length; i += 1) {
      const item = items[i];
      try {
        const contact = await this.databaseService.runInTenantTransaction(tenantId, async (tx) =>
          this.resolveOrCreateExternalContact(tx, tenantId, item, true),
        );
        if (!contact) {
          skipped += 1;
          continue;
        }
        processed += 1;

        const baseKey =
          item.idempotencyKey?.trim() ||
          (item.referenceCode ? `${systemType}:sync:${item.referenceCode}` : null);

        if (typeof item.targetBalance === 'number' && Number.isInteger(item.targetBalance) && item.targetBalance >= 0) {
          const diff = item.targetBalance - (contact.loyaltyPoints ?? 0);
          if (diff !== 0) {
            await this.adjustPoints(
              tenantId,
              { email: `${systemType}@external-sync` },
              {
                contactId: contact.id,
                pointsDelta: diff,
                txType: 'sync_reconcile',
                source: systemType,
                idempotencyKey: baseKey,
                externalReference: item.referenceCode ?? null,
                countTowardsTier: diff > 0,
                note: item.note || `Rekonsiliasi saldo dari ${systemType.toUpperCase()} (${contact.loyaltyPoints ?? 0} → ${item.targetBalance})`,
              },
            );
            adjusted += 1;
          }
        } else if (typeof item.pointsDelta === 'number' && Number.isInteger(item.pointsDelta) && item.pointsDelta !== 0) {
          if (item.pointsDelta > 0) {
            await this.earnPoints(tenantId, {
              contactId: contact.id,
              overridePoints: item.pointsDelta,
              orderAmount: item.orderAmount,
              skipMultiplier: true,
              txType: systemType === 'syspro' ? 'earn_syspro' : 'earn_pos',
              source: systemType,
              idempotencyKey: baseKey,
              externalReference: item.referenceCode ?? null,
              note: item.note || `Sinkronisasi poin masuk dari ${systemType.toUpperCase()}`,
            });
          } else {
            await this.reversePoints(tenantId, {
              contactId: contact.id,
              pointsToReverse: Math.abs(item.pointsDelta),
              orderAmount: item.orderAmount,
              idempotencyKey: baseKey,
              externalReference: item.referenceCode ?? null,
              source: systemType,
              note: item.note || `Sinkronisasi pengurangan poin dari ${systemType.toUpperCase()}`,
            });
          }
          adjusted += 1;
        }
      } catch (err) {
        if (isUniqueViolation(err)) {
          skipped += 1;
        } else {
          errors.push({ index: i, message: err instanceof Error ? err.message : 'sync_item_error' });
        }
      }
    }

    await this.databaseService.runInTenantTransaction(tenantId, async (tx) => {
      await tx.insert(loyaltySyncLogs).values({
        tenantId,
        direction: 'inbound',
        systemType,
        eventType: 'members_batch_sync',
        status: errors.length === 0 ? 'success' : 'failed',
        errorMessage: errors.length > 0 ? `${errors.length} baris gagal disinkronkan.` : null,
        payload: { total: items.length, processed, adjusted, skipped, errors: errors.slice(0, 10) },
      });
    });

    return { ok: errors.length === 0, total: items.length, processed, adjusted, skipped, errors };
  }

  async runSysproSalesOrderSync(tenantId: string) {
    const cfg = await this.getProgramConfig(tenantId);
    const lookbackDays = Math.max(1, Math.min(90, cfg.erpSyncLookbackDays || 7));
    const fromDate = new Date(Date.now() - lookbackDays * 86_400_000);
    const fromYmd = formatYmdWib(fromDate);

    const fetched = await this.sysproClient.fetchSalesOrders(tenantId, fromYmd, 10);
    if (!fetched.ok) {
      await this.databaseService.runInTenantTransaction(tenantId, async (tx) => {
        await tx.insert(loyaltySyncLogs).values({
          tenantId,
          direction: 'inbound',
          systemType: 'syspro',
          eventType: 'sales_order_sync',
          status: 'failed',
          errorMessage: fetched.message || 'Gagal mengambil Sales Order dari SYSPRO ERP.',
          payload: { fromDate: fromYmd },
        });
      });
      return {
        ok: false,
        totalFetched: 0,
        credited: 0,
        duplicates: 0,
        unmatched: 0,
        message: fetched.message || 'Gagal mengambil Sales Order dari SYSPRO ERP.',
      };
    }

    let credited = 0;
    let duplicates = 0;
    let unmatched = 0;

    for (const so of fetched.items) {
      const soNumber = String(so.so_number || '').trim();
      const partnerCode = String(so.partner_code || '').trim();
      const grandTotal = Math.max(0, Math.round(Number(so.grand_total) || 0));
      if (!soNumber || grandTotal <= 0) {
        unmatched += 1;
        continue;
      }

      const contact = await this.databaseService.runInTenantTransaction(tenantId, async (tx) => {
        const [byCode] = partnerCode
          ? await tx
              .select({ id: contacts.id })
              .from(contacts)
              .where(and(eq(contacts.erpPartnerCode, partnerCode), isNull(contacts.deletedAt)))
              .limit(1)
          : [];
        if (byCode) return byCode;

        if (so.partner_id) {
          const [byId] = await tx
            .select({ id: contacts.id })
            .from(contacts)
            .where(and(eq(contacts.erpPartnerId, so.partner_id), isNull(contacts.deletedAt)))
            .limit(1);
          return byId ?? null;
        }
        return null;
      });

      if (!contact) {
        unmatched += 1;
        continue;
      }

      const res = await this.earnPoints(tenantId, {
        contactId: contact.id,
        orderAmount: grandTotal,
        txType: 'earn_syspro',
        source: 'syspro',
        idempotencyKey: `syspro:so:${soNumber}`,
        externalReference: soNumber,
        note: `Sales Order SYSPRO ERP ${soNumber}`,
        metadata: { soDate: so.so_date, partnerCode },
      });

      if (res.duplicated) {
        duplicates += 1;
      } else if (res.pointsDelta > 0) {
        credited += 1;
      }
    }

    const now = new Date();
    const summary = {
      fromDate: fromYmd,
      totalFetched: fetched.items.length,
      credited,
      duplicates,
      unmatched,
      syncedAt: now.toISOString(),
    };

    await this.databaseService.runInTenantTransaction(tenantId, async (tx) => {
      await tx
        .update(loyaltyProgramConfigs)
        .set({
          erpLastSyncAt: now,
          erpLastSyncSummary: summary,
          updatedAt: now,
        })
        .where(eq(loyaltyProgramConfigs.tenantId, tenantId));

      await tx.insert(loyaltySyncLogs).values({
        tenantId,
        direction: 'inbound',
        systemType: 'syspro',
        eventType: 'sales_order_sync',
        status: 'success',
        payload: summary,
      });
    });

    return { ok: true, ...summary };
  }

  async deliverOutboundWebhook(
    tenantId: string,
    input: {
      eventType: string;
      idempotencyKey: string;
      contactId?: string;
      referenceCode?: string;
      payload: Record<string, unknown>;
    },
  ) {
    const cfg = await this.databaseService.runInTenantTransaction(tenantId, async (tx) =>
      this.getOrInitConfigTx(tx, tenantId),
    );

    if (!cfg.externalWebhookEnabled || !cfg.externalWebhookUrl) {
      return { ok: false, skipped: true, reason: 'Webhook eksternal belum diaktifkan.' };
    }

    const bodyStr = JSON.stringify(input.payload);
    const secret = this.decryptSafe(cfg.encryptedWebhookSecret);
    const signature = secret
      ? `sha256=${createHmac('sha256', secret).update(bodyStr).digest('hex')}`
      : '';

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 10_000);
    let httpStatus: number | null = null;
    let errorMessage: string | null = null;

    try {
      const res = await fetch(cfg.externalWebhookUrl, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Loyalty-Event': input.eventType,
          'X-Idempotency-Key': input.idempotencyKey,
          ...(signature ? { 'X-Loyalty-Signature': signature } : {}),
        },
        body: bodyStr,
        signal: controller.signal,
      });
      httpStatus = res.status;
      if (!res.ok) {
        const text = await res.text().catch(() => '');
        errorMessage = text.slice(0, 300) || `HTTP ${res.status}`;
      }
    } catch (err) {
      errorMessage = err instanceof Error ? err.message : 'Network error';
    } finally {
      clearTimeout(timer);
    }

    const ok = errorMessage === null && httpStatus !== null && httpStatus >= 200 && httpStatus < 300;
    await this.databaseService.runInTenantTransaction(tenantId, async (tx) => {
      await tx.insert(loyaltySyncLogs).values({
        tenantId,
        direction: 'outbound',
        systemType: 'webhook',
        eventType: input.eventType,
        contactId: input.contactId ?? null,
        referenceCode: input.referenceCode ?? null,
        idempotencyKey: input.idempotencyKey,
        status: ok ? 'success' : 'failed',
        httpStatus,
        errorMessage,
        payload: input.payload,
      });
    });

    if (!ok) {
      this.logger.warn(
        { tenantId, eventType: input.eventType, httpStatus, errorMessage },
        'Outbound loyalty webhook failed',
      );
      throw new Error(errorMessage || 'Webhook delivery failed');
    }

    return { ok: true, httpStatus };
  }

  async testOutboundWebhook(tenantId: string) {
    const idempotencyKey = `test:${Date.now()}`;
    return this.deliverOutboundWebhook(tenantId, {
      eventType: 'loyalty.test',
      idempotencyKey,
      referenceCode: 'TEST',
      payload: {
        event: 'loyalty.test',
        message: 'Uji koneksi webhook Loyalty ke sistem POS/ERP berhasil.',
        timestamp: new Date().toISOString(),
      },
    });
  }
}
