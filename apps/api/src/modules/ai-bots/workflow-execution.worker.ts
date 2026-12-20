import { randomUUID } from 'node:crypto';
import { Injectable, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Cron, CronExpression } from '@nestjs/schedule';
import { Worker } from 'bullmq';
import { and, eq, isNull, lte, sql } from 'drizzle-orm';
import { PinoLogger } from 'nestjs-pino';
import { QUEUE_WORKFLOW_EXECUTIONS } from '@crm/shared';
import { DatabaseService } from '../../database/database.service';
import {
  automationWorkflows,
  contacts,
  conversations,
  messages,
  tenants,
  workflowExecutions,
} from '../../database/schema';
import { RedisService } from '../redis/redis.service';
import {
  WorkflowEngineService,
  type WorkflowResumeJobPayload,
} from './workflow-engine.service';

const SWEEPER_LOCK_KEY = 'cron_lock:workflow_execution_sweeper';
const RELEASE_LOCK_LUA = `
if redis.call("get", KEYS[1]) == ARGV[1] then
  return redis.call("del", KEYS[1])
else
  return 0
end
`;
const MAX_RECOVERY_ATTEMPTS = 5;

function getWibClock(date: Date): { hour: number; dayOfWeek: number; ymd: string } {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: 'Asia/Jakarta',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    weekday: 'short',
    hour: '2-digit',
    hour12: false,
  }).formatToParts(date);

  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? '';
  const dayMap: Record<string, number> = {
    Sun: 0,
    Mon: 1,
    Tue: 2,
    Wed: 3,
    Thu: 4,
    Fri: 5,
    Sat: 6,
  };
  const rawHour = Number(get('hour') || 0);
  return {
    hour: rawHour === 24 ? 0 : rawHour,
    dayOfWeek: dayMap[get('weekday')] ?? date.getUTCDay(),
    ymd: `${get('year')}-${get('month')}-${get('day')}`,
  };
}

@Injectable()
export class WorkflowExecutionWorker implements OnModuleInit, OnModuleDestroy {
  private worker?: Worker<WorkflowResumeJobPayload>;
  private shuttingDown = false;
  private activeSweepPromise: Promise<void> | null = null;
  private readonly workerId = `wf-worker-${process.pid}-${randomUUID().slice(0, 6)}`;

  constructor(
    private readonly configService: ConfigService,
    private readonly databaseService: DatabaseService,
    private readonly workflowEngine: WorkflowEngineService,
    private readonly redisService: RedisService,
    private readonly logger: PinoLogger,
  ) {
    this.logger.setContext(WorkflowExecutionWorker.name);
  }

  onModuleInit(): void {
    this.worker = new Worker<WorkflowResumeJobPayload>(
      QUEUE_WORKFLOW_EXECUTIONS,
      async (job) => {
        if (this.shuttingDown) return;
        const { tenantId, executionId } = job.data;
        if (!tenantId || !executionId) return;
        await this.workflowEngine.processExecutionById(tenantId, executionId, this.workerId);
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
        concurrency: 4,
      },
    );

    this.worker.on('failed', (job, err) => {
      this.logger.warn(
        {
          jobId: job?.id,
          tenantId: job?.data?.tenantId,
          executionId: job?.data?.executionId,
          error: err.message,
        },
        'Workflow execution job failed',
      );
    });

    this.logger.info({ workerId: this.workerId }, 'WorkflowExecutionWorker initialized');
  }

  @Cron(CronExpression.EVERY_MINUTE)
  async sweepDueAndStuckExecutions(): Promise<void> {
    if (this.shuttingDown || this.activeSweepPromise) return;

    const task = this.runSweepCycle().finally(() => {
      this.activeSweepPromise = null;
    });
    this.activeSweepPromise = task;
    await task;
  }

  private async runSweepCycle(): Promise<void> {
    const lockToken = randomUUID();
    try {
      const acquired = await this.redisService.client.set(
        SWEEPER_LOCK_KEY,
        lockToken,
        'EX',
        50,
        'NX',
      );
      if (acquired !== 'OK') return;
    } catch {
      // Fail-open when Redis briefly unavailable; DB locking keeps runs atomic
    }

    try {
      const activeTenants = await this.databaseService.db
        .select({ id: tenants.id })
        .from(tenants)
        .where(eq(tenants.isActive, true));

      const now = new Date();
      for (const tenant of activeTenants) {
        if (this.shuttingDown) break;
        await this.recoverAndDispatchTenant(tenant.id, now);
        await this.runScheduledTriggersForTenant(tenant.id, now);
        await this.runNoReplyTimeoutTriggersForTenant(tenant.id, now);
      }
    } catch (err) {
      this.logger.warn(
        { error: err instanceof Error ? err.message : 'sweeper_error' },
        'Workflow execution sweeper encountered an error',
      );
    } finally {
      await this.redisService.client
        .eval(RELEASE_LOCK_LUA, 1, SWEEPER_LOCK_KEY, lockToken)
        .catch(() => null);
    }
  }

