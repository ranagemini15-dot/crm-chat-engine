import { Injectable } from '@nestjs/common';
import { desc, eq, isNull, sql } from 'drizzle-orm';
import { ChannelStatus, normalizeTenantSlaConfig } from '@crm/shared';
import { DatabaseService } from '../../database/database.service';
import {
  botConfigs,
  broadcastCampaigns,
  broadcastLogs,
  externalApiLogs,
  tenants,
  users,
  waChannels,
} from '../../database/schema';
import type { JwtUserPayload } from '../auth/jwt-auth.guard';
import { RedisService } from '../redis/redis.service';

export type DashboardRange = 'today' | '7d' | '30d';
export type DashboardScopeKind = 'tenant' | 'team' | 'self';

export interface DashboardQueryInput {
  range?: string;
  channelId?: string;
  refresh?: string | boolean;
}

export interface DashboardAccessScope {
  scope: DashboardScopeKind;
  role: string;
  userId: string;
  allowedAgentIds: string[] | null;
  canViewCompanyFinance: boolean;
  canViewApiKey: boolean;
  canManageBroadcast: boolean;
}

export interface TrendMetric {
  current: number;
  previous: number;
  deltaPct: number;
  deltaAbs: number;
  positive: boolean;
}

interface AgentPresenceInfo {
  status: 'online' | 'offline';
  lastSeenAt: string | null;
}

interface ResolvedPeriod {
  range: DashboardRange;
  label: string;
  days: number;
  timezone: string;
  todayStartUtc: Date;
  currentStartUtc: Date;
  currentEndUtc: Date;
  prevStartUtc: Date;
  prevEndUtc: Date;
  fromYmd: string;
  toYmd: string;
  prevFromYmd: string;
  prevToYmd: string;
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SUMMARY_TTL_SEC = 45;
const OPERATIONS_TTL_SEC = 20;
const ANALYTICS_TTL_SEC = 45;
const REFRESH_RATE_LIMIT_SEC = 10;

@Injectable()
export class DashboardService {
  constructor(
    private readonly databaseService: DatabaseService,
    private readonly redisService: RedisService,
  ) {}

  private normalizeRange(raw?: string): DashboardRange {
    if (raw === 'today' || raw === '7d' || raw === '30d') {
      return raw;
    }
    return '7d';
  }

  private normalizeChannelId(raw?: string): string | null {
    if (!raw || typeof raw !== 'string') return null;
    const trimmed = raw.trim();
    return UUID_RE.test(trimmed) ? trimmed : null;
  }

  private isRefreshRequested(raw?: string | boolean): boolean {
    return raw === true || raw === '1' || raw === 'true';
  }

  private getYmdInTimezone(date: Date, timeZone: string): string {
    try {
      const formatter = new Intl.DateTimeFormat('en-CA', {
        timeZone,
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
      });
      return formatter.format(date);
    } catch {
      return date.toISOString().slice(0, 10);
    }
  }

  private getTimezoneOffsetMs(date: Date, timeZone: string): number {
    try {
      const dtf = new Intl.DateTimeFormat('en-US', {
        timeZone,
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
        hourCycle: 'h23',
      });
      const parts = dtf.formatToParts(date);
      const map: Record<string, number> = {};
      for (const p of parts) {
        if (p.type !== 'literal') map[p.type] = Number(p.value);
      }
      const asUtc = Date.UTC(
        map.year,
        map.month - 1,
        map.day,
        map.hour === 24 ? 0 : map.hour,
        map.minute,
        map.second,
      );
      return asUtc - date.getTime();
    } catch {
      return 7 * 3600 * 1000;
    }
  }

  private startOfLocalDayUtc(ymd: string, timeZone: string): Date {
    const [y, m, d] = ymd.split('-').map(Number);
    const guessUtc = new Date(Date.UTC(y, m - 1, d, 0, 0, 0, 0));
    const offset = this.getTimezoneOffsetMs(guessUtc, timeZone);
    return new Date(guessUtc.getTime() - offset);
  }

  private addDaysToYmd(ymd: string, deltaDays: number): string {
    const [y, m, d] = ymd.split('-').map(Number);
    const dt = new Date(Date.UTC(y, m - 1, d + deltaDays));
    return dt.toISOString().slice(0, 10);
  }

  private resolvePeriod(range: DashboardRange, timezoneRaw?: string | null): ResolvedPeriod {
    const timezone = timezoneRaw?.trim() || 'Asia/Jakarta';
    const now = new Date();
    const toYmd = this.getYmdInTimezone(now, timezone);
    const todayStartUtc = this.startOfLocalDayUtc(toYmd, timezone);

    const days = range === 'today' ? 1 : range === '30d' ? 30 : 7;
    const fromYmd = range === 'today' ? toYmd : this.addDaysToYmd(toYmd, -(days - 1));
    const currentStartUtc = this.startOfLocalDayUtc(fromYmd, timezone);

    const prevToYmd = this.addDaysToYmd(fromYmd, -1);
    const prevFromYmd = this.addDaysToYmd(prevToYmd, -(days - 1));
    const prevStartUtc = this.startOfLocalDayUtc(prevFromYmd, timezone);
    const prevEndUtc = currentStartUtc;

    const label =
      range === 'today' ? 'Hari Ini' : range === '30d' ? '30 Hari Terakhir' : '7 Hari Terakhir';

    return {
      range,
      label,
      days,
      timezone,
      todayStartUtc,
      currentStartUtc,
      currentEndUtc: now,
      prevStartUtc,
      prevEndUtc,
      fromYmd,
      toYmd,
      prevFromYmd,
      prevToYmd,
    };
  }

  private calcTrend(current: number, previous: number, higherIsBetter = true): TrendMetric {
    const curr = Number.isFinite(current) ? current : 0;
    const prev = Number.isFinite(previous) ? previous : 0;
    const deltaAbs = Number((curr - prev).toFixed(2));
    let deltaPct = 0;
    if (prev === 0) {
      deltaPct = curr > 0 ? 100 : 0;
    } else {
      deltaPct = Math.round(((curr - prev) / Math.abs(prev)) * 100);
    }
    const positive = higherIsBetter ? deltaAbs >= 0 : deltaAbs <= 0;
    return {
      current: curr,
      previous: prev,
      deltaPct,
      deltaAbs,
      positive,
    };
  }

  private isChannelOnline(status: string): boolean {
    return status === ChannelStatus.CONNECTED || status === 'connected';
  }

  private buildAgentUuidArraySql(ids: string[]) {
    if (ids.length === 0) {
      return sql`ARRAY[]::uuid[]`;
    }
    return sql`ARRAY[${sql.join(
      ids.map((id) => sql`${id}::uuid`),
      sql`, `,
    )}]::uuid[]`;
  }

