import { randomUUID } from 'crypto';
import { Injectable } from '@nestjs/common';
import { sql } from 'drizzle-orm';
import { PinoLogger } from 'nestjs-pino';
import { DatabaseService } from '../../database/database.service';
import { RedisService } from '../redis/redis.service';

export type BotSessionStatus = 'active' | 'completed' | 'paused' | 'handover' | 'expired' | 'reset';

export interface BotSessionState {
  id: string;
  tenantId: string;
  conversationId: string;
  contactId: string | null;
  botRole: string | null;
  flowId: string | null;
  currentNode: string | null;
  collectedVariables: Record<string, unknown>;
  stepCount: number;
  retryCount: number;
  tokensUsed: number;
  status: BotSessionStatus;
  lastInteractionAt: string;
  expiresAt: string;
}

type RawSessionRow = {
  id: string;
  tenant_id: string;
  conversation_id: string;
  contact_id: string | null;
  bot_role: string | null;
  flow_id: string | null;
  current_node: string | null;
  collected_variables: Record<string, unknown> | null;
  step_count: number;
  retry_count: number;
  tokens_used: number;
  status: string;
  last_interaction_at: string | Date;
  expires_at: string | Date;
}

const DEFAULT_SESSION_TTL_MIN = 30;
const RELEASE_LOCK_LUA = `
if redis.call("get", KEYS[1]) == ARGV[1] then
  return redis.call("del", KEYS[1])
else
  return 0
end
`;

@Injectable()
export class BotSessionService {
  constructor(
    private readonly databaseService: DatabaseService,
    private readonly redisService: RedisService,
    private readonly logger: PinoLogger,
  ) {
    this.logger.setContext(BotSessionService.name);
  }

  private sessionCacheKey(tenantId: string, conversationId: string): string {
    return `bot_sess:${tenantId}:${conversationId}`;
  }

  private lockKey(tenantId: string, conversationId: string): string {
    return `bot_conv_lock:${tenantId}:${conversationId}`;
  }

  private toIso(val: string | Date): string {
    return val instanceof Date ? val.toISOString() : new Date(val).toISOString();
  }

  private mapRow(row: RawSessionRow): BotSessionState {
    return {
      id: row.id,
      tenantId: row.tenant_id,
      conversationId: row.conversation_id,
      contactId: row.contact_id,
      botRole: row.bot_role,
      flowId: row.flow_id,
      currentNode: row.current_node,
      collectedVariables:
        row.collected_variables && typeof row.collected_variables === 'object'
          ? row.collected_variables
          : {},
      stepCount: Number(row.step_count ?? 0),
      retryCount: Number(row.retry_count ?? 0),
      tokensUsed: Number(row.tokens_used ?? 0),
      status: (row.status as BotSessionStatus) || 'active',
      lastInteractionAt: this.toIso(row.last_interaction_at),
      expiresAt: this.toIso(row.expires_at),
    };
  }