  private async recoverAndDispatchTenant(tenantId: string, now: Date): Promise<void> {
    try {
      const staleCutoff = new Date(now.getTime() - 5 * 60_000);

      // 1. Stuck execution recovery (aman pasca Docker crash/restart)
      await this.databaseService.runInTenantTransaction(tenantId, async (tx) => {
        // Tandai failed bila sudah melewati batas recovery
        await tx
          .update(workflowExecutions)
          .set({
            status: 'failed',
            exitReason: `Melewati batas ${MAX_RECOVERY_ATTEMPTS}x percobaan recovery otomatis.`,
            lockedAt: null,
            lockedBy: null,
            completedAt: now,
            updatedAt: now,
          })
          .where(
            and(
              eq(workflowExecutions.status, 'running'),
              lte(workflowExecutions.lockedAt, staleCutoff),
              sql`${workflowExecutions.attemptCount} >= ${MAX_RECOVERY_ATTEMPTS}`,
            ),
          );

        // Kembalikan execution macet (< MAX_RECOVERY_ATTEMPTS) ke waiting agar segera dilanjutkan
        await tx
          .update(workflowExecutions)
          .set({
            status: 'waiting',
            scheduledAt: now,
            lockedAt: null,
            lockedBy: null,
            updatedAt: now,
          })
          .where(
            and(
              eq(workflowExecutions.status, 'running'),
              lte(workflowExecutions.lockedAt, staleCutoff),
              sql`${workflowExecutions.attemptCount} < ${MAX_RECOVERY_ATTEMPTS}`,
            ),
          );
      });

      // 2. Dispatch due waiting/queued executions to BullMQ worker pool (non-blocking sweeper)
      const dueList = await this.databaseService.runInTenantTransaction(tenantId, async (tx) => {
        return tx
          .select({ id: workflowExecutions.id })
          .from(workflowExecutions)
          .where(
            and(
              sql`${workflowExecutions.status} IN ('queued', 'waiting')`,
              sql`(${workflowExecutions.scheduledAt} IS NULL OR ${workflowExecutions.scheduledAt} <= ${now})`,
            ),
          )
          .limit(100);
      });

      const sweepBucket = Math.floor(now.getTime() / 60_000);
      for (const item of dueList) {
        if (this.shuttingDown) break;
        await this.workflowEngine.enqueueExecutionResume(
          tenantId,
          item.id,
          `sweep_${sweepBucket}`,
          now,
          'sweep',
        );
      }
    } catch (err) {
      // Abaikan bila tabel belum dimigrasikan pada environment tertentu
      const msg = err instanceof Error ? err.message : '';
      if (!msg.includes('does not exist')) {
        this.logger.warn(
          { tenantId, error: msg },
          'Workflow tenant recovery sweep error',
        );
      }
    }
  }