  private async resolveAccessScope(
    tenantId: string,
    user: JwtUserPayload,
  ): Promise<DashboardAccessScope> {
    const role = (user?.role || 'agent').toLowerCase();
    const userId = user?.sub || '';

    if (role === 'owner' || role === 'admin' || role === 'super_admin') {
      return {
        scope: 'tenant',
        role,
        userId,
        allowedAgentIds: null,
        canViewCompanyFinance: true,
        canViewApiKey: true,
        canManageBroadcast: true,
      };
    }

    if (role === 'supervisor') {
      const teamMembers = await this.databaseService.runInTenantTransaction(tenantId, (tx) =>
        tx
          .select({ id: users.id })
          .from(users)
          .where(sql`${users.spvUserId} = ${userId}::uuid AND ${users.deletedAt} IS NULL`),
      );
      const allowedAgentIds = Array.from(new Set([userId, ...teamMembers.map((m) => m.id)]));
      return {
        scope: 'team',
        role,
        userId,
        allowedAgentIds,
        canViewCompanyFinance: true,
        canViewApiKey: false,
        canManageBroadcast: true,
      };
    }

    return {
      scope: 'self',
      role,
      userId,
      allowedAgentIds: userId ? [userId] : [],
      canViewCompanyFinance: false,
      canViewApiKey: false,
      canManageBroadcast: false,
    };
  }

  private async getTenantMeta(tenantId: string) {
    const [tenant] = await this.databaseService.db
      .select({
        name: tenants.name,
        apiKeyPrefix: tenants.apiKeyPrefix,
        timezone: tenants.timezone,
        businessHours: tenants.businessHours,
        slaConfig: tenants.slaConfig,
      })
      .from(tenants)
      .where(eq(tenants.id, tenantId))
      .limit(1);
    return tenant ?? null;
  }

  private async canBypassCache(
    tenantId: string,
    userId: string,
    refresh?: string | boolean,
  ): Promise<boolean> {
    if (!this.isRefreshRequested(refresh)) return false;
    try {
      const key = `dash:refresh:${tenantId}:${userId || 'anon'}`;
      const ok = await this.redisService.client.set(key, '1', 'EX', REFRESH_RATE_LIMIT_SEC, 'NX');
      return ok === 'OK';
    } catch {
      return true;
    }
  }

  private buildCacheKey(
    section: 'summary' | 'operations' | 'analytics',
    tenantId: string,
    access: DashboardAccessScope,
    range: DashboardRange,
    channelId: string | null,
  ): string {
    const scopeKey =
      access.scope === 'tenant' ? 'tenant' : `${access.scope}:${access.userId || 'none'}`;
    return `dash:v2:${section}:${tenantId}:${scopeKey}:${range}:${channelId ?? 'all'}`;
  }

  private async readCache<T>(key: string): Promise<T | null> {
    try {
      const raw = await this.redisService.client.get(key);
      if (!raw) return null;
      return JSON.parse(raw) as T;
    } catch {
      return null;
    }
  }

  private async writeCache(key: string, ttlSeconds: number, value: unknown): Promise<void> {
    try {
      await this.redisService.client.set(key, JSON.stringify(value), 'EX', ttlSeconds);
    } catch {
      // Redis offline fallback: skip caching silently
    }
  }

  private async getAgentPresenceMap(tenantId: string): Promise<Map<string, AgentPresenceInfo>> {
    const map = new Map<string, AgentPresenceInfo>();
    try {
      const raw = await this.redisService.client.hgetall(`presence:tenant:${tenantId}:agents`);
      for (const [userId, json] of Object.entries(raw ?? {})) {
        try {
          const parsed = JSON.parse(json) as { status?: string; lastSeenAt?: string };
          map.set(userId, {
            status: parsed.status === 'online' ? 'online' : 'offline',
            lastSeenAt: typeof parsed.lastSeenAt === 'string' ? parsed.lastSeenAt : null,
          });
        } catch {
          // ignore malformed entry
        }
      }
    } catch {
      // Redis offline fallback
    }
    return map;
  }

  private buildConvScopeFilter(access: DashboardAccessScope) {
    if (access.allowedAgentIds === null) return sql`TRUE`;
    const arrSql = this.buildAgentUuidArraySql(access.allowedAgentIds);
    return sql`assigned_agent_id = ANY(${arrSql})`;
  }