  async getOrCreateSession(params: {
    tenantId: string;
    conversationId: string;
    contactId?: string | null;
    botRole?: string | null;
    ttlMinutes?: number;
  }): Promise<BotSessionState> {
    const ttlMinutes = Math.min(Math.max(Math.round(params.ttlMinutes ?? DEFAULT_SESSION_TTL_MIN), 5), 240);
    const cacheKey = this.sessionCacheKey(params.tenantId, params.conversationId);

    try {
      const cached = await this.redisService.client.get(cacheKey);
      if (cached) {
        const parsed = JSON.parse(cached) as BotSessionState;
        if (parsed.status === 'active' && new Date(parsed.expiresAt).getTime() > Date.now()) {
          return parsed;
        }
      }
    } catch {
      // Cache read failure is non-fatal
    }

    const session = await this.databaseService.runInTenantTransaction(
      params.tenantId,
      async (tx) => {
        // Tandai sesi aktif yang sudah lewat expires_at sebagai expired
        await tx.execute(sql`
          UPDATE bot_sessions
          SET status = 'expired', updated_at = NOW()
          WHERE tenant_id = ${params.tenantId}::uuid
            AND conversation_id = ${params.conversationId}::uuid
            AND status = 'active'
            AND expires_at <= NOW()
        `);

        const existingRes = await tx.execute<RawSessionRow>(sql`
          SELECT
            id, tenant_id, conversation_id, contact_id, bot_role, flow_id,
            current_node, collected_variables, step_count, retry_count,
            tokens_used, status, last_interaction_at, expires_at
          FROM bot_sessions
          WHERE tenant_id = ${params.tenantId}::uuid
            AND conversation_id = ${params.conversationId}::uuid
            AND status = 'active'
          LIMIT 1
        `);

        if (existingRes.rows[0]) {
          return this.mapRow(existingRes.rows[0]);
        }

        const insertedRes = await tx.execute<RawSessionRow>(sql`
          INSERT INTO bot_sessions (
            tenant_id, conversation_id, contact_id, bot_role,
            collected_variables, step_count, retry_count, tokens_used,
            status, last_interaction_at, expires_at
          )
          VALUES (
            ${params.tenantId}::uuid,
            ${params.conversationId}::uuid,
            ${params.contactId ?? null}::uuid,
            ${params.botRole ?? null},
            '{}'::jsonb, 0, 0, 0,
            'active', NOW(), NOW() + (${ttlMinutes} * INTERVAL '1 minute')
          )
          ON CONFLICT (tenant_id, conversation_id) WHERE status = 'active'
          DO NOTHING
          RETURNING
            id, tenant_id, conversation_id, contact_id, bot_role, flow_id,
            current_node, collected_variables, step_count, retry_count,
            tokens_used, status, last_interaction_at, expires_at
        `);

        if (insertedRes.rows[0]) {
          return this.mapRow(insertedRes.rows[0]);
        }

        const retryRes = await tx.execute<RawSessionRow>(sql`
          SELECT
            id, tenant_id, conversation_id, contact_id, bot_role, flow_id,
            current_node, collected_variables, step_count, retry_count,
            tokens_used, status, last_interaction_at, expires_at
          FROM bot_sessions
          WHERE tenant_id = ${params.tenantId}::uuid
            AND conversation_id = ${params.conversationId}::uuid
            AND status = 'active'
          LIMIT 1
        `);

        return this.mapRow(retryRes.rows[0]);
      },
    );

    await this.cacheSession(session, ttlMinutes);
    return session;
  }

  async updateSession(params: {
    tenantId: string;
    conversationId: string;
    contactId?: string | null;
    botRole?: string | null;
    flowId?: string | null;
    clearFlow?: boolean;
    currentNode?: string | null;
    collectedVariables?: Record<string, unknown>;
    stepIncrement?: number;
    retryIncrement?: number;
    resetRetry?: boolean;
    tokensIncrement?: number;
    ttlMinutes?: number;
    status?: BotSessionStatus;
  }): Promise<BotSessionState> {
    const ttlMinutes = Math.min(Math.max(Math.round(params.ttlMinutes ?? DEFAULT_SESSION_TTL_MIN), 5), 240);
    await this.getOrCreateSession({
      tenantId: params.tenantId,
      conversationId: params.conversationId,
      contactId: params.contactId,
      botRole: params.botRole,
      ttlMinutes,
    });

    const stepInc = Math.max(0, Math.round(params.stepIncrement ?? 0));
    const retryInc = Math.max(0, Math.round(params.retryIncrement ?? 0));
    const tokensInc = Math.max(0, Math.round(params.tokensIncrement ?? 0));
    const varsJson =
      params.collectedVariables !== undefined ? JSON.stringify(params.collectedVariables) : null;
    const nextStatus = params.status ?? 'active';

    const updated = await this.databaseService.runInTenantTransaction(
      params.tenantId,
      async (tx) => {
        const res = await tx.execute<RawSessionRow>(sql`
          UPDATE bot_sessions
          SET
            bot_role = COALESCE(${params.botRole ?? null}, bot_role),
            flow_id = CASE
              WHEN ${Boolean(params.clearFlow)} THEN NULL
              WHEN ${params.flowId !== undefined} THEN ${params.flowId ?? null}::uuid
              ELSE flow_id
            END,
            current_node = CASE
              WHEN ${Boolean(params.clearFlow)} THEN NULL
              WHEN ${params.currentNode !== undefined} THEN ${params.currentNode ?? null}
              ELSE current_node
            END,
            collected_variables = CASE
              WHEN ${varsJson !== null} THEN ${varsJson ?? '{}'}::jsonb
              ELSE collected_variables
            END,
            step_count = step_count + ${stepInc},
            retry_count = CASE
              WHEN ${Boolean(params.resetRetry)} THEN 0
              ELSE retry_count + ${retryInc}
            END,
            tokens_used = tokens_used + ${tokensInc},
            status = ${nextStatus},
            last_interaction_at = NOW(),
            expires_at = NOW() + (${ttlMinutes} * INTERVAL '1 minute'),
            updated_at = NOW()
          WHERE tenant_id = ${params.tenantId}::uuid
            AND conversation_id = ${params.conversationId}::uuid
            AND status = 'active'
          RETURNING
            id, tenant_id, conversation_id, contact_id, bot_role, flow_id,
            current_node, collected_variables, step_count, retry_count,
            tokens_used, status, last_interaction_at, expires_at
        `);
        return res.rows[0] ? this.mapRow(res.rows[0]) : null;
      },
    );

    if (!updated) {
      return this.getOrCreateSession({
        tenantId: params.tenantId,
        conversationId: params.conversationId,
        contactId: params.contactId,
        botRole: params.botRole,
        ttlMinutes,
      });
    }

    if (updated.status === 'active') {
      await this.cacheSession(updated, ttlMinutes);
    } else {
      await this.redisService.client
        .del(this.sessionCacheKey(params.tenantId, params.conversationId))
        .catch(() => null);
    }
    return updated;
  }