  private async runScheduledTriggersForTenant(tenantId: string, now: Date): Promise<void> {
    try {
      const scheduledWorkflows = await this.databaseService.runInTenantTransaction(
        tenantId,
        async (tx) => {
          return tx
            .select()
            .from(automationWorkflows)
            .where(
              and(
                eq(automationWorkflows.isActive, true),
                isNull(automationWorkflows.deletedAt),
                eq(automationWorkflows.triggerType, 'scheduled'),
              ),
            );
        },
      );

      if (scheduledWorkflows.length === 0) return;

      const wib = getWibClock(now);
      for (const wf of scheduledWorkflows) {
        const cfg = (wf.triggerConfig ?? {}) as Record<string, unknown>;
        const targetHour = Number(cfg.scheduleHour ?? 9);
        const scheduleDays = Array.isArray(cfg.scheduleDays)
          ? (cfg.scheduleDays as unknown[]).map((d) => Number(d)).filter((n) => Number.isInteger(n))
          : null;

        if (wib.hour !== targetHour) continue;
        if (scheduleDays && scheduleDays.length > 0 && !scheduleDays.includes(wib.dayOfWeek)) {
          continue;
        }

        const dedupKey = `wf_sched_run:${tenantId}:${wf.id}:${wib.ymd}:${wib.hour}`;
        const firstToday = await this.redisService.client
          .set(dedupKey, '1', 'EX', 86400 * 2, 'NX')
          .catch(() => null);
        if (firstToday !== 'OK') continue;

        const targetTag = String(cfg.targetTag ?? '').trim();
        const maxContacts = Math.min(Math.max(Number(cfg.maxContacts ?? 50), 1), 200);

        const targetContacts = await this.databaseService.runInTenantTransaction(
          tenantId,
          async (tx) => {
            return tx
              .select({
                id: contacts.id,
                name: contacts.name,
                phone: contacts.phone,
              })
              .from(contacts)
              .where(
                and(
                  eq(contacts.isActive, true),
                  isNull(contacts.deletedAt),
                  targetTag ? sql`${targetTag} = ANY(${contacts.tags})` : sql`TRUE`,
                ),
              )
              .limit(maxContacts);
          },
        );

        for (const c of targetContacts) {
          if (this.shuttingDown) break;
          await this.workflowEngine.emitEvent({
            tenantId,
            triggerType: 'scheduled',
            workflowIdFilter: wf.id,
            contactId: c.id,
            phone: c.phone,
            contactName: c.name,
            triggerPayload: { scheduledDate: wib.ymd, scheduledHour: wib.hour },
          });
        }
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : '';
      if (!msg.includes('does not exist')) {
        this.logger.warn({ tenantId, error: msg }, 'Scheduled workflow trigger runner error');
      }
    }
  }

  private async runNoReplyTimeoutTriggersForTenant(tenantId: string, now: Date): Promise<void> {
    try {
      const noReplyWorkflows = await this.databaseService.runInTenantTransaction(
        tenantId,
        async (tx) => {
          return tx
            .select()
            .from(automationWorkflows)
            .where(
              and(
                eq(automationWorkflows.isActive, true),
                isNull(automationWorkflows.deletedAt),
                eq(automationWorkflows.triggerType, 'no_reply_timeout'),
              ),
            );
        },
      );

      if (noReplyWorkflows.length === 0) return;

      for (const wf of noReplyWorkflows) {
        if (this.shuttingDown) break;
        const cfg = (wf.triggerConfig ?? {}) as Record<string, unknown>;
        const rawMinutes =
          cfg.timeoutMinutes !== undefined
            ? Number(cfg.timeoutMinutes)
            : Number(cfg.timeoutHours ?? 4) * 60;
        const timeoutMinutes = Math.min(Math.max(Number.isFinite(rawMinutes) ? rawMinutes : 240, 15), 10_080);
        const cutoff = new Date(now.getTime() - timeoutMinutes * 60_000);
        const maxLookback = new Date(now.getTime() - Math.min(timeoutMinutes * 4, 7 * 24 * 60) * 60_000);

        const candidates = await this.databaseService.runInTenantTransaction(
          tenantId,
          async (tx) => {
            return tx
              .select({
                conversationId: conversations.id,
                contactId: conversations.contactId,
                channelId: conversations.channelId,
                lastMessageAt: conversations.lastMessageAt,
                contactName: contacts.name,
                contactPhone: contacts.phone,
                optInBroadcast: contacts.optInBroadcast,
                optOutAt: contacts.optOutAt,
              })
              .from(conversations)
              .innerJoin(contacts, eq(conversations.contactId, contacts.id))
              .where(
                and(
                  sql`${conversations.ticketStatus} <> 'resolved'`,
                  lte(conversations.lastMessageAt, cutoff),
                  sql`${conversations.lastMessageAt} >= ${maxLookback}`,
                  eq(contacts.isActive, true),
                  isNull(contacts.deletedAt),
                  eq(contacts.optInBroadcast, true),
                  isNull(contacts.optOutAt),
                ),
              )
              .limit(30);
          },
        );

        for (const conv of candidates) {
          if (this.shuttingDown) break;
          const [lastMsg] = await this.databaseService.runInTenantTransaction(
            tenantId,
            async (tx) => {
              return tx
                .select({ id: messages.id, direction: messages.direction, createdAt: messages.createdAt })
                .from(messages)
                .where(eq(messages.conversationId, conv.conversationId))
                .orderBy(sql`${messages.createdAt} DESC`)
                .limit(1);
            },
          );

          if (!lastMsg || lastMsg.direction !== 'outbound') continue;

          const dedupKey = `wf_noreply:${tenantId}:${wf.id}:${conv.conversationId}:${lastMsg.id}`;
          const firstTrigger = await this.redisService.client
            .set(dedupKey, '1', 'EX', 86400 * 7, 'NX')
            .catch(() => null);
          if (firstTrigger !== 'OK') continue;

          const silentMinutes = Math.max(
            timeoutMinutes,
            Math.floor((now.getTime() - (conv.lastMessageAt?.getTime() ?? now.getTime())) / 60_000),
          );

          await this.workflowEngine.emitEvent({
            tenantId,
            triggerType: 'no_reply_timeout',
            workflowIdFilter: wf.id,
            contactId: conv.contactId,
            conversationId: conv.conversationId,
            channelId: conv.channelId,
            phone: conv.contactPhone,
            contactName: conv.contactName,
            triggerPayload: {
              lastOutboundMessageId: lastMsg.id,
              silentMinutes,
              timeoutMinutes,
            },
          });
        }
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : '';
      if (!msg.includes('does not exist')) {
        this.logger.warn({ tenantId, error: msg }, 'No-reply timeout workflow runner error');
      }
    }
  }

  async onModuleDestroy(): Promise<void> {
    this.shuttingDown = true;
    if (this.activeSweepPromise) {
      await Promise.race([
        this.activeSweepPromise.catch(() => undefined),
        new Promise((resolve) => setTimeout(resolve, 10_000)),
      ]);
    }
    if (this.worker) {
      this.logger.info({ workerId: this.workerId }, 'Gracefully shutting down WorkflowExecutionWorker...');
      await this.worker.close().catch(() => undefined);
    }
  }
}