  async getSummary(tenantId: string, user: JwtUserPayload, query: DashboardQueryInput = {}) {
    const range = this.normalizeRange(query.range);
    const channelId = this.normalizeChannelId(query.channelId);

    const [access, tenant] = await Promise.all([
      this.resolveAccessScope(tenantId, user),
      this.getTenantMeta(tenantId),
    ]);

    const cacheKey = this.buildCacheKey('summary', tenantId, access, range, channelId);
    const bypass = await this.canBypassCache(tenantId, access.userId, query.refresh);

    if (!bypass) {
      const cached = await this.readCache<Record<string, unknown>>(cacheKey);
      if (cached) {
        return {
          ...cached,
          cacheMeta: {
            cached: true,
            generatedAt:
              (cached.cacheMeta as { generatedAt?: string } | undefined)?.generatedAt ??
              new Date().toISOString(),
            ttlSeconds: SUMMARY_TTL_SEC,
          },
        };
      }
    }

    const period = this.resolvePeriod(range, tenant?.timezone);
    const chFilterConv = channelId ? sql`AND channel_id = ${channelId}::uuid` : sql``;
    const chFilterMsg = channelId ? sql`AND channel_id = ${channelId}::uuid` : sql``;
    const chFilterExt = channelId ? sql`AND channel_id = ${channelId}::uuid` : sql``;
    const chFilterCamp = channelId ? sql`AND channel_id = ${channelId}::uuid` : sql``;
    const chFilterOrder = channelId ? sql`AND channel_id = ${channelId}::uuid` : sql``;
    const chFilterCtwa = channelId ? sql`AND channel_id = ${channelId}::uuid` : sql``;
    const scopeConvFilter = this.buildConvScopeFilter(access);
    const dealScopeFilter =
      access.scope === 'self'
        ? sql`AND assigned_user_id = ${access.userId}::uuid`
        : access.scope === 'team' && access.allowedAgentIds
          ? sql`AND assigned_user_id = ANY(${this.buildAgentUuidArraySql(access.allowedAgentIds)})`
          : sql``;

    const currentStartIso = period.currentStartUtc.toISOString();
    const currentEndIso = period.currentEndUtc.toISOString();
    const prevStartIso = period.prevStartUtc.toISOString();
    const prevEndIso = period.prevEndUtc.toISOString();
    const todayStartIso = period.todayStartUtc.toISOString();
    const channelKey = channelId ?? 'all';

    // Parallel batch execution across pooled connections (no serial single-tx waterfall)
    const [channelsAndBots, inboxAndRollup, broadcastAndCounts, commercialBatch] =
      await Promise.all([
        this.databaseService.runInTenantTransaction(tenantId, async (tx) => {
          const channels = await tx
            .select({
              id: waChannels.id,
              name: waChannels.name,
              phoneNumber: waChannels.phoneNumber,
              engineType: waChannels.engineType,
              status: waChannels.status,
              numberKey: waChannels.numberKey,
            })
            .from(waChannels)
            .where(isNull(waChannels.deletedAt));

          const bots = await tx
            .select({
              botRole: botConfigs.botRole,
              displayName: botConfigs.displayName,
              isActive: botConfigs.isActive,
            })
            .from(botConfigs)
            .where(isNull(botConfigs.deletedAt));

          const recentBroadcasts = await tx
            .select({
              id: broadcastCampaigns.id,
              name: broadcastCampaigns.name,
              status: broadcastCampaigns.status,
              totalTargets: broadcastCampaigns.totalTargets,
              sentCount: broadcastCampaigns.sentCount,
              failedCount: broadcastCampaigns.failedCount,
              createdAt: broadcastCampaigns.createdAt,
            })
            .from(broadcastCampaigns)
            .where(channelId ? eq(broadcastCampaigns.channelId, channelId) : sql`TRUE`)
            .orderBy(desc(broadcastCampaigns.createdAt))
            .limit(5);

          return { channels, bots, recentBroadcasts };
        }),

        this.databaseService.runInTenantTransaction(tenantId, async (tx) => {
          const convRes = await tx.execute<{
            total_convs: number;
            active_chats: number;
            unassigned_chats: number;
            handover_chats: number;
            my_active_chats: number;
            resolved_total: number;
            resolved_curr: number;
            resolved_prev: number;
            my_resolved_curr: number;
            active_curr: number;
            active_prev: number;
            sla_met_curr: number;
            sla_total_curr: number;
          }>(sql`
            SELECT
              count(*) filter (where ${scopeConvFilter})::int AS total_convs,
              count(*) filter (where ticket_status != 'resolved' AND ${scopeConvFilter})::int AS active_chats,
              count(*) filter (where ticket_status != 'resolved' AND assigned_agent_id IS NULL)::int AS unassigned_chats,
              count(*) filter (where ticket_status != 'resolved' AND active_handler = 'human' AND (${scopeConvFilter} OR assigned_agent_id IS NULL))::int AS handover_chats,
              count(*) filter (where ticket_status != 'resolved' AND assigned_agent_id = ${access.userId}::uuid)::int AS my_active_chats,
              count(*) filter (where ticket_status = 'resolved' AND ${scopeConvFilter})::int AS resolved_total,
              count(*) filter (where ticket_status = 'resolved' AND resolved_at >= ${currentStartIso}::timestamptz AND resolved_at < ${currentEndIso}::timestamptz AND ${scopeConvFilter})::int AS resolved_curr,
              count(*) filter (where ticket_status = 'resolved' AND resolved_at >= ${prevStartIso}::timestamptz AND resolved_at < ${prevEndIso}::timestamptz AND ${scopeConvFilter})::int AS resolved_prev,
              count(*) filter (where ticket_status = 'resolved' AND resolved_at >= ${currentStartIso}::timestamptz AND resolved_at < ${currentEndIso}::timestamptz AND assigned_agent_id = ${access.userId}::uuid)::int AS my_resolved_curr,
              count(*) filter (where created_at >= ${currentStartIso}::timestamptz AND created_at < ${currentEndIso}::timestamptz AND ${scopeConvFilter})::int AS active_curr,
              count(*) filter (where created_at >= ${prevStartIso}::timestamptz AND created_at < ${prevEndIso}::timestamptz AND ${scopeConvFilter})::int AS active_prev,
              count(*) filter (where sla_breached = false AND created_at >= ${currentStartIso}::timestamptz AND created_at < ${currentEndIso}::timestamptz AND ${scopeConvFilter})::int AS sla_met_curr,
              count(*) filter (where sla_breached IS NOT NULL AND created_at >= ${currentStartIso}::timestamptz AND created_at < ${currentEndIso}::timestamptz AND ${scopeConvFilter})::int AS sla_total_curr
            FROM conversations
            WHERE TRUE ${chFilterConv}
          `);

          // Use pre-aggregated analytics_daily_summary for 7d/30d tenant-wide message volume
          let msgCurr = 0;
          let msgPrev = 0;
          let usedRollup = false;
          if (range !== 'today' && access.scope === 'tenant') {
            const rollupRes = await tx.execute<{
              curr_rows: number;
              curr_total: number;
              prev_total: number;
            }>(sql`
              SELECT
                count(*) filter (where summary_date >= ${period.fromYmd}::date AND summary_date <= ${period.toYmd}::date)::int AS curr_rows,
                coalesce(sum(inbound_count + outbound_count) filter (where summary_date >= ${period.fromYmd}::date AND summary_date <= ${period.toYmd}::date), 0)::int AS curr_total,
                coalesce(sum(inbound_count + outbound_count) filter (where summary_date >= ${period.prevFromYmd}::date AND summary_date <= ${period.prevToYmd}::date), 0)::int AS prev_total
              FROM analytics_daily_summary
              WHERE channel_key = ${channelKey}
                AND agent_key = 'all'
                AND summary_date >= ${period.prevFromYmd}::date
                AND summary_date <= ${period.toYmd}::date
            `);
            const rr = rollupRes.rows[0];
            if ((rr?.curr_rows ?? 0) > 0) {
              msgCurr = rr?.curr_total ?? 0;
              msgPrev = rr?.prev_total ?? 0;
              usedRollup = true;
            }
          }

          if (!usedRollup) {
            const msgSenderFilter =
              access.scope === 'self'
                ? sql`AND sender_user_id = ${access.userId}::uuid`
                : access.scope === 'team' && access.allowedAgentIds
                  ? sql`AND (sender_user_id = ANY(${this.buildAgentUuidArraySql(access.allowedAgentIds)}) OR direction = 'inbound')`
                  : sql``;
            const msgRes = await tx.execute<{
              curr_count: number;
              prev_count: number;
            }>(sql`
              SELECT
                count(*) filter (where created_at >= ${currentStartIso}::timestamptz AND created_at < ${currentEndIso}::timestamptz)::int AS curr_count,
                count(*) filter (where created_at >= ${prevStartIso}::timestamptz AND created_at < ${prevEndIso}::timestamptz)::int AS prev_count
              FROM messages
              WHERE created_at >= ${prevStartIso}::timestamptz
                AND created_at < ${currentEndIso}::timestamptz
                ${chFilterMsg}
                ${msgSenderFilter}
            `);
            msgCurr = msgRes.rows[0]?.curr_count ?? 0;
            msgPrev = msgRes.rows[0]?.prev_count ?? 0;
          }

          const extRes = await tx.execute<{
            curr_count: number;
            prev_count: number;
          }>(sql`
            SELECT
              count(*) filter (where created_at >= ${currentStartIso}::timestamptz AND created_at < ${currentEndIso}::timestamptz)::int AS curr_count,
              count(*) filter (where created_at >= ${prevStartIso}::timestamptz AND created_at < ${prevEndIso}::timestamptz)::int AS prev_count
            FROM external_api_logs
            WHERE created_at >= ${prevStartIso}::timestamptz
              AND created_at < ${currentEndIso}::timestamptz
              ${chFilterExt}
          `);

          return {
            conv: convRes.rows[0],
            msgCurr,
            msgPrev,
            extCurr: access.scope === 'self' ? 0 : (extRes.rows[0]?.curr_count ?? 0),
            extPrev: access.scope === 'self' ? 0 : (extRes.rows[0]?.prev_count ?? 0),
          };
        }),

        this.databaseService.runInTenantTransaction(tenantId, async (tx) => {
          const contactRes = await tx.execute<{ total: number }>(sql`
            SELECT count(*)::int AS total
            FROM contacts
            WHERE deleted_at IS NULL
          `);
          const campaignRes = await tx.execute<{ total: number }>(sql`
            SELECT count(*)::int AS total
            FROM broadcast_campaigns
            WHERE TRUE ${chFilterCamp}
          `);
          const bcLogRes = await tx.execute<{
            today_total: number;
            today_sent: number;
            today_failed: number;
            curr_total: number;
            curr_sent: number;
            curr_failed: number;
            curr_clicked: number;
            prev_total: number;
            prev_sent: number;
            all_campaigns_today: number;
          }>(sql`
            SELECT
              count(*) filter (where created_at >= ${todayStartIso}::timestamptz)::int AS today_total,
              count(*) filter (where created_at >= ${todayStartIso}::timestamptz AND status in ('sent', 'delivered', 'read', 'replied', 'cta_clicked'))::int AS today_sent,
              count(*) filter (where created_at >= ${todayStartIso}::timestamptz AND status = 'failed')::int AS today_failed,
              count(*) filter (where created_at >= ${currentStartIso}::timestamptz AND created_at < ${currentEndIso}::timestamptz)::int AS curr_total,
              count(*) filter (where created_at >= ${currentStartIso}::timestamptz AND created_at < ${currentEndIso}::timestamptz AND status in ('sent', 'delivered', 'read', 'replied', 'cta_clicked'))::int AS curr_sent,
              count(*) filter (where created_at >= ${currentStartIso}::timestamptz AND created_at < ${currentEndIso}::timestamptz AND status = 'failed')::int AS curr_failed,
              count(*) filter (where created_at >= ${currentStartIso}::timestamptz AND created_at < ${currentEndIso}::timestamptz AND status = 'cta_clicked')::int AS curr_clicked,
              count(*) filter (where created_at >= ${prevStartIso}::timestamptz AND created_at < ${prevEndIso}::timestamptz)::int AS prev_total,
              count(*) filter (where created_at >= ${prevStartIso}::timestamptz AND created_at < ${prevEndIso}::timestamptz AND status in ('sent', 'delivered', 'read', 'replied', 'cta_clicked'))::int AS prev_sent,
              count(distinct campaign_id) filter (where created_at >= ${todayStartIso}::timestamptz)::int AS all_campaigns_today
            FROM broadcast_logs
            WHERE created_at >= ${prevStartIso}::timestamptz
              AND created_at < ${currentEndIso}::timestamptz
              ${chFilterCamp}
          `);
          return {
            totalContacts: contactRes.rows[0]?.total ?? 0,
            totalCampaigns: campaignRes.rows[0]?.total ?? 0,
            bc: bcLogRes.rows[0],
          };
        }),

        this.databaseService.runInTenantTransaction(tenantId, async (tx) => {
          const dealRes = await tx.execute<{
            total_value: number;
            won_count: number;
          }>(sql`
            SELECT
              coalesce(sum(value_amount), 0)::bigint::float8 AS total_value,
              count(*) filter (where stage = 'won')::int AS won_count
            FROM sales_deals
            WHERE TRUE ${dealScopeFilter}
          `);

          const ctwaCampaignRes = await tx.execute<{
            total_campaigns: number;
            total_clicks: number;
            total_leads: number;
          }>(sql`
            SELECT
              count(*)::int AS total_campaigns,
              coalesce(sum(clicks_count), 0)::int AS total_clicks,
              coalesce(sum(leads_count), 0)::int AS total_leads
            FROM ctwa_campaigns
            WHERE deleted_at IS NULL
          `);

          const ctwaEventsRes = await tx.execute<{
            leads_curr: number;
            leads_prev: number;
            clicks_curr: number;
            convs_curr: number;
          }>(sql`
            SELECT
              count(*) filter (where event_type = 'lead' AND created_at >= ${currentStartIso}::timestamptz AND created_at < ${currentEndIso}::timestamptz)::int AS leads_curr,
              count(*) filter (where event_type = 'lead' AND created_at >= ${prevStartIso}::timestamptz AND created_at < ${prevEndIso}::timestamptz)::int AS leads_prev,
              count(*) filter (where event_type = 'click' AND created_at >= ${currentStartIso}::timestamptz AND created_at < ${currentEndIso}::timestamptz)::int AS clicks_curr,
              count(distinct conversation_id) filter (where conversation_id IS NOT NULL AND created_at >= ${currentStartIso}::timestamptz AND created_at < ${currentEndIso}::timestamptz)::int AS convs_curr
            FROM ctwa_events
            WHERE created_at >= ${prevStartIso}::timestamptz
              AND created_at < ${currentEndIso}::timestamptz
              ${chFilterCtwa}
          `);

          const flowRes = await tx.execute<{
            total_flows: number;
            total_submissions: number;
          }>(sql`
            SELECT
              count(*)::int AS total_flows,
              coalesce(sum(submissions_count), 0)::int AS total_submissions
            FROM wa_flows
            WHERE deleted_at IS NULL
          `);

          const orderRes = access.canViewCompanyFinance
            ? await tx.execute<{
                total_orders: number;
                paid_orders: number;
                revenue_curr: number;
                revenue_prev: number;
                syspro_orders: number;
                syspro_revenue: number;
              }>(sql`
                SELECT
                  count(*) filter (where created_at >= ${currentStartIso}::timestamptz AND created_at < ${currentEndIso}::timestamptz)::int AS total_orders,
                  count(*) filter (where payment_status = 'paid' AND created_at >= ${currentStartIso}::timestamptz AND created_at < ${currentEndIso}::timestamptz)::int AS paid_orders,
                  coalesce(sum(total_amount) filter (where payment_status = 'paid' AND created_at >= ${currentStartIso}::timestamptz AND created_at < ${currentEndIso}::timestamptz), 0)::bigint::float8 AS revenue_curr,
                  coalesce(sum(total_amount) filter (where payment_status = 'paid' AND created_at >= ${prevStartIso}::timestamptz AND created_at < ${prevEndIso}::timestamptz), 0)::bigint::float8 AS revenue_prev,
                  count(*) filter (where erp_so_number IS NOT NULL AND created_at >= ${currentStartIso}::timestamptz AND created_at < ${currentEndIso}::timestamptz)::int AS syspro_orders,
                  coalesce(sum(total_amount) filter (where erp_so_number IS NOT NULL AND created_at >= ${currentStartIso}::timestamptz AND created_at < ${currentEndIso}::timestamptz), 0)::bigint::float8 AS syspro_revenue
                FROM commerce_orders
                WHERE created_at >= ${prevStartIso}::timestamptz
                  AND created_at < ${currentEndIso}::timestamptz
                  ${chFilterOrder}
              `)
            : { rows: [] };

          return {
            deal: dealRes.rows[0],
            ctwaCamp: ctwaCampaignRes.rows[0],
            ctwaEv: ctwaEventsRes.rows[0],
            flow: flowRes.rows[0],
            order: orderRes.rows[0],
          };
        }),
      ]);

    const { channels, bots, recentBroadcasts } = channelsAndBots;
    const connectedChannels = channels.filter((c) => this.isChannelOnline(c.status)).length;
    const connectingChannels = channels.filter(
      (c) => c.status === ChannelStatus.CONNECTING || c.status === ChannelStatus.QR_PENDING,
    ).length;
    const offlineChannels = Math.max(0, channels.length - connectedChannels - connectingChannels);

    const safeChannels = channels.map((c) => ({
      ...c,
      numberKey: access.canViewApiKey ? c.numberKey : '',
    }));

    const conv = inboxAndRollup.conv;
    const totalConvs = conv?.total_convs ?? 0;
    const handoverConvs = conv?.handover_chats ?? 0;
    const aiHandledConvs = Math.max(0, totalConvs - handoverConvs);
    const slaTotalCurr = conv?.sla_total_curr ?? 0;
    const slaCompliancePct =
      slaTotalCurr > 0 ? Math.round(((conv?.sla_met_curr ?? 0) / slaTotalCurr) * 100) : 100;

    const bc = broadcastAndCounts.bc;
    const todayTotal = bc?.today_total ?? 0;
    const todaySent = bc?.today_sent ?? 0;
    const todayFailed = bc?.today_failed ?? 0;
    const todayRate = todayTotal > 0 ? Math.round((todaySent / todayTotal) * 100) : 0;

    const currBcTotal = bc?.curr_total ?? 0;
    const currBcSent = bc?.curr_sent ?? 0;
    const currBcRate = currBcTotal > 0 ? Math.round((currBcSent / currBcTotal) * 100) : 0;
    const prevBcTotal = bc?.prev_total ?? 0;
    const prevBcSent = bc?.prev_sent ?? 0;
    const prevBcRate = prevBcTotal > 0 ? Math.round((prevBcSent / prevBcTotal) * 100) : 0;
    const ctaClickRate =
      currBcSent > 0 ? Math.round(((bc?.curr_clicked ?? 0) / currBcSent) * 100) : 0;

    const messagesSentCurr = inboxAndRollup.msgCurr + inboxAndRollup.extCurr;
    const messagesSentPrev = inboxAndRollup.msgPrev + inboxAndRollup.extPrev;

    const ctwaLeadsCurr = commercialBatch.ctwaEv?.leads_curr ?? 0;
    const ctwaLeadsPrev = commercialBatch.ctwaEv?.leads_prev ?? 0;

    const totalOrders = access.canViewCompanyFinance
      ? (commercialBatch.order?.total_orders ?? 0)
      : 0;
    const paidOrders = access.canViewCompanyFinance
      ? (commercialBatch.order?.paid_orders ?? 0)
      : 0;
    const revenueCurr = access.canViewCompanyFinance
      ? Math.round(commercialBatch.order?.revenue_curr ?? 0)
      : 0;
    const revenuePrev = access.canViewCompanyFinance
      ? Math.round(commercialBatch.order?.revenue_prev ?? 0)
      : 0;
    const sysproOrders = access.canViewCompanyFinance
      ? (commercialBatch.order?.syspro_orders ?? 0)
      : 0;
    const sysproRevenue = access.canViewCompanyFinance
      ? Math.round(commercialBatch.order?.syspro_revenue ?? 0)
      : 0;
    const avgOrderValue = paidOrders > 0 ? Math.round(revenueCurr / paidOrders) : 0;

    const generatedAt = new Date().toISOString();

    const payload = {
      // Backward-compatible legacy contract
      kpis: {
        totalChannels: channels.length,
        connectedChannels,
        totalContacts: broadcastAndCounts.totalContacts,
        totalCampaigns: broadcastAndCounts.totalCampaigns,
        totalMessagesSent: messagesSentCurr,
        ctaClickRate,
      },
      aiAnalytics: {
        totalConversations: totalConvs,
        aiHandledCount: aiHandledConvs,
        handoverCount: handoverConvs,
        aiResolutionRate:
          totalConvs > 0 ? Math.round((aiHandledConvs / totalConvs) * 100) : 100,
        openTickets: conv?.active_chats ?? 0,
        resolvedTickets: conv?.resolved_total ?? 0,
        pipelineTotalValue: Math.round(commercialBatch.deal?.total_value ?? 0),
        wonDealsCount: commercialBatch.deal?.won_count ?? 0,
      },
      ctwaStats: {
        totalCampaigns: commercialBatch.ctwaCamp?.total_campaigns ?? 0,
        totalClicks: commercialBatch.ctwaCamp?.total_clicks ?? 0,
        totalLeads: commercialBatch.ctwaCamp?.total_leads ?? 0,
      },
      flowStats: {
        totalFlows: commercialBatch.flow?.total_flows ?? 0,
        totalSubmissions: commercialBatch.flow?.total_submissions ?? 0,
      },
      channels: safeChannels,
      recentBroadcasts,
      // Enriched v2 Dashboard payload
      accessScope: {
        scope: access.scope,
        role: access.role,
        canViewCompanyFinance: access.canViewCompanyFinance,
        canViewApiKey: access.canViewApiKey,
        canManageBroadcast: access.canManageBroadcast,
      },
      tenantMeta: {
        name: tenant?.name ?? 'Workspace',
        timezone: period.timezone,
        apiKeyPrefix: access.canViewApiKey ? (tenant?.apiKeyPrefix ?? null) : null,
      },
      period: {
        range: period.range,
        label: period.label,
        fromIso: period.currentStartUtc.toISOString(),
        toIso: period.currentEndUtc.toISOString(),
        channelId,
      },
      inboxQueue: {
        activeChats: conv?.active_chats ?? 0,
        unassignedChats: conv?.unassigned_chats ?? 0,
        handoverChats: handoverConvs,
        myActiveChats: conv?.my_active_chats ?? 0,
        myResolvedInPeriod: conv?.my_resolved_curr ?? 0,
        resolvedInPeriod: conv?.resolved_curr ?? 0,
        slaCompliancePct,
      },
      channelHealth: {
        total: channels.length,
        connected: connectedChannels,
        offline: offlineChannels,
        connecting: connectingChannels,
        attentionCount: offlineChannels + connectingChannels,
      },
      broadcastToday: {
        totalTargets: todayTotal,
        sentCount: todaySent,
        deliveredOrSentCount: todaySent,
        failedCount: todayFailed,
        deliveryRatePct: todayRate,
        campaignsCount: bc?.all_campaigns_today ?? 0,
      },
      broadcastPeriod: {
        totalTargets: currBcTotal,
        sentCount: currBcSent,
        failedCount: bc?.curr_failed ?? 0,
        deliveryRatePct: currBcRate,
        ctaClickRatePct: ctaClickRate,
      },
      ctwaPeriod: {
        leadsCount: ctwaLeadsCurr,
        clicksCount: commercialBatch.ctwaEv?.clicks_curr ?? 0,
        conversationsCount: commercialBatch.ctwaEv?.convs_curr ?? 0,
      },
      commerceSummary: {
        totalOrders,
        paidOrders,
        revenueAmount: revenueCurr,
        sysproSyncedOrders: sysproOrders,
        sysproSyncedRevenue: sysproRevenue,
        averageOrderValue: avgOrderValue,
      },
      trends: {
        activeChats: this.calcTrend(conv?.active_curr ?? 0, conv?.active_prev ?? 0, true),
        messagesSent: this.calcTrend(messagesSentCurr, messagesSentPrev, true),
        broadcastDeliveryRate: this.calcTrend(currBcRate, prevBcRate, true),
        ctwaLeads: this.calcTrend(ctwaLeadsCurr, ctwaLeadsPrev, true),
        commerceRevenue: this.calcTrend(revenueCurr, revenuePrev, true),
        resolvedTickets: this.calcTrend(conv?.resolved_curr ?? 0, conv?.resolved_prev ?? 0, true),
      },
      bots,
      cacheMeta: {
        cached: false,
        generatedAt,
        ttlSeconds: SUMMARY_TTL_SEC,
      },
    };

    await this.writeCache(cacheKey, SUMMARY_TTL_SEC, payload);
    return payload;
  }