  async closeSession(
    tenantId: string,
    conversationId: string,
    status: Exclude<BotSessionStatus, 'active'> = 'completed',
    contactId?: string | null,
  ): Promise<void> {
    await this.databaseService.runInTenantTransaction(tenantId, async (tx) => {
      await tx.execute(sql`
        UPDATE bot_sessions
        SET status = ${status}, updated_at = NOW()
        WHERE tenant_id = ${tenantId}::uuid
          AND conversation_id = ${conversationId}::uuid
          AND status = 'active'
      `);
    });
    await this.redisService.client
      .del(this.sessionCacheKey(tenantId, conversationId))
      .catch(() => null);
    if (contactId) {
      await this.redisService.client
        .del(`wa_flow_state:${tenantId}:${contactId}`)
        .catch(() => null);
    }
  }

  async listSessions(
    tenantId: string,
    options?: { status?: string; limit?: number },
  ): Promise<BotSessionState[]> {
    const limit = Math.min(Math.max(Math.round(options?.limit ?? 50), 1), 200);
    const statusFilter = options?.status?.trim().toLowerCase() || 'active';

    return this.databaseService.runInTenantTransaction(tenantId, async (tx) => {
      const res = await tx.execute<RawSessionRow>(sql`
        SELECT
          id, tenant_id, conversation_id, contact_id, bot_role, flow_id,
          current_node, collected_variables, step_count, retry_count,
          tokens_used, status, last_interaction_at, expires_at
        FROM bot_sessions
        WHERE tenant_id = ${tenantId}::uuid
          AND (${statusFilter === 'all'} OR status = ${statusFilter})
        ORDER BY last_interaction_at DESC
        LIMIT ${limit}
      `);
      return res.rows.map((r) => this.mapRow(r));
    });
  }

  async resetSessionById(
    tenantId: string,
    sessionId: string,
  ): Promise<{ ok: boolean; conversationId?: string }> {
    const row = await this.databaseService.runInTenantTransaction(tenantId, async (tx) => {
      const res = await tx.execute<{ conversation_id: string; contact_id: string | null }>(sql`
        UPDATE bot_sessions
        SET status = 'reset', updated_at = NOW()
        WHERE tenant_id = ${tenantId}::uuid
          AND id = ${sessionId}::uuid
        RETURNING conversation_id, contact_id
      `);
      return res.rows[0] ?? null;
    });

    if (!row) {
      return { ok: false };
    }

    await this.redisService.client
      .del(this.sessionCacheKey(tenantId, row.conversation_id))
      .catch(() => null);
    if (row.contact_id) {
      await this.redisService.client
        .del(`wa_flow_state:${tenantId}:${row.contact_id}`)
        .catch(() => null);
    }

    return { ok: true, conversationId: row.conversation_id };
  }

