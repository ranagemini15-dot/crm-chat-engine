import { randomUUID } from 'node:crypto';
import { Inject, Injectable, Optional, forwardRef, OnModuleDestroy } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Queue } from 'bullmq';
import { and, desc, eq, inArray, isNull, sql } from 'drizzle-orm';
import { PinoLogger } from 'nestjs-pino';
import {
  QUEUE_WORKFLOW_EXECUTIONS,
  RoutingPurpose,
} from '@crm/shared';
import { CryptoService } from '../../common/crypto.service';
import { safeOutboundFetch } from '../../common/ssrf-guard.util';
import { DatabaseService } from '../../database/database.service';
import {
  automationWorkflowLogs,
  automationWorkflows,
  commerceOrders,
  contacts,
  conversations,
  messages,
  salesDeals,
  tenants,
  workflowExecutions,
  workflowExecutionSteps,
  type WorkflowActionStep,
  type WorkflowExitCondition,
  type WorkflowSettings,
} from '../../database/schema';
import { LoyaltyService } from '../crm/loyalty.service';
import { ChannelRouterService } from '../messaging/channel-router.service';
import { RedisService } from '../redis/redis.service';
import { adjustToBusinessHours, isWithinBusinessHours } from './business-hours.util';
import { HandoverService } from './handover.service';

export type WorkflowTriggerType =
  | 'message_received'
  | 'keyword_match'
  | 'ctwa_lead'
  | 'flow_completed'
  | 'ticket_escalated'
  | 'first_greeting'
  | 'out_of_office'
  | 'contact_created'
  | 'tag_added'
  | 'tag_removed'
  | 'order_created'
  | 'order_paid'
  | 'loyalty_tier_upgraded'
  | 'scheduled'
  | 'webhook_trigger';

export type WorkflowExitEventType =
  | 'contact_replied'
  | 'order_paid'
  | 'tag_added'
  | 'handover';

export interface NormalizedWorkflowStep extends WorkflowActionStep {
  stepId: string;
}

export interface WorkflowResumeJobPayload {
  tenantId: string;
  executionId: string;
  source: 'delay' | 'rate_limit' | 'sweep' | 'event';
}

const MAX_WORKFLOWS_PER_EVENT = 5;
const MAX_ACTIONS_PER_WORKFLOW = 25;
const MAX_TOTAL_STEPS_PER_EXECUTION = 35;
const MAX_EXECUTION_DEPTH = 3;
const MAX_REGEX_LENGTH = 120;
const MAX_DELAY_MS = 90 * 24 * 60 * 60 * 1000; // 90 hari
const MIN_DELAY_MS = 60 * 1000; // 1 menit
const CHANNEL_RL_MAX_PER_MIN = 30;
const CONTACT_RL_MAX_PER_5MIN = 5;

function buildResumeJobId(executionId: string, stepId: string): string {
  return `wf_resume_${executionId}_${stepId}`.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 180);
}

function interpolateTemplate(
  template: string,
  vars: Record<string, string>,
): string {
  let out = template;
  for (const [k, v] of Object.entries(vars)) {
    out = out.replace(new RegExp(`\\{\\{\\s*${k}\\s*\\}\\}`, 'gi'), v);
  }
  return out;
}

export function normalizeWorkflowSteps(
  actions: WorkflowActionStep[] | null | undefined,
  prefix = 'step',
): NormalizedWorkflowStep[] {
  if (!Array.isArray(actions)) return [];
  return actions.slice(0, MAX_ACTIONS_PER_WORKFLOW).map((act, idx) => {
    const stepId =
      typeof act.id === 'string' && act.id.trim()
        ? act.id.trim().replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 80)
        : `${prefix}_${idx}`;
    return {
      ...act,
      id: stepId,
      stepId,
      config: (act.config ?? {}) as Record<string, unknown>,
      thenActions: Array.isArray(act.thenActions)
        ? normalizeWorkflowSteps(act.thenActions, `${stepId}_then`)
        : undefined,
      elseActions: Array.isArray(act.elseActions)
        ? normalizeWorkflowSteps(act.elseActions, `${stepId}_else`)
        : undefined,
    };
  });
}

export function computeDelayMs(config: Record<string, unknown>): number {
  const rawVal = Number(config.durationValue ?? config.value ?? config.duration ?? 60);
  const val = Number.isFinite(rawVal) && rawVal > 0 ? rawVal : 1;
  const unit = String(config.durationUnit ?? config.unit ?? 'minutes').toLowerCase();
  let ms = val * 60_000;
  if (unit === 'hour' || unit === 'hours' || unit === 'jam') {
    ms = val * 3_600_000;
  } else if (unit === 'day' || unit === 'days' || unit === 'hari') {
    ms = val * 86_400_000;
  }
  return Math.min(Math.max(Math.round(ms), MIN_DELAY_MS), MAX_DELAY_MS);
}

@Injectable()
export class WorkflowEngineService implements OnModuleDestroy {
  private resumeQueue?: Queue<WorkflowResumeJobPayload>;

  constructor(
    private readonly databaseService: DatabaseService,
    private readonly channelRouter: ChannelRouterService,
    @Inject(forwardRef(() => HandoverService))
    private readonly handoverService: HandoverService,
    private readonly cryptoService: CryptoService,
    private readonly redisService: RedisService,
    private readonly logger: PinoLogger,
    @Optional() private readonly configService?: ConfigService,
    @Optional()
    @Inject(forwardRef(() => LoyaltyService))
    private readonly loyaltyService?: LoyaltyService,
  ) {
    this.logger.setContext(WorkflowEngineService.name);
  }

  private getResumeQueue(): Queue<WorkflowResumeJobPayload> | null {
    if (this.resumeQueue) return this.resumeQueue;
    if (!this.configService) return null;
    try {
      this.resumeQueue = new Queue<WorkflowResumeJobPayload>(QUEUE_WORKFLOW_EXECUTIONS, {
        connection: {
          host: this.configService.get<string>('REDIS_HOST', 'localhost'),
          port: Number(this.configService.get<string>('REDIS_PORT', '6379')),
          db: Number(this.configService.get<string>('REDIS_BULLMQ_DB', '0')),
          ...(this.configService.get<string>('REDIS_PASSWORD')
            ? { password: this.configService.get<string>('REDIS_PASSWORD') }
            : {}),
        },
        defaultJobOptions: {
          removeOnComplete: true,
          removeOnFail: 200,
          attempts: 3,
          backoff: { type: 'exponential', delay: 10_000 },
        },
      });
      return this.resumeQueue;
    } catch {
      return null;
    }
  }

  async onModuleDestroy(): Promise<void> {
    if (this.resumeQueue) {
      await this.resumeQueue.close().catch(() => undefined);
      this.resumeQueue = undefined;
    }
  }

  async enqueueExecutionResume(
    tenantId: string,
    executionId: string,
    stepId: string,
    scheduledAt: Date,
    source: WorkflowResumeJobPayload['source'] = 'delay',
  ): Promise<void> {
    const queue = this.getResumeQueue();
    if (!queue) return;
    const delayMs = Math.max(0, scheduledAt.getTime() - Date.now());
    const jobId = buildResumeJobId(executionId, stepId);
    try {
      const existing = await queue.getJob(jobId);
      if (existing) {
        await existing.remove().catch(() => undefined);
      }
      await queue.add(
        'resume-execution',
        { tenantId, executionId, source },
        { jobId, delay: delayMs },
      );
    } catch (err) {
      this.logger.warn(
        {
          tenantId,
          executionId,
          stepId,
          error: err instanceof Error ? err.message : 'enqueue_failed',
        },
        'Failed to enqueue delayed workflow job; DB sweeper will recover it',
      );
    }
  }

  private async removePendingJob(executionId: string, stepId?: string | null): Promise<void> {
    const queue = this.getResumeQueue();
    if (!queue || !stepId) return;
    try {
      const jobId = buildResumeJobId(executionId, stepId);
      const job = await queue.getJob(jobId);
      if (job) {
        await job.remove().catch(() => undefined);
      }
    } catch {
      // Non-fatal
    }
  }