  async getOperations(tenantId: string, user: JwtUserPayload, query: DashboardQueryInput = {}) {
    const range = this.normalizeRange(query.range);
    const channelId = this.normalizeChannelId(query.channelId);

    const [access, tenant] = await Promise.all([
      this.resolveAccessScope(tenantId, user),
      this.getTenantMeta(tenantId),
    ]);

    const cacheKey = this.buildCacheKey('operations', tenantId, access, range, channelId);
    const bypass = await this.canBypassCache(tenantId, access.userId, query.refresh);

    if (!bypass) {
      const cached = await this.readCache<Record<string, unknown>>(cacheKey);
      if (cached) {
        return {
          ...cached,
          cacheMeta: {
            cached: true,
            generatedAt:
              (cached.cacheMeta as { generatedAt?: string } | undefined)?.generatedAt ??
              new Date().toISOString(),
            ttlSeconds: OPERATIONS_TTL_SEC,
          },
        };
      }
    }

    const period = this.resolvePeriod(range, tenant?.timezone);
    const slaConfig = normalizeTenantSlaConfig(
      tenant?.slaConfig ?? null,
      tenant?.businessHours ?? null,
      tenant?.timezone ?? null,
    );
    const frtTargetMinutes = slaConfig.frtTargetMinutes || 15;
    const atRiskThresholdMinutes = Math.max(1, Math.ceil(frtTargetMinutes * 0.7));
    const todayStartIso = period.todayStartUtc.toISOString();
    const chFilterConv = channelId ? sql`AND c.channel_id = ${channelId}::uuid` : sql``;
    const agentScopeWhere =
      access.allowedAgentIds === null
        ? sql`TRUE`
        : sql`u.id = ANY(${this.buildAgentUuidArraySql(access.allowedAgentIds)})`;
    const slaScopeWhere =
      access.allowedAgentIds === null
        ? sql`TRUE`
        : sql`(c.assigned_agent_id = ANY(${this.buildAgentUuidArraySql(access.allowedAgentIds)}) OR c.assigned_agent_id IS NULL)`;

    const [presenceMap, agentsData, slaData, queueCounts] = await Promise.all([
      this.getAgentPresenceMap(tenantId),

      this.databaseService.runInTenantTransaction(tenantId, async (tx) => {
        const res = await tx.execute<{
          id: string;
          full_name: string;
          role: string;
          active_chats: number;
          handover_chats: number;
          resolved_today: number;
        }>(sql`
          SELECT
            u.id,
            u.full_name,
            u.role,
            count(c.id) filter (where c.ticket_status != 'resolved')::int AS active_chats,
            count(c.id) filter (where c.ticket_status != 'resolved' AND c.active_handler = 'human')::int AS handover_chats,
            count(c.id) filter (where c.ticket_status = 'resolved' AND c.resolved_at >= ${todayStartIso}::timestamptz)::int AS resolved_today
          FROM users u
          LEFT JOIN conversations c
            ON c.assigned_agent_id = u.id
            ${chFilterConv}
          WHERE u.is_active = true
            AND u.deleted_at IS NULL
            AND ${agentScopeWhere}
          GROUP BY u.id, u.full_name, u.role
          ORDER BY active_chats DESC, u.full_name ASC
          LIMIT 30
        `);
        return res.rows;
      }),

      this.databaseService.runInTenantTransaction(tenantId, async (tx) => {
        const res = await tx.execute<{
          conversation_id: string;
          contact_name: string | null;
          contact_phone: string;
          channel_name: string | null;
          assigned_agent_name: string | null;
          active_handler: string;
          ticket_priority: string;
          sla_breached: boolean | null;
          waiting_since: string;
          elapsed_minutes: number;
        }>(sql`
          SELECT
            c.id AS conversation_id,
            ct.name AS contact_name,
            ct.phone AS contact_phone,
            ch.name AS channel_name,
            u.full_name AS assigned_agent_name,
            c.active_handler,
            c.ticket_priority,
            c.sla_breached,
            coalesce(c.handover_at, c.first_inbound_at, c.created_at)::text AS waiting_since,
            greatest(0, floor(extract(epoch from (NOW() - coalesce(c.handover_at, c.first_inbound_at, c.created_at))) / 60))::int AS elapsed_minutes
          FROM conversations c
          INNER JOIN contacts ct ON ct.id = c.contact_id
          LEFT JOIN wa_channels ch ON ch.id = c.channel_id
          LEFT JOIN users u ON u.id = c.assigned_agent_id
          WHERE c.ticket_status != 'resolved'
            AND (c.first_human_reply_at IS NULL OR c.sla_breached = true)
            AND ${slaScopeWhere}
            ${chFilterConv}
            AND (
              c.sla_breached = true
              OR extract(epoch from (NOW() - coalesce(c.handover_at, c.first_inbound_at, c.created_at))) / 60 >= ${atRiskThresholdMinutes}
            )
          ORDER BY
            CASE WHEN c.sla_breached = true OR extract(epoch from (NOW() - coalesce(c.handover_at, c.first_inbound_at, c.created_at))) / 60 >= ${frtTargetMinutes} THEN 0 ELSE 1 END ASC,
            coalesce(c.handover_at, c.first_inbound_at, c.created_at) ASC
          LIMIT 25
        `);
        return res.rows;
      }),

      this.databaseService.runInTenantTransaction(tenantId, async (tx) => {
        const res = await tx.execute<{
          unassigned_chats: number;
          handover_chats: number;
        }>(sql`
          SELECT
            count(*) filter (where c.ticket_status != 'resolved' AND c.assigned_agent_id IS NULL)::int AS unassigned_chats,
            count(*) filter (where c.ticket_status != 'resolved' AND c.active_handler = 'human')::int AS handover_chats
          FROM conversations c
          WHERE TRUE ${chFilterConv}
        `);
        return res.rows[0];
      }),
    ]);

    const agents = agentsData
      .map((row) => {
        const presence = presenceMap.get(row.id);
        return {
          id: row.id,
          fullName: row.full_name,
          role: row.role,
          onlineStatus: (presence?.status ?? 'offline') as 'online' | 'offline',
          lastSeenAt: presence?.lastSeenAt ?? null,
          activeChats: row.active_chats ?? 0,
          handoverChats: row.handover_chats ?? 0,
          resolvedToday: row.resolved_today ?? 0,
        };
      })
      .sort((a, b) => {
        if (a.onlineStatus !== b.onlineStatus) {
          return a.onlineStatus === 'online' ? -1 : 1;
        }
        return b.activeChats - a.activeChats;
      });

    const onlineAgents = agents.filter((a) => a.onlineStatus === 'online').length;
    const totalActiveLoad = agents.reduce((acc, a) => acc + a.activeChats, 0);

    let breachedCount = 0;
    let atRiskCount = 0;
    const slaItems = slaData.map((row) => {
      const elapsedMinutes = Math.max(0, Number(row.elapsed_minutes ?? 0));
      const isBreached = row.sla_breached === true || elapsedMinutes >= frtTargetMinutes;
      if (isBreached) breachedCount += 1;
      else atRiskCount += 1;
      return {
        conversationId: row.conversation_id,
        contactName: row.contact_name || row.contact_phone,
        contactPhone: row.contact_phone,
        channelName: row.channel_name || 'WhatsApp',
        assignedAgentName: row.assigned_agent_name,
        activeHandler: row.active_handler,
        ticketPriority: row.ticket_priority,
        severity: (isBreached ? 'breached' : 'at_risk') as 'breached' | 'at_risk',
        elapsedMinutes,
        remainingMinutes: Math.max(0, frtTargetMinutes - elapsedMinutes),
        waitingSinceIso: row.waiting_since,
      };
    });

    const payload = {
      accessScope: {
        scope: access.scope,
        role: access.role,
      },
      summary: {
        totalAgents: agents.length,
        onlineAgents,
        offlineAgents: Math.max(0, agents.length - onlineAgents),
        totalActiveLoad,
        unassignedChats: queueCounts?.unassigned_chats ?? 0,
        handoverChats: queueCounts?.handover_chats ?? 0,
      },
      agents,
      slaAlerts: {
        frtTargetMinutes,
        atRiskThresholdMinutes,
        breachedCount,
        atRiskCount,
        items: slaItems.slice(0, 8),
      },
      cacheMeta: {
        cached: false,
        generatedAt: new Date().toISOString(),
        ttlSeconds: OPERATIONS_TTL_SEC,
      },
    };

    await this.writeCache(cacheKey, OPERATIONS_TTL_SEC, payload);
    return payload;
  }