  async acquireConversationLock(
    tenantId: string,
    conversationId: string,
    ttlSec = 20,
  ): Promise<string | null> {
    const token = randomUUID();
    try {
      const res = await this.redisService.client.set(
        this.lockKey(tenantId, conversationId),
        token,
        'EX',
        Math.min(Math.max(ttlSec, 5), 60),
        'NX',
      );
      return res === 'OK' ? token : null;
    } catch {
      // Fail-open agar gangguan Redis tidak menghentikan chat masuk
      return token;
    }
  }

  async releaseConversationLock(
    tenantId: string,
    conversationId: string,
    token: string,
  ): Promise<void> {
    try {
      await this.redisService.client.eval(
        RELEASE_LOCK_LUA,
        1,
        this.lockKey(tenantId, conversationId),
        token,
      );
    } catch {
      // Non-fatal
    }
  }

  async acquireConversationLockWithWait(
    tenantId: string,
    conversationId: string,
    options?: { ttlSec?: number; maxWaitMs?: number; retryDelayMs?: number },
  ): Promise<string | null> {
    const ttlSec = options?.ttlSec ?? 25;
    const maxWaitMs = Math.min(Math.max(options?.maxWaitMs ?? 4500, 0), 10000);
    const retryDelayMs = Math.min(Math.max(options?.retryDelayMs ?? 300, 100), 1000);
    const deadline = Date.now() + maxWaitMs;

    let attempt = 0;
    while (true) {
      const token = await this.acquireConversationLock(tenantId, conversationId, ttlSec);
      if (token) return token;
      const remaining = deadline - Date.now();
      if (remaining <= 0) return null;
      const waitMs = Math.min(retryDelayMs + attempt * 50, remaining);
      await new Promise((resolve) => setTimeout(resolve, waitMs));
      attempt++;
    }
  }

  async checkContactReplyRateLimit(
    tenantId: string,
    contactKey: string,
    options?: { minIntervalSec?: number; maxPerMinute?: number },
  ): Promise<{ allowed: boolean; reason?: 'min_interval' | 'per_minute' }> {
    const minIntervalSec = Math.min(Math.max(Math.round(options?.minIntervalSec ?? 2), 1), 30);
    const maxPerMinute = Math.min(Math.max(Math.round(options?.maxPerMinute ?? 10), 1), 60);

    try {
      const gapKey = `bot_rl_gap:${tenantId}:${contactKey}`;
      const gapOk = await this.redisService.client.set(gapKey, '1', 'EX', minIntervalSec, 'NX');
      if (!gapOk) {
        return { allowed: false, reason: 'min_interval' };
      }

      const minKey = `bot_rl_min:${tenantId}:${contactKey}`;
      const count = await this.redisService.client.incr(minKey);
      if (count === 1) {
        await this.redisService.client.expire(minKey, 60);
      }
      if (count > maxPerMinute) {
        return { allowed: false, reason: 'per_minute' };
      }
      return { allowed: true };
    } catch {
      return { allowed: true };
    }
  }

  async expireStaleSessions(): Promise<number> {
    try {
      const res = await this.databaseService.db.execute<{ expired_count: number }>(
        sql`SELECT bot_expire_stale_sessions() AS expired_count`,
      );
      return Number(res.rows[0]?.expired_count ?? 0);
    } catch (err) {
      this.logger.warn(
        { error: err instanceof Error ? err.message : 'Unknown error' },
        'bot_expire_stale_sessions failed',
      );
      return 0;
    }
  }

  private async cacheSession(session: BotSessionState, ttlMinutes: number): Promise<void> {
    try {
      await this.redisService.client.set(
        this.sessionCacheKey(session.tenantId, session.conversationId),
        JSON.stringify(session),
        'EX',
        ttlMinutes * 60,
      );
    } catch {
      // Cache write failure is non-fatal
    }
  }
}