  private matchesKeyword(text: string, keyword: string, matchType: string): boolean {
    const cleanText = text.trim();
    const cleanKw = keyword.trim();
    if (!cleanKw) return false;

    const mode = matchType.toLowerCase();
    if (mode === 'exact') {
      return cleanText.toLowerCase() === cleanKw.toLowerCase();
    }
    if (mode === 'regex') {
      if (cleanKw.length > MAX_REGEX_LENGTH) return false;
      if (/(\([^)]*[+*][^)]*\))[+*]/.test(cleanKw) || /\.\*\.\*/.test(cleanKw)) {
        return false;
      }
      try {
        return new RegExp(cleanKw, 'i').test(cleanText);
      } catch {
        return false;
      }
    }
    return cleanText.toLowerCase().includes(cleanKw.toLowerCase());
  }

  private decryptWorkflowHeaders(encryptedSecrets?: string | null): Record<string, string> {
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
      this.logger.warn('Failed to decrypt automation workflow secrets');
      return {};
    }
  }

  private workflowMatchesTrigger(
    wf: typeof automationWorkflows.$inferSelect,
    triggerType: WorkflowTriggerType,
    params: {
      text?: string;
      tag?: string;
      newTier?: string;
      workflowIdFilter?: string;
    },
  ): boolean {
    if (wf.triggerType !== triggerType) return false;
    if (params.workflowIdFilter && wf.id !== params.workflowIdFilter) return false;

    const cfg = (wf.triggerConfig ?? {}) as Record<string, unknown>;

    if (triggerType === 'keyword_match') {
      const keywords = Array.isArray(cfg.keywords)
        ? (cfg.keywords as string[])
        : String(cfg.keywords ?? '')
            .split(',')
            .map((k) => k.trim())
            .filter(Boolean);
      const matchType = String(cfg.matchType ?? 'contains');
      const text = params.text ?? '';
      return keywords.some((kw) => this.matchesKeyword(text, String(kw ?? ''), matchType));
    }

    if (triggerType === 'tag_added' || triggerType === 'tag_removed') {
      const expectedTag = String(cfg.tag ?? '').trim().toLowerCase();
      if (!expectedTag) return true;
      return String(params.tag ?? '').trim().toLowerCase() === expectedTag;
    }

    if (triggerType === 'loyalty_tier_upgraded') {
      const targetTier = String(cfg.targetTier ?? '').trim().toLowerCase();
      if (!targetTier) return true;
      return String(params.newTier ?? '').trim().toLowerCase() === targetTier;
    }

    return true;
  }

  async evaluateAndRun(params: {
    tenantId: string;
    triggerType: WorkflowTriggerType;
    contactId: string;
    conversationId?: string | null;
    channelId?: string | null;
    phone?: string;
    text?: string;
    contactName?: string | null;
    tag?: string;
    newTier?: string;
    triggerPayload?: Record<string, unknown>;
    executionDepth?: number;
    visitedWorkflowIds?: string[];
    workflowIdFilter?: string;
  }): Promise<{ matchedCount: number; handedOver: boolean; executionIds: string[] }> {
    const depth = params.executionDepth ?? 0;
    const visited = Array.isArray(params.visitedWorkflowIds)
      ? params.visitedWorkflowIds
      : [];

    if (depth >= MAX_EXECUTION_DEPTH) {
      this.logger.warn(
        { tenantId: params.tenantId, triggerType: params.triggerType, depth, visited },
        'Workflow execution depth limit reached (anti-loop protection)',
      );
      return { matchedCount: 0, handedOver: false, executionIds: [] };
    }

    const activeWorkflows = await this.databaseService.runInTenantTransaction(
      params.tenantId,
      async (tx) => {
        return tx
          .select()
          .from(automationWorkflows)
          .where(
            and(
              eq(automationWorkflows.isActive, true),
              isNull(automationWorkflows.deletedAt),
              eq(automationWorkflows.triggerType, params.triggerType),
            ),
          );
      },
    );

    const matching = activeWorkflows
      .filter((wf) => this.workflowMatchesTrigger(wf, params.triggerType, params))
      .slice(0, MAX_WORKFLOWS_PER_EVENT);

    let handedOver = false;
    const executionIds: string[] = [];

    for (const wf of matching) {
      if (visited.includes(wf.id)) {
        this.logger.warn(
          { tenantId: params.tenantId, workflowId: wf.id, visited },
          'Workflow cycle detected and skipped (anti-loop protection)',
        );
        continue;
      }

      const enrolled = await this.enrollAndRunWorkflow(wf, {
        tenantId: params.tenantId,
        triggerType: params.triggerType,
        contactId: params.contactId,
        conversationId: params.conversationId ?? null,
        channelId: params.channelId ?? null,
        phone: params.phone ?? '',
        contactName: params.contactName ?? null,
        text: params.text ?? '',
        triggerPayload: params.triggerPayload ?? {},
        executionDepth: depth,
        visitedWorkflowIds: [...visited, wf.id],
      });

      if (enrolled.executionId) {
        executionIds.push(enrolled.executionId);
      }
      if (enrolled.handedOver) {
        handedOver = true;
        break;
      }
    }

    return { matchedCount: matching.length, handedOver, executionIds };
  }

  async emitEvent(params: {
    tenantId: string;
    triggerType: WorkflowTriggerType;
    contactId: string;
    conversationId?: string | null;
    channelId?: string | null;
    phone?: string;
    contactName?: string | null;
    text?: string;
    tag?: string;
    newTier?: string;
    triggerPayload?: Record<string, unknown>;
    executionDepth?: number;
    visitedWorkflowIds?: string[];
    workflowIdFilter?: string;
  }): Promise<void> {
    try {
      await this.evaluateAndRun(params);
    } catch (err) {
      this.logger.warn(
        {
          tenantId: params.tenantId,
          triggerType: params.triggerType,
          contactId: params.contactId,
          error: err instanceof Error ? err.message : 'emit_event_failed',
        },
        'Workflow emitEvent failed (non-fatal)',
      );
    }
  }

  private async canEnrollContact(
    wf: typeof automationWorkflows.$inferSelect,
    tenantId: string,
    contactId: string,
    settings: WorkflowSettings,
  ): Promise<boolean> {
    return this.databaseService.runInTenantTransaction(tenantId, async (tx) => {
      const allowReEntry = settings.allowReEntry === true;
      if (!allowReEntry) {
        const [active] = await tx
          .select({ id: workflowExecutions.id })
          .from(workflowExecutions)
          .where(
            and(
              eq(workflowExecutions.workflowId, wf.id),
              eq(workflowExecutions.contactId, contactId),
              inArray(workflowExecutions.status, ['queued', 'running', 'waiting']),
            ),
          )
          .limit(1);
        if (active) return false;
      }

      const cooldownMin = Number(settings.reEntryCooldownMinutes ?? 0);
      if (Number.isFinite(cooldownMin) && cooldownMin > 0) {
        const cutoff = new Date(Date.now() - cooldownMin * 60_000);
        const [recent] = await tx
          .select({ id: workflowExecutions.id })
          .from(workflowExecutions)
          .where(
            and(
              eq(workflowExecutions.workflowId, wf.id),
              eq(workflowExecutions.contactId, contactId),
              sql`${workflowExecutions.startedAt} >= ${cutoff}`,
            ),
          )
          .limit(1);
        if (recent) return false;
      }

      return true;
    });
  }

  private async enrollAndRunWorkflow(
    wf: typeof automationWorkflows.$inferSelect,
    params: {
      tenantId: string;
      triggerType: WorkflowTriggerType;
      contactId: string;
      conversationId: string | null;
      channelId: string | null;
      phone: string;
      contactName: string | null;
      text: string;
      triggerPayload: Record<string, unknown>;
      executionDepth: number;
      visitedWorkflowIds: string[];
    },
  ): Promise<{ executionId: string | null; handedOver: boolean }> {
    const settings = (wf.settings ?? {}) as WorkflowSettings;
    const allowed = await this.canEnrollContact(wf, params.tenantId, params.contactId, settings);
    if (!allowed) {
      return { executionId: null, handedOver: false };
    }

    const steps = normalizeWorkflowSteps(wf.actions);
    const contextData: Record<string, unknown> = {
      contactName: params.contactName ?? '',
      phone: params.phone ?? '',
      text: params.text ?? '',
      ...(params.triggerPayload ?? {}),
    };

    const execution = await this.databaseService.runInTenantTransaction(
      params.tenantId,
      async (tx) => {
        const [created] = await tx
          .insert(workflowExecutions)
          .values({
            tenantId: params.tenantId,
            workflowId: wf.id,
            contactId: params.contactId,
            conversationId: params.conversationId,
            channelId: params.channelId,
            triggerType: params.triggerType,
            triggerPayload: params.triggerPayload,
            status: 'running',
            currentStepPath: steps as unknown as Array<Record<string, unknown>>,
            contextData,
            lockedAt: new Date(),
            lockedBy: 'inline',
            attemptCount: 1,
            executionDepth: params.executionDepth,
            visitedWorkflowIds: params.visitedWorkflowIds,
            startedAt: new Date(),
          })
          .returning();
        return created;
      },
    );

    const outcome = await this.runRemainingSteps(wf, execution, steps);
    return { executionId: execution.id, handedOver: outcome.handedOver };
  }

  async processExecutionById(
    tenantId: string,
    executionId: string,
    workerId = `worker-${randomUUID().slice(0, 8)}`,
  ): Promise<{ status: string; handedOver: boolean }> {
    const claim = await this.databaseService.runInTenantTransaction(tenantId, async (tx) => {
      const staleCutoff = new Date(Date.now() - 5 * 60_000);
      const [claimed] = await tx
        .update(workflowExecutions)
        .set({
          status: 'running',
          lockedAt: new Date(),
          lockedBy: workerId,
          attemptCount: sql`${workflowExecutions.attemptCount} + 1`,
          updatedAt: new Date(),
        })
        .where(
          and(
            eq(workflowExecutions.id, executionId),
            sql`(
              ${workflowExecutions.status} IN ('queued', 'waiting')
              AND (${workflowExecutions.scheduledAt} IS NULL OR ${workflowExecutions.scheduledAt} <= NOW())
              OR (${workflowExecutions.status} = 'running' AND ${workflowExecutions.lockedAt} < ${staleCutoff})
            )`,
          ),
        )
        .returning();

      if (!claimed) return null;

      const [wf] = await tx
        .select()
        .from(automationWorkflows)
        .where(
          and(eq(automationWorkflows.id, claimed.workflowId), isNull(automationWorkflows.deletedAt)),
        )
        .limit(1);

      return { execution: claimed, wf: wf ?? null };
    });

    if (!claim) {
      return { status: 'skipped_not_claimed', handedOver: false };
    }

    if (!claim.wf || !claim.wf.isActive) {
      await this.markExecutionFinished(
        tenantId,
        executionId,
        claim.execution.workflowId,
        claim.execution.contactId,
        'cancelled',
        'Workflow telah dihapus atau dinonaktifkan.',
        ['Dibatalkan karena workflow nonaktif/dihapus'],
      );
      return { status: 'cancelled', handedOver: false };
    }

    const remaining = (Array.isArray(claim.execution.currentStepPath)
      ? claim.execution.currentStepPath
      : []) as unknown as NormalizedWorkflowStep[];

    return this.runRemainingSteps(claim.wf, claim.execution, remaining);
  }

  private async getTenantScheduleInfo(tenantId: string): Promise<{
    timezone: string;
    startHour: number;
    endHour: number;
    quotas: Record<string, unknown>;
  }> {
    const [row] = await this.databaseService.db
      .select({
        timezone: tenants.timezone,
        businessHours: tenants.businessHours,
        quotas: tenants.quotas,
      })
      .from(tenants)
      .where(eq(tenants.id, tenantId))
      .limit(1);
    return {
      timezone: row?.timezone || 'Asia/Jakarta',
      startHour: row?.businessHours?.startHour ?? 8,
      endHour: row?.businessHours?.endHour ?? 20,
      quotas: ((row?.quotas ?? {}) as unknown as Record<string, unknown>),
    };
  }

  private async checkExitConditions(
    tenantId: string,
    wf: typeof automationWorkflows.$inferSelect,
    execution: typeof workflowExecutions.$inferSelect,
  ): Promise<string | null> {
    const conditions = (Array.isArray(wf.exitConditions)
      ? wf.exitConditions
      : []) as WorkflowExitCondition[];
    if (conditions.length === 0) return null;

    return this.databaseService.runInTenantTransaction(tenantId, async (tx) => {
      for (const cond of conditions) {
        if (cond.type === 'on_contact_reply') {
          const [reply] = await tx
            .select({ id: messages.id })
            .from(messages)
            .innerJoin(conversations, eq(messages.conversationId, conversations.id))
            .where(
              and(
                eq(conversations.contactId, execution.contactId),
                eq(messages.direction, 'inbound'),
                sql`${messages.createdAt} > ${execution.startedAt}`,
              ),
            )
            .limit(1);
          if (reply) {
            return 'Berhenti otomatis: pelanggan sudah membalas chat.';
          }
        } else if (cond.type === 'on_order_paid') {
          const payloadOrderId =
            typeof execution.triggerPayload?.orderId === 'string'
              ? execution.triggerPayload.orderId
              : null;
          if (payloadOrderId) {
            const [paidOrder] = await tx
              .select({ id: commerceOrders.id })
              .from(commerceOrders)
              .where(
                and(
                  eq(commerceOrders.id, payloadOrderId),
                  eq(commerceOrders.paymentStatus, 'paid'),
                ),
              )
              .limit(1);
            if (paidOrder) {
              return 'Berhenti otomatis: pesanan sudah dibayar lunas.';
            }
          } else {
            const [paidOrder] = await tx
              .select({ id: commerceOrders.id })
              .from(commerceOrders)
              .where(
                and(
                  eq(commerceOrders.contactId, execution.contactId),
                  eq(commerceOrders.paymentStatus, 'paid'),
                  sql`COALESCE(${commerceOrders.paidAt}, ${commerceOrders.updatedAt}) >= ${execution.startedAt}`,
                ),
              )
              .limit(1);
            if (paidOrder) {
              return 'Berhenti otomatis: pelanggan sudah melakukan pembayaran order.';
            }
          }
        } else if (cond.type === 'on_tag_added' && cond.tag?.trim()) {
          const targetTag = cond.tag.trim();
          const [contact] = await tx
            .select({ tags: contacts.tags })
            .from(contacts)
            .where(eq(contacts.id, execution.contactId))
            .limit(1);
          if (contact?.tags?.includes(targetTag)) {
            return `Berhenti otomatis: kontak menerima tag "${targetTag}".`;
          }
        } else if (cond.type === 'on_handover' && execution.conversationId) {
          const [conv] = await tx
            .select({ activeHandler: conversations.activeHandler })
            .from(conversations)
            .where(eq(conversations.id, execution.conversationId))
            .limit(1);
          if (conv?.activeHandler === 'HUMAN') {
            return 'Berhenti otomatis: percakapan sudah dialihkan ke Admin/CS.';
          }
        }
      }
      return null;
    });
  }

  private async evaluateConditionNode(
    tenantId: string,
    execution: typeof workflowExecutions.$inferSelect,
    cfg: Record<string, unknown>,
    tenantInfo: { timezone: string; startHour: number; endHour: number },
  ): Promise<{ matched: boolean; reason: string }> {
    const condType = String(cfg.conditionType ?? cfg.type ?? 'contact_has_tag').toLowerCase();

    if (condType === 'business_hours') {
      const expected = String(cfg.expected ?? 'inside').toLowerCase();
      const inside = isWithinBusinessHours(
        new Date(),
        tenantInfo.timezone,
        tenantInfo.startHour,
        tenantInfo.endHour,
      );
      const matched = expected === 'outside' ? !inside : inside;
      return {
        matched,
        reason: inside ? 'Saat ini di dalam jam operasional' : 'Saat ini di luar jam operasional',
      };
    }

    return this.databaseService.runInTenantTransaction(tenantId, async (tx) => {
      if (condType === 'has_replied') {
        const expected = cfg.expected !== false;
        const [reply] = await tx
          .select({ id: messages.id })
          .from(messages)
          .innerJoin(conversations, eq(messages.conversationId, conversations.id))
          .where(
            and(
              eq(conversations.contactId, execution.contactId),
              eq(messages.direction, 'inbound'),
              sql`${messages.createdAt} > ${execution.startedAt}`,
            ),
          )
          .limit(1);
        const replied = Boolean(reply);
        return {
          matched: replied === expected,
          reason: replied ? 'Kontak sudah membalas' : 'Kontak belum membalas',
        };
      }

      if (condType === 'order_paid') {
        const expected = cfg.expected !== false;
        const orderId =
          typeof execution.triggerPayload?.orderId === 'string'
            ? execution.triggerPayload.orderId
            : null;
        const [paid] = orderId
          ? await tx
              .select({ id: commerceOrders.id })
              .from(commerceOrders)
              .where(
                and(eq(commerceOrders.id, orderId), eq(commerceOrders.paymentStatus, 'paid')),
              )
              .limit(1)
          : await tx
              .select({ id: commerceOrders.id })
              .from(commerceOrders)
              .where(
                and(
                  eq(commerceOrders.contactId, execution.contactId),
                  eq(commerceOrders.paymentStatus, 'paid'),
                  sql`COALESCE(${commerceOrders.paidAt}, ${commerceOrders.updatedAt}) >= ${execution.startedAt}`,
                ),
              )
              .limit(1);
        const isPaid = Boolean(paid);
        return {
          matched: isPaid === expected,
          reason: isPaid ? 'Order sudah dibayar' : 'Order belum dibayar',
        };
      }

      const [contact] = await tx
        .select()
        .from(contacts)
        .where(eq(contacts.id, execution.contactId))
        .limit(1);
      if (!contact) {
        return { matched: false, reason: 'Kontak tidak ditemukan' };
      }

      if (condType === 'contact_has_tag' || condType === 'contact_not_has_tag') {
        const tag = String(cfg.tag ?? cfg.value ?? '').trim();
        const hasTag = tag ? (contact.tags ?? []).includes(tag) : false;
        const matched = condType === 'contact_has_tag' ? hasTag : !hasTag;
        return {
          matched,
          reason: hasTag ? `Kontak punya tag "${tag}"` : `Kontak tidak punya tag "${tag}"`,
        };
      }

      // contact_attribute
      const field = String(cfg.field ?? 'loyaltyTier').trim();
      const operator = String(cfg.operator ?? 'equals').toLowerCase();
      const expectedRaw = cfg.value;

      let actual: unknown;
      if (field === 'leadScore') actual = contact.leadScore;
      else if (field === 'loyaltyTier') actual = contact.loyaltyTier;
      else if (field === 'loyaltyPoints') actual = contact.loyaltyPoints;
      else if (field === 'email') actual = contact.email;
      else if (field === 'name') actual = contact.name;
      else if (field === 'adSource') actual = contact.adSource;
      else if (field === 'optInBroadcast') actual = contact.optInBroadcast;
      else if (field.startsWith('metadata.')) {
        const key = field.slice(9);
        actual = (contact.metadata ?? {})[key];
      } else {
        actual = (contact.metadata ?? {})[field];
      }

      const actualStr = actual === undefined || actual === null ? '' : String(actual);
      const expectedStr =
        expectedRaw === undefined || expectedRaw === null ? '' : String(expectedRaw);

      let matched = false;
      if (operator === 'exists') {
        matched = actual !== undefined && actual !== null && actualStr.trim() !== '';
      } else if (operator === 'not_equals') {
        matched = actualStr.toLowerCase() !== expectedStr.toLowerCase();
      } else if (operator === 'contains') {
        matched = actualStr.toLowerCase().includes(expectedStr.toLowerCase());
      } else if (operator === 'gt') {
        matched = Number(actual) > Number(expectedRaw);
      } else if (operator === 'lt') {
        matched = Number(actual) < Number(expectedRaw);
      } else {
        matched = actualStr.toLowerCase() === expectedStr.toLowerCase();
      }

      return {
        matched,
        reason: `${field} (${actualStr || 'kosong'}) ${operator} ${expectedStr}`,
      };
    });
  }

  private async upsertStepStatus(
    tenantId: string,
    data: {
      executionId: string;
      workflowId: string;
      contactId: string;
      stepId: string;
      stepType: string;
      stepLabel?: string | null;
      status: 'waiting' | 'running' | 'executed' | 'skipped' | 'failed' | 'exited';
      scheduledAt?: Date | null;
      executedAt?: Date | null;
      durationMs?: number | null;
      inputSummary?: Record<string, unknown>;
      outputSummary?: Record<string, unknown>;
      errorMessage?: string | null;
    },
  ): Promise<void> {
    const idempotencyKey = `wf:${data.executionId}:${data.stepId}`;
    await this.databaseService.runInTenantTransaction(tenantId, async (tx) => {
      await tx
        .insert(workflowExecutionSteps)
        .values({
          tenantId,
          executionId: data.executionId,
          workflowId: data.workflowId,
          contactId: data.contactId,
          stepId: data.stepId,
          stepType: data.stepType,
          stepLabel: data.stepLabel ?? data.stepType,
          idempotencyKey,
          status: data.status,
          scheduledAt: data.scheduledAt ?? null,
          executedAt: data.executedAt ?? null,
          durationMs: data.durationMs ?? null,
          inputSummary: data.inputSummary ?? {},
          outputSummary: data.outputSummary ?? {},
          errorMessage: data.errorMessage ?? null,
        })
        .onConflictDoUpdate({
          target: [workflowExecutionSteps.tenantId, workflowExecutionSteps.idempotencyKey],
          set: {
            status: data.status,
            scheduledAt: data.scheduledAt ?? null,
            executedAt: data.executedAt ?? null,
            durationMs: data.durationMs ?? null,
            outputSummary: data.outputSummary ?? {},
            errorMessage: data.errorMessage ?? null,
            updatedAt: new Date(),
          },
        });
    });
  }

  private async getExistingStepStatus(
    tenantId: string,
    executionId: string,
    stepId: string,
  ): Promise<string | null> {
    const idempotencyKey = `wf:${executionId}:${stepId}`;
    return this.databaseService.runInTenantTransaction(tenantId, async (tx) => {
      const [row] = await tx
        .select({ status: workflowExecutionSteps.status })
        .from(workflowExecutionSteps)
        .where(eq(workflowExecutionSteps.idempotencyKey, idempotencyKey))
        .limit(1);
      return row?.status ?? null;
    });
  }

  private async checkWhatsappRateLimits(
    tenantId: string,
    channelId: string | null,
    contactId: string,
  ): Promise<{ allowed: boolean; reason?: string }> {
    try {
      if (channelId) {
        const chKey = `wf_wa_ch_rl:${tenantId}:${channelId}`;
        const chCount = await this.redisService.client.incr(chKey);
        if (chCount === 1) await this.redisService.client.expire(chKey, 60);
        if (chCount > CHANNEL_RL_MAX_PER_MIN) {
          return { allowed: false, reason: 'Batas rate-limit per menit channel tercapai' };
        }
      }
      const ctKey = `wf_wa_ct_rl:${tenantId}:${contactId}`;
      const ctCount = await this.redisService.client.incr(ctKey);
      if (ctCount === 1) await this.redisService.client.expire(ctKey, 300);
      if (ctCount > CONTACT_RL_MAX_PER_5MIN) {
        return { allowed: false, reason: 'Batas frekuensi pesan per kontak (5/5 menit) tercapai' };
      }
      return { allowed: true };
    } catch {
      return { allowed: true };
    }
  }

  private async runRemainingSteps(
    wf: typeof automationWorkflows.$inferSelect,
    execution: typeof workflowExecutions.$inferSelect,
    initialQueue: NormalizedWorkflowStep[],
  ): Promise<{ status: string; handedOver: boolean }> {
    const queue = [...initialQueue];
    const tenantId = execution.tenantId;
    const tenantInfo = await this.getTenantScheduleInfo(tenantId);
    const notes: string[] = [];
    let hasError = false;
    let handedOver = false;
    let executedStepsCount = 0;

    const ctxData = (execution.contextData ?? {}) as Record<string, unknown>;
    const contactRow = await this.databaseService.runInTenantTransaction(tenantId, async (tx) => {
      const [c] = await tx
        .select()
        .from(contacts)
        .where(eq(contacts.id, execution.contactId))
        .limit(1);
      return c ?? null;
    });

    const phone = String(ctxData.phone || contactRow?.phone || '').trim();
    const contactName = String(ctxData.contactName || contactRow?.name || '').trim();
    const templateVars: Record<string, string> = {
      name: contactName || 'Kak',
      nama: contactName || 'Kak',
      phone,
      order_code: String(ctxData.orderCode ?? execution.triggerPayload?.orderCode ?? ''),
      total: String(ctxData.totalAmount ?? execution.triggerPayload?.totalAmount ?? ''),
      tier: String(contactRow?.loyaltyTier ?? ''),
    };

    while (queue.length > 0) {
      if (executedStepsCount >= MAX_TOTAL_STEPS_PER_EXECUTION) {
        notes.push(`Dibatasi maks ${MAX_TOTAL_STEPS_PER_EXECUTION} langkah (anti-loop)`);
        break;
      }

      // Defensive Exit Condition check BEFORE every step
      const exitReason = await this.checkExitConditions(tenantId, wf, execution);
      if (exitReason) {
        await this.upsertStepStatus(tenantId, {
          executionId: execution.id,
          workflowId: wf.id,
          contactId: execution.contactId,
          stepId: `exit_${queue[0].stepId}`,
          stepType: 'exit_condition',
          stepLabel: 'Exit Condition Terpenuhi',
          status: 'exited',
          executedAt: new Date(),
          outputSummary: { reason: exitReason },
        });
        await this.markExecutionFinished(
          tenantId,
          execution.id,
          wf.id,
          execution.contactId,
          'exited',
          exitReason,
          [...notes, exitReason],
        );
        return { status: 'exited', handedOver };
      }

      const step = queue.shift()!;
      const stepId = step.stepId || `step_${executedStepsCount}`;
      const existingStatus = await this.getExistingStepStatus(tenantId, execution.id, stepId);

      // Idempotency: jangan ulangi langkah yang sudah selesai/dilewati
      if (existingStatus === 'executed' || existingStatus === 'skipped') {
        continue;
      }

      // Jika langkah adalah delay dan sudah pernah menunggu, berarti sekarang sudah waktunya lanjut!
      if (step.type === 'delay') {
        if (existingStatus === 'waiting') {
          await this.upsertStepStatus(tenantId, {
            executionId: execution.id,
            workflowId: wf.id,
            contactId: execution.contactId,
            stepId,
            stepType: 'delay',
            stepLabel: step.label || 'Jeda Waktu',
            status: 'executed',
            executedAt: new Date(),
            outputSummary: { resumedAt: new Date().toISOString() },
          });
          executedStepsCount++;
          continue;
        }

        const delayMs = computeDelayMs(step.config ?? {});
        let scheduledAt = new Date(Date.now() + delayMs);
        if (step.config?.respectBusinessHours === true) {
          scheduledAt = adjustToBusinessHours(
            scheduledAt,
            tenantInfo.timezone,
            tenantInfo.startHour,
            tenantInfo.endHour,
          );
        }

        const parkedSteps = [step, ...queue];
        await this.upsertStepStatus(tenantId, {
          executionId: execution.id,
          workflowId: wf.id,
          contactId: execution.contactId,
          stepId,
          stepType: 'delay',
          stepLabel: step.label || 'Jeda Waktu',
          status: 'waiting',
          scheduledAt,
          inputSummary: {
            durationValue: step.config?.durationValue,
            durationUnit: step.config?.durationUnit,
            respectBusinessHours: Boolean(step.config?.respectBusinessHours),
          },
        });

        await this.databaseService.runInTenantTransaction(tenantId, async (tx) => {
          await tx
            .update(workflowExecutions)
            .set({
              status: 'waiting',
              currentStepPath: parkedSteps as unknown as Array<Record<string, unknown>>,
              scheduledAt,
              lockedAt: null,
              lockedBy: null,
              updatedAt: new Date(),
            })
            .where(eq(workflowExecutions.id, execution.id));
        });

        await this.enqueueExecutionResume(tenantId, execution.id, stepId, scheduledAt, 'delay');
        return { status: 'waiting', handedOver };
      }

      const stepStartMs = Date.now();
      const cfg = (step.config ?? {}) as Record<string, unknown>;
      await this.upsertStepStatus(tenantId, {
        executionId: execution.id,
        workflowId: wf.id,
        contactId: execution.contactId,
        stepId,
        stepType: step.type,
        stepLabel: step.label || step.type,
        status: 'running',
      });

      try {
        if (step.type === 'condition') {
          const evalRes = await this.evaluateConditionNode(tenantId, execution, cfg, tenantInfo);
          const branch = evalRes.matched
            ? normalizeWorkflowSteps(step.thenActions, `${stepId}_then`)
            : normalizeWorkflowSteps(step.elseActions, `${stepId}_else`);
          if (branch.length > 0) {
            queue.unshift(...branch);
          }
          await this.upsertStepStatus(tenantId, {
            executionId: execution.id,
            workflowId: wf.id,
            contactId: execution.contactId,
            stepId,
            stepType: 'condition',
            stepLabel: step.label || 'Percabangan (If/Else)',
            status: 'executed',
            executedAt: new Date(),
            durationMs: Date.now() - stepStartMs,
            outputSummary: {
              branch: evalRes.matched ? 'then' : 'else',
              reason: evalRes.reason,
              nextStepsCount: branch.length,
            },
          });
          notes.push(`Kondisi -> ${evalRes.matched ? 'YA' : 'TIDAK'} (${evalRes.reason})`);
        } else if (step.type === 'add_tag') {
          const tag = String(cfg.tag ?? '').trim();
          if (!tag) {
            await this.upsertStepStatus(tenantId, {
              executionId: execution.id,
              workflowId: wf.id,
              contactId: execution.contactId,
              stepId,
              stepType: 'add_tag',
              status: 'skipped',
              executedAt: new Date(),
              durationMs: Date.now() - stepStartMs,
              outputSummary: { reason: 'Nama tag kosong' },
            });
          } else {
            const added = await this.databaseService.runInTenantTransaction(tenantId, async (tx) => {
              const [c] = await tx
                .select({ tags: contacts.tags })
                .from(contacts)
                .where(eq(contacts.id, execution.contactId))
                .limit(1);
              if (c?.tags?.includes(tag)) return false;
              await tx
                .update(contacts)
                .set({
                  tags: sql`CASE WHEN NOT (${tag} = ANY(tags)) THEN array_append(tags, ${tag}) ELSE tags END`,
                  updatedAt: new Date(),
                })
                .where(eq(contacts.id, execution.contactId));
              return true;
            });

            await this.upsertStepStatus(tenantId, {
              executionId: execution.id,
              workflowId: wf.id,
              contactId: execution.contactId,
              stepId,
              stepType: 'add_tag',
              status: 'executed',
              executedAt: new Date(),
              durationMs: Date.now() - stepStartMs,
              outputSummary: { tag, newlyAdded: added },
            });
            notes.push(`Tag "${tag}" ditambahkan`);

            if (added) {
              void this.handleExitEvent({
                tenantId,
                contactId: execution.contactId,
                eventType: 'tag_added',
                tag,
                excludeExecutionId: execution.id,
              });
              void this.emitEvent({
                tenantId,
                triggerType: 'tag_added',
                contactId: execution.contactId,
                conversationId: execution.conversationId,
                channelId: execution.channelId,
                phone,
                contactName,
                tag,
                executionDepth: (execution.executionDepth ?? 0) + 1,
                visitedWorkflowIds: execution.visitedWorkflowIds ?? [wf.id],
              });
            }
          }
        } else if (step.type === 'remove_tag') {
          const tag = String(cfg.tag ?? '').trim();
          if (tag) {
            await this.databaseService.runInTenantTransaction(tenantId, async (tx) => {
              await tx
                .update(contacts)
                .set({
                  tags: sql`array_remove(tags, ${tag})`,
                  updatedAt: new Date(),
                })
                .where(eq(contacts.id, execution.contactId));
            });
            await this.upsertStepStatus(tenantId, {
              executionId: execution.id,
              workflowId: wf.id,
              contactId: execution.contactId,
              stepId,
              stepType: 'remove_tag',
              status: 'executed',
              executedAt: new Date(),
              durationMs: Date.now() - stepStartMs,
              outputSummary: { tag },
            });
            notes.push(`Tag "${tag}" dihapus`);

            void this.emitEvent({
              tenantId,
              triggerType: 'tag_removed',
              contactId: execution.contactId,
              conversationId: execution.conversationId,
              channelId: execution.channelId,
              phone,
              contactName,
              tag,
              executionDepth: (execution.executionDepth ?? 0) + 1,
              visitedWorkflowIds: execution.visitedWorkflowIds ?? [wf.id],
            });
          } else {
            await this.upsertStepStatus(tenantId, {
              executionId: execution.id,
              workflowId: wf.id,
              contactId: execution.contactId,
              stepId,
              stepType: 'remove_tag',
              status: 'skipped',
              executedAt: new Date(),
              outputSummary: { reason: 'Nama tag kosong' },
            });
          }
        } else if (step.type === 'update_contact_field') {
          const field = String(cfg.field ?? '').trim();
          const value = interpolateTemplate(String(cfg.value ?? '').trim(), templateVars);
          if (field && value) {
            await this.databaseService.runInTenantTransaction(tenantId, async (tx) => {
              if (field === 'name') {
                await tx
                  .update(contacts)
                  .set({ name: value, updatedAt: new Date() })
                  .where(eq(contacts.id, execution.contactId));
              } else if (field === 'email') {
                await tx
                  .update(contacts)
                  .set({ email: value, updatedAt: new Date() })
                  .where(eq(contacts.id, execution.contactId));
              } else if (field === 'tag') {
                await tx
                  .update(contacts)
                  .set({
                    tags: sql`CASE WHEN NOT (${value} = ANY(tags)) THEN array_append(tags, ${value}) ELSE tags END`,
                    updatedAt: new Date(),
                  })
                  .where(eq(contacts.id, execution.contactId));
              } else {
                await tx
                  .update(contacts)
                  .set({
                    metadata: sql`COALESCE(metadata, '{}'::jsonb) || jsonb_build_object(${field}, ${value})`,
                    updatedAt: new Date(),
                  })
                  .where(eq(contacts.id, execution.contactId));
              }
            });
            await this.upsertStepStatus(tenantId, {
              executionId: execution.id,
              workflowId: wf.id,
              contactId: execution.contactId,
              stepId,
              stepType: 'update_contact_field',
              status: 'executed',
              executedAt: new Date(),
              durationMs: Date.now() - stepStartMs,
              outputSummary: { field, value: value.slice(0, 120) },
            });
            notes.push(`Field kontak "${field}" diperbarui`);
          } else {
            await this.upsertStepStatus(tenantId, {
              executionId: execution.id,
              workflowId: wf.id,
              contactId: execution.contactId,
              stepId,
              stepType: 'update_contact_field',
              status: 'skipped',
              executedAt: new Date(),
              outputSummary: { reason: 'Field atau nilai kosong' },
            });
          }
        } else if (step.type === 'set_ticket_priority') {
          const priority = String(cfg.priority ?? 'high');
          if (execution.conversationId) {
            await this.databaseService.runInTenantTransaction(tenantId, async (tx) => {
              await tx
                .update(conversations)
                .set({ ticketPriority: priority, updatedAt: new Date() })
                .where(eq(conversations.id, execution.conversationId!));
            });
            await this.upsertStepStatus(tenantId, {
              executionId: execution.id,
              workflowId: wf.id,
              contactId: execution.contactId,
              stepId,
              stepType: 'set_ticket_priority',
              status: 'executed',
              executedAt: new Date(),
              durationMs: Date.now() - stepStartMs,
              outputSummary: { priority },
            });
            notes.push(`Prioritas tiket -> ${priority}`);
          } else {
            await this.upsertStepStatus(tenantId, {
              executionId: execution.id,
              workflowId: wf.id,
              contactId: execution.contactId,
              stepId,
              stepType: 'set_ticket_priority',
              status: 'skipped',
              executedAt: new Date(),
              outputSummary: { reason: 'Tidak ada percakapan aktif' },
            });
          }
        } else if (step.type === 'assign_agent') {
          const agentId = String(cfg.agentId ?? '').trim();
          const team = String(cfg.team ?? '').trim();
          const notifyCustomer = cfg.notifyCustomer === true;
          const assignMode = agentId ? 'agent' : team ? 'team' : 'unassigned';

          if (execution.conversationId && execution.channelId && phone) {
            await this.handoverService.requestHandover({
              tenantId,
              conversationId: execution.conversationId,
              phone,
              channelId: execution.channelId,
              contactId: execution.contactId,
              reason: `Alih tugas otomatis dari Workflow "${wf.name}"`,
              notifyCustomer,
              assignMode,
              assignedAgentId: agentId || null,
              assignedTeam: team || null,
              suppressWorkflowEvent: true,
            });
            handedOver = true;
            await this.upsertStepStatus(tenantId, {
              executionId: execution.id,
              workflowId: wf.id,
              contactId: execution.contactId,
              stepId,
              stepType: 'assign_agent',
              status: 'executed',
              executedAt: new Date(),
              durationMs: Date.now() - stepStartMs,
              outputSummary: { assignMode, agentId: agentId || null, team: team || null },
            });
            notes.push(
              agentId
                ? 'Diserahkan ke agen (bot dihentikan)'
                : team
                  ? `Diserahkan ke tim "${team}" (bot dihentikan)`
                  : 'Masuk antrean Open/Unassigned (bot dihentikan)',
            );
            break;
          } else {
            await this.upsertStepStatus(tenantId, {
              executionId: execution.id,
              workflowId: wf.id,
              contactId: execution.contactId,
              stepId,
              stepType: 'assign_agent',
              status: 'skipped',
              executedAt: new Date(),
              outputSummary: { reason: 'Data percakapan/channel/nomor HP tidak tersedia' },
            });
          }
        } else if (step.type === 'create_deal') {
          const title = interpolateTemplate(
            String(cfg.title ?? 'Prospek Otomatis'),
            templateVars,
          );
          await this.databaseService.runInTenantTransaction(tenantId, async (tx) => {
            await tx.insert(salesDeals).values({
              tenantId,
              contactId: execution.contactId,
              title,
              stage: String(cfg.stage ?? 'new'),
              notes: `Dibuat otomatis oleh Workflow "${wf.name}"`,
            });
          });
          await this.upsertStepStatus(tenantId, {
            executionId: execution.id,
            workflowId: wf.id,
            contactId: execution.contactId,
            stepId,
            stepType: 'create_deal',
            status: 'executed',
            executedAt: new Date(),
            durationMs: Date.now() - stepStartMs,
            outputSummary: { title, stage: String(cfg.stage ?? 'new') },
          });
          notes.push(`Deal "${title}" dibuat`);
        } else if (step.type === 'add_loyalty_points') {
          const pts = Math.max(0, Math.round(Number(cfg.points ?? 0)));
          if (!this.loyaltyService || pts <= 0) {
            await this.upsertStepStatus(tenantId, {
              executionId: execution.id,
              workflowId: wf.id,
              contactId: execution.contactId,
              stepId,
              stepType: 'add_loyalty_points',
              status: 'skipped',
              executedAt: new Date(),
              outputSummary: { reason: pts <= 0 ? 'Jumlah poin harus > 0' : 'Layanan loyalty tidak tersedia' },
            });
          } else {
            const res = await this.loyaltyService.earnPoints(tenantId, {
              contactId: execution.contactId,
              overridePoints: pts,
              skipMultiplier: true,
              txType: 'bonus_interaction',
              source: 'worker',
              idempotencyKey: `wf_step:${execution.id}:${stepId}`,
              note: String(cfg.note ?? `Bonus otomatis dari Workflow "${wf.name}"`),
            });
            await this.upsertStepStatus(tenantId, {
              executionId: execution.id,
              workflowId: wf.id,
              contactId: execution.contactId,
              stepId,
              stepType: 'add_loyalty_points',
              status: 'executed',
              executedAt: new Date(),
              durationMs: Date.now() - stepStartMs,
              outputSummary: { points: pts, balanceAfter: res.balanceAfter },
            });
            notes.push(`+${pts} poin loyalty`);
          }
        } else if (step.type === 'redeem_loyalty_points') {
          const pts = Math.max(0, Math.round(Number(cfg.points ?? 0)));
          if (!this.loyaltyService || pts <= 0) {
            await this.upsertStepStatus(tenantId, {
              executionId: execution.id,
              workflowId: wf.id,
              contactId: execution.contactId,
              stepId,
              stepType: 'redeem_loyalty_points',
              status: 'skipped',
              executedAt: new Date(),
              outputSummary: { reason: pts <= 0 ? 'Jumlah poin harus > 0' : 'Layanan loyalty tidak tersedia' },
            });
          } else {
            await this.loyaltyService.adjustPoints(
              tenantId,
              { userId: null, email: 'workflow@system' },
              {
                contactId: execution.contactId,
                pointsDelta: -pts,
                note: String(cfg.note ?? `Penukaran/pengurangan poin dari Workflow "${wf.name}"`),
                idempotencyKey: `wf_step:${execution.id}:${stepId}`,
                source: 'worker',
                txType: 'redeem_reward',
              },
            );
            await this.upsertStepStatus(tenantId, {
              executionId: execution.id,
              workflowId: wf.id,
              contactId: execution.contactId,
              stepId,
              stepType: 'redeem_loyalty_points',
              status: 'executed',
              executedAt: new Date(),
              durationMs: Date.now() - stepStartMs,
              outputSummary: { pointsDeducted: pts },
            });
            notes.push(`-${pts} poin loyalty`);
          }
        } else if (step.type === 'send_whatsapp') {
          const bypassOptOut = cfg.bypassOptOut === true;
          const sendMode = String(cfg.mode ?? 'text').toLowerCase();
          const msgRaw = String(cfg.message ?? '').trim();
          const templateName = String(cfg.templateName ?? '').trim();

          if (!phone) {
            await this.upsertStepStatus(tenantId, {
              executionId: execution.id,
              workflowId: wf.id,
              contactId: execution.contactId,
              stepId,
              stepType: 'send_whatsapp',
              status: 'skipped',
              executedAt: new Date(),
              outputSummary: { reason: 'Kontak tidak memiliki nomor WhatsApp' },
            });
          } else if (
            !bypassOptOut &&
            contactRow &&
            (!contactRow.isActive || contactRow.optInBroadcast === false || contactRow.optOutAt !== null)
          ) {
            await this.upsertStepStatus(tenantId, {
              executionId: execution.id,
              workflowId: wf.id,
              contactId: execution.contactId,
              stepId,
              stepType: 'send_whatsapp',
              status: 'skipped',
              executedAt: new Date(),
              durationMs: Date.now() - stepStartMs,
              outputSummary: {
                reason: 'Kontak tidak aktif atau telah berhenti berlangganan (opt-out)',
              },
            });
            notes.push('Pesan WA dilewati (opt-out/nonaktif)');
          } else {
            // Check rate limit; if temporarily full, reschedule persistently +60s
            const rl = await this.checkWhatsappRateLimits(
              tenantId,
              execution.channelId,
              execution.contactId,
            );
            if (!rl.allowed) {
              const retryAt = new Date(Date.now() + 60_000);
              const parkedSteps = [step, ...queue];
              await this.upsertStepStatus(tenantId, {
                executionId: execution.id,
                workflowId: wf.id,
                contactId: execution.contactId,
                stepId,
                stepType: 'send_whatsapp',
                status: 'waiting',
                scheduledAt: retryAt,
                outputSummary: { reason: rl.reason },
              });
              await this.databaseService.runInTenantTransaction(tenantId, async (tx) => {
                await tx
                  .update(workflowExecutions)
                  .set({
                    status: 'waiting',
                    currentStepPath: parkedSteps as unknown as Array<Record<string, unknown>>,
                    scheduledAt: retryAt,
                    lockedAt: null,
                    lockedBy: null,
                    updatedAt: new Date(),
                  })
                  .where(eq(workflowExecutions.id, execution.id));
              });
              await this.enqueueExecutionResume(tenantId, execution.id, stepId, retryAt, 'rate_limit');
              return { status: 'waiting', handedOver };
            }

            const renderedText = interpolateTemplate(msgRaw, templateVars);
            if (sendMode === 'template' && templateName) {
              const templateVarsArr = Array.isArray(cfg.templateVariables)
                ? cfg.templateVariables.map((v) => interpolateTemplate(String(v ?? ''), templateVars))
                : String(cfg.templateVariables ?? '')
                    .split(',')
                    .map((s) => s.trim())
                    .filter(Boolean)
                    .map((v) => interpolateTemplate(v, templateVars));

              await this.channelRouter.sendMessage({
                tenantId,
                purpose: RoutingPurpose.CS_SUPPORT,
                recipientPhone: phone,
                preferredChannelId: execution.channelId ?? undefined,
                text: renderedText || `Template: ${templateName}`,
                templateName,
                templateVariables: templateVarsArr,
                metaTemplate: {
                  name: templateName,
                  language: String(cfg.templateLanguage ?? 'id'),
                },
                idempotencyKey: `wf:${execution.id}:${stepId}`,
              });
            } else if (renderedText) {
              await this.channelRouter.sendMessage({
                tenantId,
                purpose: RoutingPurpose.CS_SUPPORT,
                recipientPhone: phone,
                preferredChannelId: execution.channelId ?? undefined,
                text: renderedText,
                idempotencyKey: `wf:${execution.id}:${stepId}`,
              });
            }

            await this.upsertStepStatus(tenantId, {
              executionId: execution.id,
              workflowId: wf.id,
              contactId: execution.contactId,
              stepId,
              stepType: 'send_whatsapp',
              status: 'executed',
              executedAt: new Date(),
              durationMs: Date.now() - stepStartMs,
              outputSummary: {
                mode: sendMode,
                templateName: templateName || null,
                preview: renderedText.slice(0, 120),
              },
            });
            notes.push('Pesan otomatis terkirim');
          }
        } else if (step.type === 'call_webhook') {
          const url = String(cfg.url ?? '').trim();
          if (!url) {
            await this.upsertStepStatus(tenantId, {
              executionId: execution.id,
              workflowId: wf.id,
              contactId: execution.contactId,
              stepId,
              stepType: 'call_webhook',
              status: 'skipped',
              executedAt: new Date(),
              outputSummary: { reason: 'URL webhook kosong' },
            });
          } else {
            const secretHeaders = this.decryptWorkflowHeaders(wf.encryptedSecrets);
            const res = await safeOutboundFetch(url, {
              method: 'POST',
              headers: {
                'Content-Type': 'application/json',
                'X-Idempotency-Key': `wf:${execution.id}:${stepId}`,
                ...secretHeaders,
              },
              body: JSON.stringify({
                workflowId: wf.id,
                workflowName: wf.name,
                executionId: execution.id,
                stepId,
                tenantId,
                conversationId: execution.conversationId,
                contactId: execution.contactId,
                phone,
                triggerType: execution.triggerType,
                payload: execution.triggerPayload,
              }),
              timeoutMs: 8000,
              maxRedirects: 2,
            });
            if (res.ok) {
              await this.upsertStepStatus(tenantId, {
                executionId: execution.id,
                workflowId: wf.id,
                contactId: execution.contactId,
                stepId,
                stepType: 'call_webhook',
                status: 'executed',
                executedAt: new Date(),
                durationMs: Date.now() - stepStartMs,
                outputSummary: { httpStatus: res.status },
              });
              notes.push(`Webhook dipanggil (HTTP ${res.status})`);
            } else {
              hasError = true;
              await this.upsertStepStatus(tenantId, {
                executionId: execution.id,
                workflowId: wf.id,
                contactId: execution.contactId,
                stepId,
                stepType: 'call_webhook',
                status: 'failed',
                executedAt: new Date(),
                durationMs: Date.now() - stepStartMs,
                errorMessage: `Webhook merespons HTTP ${res.status}`,
                outputSummary: { httpStatus: res.status },
              });
              notes.push(`Webhook merespons HTTP ${res.status}`);
            }
          }
        }
      } catch (err) {
        hasError = true;
        const msg = err instanceof Error ? err.message : 'Error tidak dikenal';
        await this.upsertStepStatus(tenantId, {
          executionId: execution.id,
          workflowId: wf.id,
          contactId: execution.contactId,
          stepId,
          stepType: step.type,
          status: 'failed',
          executedAt: new Date(),
          durationMs: Date.now() - stepStartMs,
          errorMessage: msg.slice(0, 500),
        });
        notes.push(`Langkah ${step.type} gagal: ${msg.slice(0, 120)}`);
      }

      executedStepsCount++;
    }

    const finalStatus = hasError ? 'failed' : 'completed';
    await this.markExecutionFinished(
      tenantId,
      execution.id,
      wf.id,
      execution.contactId,
      finalStatus,
      null,
      notes,
    );

    return { status: finalStatus, handedOver };
  }

  private async markExecutionFinished(
    tenantId: string,
    executionId: string,
    workflowId: string,
    contactId: string,
    status: 'completed' | 'exited' | 'failed' | 'cancelled',
    exitReason: string | null,
    notes: string[],
  ): Promise<void> {
    const legacyStatus =
      status === 'completed' || status === 'exited' ? 'success' : 'failed';
    const summary = notes.join(' • ') || exitReason || 'Selesai';

    await this.databaseService.runInTenantTransaction(tenantId, async (tx) => {
      await tx
        .update(workflowExecutions)
        .set({
          status,
          exitReason,
          currentStepPath: [],
          scheduledAt: null,
          lockedAt: null,
          lockedBy: null,
          completedAt: new Date(),
          updatedAt: new Date(),
        })
        .where(eq(workflowExecutions.id, executionId));

      await tx.insert(automationWorkflowLogs).values({
        tenantId,
        workflowId,
        contactId,
        status: legacyStatus,
        summary,
      });

      await tx
        .update(automationWorkflows)
        .set({
          runsCount: sql`${automationWorkflows.runsCount} + 1`,
          lastRunAt: new Date(),
          updatedAt: new Date(),
        })
        .where(eq(automationWorkflows.id, workflowId));
    });
  }

  async handleExitEvent(params: {
    tenantId: string;
    contactId: string;
    conversationId?: string | null;
    eventType: WorkflowExitEventType;
    tag?: string;
    orderId?: string | null;
    excludeExecutionId?: string;
  }): Promise<number> {
    const targetConditionType =
      params.eventType === 'contact_replied'
        ? 'on_contact_reply'
        : params.eventType === 'order_paid'
          ? 'on_order_paid'
          : params.eventType === 'tag_added'
            ? 'on_tag_added'
            : 'on_handover';

    const reasonText =
      params.eventType === 'contact_replied'
        ? 'Berhenti otomatis: pelanggan sudah membalas chat.'
        : params.eventType === 'order_paid'
          ? 'Berhenti otomatis: pesanan sudah dibayar lunas.'
          : params.eventType === 'tag_added'
            ? `Berhenti otomatis: kontak menerima tag "${params.tag ?? ''}".`
            : 'Berhenti otomatis: percakapan dialihkan ke Admin/CS.';

    const exitedList: Array<{ id: string; pendingStepId?: string }> = [];

    await this.databaseService.runInTenantTransaction(params.tenantId, async (tx) => {
      const activeExecs = await tx
        .select({
          exec: workflowExecutions,
          exitConditions: automationWorkflows.exitConditions,
        })
        .from(workflowExecutions)
        .innerJoin(automationWorkflows, eq(workflowExecutions.workflowId, automationWorkflows.id))
        .where(
          and(
            eq(workflowExecutions.contactId, params.contactId),
            inArray(workflowExecutions.status, ['queued', 'waiting']),
          ),
        );

      for (const row of activeExecs) {
        if (params.excludeExecutionId && row.exec.id === params.excludeExecutionId) continue;
        const conditions = (Array.isArray(row.exitConditions)
          ? row.exitConditions
          : []) as WorkflowExitCondition[];

        const matched = conditions.some((c) => {
          if (c.type !== targetConditionType) return false;
          if (targetConditionType === 'on_tag_added' && c.tag?.trim()) {
            return c.tag.trim().toLowerCase() === String(params.tag ?? '').trim().toLowerCase();
          }
          return true;
        });

        if (!matched) continue;

        const pathArr = Array.isArray(row.exec.currentStepPath)
          ? row.exec.currentStepPath
          : [];
        const pendingStepId =
          pathArr.length > 0 && typeof (pathArr[0] as Record<string, unknown>).stepId === 'string'
            ? String((pathArr[0] as Record<string, unknown>).stepId)
            : undefined;

        await tx
          .update(workflowExecutions)
          .set({
            status: 'exited',
            exitReason: reasonText,
            currentStepPath: [],
            scheduledAt: null,
            lockedAt: null,
            lockedBy: null,
            completedAt: new Date(),
            updatedAt: new Date(),
          })
          .where(eq(workflowExecutions.id, row.exec.id));

        await tx
          .insert(workflowExecutionSteps)
          .values({
            tenantId: params.tenantId,
            executionId: row.exec.id,
            workflowId: row.exec.workflowId,
            contactId: row.exec.contactId,
            stepId: `exit_${Date.now()}`,
            stepType: 'exit_condition',
            stepLabel: 'Exit Condition Terpenuhi',
            idempotencyKey: `wf:${row.exec.id}:exit_${params.eventType}`,
            status: 'exited',
            executedAt: new Date(),
            outputSummary: { reason: reasonText },
          })
          .onConflictDoNothing();

        await tx.insert(automationWorkflowLogs).values({
          tenantId: params.tenantId,
          workflowId: row.exec.workflowId,
          contactId: row.exec.contactId,
          status: 'success',
          summary: reasonText,
        });

        exitedList.push({ id: row.exec.id, pendingStepId });
      }
    });

    for (const item of exitedList) {
      await this.removePendingJob(item.id, item.pendingStepId);
    }

    return exitedList.length;
  }

  async cancelExecution(
    tenantId: string,
    workflowId: string,
    executionId: string,
    reason = 'Dibatalkan manual oleh admin.',
  ): Promise<boolean> {
    const cancelled = await this.databaseService.runInTenantTransaction(tenantId, async (tx) => {
      const [existing] = await tx
        .select()
        .from(workflowExecutions)
        .where(
          and(
            eq(workflowExecutions.id, executionId),
            eq(workflowExecutions.workflowId, workflowId),
            inArray(workflowExecutions.status, ['queued', 'waiting', 'running']),
          ),
        )
        .limit(1);
      if (!existing) return null;

      await tx
        .update(workflowExecutions)
        .set({
          status: 'cancelled',
          exitReason: reason,
          currentStepPath: [],
          scheduledAt: null,
          lockedAt: null,
          lockedBy: null,
          completedAt: new Date(),
          updatedAt: new Date(),
        })
        .where(eq(workflowExecutions.id, executionId));

      return existing;
    });

    if (!cancelled) return false;
    const pathArr = Array.isArray(cancelled.currentStepPath) ? cancelled.currentStepPath : [];
    const pendingStepId =
      pathArr.length > 0 && typeof (pathArr[0] as Record<string, unknown>).stepId === 'string'
        ? String((pathArr[0] as Record<string, unknown>).stepId)
        : undefined;
    await this.removePendingJob(executionId, pendingStepId);
    return true;
  }

  async cancelWorkflowWaitingExecutions(
    tenantId: string,
    workflowId: string,
    reason = 'Workflow dihapus oleh admin.',
  ): Promise<number> {
    const rows = await this.databaseService.runInTenantTransaction(tenantId, async (tx) => {
      return tx
        .update(workflowExecutions)
        .set({
          status: 'cancelled',
          exitReason: reason,
          currentStepPath: [],
          scheduledAt: null,
          lockedAt: null,
          lockedBy: null,
          completedAt: new Date(),
          updatedAt: new Date(),
        })
        .where(
          and(
            eq(workflowExecutions.workflowId, workflowId),
            inArray(workflowExecutions.status, ['queued', 'waiting']),
          ),
        )
        .returning({ id: workflowExecutions.id });
    });
    return rows.length;
  }

  async getRecentExecutions(
    tenantId: string,
    workflowId: string,
    options?: { status?: string; search?: string; limit?: number },
  ) {
    const limit = Math.min(Math.max(options?.limit ?? 50, 1), 100);
    return this.databaseService.runInTenantTransaction(tenantId, async (tx) => {
      const conditions = [eq(workflowExecutions.workflowId, workflowId)];
      if (options?.status && options.status !== 'all') {
        conditions.push(eq(workflowExecutions.status, options.status));
      }
      const rows = await tx
        .select({
          id: workflowExecutions.id,
          workflowId: workflowExecutions.workflowId,
          contactId: workflowExecutions.contactId,
          conversationId: workflowExecutions.conversationId,
          triggerType: workflowExecutions.triggerType,
          status: workflowExecutions.status,
          exitReason: workflowExecutions.exitReason,
          scheduledAt: workflowExecutions.scheduledAt,
          attemptCount: workflowExecutions.attemptCount,
          executionDepth: workflowExecutions.executionDepth,
          startedAt: workflowExecutions.startedAt,
          completedAt: workflowExecutions.completedAt,
          createdAt: workflowExecutions.createdAt,
          contactName: contacts.name,
          contactPhone: contacts.phone,
        })
        .from(workflowExecutions)
        .leftJoin(contacts, eq(workflowExecutions.contactId, contacts.id))
        .where(and(...conditions))
        .orderBy(desc(workflowExecutions.createdAt))
        .limit(limit);

      const q = options?.search?.trim().toLowerCase();
      if (!q) return rows;
      return rows.filter(
        (r) =>
          (r.contactName ?? '').toLowerCase().includes(q) ||
          (r.contactPhone ?? '').toLowerCase().includes(q) ||
          (r.exitReason ?? '').toLowerCase().includes(q),
      );
    });
  }

  async getExecutionSteps(tenantId: string, workflowId: string, executionId: string) {
    return this.databaseService.runInTenantTransaction(tenantId, async (tx) => {
      return tx
        .select()
        .from(workflowExecutionSteps)
        .where(
          and(
            eq(workflowExecutionSteps.workflowId, workflowId),
            eq(workflowExecutionSteps.executionId, executionId),
          ),
        )
        .orderBy(workflowExecutionSteps.createdAt);
    });
  }
}