  async getAnalytics(tenantId: string, user: JwtUserPayload, query: DashboardQueryInput = {}) {
    const range = this.normalizeRange(query.range);
    const channelId = this.normalizeChannelId(query.channelId);

    const [access, tenant] = await Promise.all([
      this.resolveAccessScope(tenantId, user),
      this.getTenantMeta(tenantId),
    ]);

    const cacheKey = this.buildCacheKey('analytics', tenantId, access, range, channelId);
    const bypass = await this.canBypassCache(tenantId, access.userId, query.refresh);

    if (!bypass) {
      const cached = await this.readCache<Record<string, unknown>>(cacheKey);
      if (cached) {
        return {
          ...cached,
          cacheMeta: {
            cached: true,
            generatedAt:
              (cached.cacheMeta as { generatedAt?: string } | undefined)?.generatedAt ??
              new Date().toISOString(),
            ttlSeconds: ANALYTICS_TTL_SEC,
          },
        };
      }
    }

    const period = this.resolvePeriod(range, tenant?.timezone);
    const currentStartIso = period.currentStartUtc.toISOString();
    const currentEndIso = period.currentEndUtc.toISOString();
    const chFilterConv = channelId ? sql`AND channel_id = ${channelId}::uuid` : sql``;
    const chFilterOrder = channelId ? sql`AND channel_id = ${channelId}::uuid` : sql``;
    const chFilterCtwa = channelId ? sql`AND channel_id = ${channelId}::uuid` : sql``;
    const scopeConvFilter = this.buildConvScopeFilter(access);
    const dealScopeFilter =
      access.scope === 'self'
        ? sql`AND assigned_user_id = ${access.userId}::uuid`
        : access.scope === 'team' && access.allowedAgentIds
          ? sql`AND assigned_user_id = ANY(${this.buildAgentUuidArraySql(access.allowedAgentIds)})`
          : sql``;

    const [broadcastBatch, aiBatch, commercialBatch, channelsBatch, advisorBatch] =
      await Promise.all([
        this.databaseService.runInTenantTransaction(tenantId, async (tx) => {
          const rows = await tx
            .select({
              id: broadcastCampaigns.id,
              name: broadcastCampaigns.name,
              status: broadcastCampaigns.status,
              totalTargets: broadcastCampaigns.totalTargets,
              sentCount: broadcastCampaigns.sentCount,
              failedCount: broadcastCampaigns.failedCount,
              createdAt: broadcastCampaigns.createdAt,
            })
            .from(broadcastCampaigns)
            .where(channelId ? eq(broadcastCampaigns.channelId, channelId) : sql`TRUE`)
            .orderBy(desc(broadcastCampaigns.createdAt))
            .limit(8);
          return rows.map((r) => ({
            ...r,
            createdAt: r.createdAt instanceof Date ? r.createdAt.toISOString() : String(r.createdAt),
            deliveryRatePct:
              r.totalTargets > 0 ? Math.round((r.sentCount / r.totalTargets) * 100) : 0,
          }));
        }),

        this.databaseService.runInTenantTransaction(tenantId, async (tx) => {
          const res = await tx.execute<{
            total: number;
            handover: number;
            open_tickets: number;
            resolved_tickets: number;
          }>(sql`
            SELECT
              count(*)::int AS total,
              count(*) filter (where active_handler = 'human')::int AS handover,
              count(*) filter (where ticket_status != 'resolved')::int AS open_tickets,
              count(*) filter (where ticket_status = 'resolved')::int AS resolved_tickets
            FROM conversations
            WHERE created_at >= ${currentStartIso}::timestamptz
              AND created_at < ${currentEndIso}::timestamptz
              AND ${scopeConvFilter}
              ${chFilterConv}
          `);
          const r = res.rows[0];
          const total = r?.total ?? 0;
          const handover = r?.handover ?? 0;
          const aiHandledCount = Math.max(0, total - handover);
          return {
            totalConversations: total,
            aiHandledCount,
            handoverCount: handover,
            openTickets: r?.open_tickets ?? 0,
            resolvedTickets: r?.resolved_tickets ?? 0,
            aiResolutionRate: total > 0 ? Math.round((aiHandledCount / total) * 100) : 100,
          };
        }),

        this.databaseService.runInTenantTransaction(tenantId, async (tx) => {
          const dealRes = await tx.execute<{ total_value: number; won_count: number }>(sql`
            SELECT
              coalesce(sum(value_amount), 0)::bigint::float8 AS total_value,
              count(*) filter (where stage = 'won')::int AS won_count
            FROM sales_deals
            WHERE TRUE ${dealScopeFilter}
          `);

          const flowRes = await tx.execute<{ total_submissions: number }>(sql`
            SELECT coalesce(sum(submissions_count), 0)::int AS total_submissions
            FROM wa_flows
            WHERE deleted_at IS NULL
          `);

          const ctwaRes = await tx.execute<{ leads: number; clicks: number }>(sql`
            SELECT
              count(*) filter (where event_type = 'lead')::int AS leads,
              count(*) filter (where event_type = 'click')::int AS clicks
            FROM ctwa_events
            WHERE created_at >= ${currentStartIso}::timestamptz
              AND created_at < ${currentEndIso}::timestamptz
              ${chFilterCtwa}
          `);

          const orderRes = access.canViewCompanyFinance
            ? await tx.execute<{
                total_orders: number;
                paid_orders: number;
                commerce_revenue: number;
                syspro_orders: number;
                syspro_revenue: number;
              }>(sql`
                SELECT
                  count(*)::int AS total_orders,
                  count(*) filter (where payment_status = 'paid')::int AS paid_orders,
                  coalesce(sum(total_amount) filter (where payment_status = 'paid'), 0)::bigint::float8 AS commerce_revenue,
                  count(*) filter (where erp_so_number IS NOT NULL)::int AS syspro_orders,
                  coalesce(sum(total_amount) filter (where erp_so_number IS NOT NULL), 0)::bigint::float8 AS syspro_revenue
                FROM commerce_orders
                WHERE created_at >= ${currentStartIso}::timestamptz
                  AND created_at < ${currentEndIso}::timestamptz
                  ${chFilterOrder}
              `)
            : { rows: [] };

          return {
            pipelineTotalValue: Math.round(dealRes.rows[0]?.total_value ?? 0),
            wonDealsCount: dealRes.rows[0]?.won_count ?? 0,
            totalOrders: access.canViewCompanyFinance ? (orderRes.rows[0]?.total_orders ?? 0) : 0,
            paidOrders: access.canViewCompanyFinance ? (orderRes.rows[0]?.paid_orders ?? 0) : 0,
            commerceRevenue: access.canViewCompanyFinance
              ? Math.round(orderRes.rows[0]?.commerce_revenue ?? 0)
              : 0,
            sysproSyncedOrders: access.canViewCompanyFinance
              ? (orderRes.rows[0]?.syspro_orders ?? 0)
              : 0,
            sysproSyncedRevenue: access.canViewCompanyFinance
              ? Math.round(orderRes.rows[0]?.syspro_revenue ?? 0)
              : 0,
            ctwaLeads: ctwaRes.rows[0]?.leads ?? 0,
            ctwaClicks: ctwaRes.rows[0]?.clicks ?? 0,
            flowSubmissions: flowRes.rows[0]?.total_submissions ?? 0,
          };
        }),

        this.databaseService.runInTenantTransaction(tenantId, async (tx) => {
          const rows = await tx
            .select({
              id: waChannels.id,
              name: waChannels.name,
              phoneNumber: waChannels.phoneNumber,
              engineType: waChannels.engineType,
              status: waChannels.status,
              numberKey: waChannels.numberKey,
            })
            .from(waChannels)
            .where(isNull(waChannels.deletedAt));
          return rows.map((c) => ({
            ...c,
            numberKey: access.canViewApiKey ? c.numberKey : '',
          }));
        }),

        this.databaseService.runInTenantTransaction(tenantId, async (tx) => {
          const roleCond =
            access.scope === 'self'
              ? sql`AND assigned_user_id = ${access.userId}::uuid`
              : sql``;
          const res = await tx.execute<{
            id: string;
            category: string;
            priority: string;
            title: string;
            reasoning: string;
            target_summary: string;
            recommended_timing: string;
            suggested_action_type: string;
            suggested_action_payload: Record<string, unknown>;
            created_at: string;
          }>(sql`
            SELECT
              id,
              category,
              priority,
              title,
              reasoning,
              target_summary,
              recommended_timing,
              suggested_action_type,
              suggested_action_payload,
              created_at::text
            FROM ai_recommendations
            WHERE status = 'unread'
              ${roleCond}
            ORDER BY
              CASE WHEN priority = 'high' THEN 0 WHEN priority = 'medium' THEN 1 ELSE 2 END ASC,
              created_at DESC
            LIMIT 2
          `);
          return res.rows.map((r) => ({
            id: r.id,
            category: r.category,
            priority: r.priority,
            title: r.title,
            reasoning: r.reasoning,
            targetSummary: r.target_summary,
            recommendedTiming: r.recommended_timing,
            suggestedActionType: r.suggested_action_type,
            suggestedActionPayload: r.suggested_action_payload ?? {},
            createdAt: r.created_at,
          }));
        }),
      ]);

    const payload = {
      accessScope: {
        scope: access.scope,
        role: access.role,
        canViewCompanyFinance: access.canViewCompanyFinance,
        canManageBroadcast: access.canManageBroadcast,
      },
      broadcastChart: broadcastBatch.slice(0, 8).reverse(),
      recentBroadcasts: broadcastBatch.slice(0, 5),
      aiBreakdown: aiBatch,
      commerceAndPipeline: commercialBatch,
      channels: channelsBatch,
      advisorRecs: advisorBatch,
      cacheMeta: {
        cached: false,
        generatedAt: new Date().toISOString(),
        ttlSeconds: ANALYTICS_TTL_SEC,
      },
    };

    await this.writeCache(cacheKey, ANALYTICS_TTL_SEC, payload);
    return payload;
  }

  async getQuotaUsage(tenantId: string) {
    const [tenant] = await this.databaseService.db
      .select({ quotas: tenants.quotas })
      .from(tenants)
      .where(eq(tenants.id, tenantId))
      .limit(1);

    const quotas = tenant?.quotas;
    const startOfDay = new Date();
    startOfDay.setHours(0, 0, 0, 0);
    const startOfMonth = new Date();
    startOfMonth.setDate(1);
    startOfMonth.setHours(0, 0, 0, 0);

    const monthKey = new Date().toISOString().slice(0, 7);
    const [aiTokensUsedRaw, counts] = await Promise.all([
      this.redisService.client.get(`ai_tokens:${tenantId}:${monthKey}`).catch(() => '0'),
      this.databaseService.runInTenantTransaction(tenantId, async (tx) => {
        const [chCount] = await tx
          .select({ count: sql<number>`count(*)::int` })
          .from(waChannels)
          .where(isNull(waChannels.deletedAt));
        const [bcToday] = await tx
          .select({ count: sql<number>`count(*) filter (where created_at >= ${startOfDay})::int` })
          .from(broadcastLogs);
        const [extMonth] = await tx
          .select({ count: sql<number>`count(*) filter (where created_at >= ${startOfMonth})::int` })
          .from(externalApiLogs);
        return { chCount, bcToday, extMonth };
      }),
    ]);

    return {
      items: [
        {
          key: 'maxChannels',
          label: 'Nomor WhatsApp & Saluran',
          used: counts.chCount?.count ?? 0,
          limit: quotas?.maxChannels ?? 3,
        },
        {
          key: 'dailyBroadcastLimit',
          label: 'Broadcast Hari Ini',
          used: counts.bcToday?.count ?? 0,
          limit: quotas?.dailyBroadcastLimit ?? 1000,
        },
        {
          key: 'monthlyAiTokens',
          label: 'Token AI Bulan Ini',
          used: Number(aiTokensUsedRaw ?? 0),
          limit: quotas?.monthlyAiTokens ?? 500000,
        },
        {
          key: 'monthlyExternalApiCalls',
          label: 'API Eksternal Bulan Ini',
          used: counts.extMonth?.count ?? 0,
          limit: quotas?.monthlyExternalApiCalls ?? 5000,
        },
      ],
    };
  }
}
