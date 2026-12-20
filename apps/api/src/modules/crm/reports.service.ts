import { createHash } from 'node:crypto';
import * as fs from 'node:fs';
import * as path from 'node:path';
import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  OnModuleDestroy,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Queue } from 'bullmq';
import { and, desc, eq, isNull, sql } from 'drizzle-orm';
import type { Response } from 'express';
import {
  calculateBusinessSeconds,
  isValidTimezone,
  normalizeTenantSlaConfig,
  QUEUE_REPORTS_ANALYTICS,
  SLA_DAY_KEYS,
  summarizeBusinessHoursLabel,
  type SlaDayKey,
  type SlaDaySchedule,
  type TenantSlaConfig,
} from '@crm/shared';
import { AuditLogService } from '../../database/audit-log.service';
import { DatabaseService, type TenantDb } from '../../database/database.service';
import {
  analyticsDailySummary,
  reportExportJobs,
  tenants,
  users,
  waChannels,
} from '../../database/schema';
import type { JwtUserPayload } from '../auth/jwt-auth.guard';
import { RedisService } from '../redis/redis.service';

export const REPORT_EXPORTS_DIR = path.resolve(process.cwd(), 'uploads', 'report-exports');

const OVERVIEW_CACHE_TTL_SEC = 180;
const REFRESH_LIMIT_TTL_SEC = 15;
const MAX_DATE_RANGE_DAYS = 366;
const DATE_YMD_RE = /^\d{4}-\d{2}-\d{2}$/;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export type ReportScopeKind = 'tenant' | 'team' | 'self';
export type ReportType =
  | 'summary'
  | 'agent_scorecard'
  | 'sla_tickets'
  | 'daily_trend'
  | 'business_funnel';
export type ReportExportFormat = 'csv' | 'xlsx' | 'pdf';

export interface ReportAccessScope {
  scope: ReportScopeKind;
  role: string;
  userId: string;
  allowedAgentIds: string[] | null; // null = unrestricted (tenant-wide)
  canViewBusiness: boolean;
  canEditSla: boolean;
  teamSize: number;
}

export interface ReportQueryInput {
  days?: string | number;
  from?: string;
  to?: string;
  channelId?: string;
  supervisorId?: string;
  refresh?: string | boolean;
}

export interface ResolvedDateRange {
  fromYmd: string;
  toYmd: string;
  fromUtc: Date;
  toUtcExclusive: Date;
  previousFromYmd: string;
  previousToYmd: string;
  previousFromUtc: Date;
  previousToUtcExclusive: Date;
  days: number;
  timezone: string;
}

export type ReportsQueueJobPayload =
  | { jobType: 'rollup-tenant'; tenantId: string; dates?: string[]; backfillPendingSla?: boolean }
  | { jobType: 'export-report'; tenantId: string; jobId: string }
  | { jobType: 'recompute-conversation-sla'; tenantId: string; conversationId: string };

export interface UpdateSlaConfigInput {
  mode?: 'business_hours' | '24_7';
  timezone?: string;
  frtTargetMinutes?: number;
  artTargetMinutes?: number;
  resolutionTargetMinutes?: number;
  schedule?: Record<SlaDayKey, SlaDaySchedule>;
  holidays?: string[];
}

interface AgentPresenceInfo {
  status: 'online' | 'offline';
  lastSeenAt: string | null;
}

export interface ReportOverviewResult {
  periodDays: number;
  messages: {
    inbound: number;
    outbound: number;
    aiReplies: number;
    humanReplies: number;
  };
  sla: {
    avgFirstResponseMinutes: number;
    slaTargetMinutes: number;
    slaCompliancePct: number;
    totalMeasured: number;
    openTickets: number;
    resolvedTickets: number;
    escalatedHandover: number;
  };
  dailySeries: Array<{ day: string; inbound: number; outbound: number }>;
  agentScorecard: Array<{
    id: string;
    fullName: string;
    role: string;
    supervisorName: string | null;
    assignedCount: number;
    resolvedCount: number;
    openCount: number;
    resolutionRate: number;
    avgHumanFrtMinutes: number;
    avgArtMinutes: number;
    avgResolutionMinutes: number;
    slaCompliancePct: number;
    slaBreachCount: number;
    slaBreachRatePct: number;
    csatAvg: number;
    csatCount: number;
    messagesSentCount: number;
    onlineStatus: 'online' | 'offline';
    lastSeenAt: string | null;
  }>;
  channelBreakdown: Array<{
    engine_type: string;
    channels_count: number;
    messages_count: number;
  }>;
  funnel: {
    broadcastCampaigns: number;
    broadcastSent: number;
    broadcastFailed: number;
    ctaClicks: number;
    ctwaClicks: number;
    ctwaLeads: number;
    flowSubmissions: number;
    totalDeals: number;
    wonDeals: number;
    wonValue: number;
  };
  accessScope: ReportAccessScope;
  dateRange: {
    from: string;
    to: string;
    days: number;
    previousFrom: string;
    previousTo: string;
    timezone: string;
  };
  businessHoursMeta: {
    mode: 'business_hours' | '24_7';
    timezone: string;
    frtTargetMinutes: number;
    artTargetMinutes: number;
    resolutionTargetMinutes: number;
    holidaysCount: number;
    scheduleSummary: string;
  };
  slaDetailed: {
    avgHumanFrtMinutes: number;
    avgBotFrtSeconds: number;
    avgArtMinutes: number;
    avgResolutionMinutes: number;
    slaCompliancePct: number;
    slaBreachCount: number;
    slaBreachRatePct: number;
    totalHumanMeasured: number;
    totalBotMeasured: number;
    aiDeflectedCount: number;
    aiDeflectionRatePct: number;
    csatAvg: number;
    csatCount: number;
  };
  comparison: {
    totalMessages: { deltaPct: number; deltaAbs: number };
    avgHumanFrtMinutes: { deltaPct: number; deltaAbs: number };
    slaCompliancePct: { deltaPct: number; deltaAbs: number };
    resolvedTickets: { deltaPct: number; deltaAbs: number };
    wonValue: { deltaPct: number; deltaAbs: number };
    commerceRevenue: { deltaPct: number; deltaAbs: number };
    broadcastDeliveryRate: { deltaPct: number; deltaAbs: number };
  };
  hourlySeries: Array<{ hour: number; label: string; inbound: number; outbound: number }>;
  commerceFunnel: {
    ctwaClicks: number;
    ctwaLeads: number;
    ctwaConversations: number;
    commerceOrdersCount: number;
    commercePaidOrdersCount: number;
    commerceRevenue: number;
    averageOrderValue: number;
    sysproSyncedOrdersCount: number;
    sysproSyncedRevenue: number;
    clickToLeadRatePct: number;
    leadToOrderRatePct: number;
  };
  broadcastPerformance: {
    campaignsCount: number;
    totalTargets: number;
    totalSent: number;
    totalFailed: number;
    deliveryRatePct: number;
    ctaClicks: number;
    ctaCtrPct: number;
    repliedCount: number;
    replyRatePct: number;
    recentCampaigns: Array<{
      id: string;
      name: string;
      status: string;
      totalTargets: number;
      sentCount: number;
      failedCount: number;
      deliveryRatePct: number;
      createdAt: string;
    }>;
  };
  channelDetails: Array<{
    id: string;
    name: string;
    phoneNumber: string | null;
    engineType: string;
    status: string;
    inboundCount: number;
    outboundCount: number;
    avgFrtMinutes: number;
    slaCompliancePct: number;
  }>;
  meta: {
    cached: boolean;
    generatedAt: string;
    dataSource: 'hybrid_summary' | 'live_indexed';
  };
}

type RawConversationSlaRow = {
  [key: string]: unknown;
  id: string;
  created_at: Date;
  first_inbound_at: Date | null;
  first_bot_reply_at: Date | null;
  handover_at: Date | null;
  first_human_reply_at: Date | null;
  first_human_agent_id: string | null;
  resolved_at: Date | null;
  ticket_status: string;
  active_handler: string;
  assigned_agent_id: string | null;
  channel_id: string;
  csat_score: number | null;
  frt_business_seconds: number | null;
  bot_frt_seconds: number | null;
  art_business_seconds: number | null;
  resolution_business_seconds: number | null;
  sla_breached: boolean | null;
};

export function escapeCsvCell(value: unknown): string {
  const str = value === null || value === undefined ? '' : String(value);
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

function round1(n: number): number {
  if (!Number.isFinite(n)) return 0;
  return Math.round(n * 10) / 10;
}

function pctChange(current: number, previous: number): { deltaPct: number; deltaAbs: number } {
  const deltaAbs = round1(current - previous);
  if (previous <= 0) {
    return { deltaPct: current > 0 ? 100 : 0, deltaAbs };
  }
  return { deltaPct: round1(((current - previous) / previous) * 100), deltaAbs };
}

function shiftYmd(ymd: string, deltaDays: number): string {
  const [y, m, d] = ymd.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + deltaDays));
  return `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, '0')}-${String(dt.getUTCDate()).padStart(2, '0')}`;
}

function getLocalTodayYmd(timezone: string): string {
  const tz = isValidTimezone(timezone) ? timezone : 'Asia/Jakarta';
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: tz,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(new Date());
  const y = parts.find((p) => p.type === 'year')?.value ?? '2026';
  const m = parts.find((p) => p.type === 'month')?.value ?? '01';
  const d = parts.find((p) => p.type === 'day')?.value ?? '01';
  return `${y}-${m}-${d}`;
}

function localYmdStartToUtc(ymd: string, timezone: string): Date {
  const tz = isValidTimezone(timezone) ? timezone : 'Asia/Jakarta';
  const [year, month, day] = ymd.split('-').map(Number);
  const approx = Date.UTC(year, month - 1, day, 0, 0, 0);
  const fmt = new Intl.DateTimeFormat('en-US', {
    timeZone: tz,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
  });
  const toUtcRepr = (ms: number) => {
    const parts = fmt.formatToParts(new Date(ms));
    const g = (t: string) => Number(parts.find((p) => p.type === t)?.value ?? 0);
    const h = g('hour') === 24 ? 0 : g('hour');
    return Date.UTC(g('year'), g('month') - 1, g('day'), h, g('minute'), g('second'));
  };
  const first = approx - (toUtcRepr(approx) - approx);
  const second = first - (toUtcRepr(first) - approx);
  return new Date(second);
}

function diffDaysInclusive(fromYmd: string, toYmd: string): number {
  const [fy, fm, fd] = fromYmd.split('-').map(Number);
  const [ty, tm, td] = toYmd.split('-').map(Number);
  const diffMs = Date.UTC(ty, tm - 1, td) - Date.UTC(fy, fm - 1, fd);
  return Math.floor(diffMs / 86_400_000) + 1;
}

function toSafeUuid(val?: string | null): string | null {
  if (!val) return null;
  const trimmed = val.trim();
  return UUID_RE.test(trimmed) ? trimmed : null;
}

/**
 * Pure PDF 1.4 generator for lightweight executive reports (zero headless browser, anti-OOM).
 */
export function buildExecutivePdfBuffer(title: string, sections: Array<{ heading: string; lines: string[] }>): Buffer {
  const sanitizePdfText = (input: string) =>
    input
      .replace(/[^\x20-\x7E]/g, ' ')
      .replace(/\\/g, '\\\\')
      .replace(/\(/g, '\\(')
      .replace(/\)/g, '\\)');

  const maxLinesPerPage = 48;
  const pages: string[][] = [[]];
  const pushLine = (encoded: string) => {
    let curr = pages[pages.length - 1];
    if (curr.length >= maxLinesPerPage) {
      curr = [];
      pages.push(curr);
    }
    curr.push(encoded);
  };

  const lineOps: Array<{ text: string; size: number; bold?: boolean }> = [];
  lineOps.push({ text: title, size: 15, bold: true });
  lineOps.push({ text: `Dicetak: ${new Date().toISOString().replace('T', ' ').slice(0, 19)} UTC`, size: 9 });
  lineOps.push({ text: '--------------------------------------------------------------------------------', size: 8 });
  for (const sec of sections) {
    lineOps.push({ text: '', size: 8 });
    lineOps.push({ text: sec.heading, size: 11, bold: true });
    for (const line of sec.lines) {
      lineOps.push({ text: line, size: 9 });
    }
  }

  for (const item of lineOps) {
    if (!item.text) {
      pushLine('');
    } else {
      const fontKey = item.bold ? '/F2' : '/F1';
      pushLine(`${fontKey} ${item.size} Tf (${sanitizePdfText(item.text.slice(0, 110))}) Tj`);
    }
  }

  const objects: string[] = [];
  // 1: Catalog, 2: Pages, 3: F1 Helvetica, 4: F2 Helvetica-Bold
  objects.push('');
  objects.push('');
  objects.push('3 0 obj << /Type /Font /Subtype /Type1 /BaseFont /Helvetica >> endobj');
  objects.push('4 0 obj << /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >> endobj');

  const pageObjNums: number[] = [];
  for (const lines of pages) {
    const contentLines = ['BT', '42 790 Td', '14 TL'];
    for (const op of lines) {
      if (op) contentLines.push(op);
      contentLines.push('T*');
    }
    contentLines.push('ET');
    const streamData = contentLines.join('\n');
    const contentObjNum = objects.length + 1;
    objects.push(
      `${contentObjNum} 0 obj << /Length ${Buffer.byteLength(streamData, 'utf8')} >> stream\n${streamData}\nendstream endobj`,
    );

    const pageObjNum = objects.length + 1;
    pageObjNums.push(pageObjNum);
    objects.push(
      `${pageObjNum} 0 obj << /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents ${contentObjNum} 0 R >> endobj`,
    );
  }

  objects[0] = '1 0 obj << /Type /Catalog /Pages 2 0 R >> endobj';
  objects[1] = `2 0 obj << /Type /Pages /Kids [${pageObjNums.map((n) => `${n} 0 R`).join(' ')}] /Count ${pageObjNums.length} >> endobj`;

  let pdf = '%PDF-1.4\n';
  const offsets: number[] = [0];
  for (const obj of objects) {
    offsets.push(Buffer.byteLength(pdf, 'utf8'));
    pdf += `${obj}\n`;
  }
  const xrefOffset = Buffer.byteLength(pdf, 'utf8');
  pdf += `xref\n0 ${objects.length + 1}\n`;
  pdf += '0000000000 65535 f \n';
  for (let i = 1; i < offsets.length; i++) {
    pdf += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`;
  }
  pdf += `trailer << /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`;
  return Buffer.from(pdf, 'utf8');
}

@Injectable()
export class ReportsService implements OnModuleDestroy {
  private readonly reportsQueue: Queue<ReportsQueueJobPayload>;

  constructor(
    private readonly databaseService: DatabaseService,
    private readonly redisService: RedisService,
    private readonly auditLogService: AuditLogService,
    private readonly configService: ConfigService,
  ) {
    fs.mkdirSync(REPORT_EXPORTS_DIR, { recursive: true });
    this.reportsQueue = new Queue<ReportsQueueJobPayload>(QUEUE_REPORTS_ANALYTICS, {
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

  async resolveAccessScope(tenantId: string, user?: JwtUserPayload): Promise<ReportAccessScope> {
    const role = (user?.role ?? 'agent').toLowerCase();
    const userId = user?.sub ?? '';

    if (role === 'super_admin' || role === 'owner' || role === 'admin') {
      return {
        scope: 'tenant',
        role,
        userId,
        allowedAgentIds: null,
        canViewBusiness: true,
        canEditSla: true,
        teamSize: 0,
      };
    }

    if (role === 'supervisor' && toSafeUuid(userId)) {
      const members = await this.databaseService.runInTenantTransaction(tenantId, async (tx) =>
        tx
          .select({ id: users.id })
          .from(users)
          .where(and(eq(users.spvUserId, userId), isNull(users.deletedAt))),
      );
      const allowed = Array.from(new Set([userId, ...members.map((m) => m.id)]));
      return {
        scope: 'team',
        role,
        userId,
        allowedAgentIds: allowed,
        canViewBusiness: true,
        canEditSla: false,
        teamSize: allowed.length,
      };
    }

    return {
      scope: 'self',
      role,
      userId,
      allowedAgentIds: toSafeUuid(userId) ? [userId] : [],
      canViewBusiness: false,
      canEditSla: false,
      teamSize: 1,
    };
  }

  async loadTenantSlaConfig(tenantId: string): Promise<TenantSlaConfig> {
    const row = await this.databaseService.runInTenantTransaction(tenantId, async (tx) =>
      this.loadTenantSlaConfigTx(tx, tenantId),
    );
    return row;
  }

  async loadTenantSlaConfigTx(tx: TenantDb, tenantId: string): Promise<TenantSlaConfig> {
    const [tenant] = await tx
      .select({
        timezone: tenants.timezone,
        businessHours: tenants.businessHours,
        slaConfig: tenants.slaConfig,
      })
      .from(tenants)
      .where(eq(tenants.id, tenantId))
      .limit(1);

    return normalizeTenantSlaConfig(
      tenant?.slaConfig ?? null,
      tenant?.businessHours ?? null,
      tenant?.timezone ?? 'Asia/Jakarta',
    );
  }

  resolveDateRange(input: ReportQueryInput, timezone: string): ResolvedDateRange {
    const todayYmd = getLocalTodayYmd(timezone);
    let fromYmd: string;
    let toYmd: string;

    if (input.from && input.to && DATE_YMD_RE.test(input.from) && DATE_YMD_RE.test(input.to)) {
      fromYmd = input.from;
      toYmd = input.to;
      if (toYmd < fromYmd) {
        const tmp = fromYmd;
        fromYmd = toYmd;
        toYmd = tmp;
      }
      const span = diffDaysInclusive(fromYmd, toYmd);
      if (span > MAX_DATE_RANGE_DAYS) {
        fromYmd = shiftYmd(toYmd, -(MAX_DATE_RANGE_DAYS - 1));
      }
    } else {
      const days = Math.min(MAX_DATE_RANGE_DAYS, Math.max(1, Number(input.days) || 30));
      toYmd = todayYmd;
      fromYmd = shiftYmd(todayYmd, -(days - 1));
    }

    const days = diffDaysInclusive(fromYmd, toYmd);
    const previousToYmd = shiftYmd(fromYmd, -1);
    const previousFromYmd = shiftYmd(previousToYmd, -(days - 1));

    return {
      fromYmd,
      toYmd,
      fromUtc: localYmdStartToUtc(fromYmd, timezone),
      toUtcExclusive: localYmdStartToUtc(shiftYmd(toYmd, 1), timezone),
      previousFromYmd,
      previousToYmd,
      previousFromUtc: localYmdStartToUtc(previousFromYmd, timezone),
      previousToUtcExclusive: localYmdStartToUtc(shiftYmd(previousToYmd, 1), timezone),
      days,
      timezone,
    };
  }

  private async resolveEffectiveAgentFilter(
    tenantId: string,
    access: ReportAccessScope,
    supervisorIdParam?: string,
  ): Promise<string[] | null> {
    if (access.allowedAgentIds !== null) {
      return access.allowedAgentIds;
    }
    const supId = toSafeUuid(supervisorIdParam);
    if (!supId) return null;

    const members = await this.databaseService.runInTenantTransaction(tenantId, async (tx) =>
      tx
        .select({ id: users.id })
        .from(users)
        .where(and(eq(users.spvUserId, supId), isNull(users.deletedAt))),
    );
    return Array.from(new Set([supId, ...members.map((m) => m.id)]));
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
      // Redis offline fallback: treat as offline
    }
    return map;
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

  private buildCacheKey(
    tenantId: string,
    access: ReportAccessScope,
    range: ResolvedDateRange,
    channelId: string | null,
    supervisorId: string | null,
  ): string {
    const scopeKey =
      access.scope === 'tenant'
        ? `tenant:${supervisorId ?? 'all'}`
        : `${access.scope}:${access.userId}`;
    const raw = `${scopeKey}:${range.fromYmd}:${range.toYmd}:${channelId ?? 'all'}`;
    const hash = createHash('sha1').update(raw).digest('hex').slice(0, 16);
    return `reports:overview:v2:${tenantId}:${hash}`;
  }

  async invalidateTenantCache(tenantId: string): Promise<void> {
    try {
      const pattern = `reports:overview:v2:${tenantId}:*`;
      let cursor = '0';
      do {
        const [nextCursor, keys] = await this.redisService.client.scan(
          cursor,
          'MATCH',
          pattern,
          'COUNT',
          100,
        );
        cursor = nextCursor;
        if (keys.length > 0) {
          await this.redisService.client.del(...keys);
        }
      } while (cursor !== '0');
    } catch {
      // ignore redis errors
    }
  }

  /**
   * Compute & persist Business-Hours SLA metrics for a single conversation.
   */
  async computeAndPersistConversationSla(
    tx: TenantDb,
    tenantId: string,
    conversationId: string,
    slaConfig: TenantSlaConfig,
  ): Promise<void> {
    const [conv] = await tx.execute<{
      id: string;
      created_at: Date;
      handover_at: Date | null;
      resolved_at: Date | null;
      first_human_reply_at: Date | null;
      first_human_agent_id: string | null;
    }>(sql`
      SELECT id, created_at, handover_at, resolved_at, first_human_reply_at, first_human_agent_id
      FROM conversations
      WHERE id = ${conversationId}::uuid
      LIMIT 1
    `).then((r) => r.rows);

    if (!conv) return;

    const msgRows = await tx.execute<{
      direction: string;
      sender_type: string;
      sender_user_id: string | null;
      created_at: Date;
    }>(sql`
      SELECT direction, sender_type, sender_user_id, created_at
      FROM messages
      WHERE conversation_id = ${conversationId}::uuid
      ORDER BY created_at ASC
      LIMIT 500
    `).then((r) => r.rows);

    let firstInbound: Date | null = null;
    let firstBotReply: Date | null = null;
    let firstHumanReply: Date | null = conv.first_human_reply_at
      ? new Date(conv.first_human_reply_at)
      : null;
    let firstHumanAgentId: string | null = conv.first_human_agent_id;

    // ART turn tracking: wait for human reply after each inbound message (post-handover or when no bot reply followed)
    const artSamples: number[] = [];
    let pendingInboundAt: Date | null = null;
    const handoverAt = conv.handover_at ? new Date(conv.handover_at) : null;

    for (const m of msgRows) {
      const ts = new Date(m.created_at);
      if (m.direction === 'inbound') {
        if (!firstInbound) firstInbound = ts;
        if (!pendingInboundAt) pendingInboundAt = ts;
      } else if (m.direction === 'outbound') {
        const isBot = (m.sender_type ?? '').startsWith('bot_');
        const isHuman = m.sender_type === 'human';
        if (isBot && !firstBotReply && firstInbound && ts >= firstInbound) {
          firstBotReply = ts;
        }
        if (isHuman) {
          if (!firstHumanReply && firstInbound && ts >= firstInbound) {
            firstHumanReply = ts;
            if (!firstHumanAgentId && m.sender_user_id) {
              firstHumanAgentId = m.sender_user_id;
            }
          }
          if (pendingInboundAt && ts >= pendingInboundAt) {
            const turnStart =
              handoverAt && pendingInboundAt < handoverAt && ts >= handoverAt
                ? handoverAt
                : pendingInboundAt;
            const secs = calculateBusinessSeconds(turnStart, ts, slaConfig);
            artSamples.push(secs);
            pendingInboundAt = null;
          }
        }
      }
    }

    const botFrtSeconds =
      firstInbound && firstBotReply && firstBotReply >= firstInbound
        ? Math.max(0, Math.round((firstBotReply.getTime() - firstInbound.getTime()) / 1000))
        : null;

    let frtBusinessSeconds: number | null = null;
    let slaBreached: boolean | null = null;
    if (firstHumanReply) {
      const frtOrigin =
        handoverAt && (!firstInbound || handoverAt >= firstInbound) && firstHumanReply >= handoverAt
          ? handoverAt
          : firstInbound;
      if (frtOrigin && firstHumanReply >= frtOrigin) {
        frtBusinessSeconds = calculateBusinessSeconds(frtOrigin, firstHumanReply, slaConfig);
        slaBreached = frtBusinessSeconds > slaConfig.frtTargetMinutes * 60;
      }
    }

    const artBusinessSeconds =
      artSamples.length > 0
        ? Math.round(artSamples.reduce((a, b) => a + b, 0) / artSamples.length)
        : frtBusinessSeconds;

    const resolvedAt = conv.resolved_at ? new Date(conv.resolved_at) : null;
    const resolutionOrigin = handoverAt ?? firstInbound ?? new Date(conv.created_at);
    const resolutionBusinessSeconds =
      resolvedAt && resolvedAt >= resolutionOrigin
        ? calculateBusinessSeconds(resolutionOrigin, resolvedAt, slaConfig)
        : null;

    await tx.execute(sql`
      UPDATE conversations
      SET
        first_inbound_at = COALESCE(${firstInbound}, first_inbound_at),
        first_bot_reply_at = COALESCE(${firstBotReply}, first_bot_reply_at),
        first_human_reply_at = COALESCE(${firstHumanReply}, first_human_reply_at),
        first_human_agent_id = COALESCE(${firstHumanAgentId}::uuid, first_human_agent_id),
        bot_frt_seconds = ${botFrtSeconds},
        frt_business_seconds = ${frtBusinessSeconds},
        art_business_seconds = ${artBusinessSeconds},
        resolution_business_seconds = ${resolutionBusinessSeconds},
        sla_breached = ${slaBreached},
        sla_computed_at = NOW()
      WHERE tenant_id = ${tenantId}::uuid
        AND id = ${conversationId}::uuid
    `);
  }

  /**
   * Compute live business-hours SLA seconds for a conversation row (used as fallback when worker hasn't rolled up yet).
   */
  private computeRowSlaFallback(row: RawConversationSlaRow, slaConfig: TenantSlaConfig) {
    const firstIn = row.first_inbound_at ? new Date(row.first_inbound_at) : null;
    const firstBot = row.first_bot_reply_at ? new Date(row.first_bot_reply_at) : null;
    const handover = row.handover_at ? new Date(row.handover_at) : null;
    const firstHuman = row.first_human_reply_at ? new Date(row.first_human_reply_at) : null;
    const resolved = row.resolved_at ? new Date(row.resolved_at) : null;

    let botFrtSec = row.bot_frt_seconds;
    if (botFrtSec === null && firstIn && firstBot && firstBot >= firstIn) {
      botFrtSec = Math.max(0, Math.round((firstBot.getTime() - firstIn.getTime()) / 1000));
    }

    let frtSec = row.frt_business_seconds;
    let breached = row.sla_breached;
    if (frtSec === null && firstHuman) {
      const origin =
        handover && (!firstIn || handover >= firstIn) && firstHuman >= handover
          ? handover
          : firstIn;
      if (origin && firstHuman >= origin) {
        frtSec = calculateBusinessSeconds(origin, firstHuman, slaConfig);
        breached = frtSec > slaConfig.frtTargetMinutes * 60;
      }
    } else if (frtSec !== null && breached === null) {
      breached = frtSec > slaConfig.frtTargetMinutes * 60;
    }

    const artSec = row.art_business_seconds ?? frtSec;

    let resSec = row.resolution_business_seconds;
    if (resSec === null && resolved) {
      const origin = handover ?? firstIn ?? new Date(row.created_at);
      if (resolved >= origin) {
        resSec = calculateBusinessSeconds(origin, resolved, slaConfig);
      }
    }

    const isAiDeflected =
      row.ticket_status === 'resolved' &&
      !firstHuman &&
      (row.active_handler?.startsWith('bot_') || Boolean(firstBot));

    return { botFrtSec, frtSec, artSec, resSec, breached, isAiDeflected };
  }

  /**
   * Roll up daily & hourly summary tables for a tenant (executed by Docker BullMQ worker & cron).
   */
  async rollupTenantAnalytics(
    tenantId: string,
    targetDates?: string[],
    backfillPendingSla = true,
  ): Promise<{ datesProcessed: number; slaRecomputed: number }> {
    const slaConfig = await this.loadTenantSlaConfig(tenantId);
    const tz = slaConfig.timezone;
    const todayYmd = getLocalTodayYmd(tz);
    const dates =
      targetDates && targetDates.length > 0
        ? targetDates.filter((d) => DATE_YMD_RE.test(d))
        : [shiftYmd(todayYmd, -1), todayYmd];

    let slaRecomputed = 0;

    if (backfillPendingSla) {
      const pendingIds = await this.databaseService.runInTenantTransaction(tenantId, async (tx) =>
        tx.execute<{ id: string }>(sql`
          SELECT id
          FROM conversations
          WHERE sla_computed_at IS NULL
          ORDER BY updated_at DESC
          LIMIT 200
        `).then((r) => r.rows.map((x) => x.id)),
      );

      for (const convId of pendingIds) {
        await this.databaseService.runInTenantTransaction(tenantId, async (tx) => {
          await this.computeAndPersistConversationSla(tx, tenantId, convId, slaConfig);
        });
        slaRecomputed++;
      }
    }

    for (const ymd of dates) {
      const dayStart = localYmdStartToUtc(ymd, tz);
      const dayEnd = localYmdStartToUtc(shiftYmd(ymd, 1), tz);

      await this.databaseService.runInTenantTransaction(tenantId, async (tx) => {
        // 1. Hourly message roll-up (total + per channel)
        await tx.execute(sql`
          INSERT INTO analytics_hourly_summary (
            tenant_id, bucket_hour, channel_key, inbound_count, outbound_count, ai_reply_count, human_reply_count, updated_at
          )
          SELECT
            ${tenantId}::uuid,
            date_trunc('hour', created_at),
            'all',
            count(*) filter (where direction = 'inbound')::int,
            count(*) filter (where direction = 'outbound')::int,
            count(*) filter (where direction = 'outbound' and sender_type like 'bot_%')::int,
            count(*) filter (where direction = 'outbound' and sender_type = 'human')::int,
            NOW()
          FROM messages
          WHERE created_at >= ${dayStart} AND created_at < ${dayEnd}
          GROUP BY date_trunc('hour', created_at)
          ON CONFLICT (tenant_id, bucket_hour, channel_key) DO UPDATE SET
            inbound_count = EXCLUDED.inbound_count,
            outbound_count = EXCLUDED.outbound_count,
            ai_reply_count = EXCLUDED.ai_reply_count,
            human_reply_count = EXCLUDED.human_reply_count,
            updated_at = NOW()
        `);

        await tx.execute(sql`
          INSERT INTO analytics_hourly_summary (
            tenant_id, bucket_hour, channel_key, inbound_count, outbound_count, ai_reply_count, human_reply_count, updated_at
          )
          SELECT
            ${tenantId}::uuid,
            date_trunc('hour', created_at),
            channel_id::text,
            count(*) filter (where direction = 'inbound')::int,
            count(*) filter (where direction = 'outbound')::int,
            count(*) filter (where direction = 'outbound' and sender_type like 'bot_%')::int,
            count(*) filter (where direction = 'outbound' and sender_type = 'human')::int,
            NOW()
          FROM messages
          WHERE created_at >= ${dayStart} AND created_at < ${dayEnd}
          GROUP BY date_trunc('hour', created_at), channel_id
          ON CONFLICT (tenant_id, bucket_hour, channel_key) DO UPDATE SET
            inbound_count = EXCLUDED.inbound_count,
            outbound_count = EXCLUDED.outbound_count,
            ai_reply_count = EXCLUDED.ai_reply_count,
            human_reply_count = EXCLUDED.human_reply_count,
            updated_at = NOW()
        `);

        // 2. Daily summary (channel_key='all', agent_key='all')
        const [msgAgg] = await tx.execute<{
          inbound_count: number;
          outbound_count: number;
          ai_reply_count: number;
          human_reply_count: number;
        }>(sql`
          SELECT
            count(*) filter (where direction = 'inbound')::int AS inbound_count,
            count(*) filter (where direction = 'outbound')::int AS outbound_count,
            count(*) filter (where direction = 'outbound' and sender_type like 'bot_%')::int AS ai_reply_count,
            count(*) filter (where direction = 'outbound' and sender_type = 'human')::int AS human_reply_count
          FROM messages
          WHERE created_at >= ${dayStart} AND created_at < ${dayEnd}
        `).then((r) => r.rows);

        const [convAgg] = await tx.execute<{
          opened: number;
          resolved: number;
          handover: number;
          ai_deflected: number;
          frt_sum: number;
          frt_cnt: number;
          bot_frt_sum: number;
          bot_frt_cnt: number;
          art_sum: number;
          art_cnt: number;
          res_sum: number;
          res_cnt: number;
          sla_met: number;
          sla_breach: number;
          csat_sum: number;
          csat_cnt: number;
        }>(sql`
          SELECT
            count(*)::int AS opened,
            count(*) filter (where ticket_status = 'resolved')::int AS resolved,
            count(*) filter (where handover_at IS NOT NULL OR active_handler = 'human')::int AS handover,
            count(*) filter (where ticket_status = 'resolved' AND first_human_reply_at IS NULL AND (active_handler LIKE 'bot_%' OR first_bot_reply_at IS NOT NULL))::int AS ai_deflected,
            coalesce(sum(frt_business_seconds) filter (where frt_business_seconds IS NOT NULL), 0)::bigint AS frt_sum,
            count(*) filter (where frt_business_seconds IS NOT NULL)::int AS frt_cnt,
            coalesce(sum(bot_frt_seconds) filter (where bot_frt_seconds IS NOT NULL), 0)::bigint AS bot_frt_sum,
            count(*) filter (where bot_frt_seconds IS NOT NULL)::int AS bot_frt_cnt,
            coalesce(sum(art_business_seconds) filter (where art_business_seconds IS NOT NULL), 0)::bigint AS art_sum,
            count(*) filter (where art_business_seconds IS NOT NULL)::int AS art_cnt,
            coalesce(sum(resolution_business_seconds) filter (where resolution_business_seconds IS NOT NULL), 0)::bigint AS res_sum,
            count(*) filter (where resolution_business_seconds IS NOT NULL)::int AS res_cnt,
            count(*) filter (where sla_breached = false)::int AS sla_met,
            count(*) filter (where sla_breached = true)::int AS sla_breach,
            coalesce(sum(csat_score) filter (where csat_score IS NOT NULL), 0)::int AS csat_sum,
            count(*) filter (where csat_score IS NOT NULL)::int AS csat_cnt
          FROM conversations
          WHERE created_at >= ${dayStart} AND created_at < ${dayEnd}
        `).then((r) => r.rows);

        await tx.execute(sql`
          INSERT INTO analytics_daily_summary (
            tenant_id, summary_date, channel_key, agent_key,
            inbound_count, outbound_count, ai_reply_count, human_reply_count,
            conversations_opened, conversations_resolved, escalated_handover_count, ai_deflected_count,
            frt_sum_seconds, frt_measured_count, bot_frt_sum_seconds, bot_frt_measured_count,
            art_sum_seconds, art_measured_count, resolution_sum_seconds, resolution_measured_count,
            sla_met_count, sla_breach_count, csat_sum, csat_count, updated_at
          ) VALUES (
            ${tenantId}::uuid, ${ymd}::date, 'all', 'all',
            ${msgAgg?.inbound_count ?? 0}, ${msgAgg?.outbound_count ?? 0},
            ${msgAgg?.ai_reply_count ?? 0}, ${msgAgg?.human_reply_count ?? 0},
            ${convAgg?.opened ?? 0}, ${convAgg?.resolved ?? 0},
            ${convAgg?.handover ?? 0}, ${convAgg?.ai_deflected ?? 0},
            ${convAgg?.frt_sum ?? 0}, ${convAgg?.frt_cnt ?? 0},
            ${convAgg?.bot_frt_sum ?? 0}, ${convAgg?.bot_frt_cnt ?? 0},
            ${convAgg?.art_sum ?? 0}, ${convAgg?.art_cnt ?? 0},
            ${convAgg?.res_sum ?? 0}, ${convAgg?.res_cnt ?? 0},
            ${convAgg?.sla_met ?? 0}, ${convAgg?.sla_breach ?? 0},
            ${convAgg?.csat_sum ?? 0}, ${convAgg?.csat_cnt ?? 0},
            NOW()
          )
          ON CONFLICT (tenant_id, summary_date, channel_key, agent_key) DO UPDATE SET
            inbound_count = EXCLUDED.inbound_count,
            outbound_count = EXCLUDED.outbound_count,
            ai_reply_count = EXCLUDED.ai_reply_count,
            human_reply_count = EXCLUDED.human_reply_count,
            conversations_opened = EXCLUDED.conversations_opened,
            conversations_resolved = EXCLUDED.conversations_resolved,
            escalated_handover_count = EXCLUDED.escalated_handover_count,
            ai_deflected_count = EXCLUDED.ai_deflected_count,
            frt_sum_seconds = EXCLUDED.frt_sum_seconds,
            frt_measured_count = EXCLUDED.frt_measured_count,
            bot_frt_sum_seconds = EXCLUDED.bot_frt_sum_seconds,
            bot_frt_measured_count = EXCLUDED.bot_frt_measured_count,
            art_sum_seconds = EXCLUDED.art_sum_seconds,
            art_measured_count = EXCLUDED.art_measured_count,
            resolution_sum_seconds = EXCLUDED.resolution_sum_seconds,
            resolution_measured_count = EXCLUDED.resolution_measured_count,
            sla_met_count = EXCLUDED.sla_met_count,
            sla_breach_count = EXCLUDED.sla_breach_count,
            csat_sum = EXCLUDED.csat_sum,
            csat_count = EXCLUDED.csat_count,
            updated_at = NOW()
        `);
      });
    }

    await this.invalidateTenantCache(tenantId);
    return { datesProcessed: dates.length, slaRecomputed };
  }

  async getFilterOptions(tenantId: string, user?: JwtUserPayload) {
    const access = await this.resolveAccessScope(tenantId, user);

    return this.databaseService.runInTenantTransaction(tenantId, async (tx) => {
      const channels = await tx
        .select({
          id: waChannels.id,
          name: waChannels.name,
          phoneNumber: waChannels.phoneNumber,
          engineType: waChannels.engineType,
          status: waChannels.status,
        })
        .from(waChannels)
        .where(isNull(waChannels.deletedAt))
        .orderBy(waChannels.name);

      let supervisors: Array<{ id: string; fullName: string; teamSize: number }> = [];
      if (access.scope === 'tenant') {
        const supRows = await tx.execute<{
          id: string;
          full_name: string;
          team_size: number;
        }>(sql`
          SELECT
            u.id,
            u.full_name,
            (SELECT count(*)::int FROM users m WHERE m.spv_user_id = u.id AND m.deleted_at IS NULL) + 1 AS team_size
          FROM users u
          WHERE u.deleted_at IS NULL
            AND u.is_active = true
            AND u.role IN ('supervisor', 'admin', 'owner')
          ORDER BY u.full_name ASC
        `);
        supervisors = supRows.rows.map((r) => ({
          id: r.id,
          fullName: r.full_name,
          teamSize: r.team_size,
        }));
      }

      return {
        accessScope: access,
        channels,
        supervisors,
      };
    });
  }

  async getOverview(
    tenantId: string,
    user: JwtUserPayload | undefined,
    query: ReportQueryInput,
  ): Promise<ReportOverviewResult> {
    const access = await this.resolveAccessScope(tenantId, user);
    const slaConfig = await this.loadTenantSlaConfig(tenantId);
    const range = this.resolveDateRange(query, slaConfig.timezone);
    const channelId = toSafeUuid(query.channelId);
    const supervisorId = access.scope === 'tenant' ? toSafeUuid(query.supervisorId) : null;
    const cacheKey = this.buildCacheKey(tenantId, access, range, channelId, supervisorId);
    const wantsRefresh = query.refresh === '1' || query.refresh === 'true' || query.refresh === true;

    if (wantsRefresh) {
      const rlKey = `reports:refresh:rl:${tenantId}:${access.userId || 'anon'}`;
      const allowed = await this.redisService.client
        .set(rlKey, '1', 'EX', REFRESH_LIMIT_TTL_SEC, 'NX')
        .catch(() => 'OK');
      if (allowed) {
        await this.redisService.client.del(cacheKey).catch(() => undefined);
      }
    } else {
      const cached = await this.redisService.client.get(cacheKey).catch(() => null);
      if (cached) {
        try {
          const parsed = JSON.parse(cached) as ReportOverviewResult;
          return {
            ...parsed,
            meta: {
              ...parsed.meta,
              cached: true,
            },
          };
        } catch {
          // ignore corrupted cache
        }
      }
    }

    const effectiveAgentIds = await this.resolveEffectiveAgentFilter(tenantId, access, supervisorId ?? undefined);
    const presenceMap = await this.getAgentPresenceMap(tenantId);

    const payload = await this.databaseService.runInTenantTransaction(tenantId, async (tx) => {
      const tz = slaConfig.timezone;
      const agentFilterArray = effectiveAgentIds ? this.buildAgentUuidArraySql(effectiveAgentIds) : null;
      const msgChannelClause = channelId ? sql`AND m.channel_id = ${channelId}::uuid` : sql``;
      const convChannelClause = channelId ? sql`AND c.channel_id = ${channelId}::uuid` : sql``;
      const convAgentClause = agentFilterArray
        ? sql`AND c.assigned_agent_id = ANY(${agentFilterArray})`
        : sql``;
      const msgAgentScopeClause = agentFilterArray
        ? sql`AND (m.sender_user_id = ANY(${agentFilterArray}) OR EXISTS (SELECT 1 FROM conversations mc WHERE mc.id = m.conversation_id AND mc.assigned_agent_id = ANY(${agentFilterArray})))`
        : sql``;

      // Check pre-aggregated summary coverage (used only for unrestricted tenant overview without channel/agent filters)
      let dataSource: 'hybrid_summary' | 'live_indexed' = 'live_indexed';
      const todayYmd = getLocalTodayYmd(tz);
      let dailyMap = new Map<string, { day: string; inbound: number; outbound: number }>();

      if (access.scope === 'tenant' && !channelId && !supervisorId && range.fromYmd < todayYmd) {
        const summaryRows = await tx
          .select({
            summaryDate: analyticsDailySummary.summaryDate,
            inboundCount: analyticsDailySummary.inboundCount,
            outboundCount: analyticsDailySummary.outboundCount,
          })
          .from(analyticsDailySummary)
          .where(
            and(
              eq(analyticsDailySummary.channelKey, 'all'),
              eq(analyticsDailySummary.agentKey, 'all'),
              sql`${analyticsDailySummary.summaryDate} >= ${range.fromYmd}::date`,
              sql`${analyticsDailySummary.summaryDate} < ${todayYmd}::date`,
            ),
          );

        if (summaryRows.length > 0) {
          dataSource = 'hybrid_summary';
          for (const r of summaryRows) {
            const dStr = String(r.summaryDate).slice(0, 10);
            dailyMap.set(dStr, {
              day: dStr,
              inbound: r.inboundCount,
              outbound: r.outboundCount,
            });
          }
        }
      }

      // Live indexed message summary (current period + previous period)
      const [msgCurrRows, msgPrevRows] = await Promise.all([
        tx.execute<{
          inbound: number;
          outbound: number;
          ai_replies: number;
          human_replies: number;
        }>(sql`
          SELECT
            count(*) filter (where m.direction = 'inbound')::int AS inbound,
            count(*) filter (where m.direction = 'outbound')::int AS outbound,
            count(*) filter (where m.direction = 'outbound' and m.sender_type like 'bot_%')::int AS ai_replies,
            count(*) filter (where m.direction = 'outbound' and m.sender_type = 'human')::int AS human_replies
          FROM messages m
          WHERE m.created_at >= ${range.fromUtc} AND m.created_at < ${range.toUtcExclusive}
          ${msgChannelClause}
          ${msgAgentScopeClause}
        `),
        tx.execute<{ total: number }>(sql`
          SELECT count(*)::int AS total
          FROM messages m
          WHERE m.created_at >= ${range.previousFromUtc} AND m.created_at < ${range.previousToUtcExclusive}
          ${msgChannelClause}
          ${msgAgentScopeClause}
        `),
      ]);

      const msgCurr = msgCurrRows.rows[0] ?? { inbound: 0, outbound: 0, ai_replies: 0, human_replies: 0 };
      const msgPrevTotal = msgPrevRows.rows[0]?.total ?? 0;

      // Daily & Hourly series (if hybrid_summary already filled past days, only query missing/today range)
      const dailyQueryStart =
        dataSource === 'hybrid_summary' && range.toYmd >= todayYmd
          ? localYmdStartToUtc(todayYmd, tz)
          : range.fromUtc;
      const shouldQueryDaily = dataSource === 'live_indexed' || range.toYmd >= todayYmd;

      const [dailyLiveRes, hourlyRes] = await Promise.all([
        shouldQueryDaily
          ? tx.execute<{ day: string; inbound: number; outbound: number }>(sql`
              SELECT
                to_char(m.created_at AT TIME ZONE ${tz}, 'YYYY-MM-DD') AS day,
                count(*) filter (where m.direction = 'inbound')::int AS inbound,
                count(*) filter (where m.direction = 'outbound')::int AS outbound
              FROM messages m
              WHERE m.created_at >= ${dailyQueryStart} AND m.created_at < ${range.toUtcExclusive}
              ${msgChannelClause}
              ${msgAgentScopeClause}
              GROUP BY 1
              ORDER BY 1 ASC
            `)
          : Promise.resolve({ rows: [] as Array<{ day: string; inbound: number; outbound: number }> }),
        tx.execute<{ hour: number; inbound: number; outbound: number }>(sql`
          SELECT
            EXTRACT(HOUR FROM m.created_at AT TIME ZONE ${tz})::int AS hour,
            count(*) filter (where m.direction = 'inbound')::int AS inbound,
            count(*) filter (where m.direction = 'outbound')::int AS outbound
          FROM messages m
          WHERE m.created_at >= ${range.fromUtc} AND m.created_at < ${range.toUtcExclusive}
          ${msgChannelClause}
          ${msgAgentScopeClause}
          GROUP BY 1
          ORDER BY 1 ASC
        `),
      ]);

      for (const row of dailyLiveRes.rows) {
        dailyMap.set(row.day, row);
      }
      const dailySeries = Array.from(dailyMap.values()).sort((a, b) => a.day.localeCompare(b.day));

      const hourlyBucketMap = new Map<number, { hour: number; inbound: number; outbound: number }>();
      for (const r of hourlyRes.rows) {
        hourlyBucketMap.set(r.hour, r);
      }
      const hourlySeries = Array.from({ length: 24 }, (_, h) => ({
        hour: h,
        label: `${String(h).padStart(2, '0')}:00`,
        inbound: hourlyBucketMap.get(h)?.inbound ?? 0,
        outbound: hourlyBucketMap.get(h)?.outbound ?? 0,
      }));

      // Conversations for accurate Business-Hours SLA & Agent Scorecard (indexed by created_at)
      const convRowsRes = await tx.execute<RawConversationSlaRow>(sql`
        SELECT
          c.id,
          c.created_at,
          COALESCE(c.first_inbound_at, (
            SELECT min(m.created_at) FROM messages m
            WHERE m.conversation_id = c.id AND m.direction = 'inbound'
          )) AS first_inbound_at,
          COALESCE(c.first_bot_reply_at, (
            SELECT min(m.created_at) FROM messages m
            WHERE m.conversation_id = c.id AND m.direction = 'outbound' AND m.sender_type LIKE 'bot_%'
          )) AS first_bot_reply_at,
          c.handover_at,
          COALESCE(c.first_human_reply_at, (
            SELECT min(m.created_at) FROM messages m
            WHERE m.conversation_id = c.id AND m.direction = 'outbound' AND m.sender_type = 'human'
          )) AS first_human_reply_at,
          c.first_human_agent_id,
          COALESCE(c.resolved_at, CASE WHEN c.ticket_status = 'resolved' THEN c.updated_at ELSE NULL END) AS resolved_at,
          c.ticket_status,
          c.active_handler,
          c.assigned_agent_id,
          c.channel_id,
          c.csat_score,
          c.frt_business_seconds,
          c.bot_frt_seconds,
          c.art_business_seconds,
          c.resolution_business_seconds,
          c.sla_breached
        FROM conversations c
        WHERE c.created_at >= ${range.fromUtc} AND c.created_at < ${range.toUtcExclusive}
        ${convChannelClause}
        ${convAgentClause}
        ORDER BY c.created_at DESC
        LIMIT 2500
      `);

      // Previous period SLA summary for period-over-period comparison
      const prevConvRowsRes = await tx.execute<{
        resolved_count: number;
        frt_sum: number;
        frt_count: number;
        sla_met: number;
      }>(sql`
        SELECT
          count(*) filter (where c.ticket_status = 'resolved')::int AS resolved_count,
          coalesce(sum(c.frt_business_seconds) filter (where c.frt_business_seconds IS NOT NULL), 0)::bigint AS frt_sum,
          count(*) filter (where c.frt_business_seconds IS NOT NULL)::int AS frt_count,
          count(*) filter (where c.sla_breached = false)::int AS sla_met
        FROM conversations c
        WHERE c.created_at >= ${range.previousFromUtc} AND c.created_at < ${range.previousToUtcExclusive}
        ${convChannelClause}
        ${convAgentClause}
      `);

      let openTickets = 0;
      let resolvedTickets = 0;
      let escalatedHandover = 0;
      let aiDeflectedCount = 0;
      let frtSumSec = 0;
      let frtCount = 0;
      let botFrtSumSec = 0;
      let botFrtCount = 0;
      let artSumSec = 0;
      let artCount = 0;
      let resSumSec = 0;
      let resCount = 0;
      let slaMetCount = 0;
      let slaBreachCount = 0;
      let csatSum = 0;
      let csatCount = 0;

      interface AgentAcc {
        assigned: number;
        resolved: number;
        open: number;
        frtSumSec: number;
        frtCount: number;
        artSumSec: number;
        artCount: number;
        resSumSec: number;
        resCount: number;
        slaMet: number;
        slaBreach: number;
        csatSum: number;
        csatCount: number;
      }
      const agentAccMap = new Map<string, AgentAcc>();
      const getAgentAcc = (id: string): AgentAcc => {
        let a = agentAccMap.get(id);
        if (!a) {
          a = {
            assigned: 0,
            resolved: 0,
            open: 0,
            frtSumSec: 0,
            frtCount: 0,
            artSumSec: 0,
            artCount: 0,
            resSumSec: 0,
            resCount: 0,
            slaMet: 0,
            slaBreach: 0,
            csatSum: 0,
            csatCount: 0,
          };
          agentAccMap.set(id, a);
        }
        return a;
      };

      const channelSlaMap = new Map<string, { frtSumSec: number; frtCount: number; slaMet: number }>();

      for (const row of convRowsRes.rows) {
        if (row.ticket_status === 'open' || row.ticket_status === 'pending') openTickets++;
        if (row.ticket_status === 'resolved') resolvedTickets++;
        if (row.active_handler === 'human' || row.handover_at) escalatedHandover++;

        const calc = this.computeRowSlaFallback(row, slaConfig);
        if (calc.isAiDeflected) aiDeflectedCount++;

        if (calc.botFrtSec !== null) {
          botFrtSumSec += calc.botFrtSec;
          botFrtCount++;
        }
        if (calc.frtSec !== null) {
          frtSumSec += calc.frtSec;
          frtCount++;
          if (calc.breached) slaBreachCount++;
          else slaMetCount++;

          const chAcc = channelSlaMap.get(row.channel_id) ?? { frtSumSec: 0, frtCount: 0, slaMet: 0 };
          chAcc.frtSumSec += calc.frtSec;
          chAcc.frtCount++;
          if (!calc.breached) chAcc.slaMet++;
          channelSlaMap.set(row.channel_id, chAcc);
        }
        if (calc.artSec !== null) {
          artSumSec += calc.artSec;
          artCount++;
        }
        if (calc.resSec !== null) {
          resSumSec += calc.resSec;
          resCount++;
        }
        if (row.csat_score !== null && row.csat_score !== undefined) {
          csatSum += Number(row.csat_score);
          csatCount++;
        }

        const ownerAgentId = row.assigned_agent_id || row.first_human_agent_id;
        if (ownerAgentId) {
          const acc = getAgentAcc(ownerAgentId);
          acc.assigned++;
          if (row.ticket_status === 'resolved') acc.resolved++;
          if (row.ticket_status === 'open' || row.ticket_status === 'pending') acc.open++;
          if (calc.frtSec !== null) {
            acc.frtSumSec += calc.frtSec;
            acc.frtCount++;
            if (calc.breached) acc.slaBreach++;
            else acc.slaMet++;
          }
          if (calc.artSec !== null) {
            acc.artSumSec += calc.artSec;
            acc.artCount++;
          }
          if (calc.resSec !== null) {
            acc.resSumSec += calc.resSec;
            acc.resCount++;
          }
          if (row.csat_score !== null && row.csat_score !== undefined) {
            acc.csatSum += Number(row.csat_score);
            acc.csatCount++;
          }
        }
      }

      const avgHumanFrtMinutes = frtCount > 0 ? round1(frtSumSec / frtCount / 60) : 0;
      const avgBotFrtSeconds = botFrtCount > 0 ? round1(botFrtSumSec / botFrtCount) : 0;
      const avgArtMinutes = artCount > 0 ? round1(artSumSec / artCount / 60) : 0;
      const avgResolutionMinutes = resCount > 0 ? round1(resSumSec / resCount / 60) : 0;
      const slaCompliancePct = frtCount > 0 ? Math.round((slaMetCount / frtCount) * 100) : 100;
      const slaBreachRatePct = frtCount > 0 ? Math.round((slaBreachCount / frtCount) * 100) : 0;
      const aiDeflectionRatePct =
        resolvedTickets > 0 ? Math.round((aiDeflectedCount / resolvedTickets) * 100) : 0;
      const csatAvg = csatCount > 0 ? round1(csatSum / csatCount) : 0;

      const prevSla = prevConvRowsRes.rows[0] ?? {
        resolved_count: 0,
        frt_sum: 0,
        frt_count: 0,
        sla_met: 0,
      };
      const prevAvgFrtMin =
        prevSla.frt_count > 0 ? round1(Number(prevSla.frt_sum) / prevSla.frt_count / 60) : 0;
      const prevSlaCompliance =
        prevSla.frt_count > 0 ? Math.round((prevSla.sla_met / prevSla.frt_count) * 100) : 100;

      // Agent directory + human message sent count
      const userWhere = agentFilterArray
        ? sql`u.deleted_at IS NULL AND u.id = ANY(${agentFilterArray})`
        : sql`u.deleted_at IS NULL`;

      const [agentDirRes, agentMsgCountRes] = await Promise.all([
        tx.execute<{
          id: string;
          full_name: string;
          role: string;
          supervisor_name: string | null;
        }>(sql`
          SELECT
            u.id,
            u.full_name,
            u.role,
            spv.full_name AS supervisor_name
          FROM users u
          LEFT JOIN users spv ON spv.id = u.spv_user_id AND spv.deleted_at IS NULL
          WHERE ${userWhere}
          ORDER BY u.full_name ASC
        `),
        tx.execute<{ sender_user_id: string; sent_count: number }>(sql`
          SELECT m.sender_user_id, count(*)::int AS sent_count
          FROM messages m
          WHERE m.sender_user_id IS NOT NULL
            AND m.direction = 'outbound'
            AND m.sender_type = 'human'
            AND m.created_at >= ${range.fromUtc} AND m.created_at < ${range.toUtcExclusive}
            ${msgChannelClause}
          GROUP BY m.sender_user_id
        `),
      ]);

      const sentByAgentMap = new Map<string, number>();
      for (const r of agentMsgCountRes.rows) {
        sentByAgentMap.set(r.sender_user_id, r.sent_count);
      }

      const agentScorecard = agentDirRes.rows
        .map((u) => {
          const acc = agentAccMap.get(u.id);
          const assignedCount = acc?.assigned ?? 0;
          const resolvedCount = acc?.resolved ?? 0;
          const openCount = acc?.open ?? 0;
          const measured = acc?.frtCount ?? 0;
          const met = acc?.slaMet ?? 0;
          const breached = acc?.slaBreach ?? 0;
          const presence = presenceMap.get(u.id);
          return {
            id: u.id,
            fullName: u.full_name,
            role: u.role,
            supervisorName: u.supervisor_name,
            assignedCount,
            resolvedCount,
            openCount,
            resolutionRate: assignedCount > 0 ? Math.round((resolvedCount / assignedCount) * 100) : 0,
            avgHumanFrtMinutes: measured > 0 ? round1(acc!.frtSumSec / measured / 60) : 0,
            avgArtMinutes: (acc?.artCount ?? 0) > 0 ? round1(acc!.artSumSec / acc!.artCount / 60) : 0,
            avgResolutionMinutes:
              (acc?.resCount ?? 0) > 0 ? round1(acc!.resSumSec / acc!.resCount / 60) : 0,
            slaCompliancePct: measured > 0 ? Math.round((met / measured) * 100) : 100,
            slaBreachCount: breached,
            slaBreachRatePct: measured > 0 ? Math.round((breached / measured) * 100) : 0,
            csatAvg: (acc?.csatCount ?? 0) > 0 ? round1(acc!.csatSum / acc!.csatCount) : 0,
            csatCount: acc?.csatCount ?? 0,
            messagesSentCount: sentByAgentMap.get(u.id) ?? 0,
            onlineStatus: presence?.status ?? 'offline',
            lastSeenAt: presence?.lastSeenAt ?? null,
          };
        })
        .sort((a, b) => b.resolvedCount - a.resolvedCount || b.assignedCount - a.assignedCount);

      // Channel breakdown (both legacy engine aggregation and per-channel details)
      const [engineBreakdownRes, channelDetailRes] = await Promise.all([
        tx.execute<{
          engine_type: string;
          channels_count: number;
          messages_count: number;
        }>(sql`
          SELECT
            wc.engine_type,
            count(DISTINCT wc.id)::int AS channels_count,
            count(m.id)::int AS messages_count
          FROM wa_channels wc
          LEFT JOIN messages m
            ON m.channel_id = wc.id
            AND m.created_at >= ${range.fromUtc} AND m.created_at < ${range.toUtcExclusive}
          WHERE wc.deleted_at IS NULL
          ${channelId ? sql`AND wc.id = ${channelId}::uuid` : sql``}
          GROUP BY wc.engine_type
        `),
        tx.execute<{
          id: string;
          name: string;
          phone_number: string | null;
          engine_type: string;
          status: string;
          inbound_count: number;
          outbound_count: number;
        }>(sql`
          SELECT
            wc.id,
            wc.name,
            wc.phone_number,
            wc.engine_type,
            wc.status,
            count(m.id) filter (where m.direction = 'inbound')::int AS inbound_count,
            count(m.id) filter (where m.direction = 'outbound')::int AS outbound_count
          FROM wa_channels wc
          LEFT JOIN messages m
            ON m.channel_id = wc.id
            AND m.created_at >= ${range.fromUtc} AND m.created_at < ${range.toUtcExclusive}
          WHERE wc.deleted_at IS NULL
          ${channelId ? sql`AND wc.id = ${channelId}::uuid` : sql``}
          GROUP BY wc.id, wc.name, wc.phone_number, wc.engine_type, wc.status
          ORDER BY (count(m.id)) DESC, wc.name ASC
        `),
      ]);

      const channelDetails = channelDetailRes.rows.map((c) => {
        const chSla = channelSlaMap.get(c.id);
        return {
          id: c.id,
          name: c.name,
          phoneNumber: c.phone_number,
          engineType: c.engine_type,
          status: c.status,
          inboundCount: c.inbound_count,
          outboundCount: c.outbound_count,
          avgFrtMinutes:
            chSla && chSla.frtCount > 0 ? round1(chSla.frtSumSec / chSla.frtCount / 60) : 0,
          slaCompliancePct:
            chSla && chSla.frtCount > 0 ? Math.round((chSla.slaMet / chSla.frtCount) * 100) : 100,
        };
      });

      // Cross-module business analytics (strictly omitted for 'agent' self-scope!)
      let funnel = {
        broadcastCampaigns: 0,
        broadcastSent: 0,
        broadcastFailed: 0,
        ctaClicks: 0,
        ctwaClicks: 0,
        ctwaLeads: 0,
        flowSubmissions: 0,
        totalDeals: 0,
        wonDeals: 0,
        wonValue: 0,
      };
      let commerceFunnel = {
        ctwaClicks: 0,
        ctwaLeads: 0,
        ctwaConversations: 0,
        commerceOrdersCount: 0,
        commercePaidOrdersCount: 0,
        commerceRevenue: 0,
        averageOrderValue: 0,
        sysproSyncedOrdersCount: 0,
        sysproSyncedRevenue: 0,
        clickToLeadRatePct: 0,
        leadToOrderRatePct: 0,
      };
      let broadcastPerformance = {
        campaignsCount: 0,
        totalTargets: 0,
        totalSent: 0,
        totalFailed: 0,
        deliveryRatePct: 0,
        ctaClicks: 0,
        ctaCtrPct: 0,
        repliedCount: 0,
        replyRatePct: 0,
        recentCampaigns: [] as Array<{
          id: string;
          name: string;
          status: string;
          totalTargets: number;
          sentCount: number;
          failedCount: number;
          deliveryRatePct: number;
          createdAt: string;
        }>,
      };
      let prevWonValue = 0;
      let prevCommerceRevenue = 0;
      let prevDeliveryRate = 0;

      if (access.canViewBusiness) {
        const bcChannelClause = channelId ? sql`AND channel_id = ${channelId}::uuid` : sql``;

        const [
          bcCurrRes,
          bcPrevRes,
          bcRecentRes,
          blStatsRes,
          ctwaEventRes,
          ctwaConvRes,
          flowRes,
          dealCurrRes,
          dealPrevRes,
          commCurrRes,
          commPrevRes,
        ] = await Promise.all([
          tx.execute<{ campaigns: number; targets: number; sent: number; failed: number }>(sql`
            SELECT
              count(*)::int AS campaigns,
              coalesce(sum(total_targets), 0)::int AS targets,
              coalesce(sum(sent_count), 0)::int AS sent,
              coalesce(sum(failed_count), 0)::int AS failed
            FROM broadcast_campaigns
            WHERE created_at >= ${range.fromUtc} AND created_at < ${range.toUtcExclusive}
            ${bcChannelClause}
          `),
          tx.execute<{ sent: number; failed: number }>(sql`
            SELECT
              coalesce(sum(sent_count), 0)::int AS sent,
              coalesce(sum(failed_count), 0)::int AS failed
            FROM broadcast_campaigns
            WHERE created_at >= ${range.previousFromUtc} AND created_at < ${range.previousToUtcExclusive}
            ${bcChannelClause}
          `),
          tx.execute<{
            id: string;
            name: string;
            status: string;
            total_targets: number;
            sent_count: number;
            failed_count: number;
            created_at: Date;
          }>(sql`
            SELECT id, name, status, total_targets, sent_count, failed_count, created_at
            FROM broadcast_campaigns
            WHERE created_at >= ${range.fromUtc} AND created_at < ${range.toUtcExclusive}
            ${bcChannelClause}
            ORDER BY created_at DESC
            LIMIT 8
          `),
          tx.execute<{ cta_clicks: number; replied: number }>(sql`
            SELECT
              count(*) filter (where status = 'cta_clicked' OR cta_clicked_at IS NOT NULL)::int AS cta_clicks,
              count(*) filter (where status = 'replied' OR replied_at IS NOT NULL)::int AS replied
            FROM broadcast_logs
            WHERE created_at >= ${range.fromUtc} AND created_at < ${range.toUtcExclusive}
            ${bcChannelClause}
          `),
          tx.execute<{ clicks: number; leads: number }>(sql`
            SELECT
              count(*) filter (where event_type = 'click')::int AS clicks,
              count(*) filter (where event_type = 'lead')::int AS leads
            FROM ctwa_events
            WHERE created_at >= ${range.fromUtc} AND created_at < ${range.toUtcExclusive}
            ${bcChannelClause}
          `),
          tx.execute<{ convs: number }>(sql`
            SELECT count(*)::int AS convs
            FROM conversations c
            WHERE c.ctwa_campaign_id IS NOT NULL
              AND c.created_at >= ${range.fromUtc} AND c.created_at < ${range.toUtcExclusive}
              ${convChannelClause}
          `),
          tx.execute<{ submissions: number }>(sql`
            SELECT count(*)::int AS submissions
            FROM wa_flow_submissions
            WHERE created_at >= ${range.fromUtc} AND created_at < ${range.toUtcExclusive}
          `),
          tx.execute<{ total_deals: number; won_deals: number; won_value: number }>(sql`
            SELECT
              count(*)::int AS total_deals,
              count(*) filter (where stage = 'won')::int AS won_deals,
              coalesce(sum(value_amount) filter (where stage = 'won'), 0)::bigint AS won_value
            FROM sales_deals
            WHERE created_at >= ${range.fromUtc} AND created_at < ${range.toUtcExclusive}
          `),
          tx.execute<{ won_value: number }>(sql`
            SELECT coalesce(sum(value_amount) filter (where stage = 'won'), 0)::bigint AS won_value
            FROM sales_deals
            WHERE created_at >= ${range.previousFromUtc} AND created_at < ${range.previousToUtcExclusive}
          `),
          tx.execute<{
            orders_count: number;
            paid_orders: number;
            revenue: number;
            syspro_orders: number;
            syspro_revenue: number;
          }>(sql`
            SELECT
              count(*)::int AS orders_count,
              count(*) filter (where payment_status = 'paid')::int AS paid_orders,
              coalesce(sum(total_amount) filter (where payment_status = 'paid'), 0)::bigint AS revenue,
              count(*) filter (where erp_so_number IS NOT NULL)::int AS syspro_orders,
              coalesce(sum(total_amount) filter (where erp_so_number IS NOT NULL AND payment_status = 'paid'), 0)::bigint AS syspro_revenue
            FROM commerce_orders
            WHERE created_at >= ${range.fromUtc} AND created_at < ${range.toUtcExclusive}
            ${bcChannelClause}
          `),
          tx.execute<{ revenue: number }>(sql`
            SELECT coalesce(sum(total_amount) filter (where payment_status = 'paid'), 0)::bigint AS revenue
            FROM commerce_orders
            WHERE created_at >= ${range.previousFromUtc} AND created_at < ${range.previousToUtcExclusive}
            ${bcChannelClause}
          `),
        ]);

        const bcCurr = bcCurrRes.rows[0] ?? { campaigns: 0, targets: 0, sent: 0, failed: 0 };
        const bcPrev = bcPrevRes.rows[0] ?? { sent: 0, failed: 0 };
        const bl = blStatsRes.rows[0] ?? { cta_clicks: 0, replied: 0 };
        const ctwaEv = ctwaEventRes.rows[0] ?? { clicks: 0, leads: 0 };
        const ctwaConvs = ctwaConvRes.rows[0]?.convs ?? 0;
        const dealsCurr = dealCurrRes.rows[0] ?? { total_deals: 0, won_deals: 0, won_value: 0 };
        const commCurr = commCurrRes.rows[0] ?? {
          orders_count: 0,
          paid_orders: 0,
          revenue: 0,
          syspro_orders: 0,
          syspro_revenue: 0,
        };

        const attemptedCurr = bcCurr.sent + bcCurr.failed;
        const deliveryRatePct = attemptedCurr > 0 ? round1((bcCurr.sent / attemptedCurr) * 100) : 0;
        const attemptedPrev = bcPrev.sent + bcPrev.failed;
        prevDeliveryRate = attemptedPrev > 0 ? round1((bcPrev.sent / attemptedPrev) * 100) : 0;
        prevWonValue = Number(dealPrevRes.rows[0]?.won_value ?? 0);
        prevCommerceRevenue = Number(commPrevRes.rows[0]?.revenue ?? 0);

        funnel = {
          broadcastCampaigns: bcCurr.campaigns,
          broadcastSent: bcCurr.sent,
          broadcastFailed: bcCurr.failed,
          ctaClicks: bl.cta_clicks,
          ctwaClicks: ctwaEv.clicks,
          ctwaLeads: ctwaEv.leads,
          flowSubmissions: flowRes.rows[0]?.submissions ?? 0,
          totalDeals: dealsCurr.total_deals,
          wonDeals: dealsCurr.won_deals,
          wonValue: Number(dealsCurr.won_value ?? 0),
        };

        const totalCommerceRev = Number(commCurr.revenue ?? 0);
        commerceFunnel = {
          ctwaClicks: ctwaEv.clicks,
          ctwaLeads: ctwaEv.leads,
          ctwaConversations: ctwaConvs,
          commerceOrdersCount: commCurr.orders_count,
          commercePaidOrdersCount: commCurr.paid_orders,
          commerceRevenue: totalCommerceRev,
          averageOrderValue:
            commCurr.paid_orders > 0 ? Math.round(totalCommerceRev / commCurr.paid_orders) : 0,
          sysproSyncedOrdersCount: commCurr.syspro_orders,
          sysproSyncedRevenue: Number(commCurr.syspro_revenue ?? 0),
          clickToLeadRatePct:
            ctwaEv.clicks > 0 ? round1((ctwaEv.leads / ctwaEv.clicks) * 100) : 0,
          leadToOrderRatePct:
            ctwaConvs > 0
              ? round1((commCurr.paid_orders / ctwaConvs) * 100)
              : ctwaEv.leads > 0
                ? round1((commCurr.paid_orders / ctwaEv.leads) * 100)
                : 0,
        };

        broadcastPerformance = {
          campaignsCount: bcCurr.campaigns,
          totalTargets: bcCurr.targets,
          totalSent: bcCurr.sent,
          totalFailed: bcCurr.failed,
          deliveryRatePct,
          ctaClicks: bl.cta_clicks,
          ctaCtrPct: bcCurr.sent > 0 ? round1((bl.cta_clicks / bcCurr.sent) * 100) : 0,
          repliedCount: bl.replied,
          replyRatePct: bcCurr.sent > 0 ? round1((bl.replied / bcCurr.sent) * 100) : 0,
          recentCampaigns: bcRecentRes.rows.map((b) => {
            const att = b.sent_count + b.failed_count;
            return {
              id: b.id,
              name: b.name,
              status: b.status,
              totalTargets: b.total_targets,
              sentCount: b.sent_count,
              failedCount: b.failed_count,
              deliveryRatePct: att > 0 ? round1((b.sent_count / att) * 100) : 0,
              createdAt: new Date(b.created_at).toISOString(),
            };
          }),
        };
      }

      const totalMessagesCurr = msgCurr.inbound + msgCurr.outbound;

      return {
        // Legacy backward-compatible top-level keys
        periodDays: range.days,
        messages: {
          inbound: msgCurr.inbound,
          outbound: msgCurr.outbound,
          aiReplies: msgCurr.ai_replies,
          humanReplies: msgCurr.human_replies,
        },
        sla: {
          avgFirstResponseMinutes: avgHumanFrtMinutes,
          slaTargetMinutes: slaConfig.frtTargetMinutes,
          slaCompliancePct,
          totalMeasured: frtCount,
          openTickets,
          resolvedTickets,
          escalatedHandover,
        },
        dailySeries,
        agentScorecard,
        channelBreakdown: engineBreakdownRes.rows,
        funnel,

        // Additive enterprise keys
        accessScope: access,
        dateRange: {
          from: range.fromYmd,
          to: range.toYmd,
          days: range.days,
          previousFrom: range.previousFromYmd,
          previousTo: range.previousToYmd,
          timezone: tz,
        },
        businessHoursMeta: {
          mode: slaConfig.mode,
          timezone: tz,
          frtTargetMinutes: slaConfig.frtTargetMinutes,
          artTargetMinutes: slaConfig.artTargetMinutes,
          resolutionTargetMinutes: slaConfig.resolutionTargetMinutes,
          holidaysCount: slaConfig.holidays.length,
          scheduleSummary: summarizeBusinessHoursLabel(slaConfig),
        },
        slaDetailed: {
          avgHumanFrtMinutes,
          avgBotFrtSeconds,
          avgArtMinutes,
          avgResolutionMinutes,
          slaCompliancePct,
          slaBreachCount,
          slaBreachRatePct,
          totalHumanMeasured: frtCount,
          totalBotMeasured: botFrtCount,
          aiDeflectedCount,
          aiDeflectionRatePct,
          csatAvg,
          csatCount,
        },
        comparison: {
          totalMessages: pctChange(totalMessagesCurr, msgPrevTotal),
          avgHumanFrtMinutes: pctChange(avgHumanFrtMinutes, prevAvgFrtMin),
          slaCompliancePct: pctChange(slaCompliancePct, prevSlaCompliance),
          resolvedTickets: pctChange(resolvedTickets, prevSla.resolved_count),
          wonValue: pctChange(funnel.wonValue, prevWonValue),
          commerceRevenue: pctChange(commerceFunnel.commerceRevenue, prevCommerceRevenue),
          broadcastDeliveryRate: pctChange(broadcastPerformance.deliveryRatePct, prevDeliveryRate),
        },
        hourlySeries,
        commerceFunnel,
        broadcastPerformance,
        channelDetails,
        meta: {
          cached: false,
          generatedAt: new Date().toISOString(),
          dataSource,
        },
      };
    });

    await this.redisService.client
      .set(cacheKey, JSON.stringify(payload), 'EX', OVERVIEW_CACHE_TTL_SEC)
      .catch(() => undefined);

    return payload;
  }

  async getAgentDetail(
    tenantId: string,
    user: JwtUserPayload | undefined,
    agentId: string,
    query: ReportQueryInput,
  ) {
    const safeAgentId = toSafeUuid(agentId);
    if (!safeAgentId) {
      throw new BadRequestException('ID agen tidak valid.');
    }

    const access = await this.resolveAccessScope(tenantId, user);
    if (access.allowedAgentIds !== null && !access.allowedAgentIds.includes(safeAgentId)) {
      throw new ForbiddenException('Anda tidak memiliki izin melihat detail kinerja agen ini.');
    }

    const slaConfig = await this.loadTenantSlaConfig(tenantId);
    const range = this.resolveDateRange(query, slaConfig.timezone);
    const channelId = toSafeUuid(query.channelId);
    const presenceMap = await this.getAgentPresenceMap(tenantId);

    return this.databaseService.runInTenantTransaction(tenantId, async (tx) => {
      const [agent] = await tx.execute<{
        id: string;
        full_name: string;
        email: string;
        role: string;
        supervisor_name: string | null;
      }>(sql`
        SELECT u.id, u.full_name, u.email, u.role, spv.full_name AS supervisor_name
        FROM users u
        LEFT JOIN users spv ON spv.id = u.spv_user_id AND spv.deleted_at IS NULL
        WHERE u.id = ${safeAgentId}::uuid AND u.deleted_at IS NULL
        LIMIT 1
      `).then((r) => r.rows);

      if (!agent) {
        throw new NotFoundException('Agen tidak ditemukan.');
      }

      const convRes = await tx.execute<RawConversationSlaRow & { contact_name: string | null; contact_phone: string | null; channel_name: string | null; csat_comment: string | null; csat_rated_at: Date | null }>(sql`
        SELECT
          c.id,
          c.created_at,
          COALESCE(c.first_inbound_at, (
            SELECT min(m.created_at) FROM messages m WHERE m.conversation_id = c.id AND m.direction = 'inbound'
          )) AS first_inbound_at,
          c.first_bot_reply_at,
          c.handover_at,
          COALESCE(c.first_human_reply_at, (
            SELECT min(m.created_at) FROM messages m WHERE m.conversation_id = c.id AND m.direction = 'outbound' AND m.sender_type = 'human'
          )) AS first_human_reply_at,
          c.first_human_agent_id,
          COALESCE(c.resolved_at, CASE WHEN c.ticket_status = 'resolved' THEN c.updated_at ELSE NULL END) AS resolved_at,
          c.ticket_status,
          c.active_handler,
          c.assigned_agent_id,
          c.channel_id,
          c.csat_score,
          c.csat_comment,
          c.csat_rated_at,
          c.frt_business_seconds,
          c.bot_frt_seconds,
          c.art_business_seconds,
          c.resolution_business_seconds,
          c.sla_breached,
          ct.name AS contact_name,
          ct.phone AS contact_phone,
          wc.name AS channel_name
        FROM conversations c
        LEFT JOIN contacts ct ON ct.id = c.contact_id
        LEFT JOIN wa_channels wc ON wc.id = c.channel_id
        WHERE (c.assigned_agent_id = ${safeAgentId}::uuid OR c.first_human_agent_id = ${safeAgentId}::uuid)
          AND c.created_at >= ${range.fromUtc} AND c.created_at < ${range.toUtcExclusive}
          ${channelId ? sql`AND c.channel_id = ${channelId}::uuid` : sql``}
        ORDER BY c.created_at DESC
        LIMIT 300
      `);

      let assignedCount = 0;
      let resolvedCount = 0;
      let openCount = 0;
      let frtSum = 0;
      let frtCnt = 0;
      let artSum = 0;
      let artCnt = 0;
      let resSum = 0;
      let resCnt = 0;
      let slaMet = 0;
      let slaBreach = 0;
      let csatSum = 0;
      let csatCnt = 0;

      const breachedTickets: Array<{
        conversationId: string;
        contactName: string;
        contactPhone: string;
        channelName: string;
        ticketStatus: string;
        frtMinutes: number;
        targetMinutes: number;
        createdAt: string;
      }> = [];
      const csatReviews: Array<{
        conversationId: string;
        contactName: string;
        score: number;
        comment: string | null;
        ratedAt: string;
      }> = [];

      for (const row of convRes.rows) {
        assignedCount++;
        if (row.ticket_status === 'resolved') resolvedCount++;
        if (row.ticket_status === 'open' || row.ticket_status === 'pending') openCount++;
        const calc = this.computeRowSlaFallback(row, slaConfig);
        if (calc.frtSec !== null) {
          frtSum += calc.frtSec;
          frtCnt++;
          if (calc.breached) {
            slaBreach++;
            if (breachedTickets.length < 25) {
              breachedTickets.push({
                conversationId: row.id,
                contactName: row.contact_name || row.contact_phone || 'Pelanggan',
                contactPhone: row.contact_phone || '-',
                channelName: row.channel_name || '-',
                ticketStatus: row.ticket_status,
                frtMinutes: round1(calc.frtSec / 60),
                targetMinutes: slaConfig.frtTargetMinutes,
                createdAt: new Date(row.created_at).toISOString(),
              });
            }
          } else {
            slaMet++;
          }
        }
        if (calc.artSec !== null) {
          artSum += calc.artSec;
          artCnt++;
        }
        if (calc.resSec !== null) {
          resSum += calc.resSec;
          resCnt++;
        }
        if (row.csat_score !== null && row.csat_score !== undefined) {
          csatSum += Number(row.csat_score);
          csatCnt++;
          if (csatReviews.length < 20) {
            csatReviews.push({
              conversationId: row.id,
              contactName: row.contact_name || row.contact_phone || 'Pelanggan',
              score: Number(row.csat_score),
              comment: row.csat_comment,
              ratedAt: row.csat_rated_at
                ? new Date(row.csat_rated_at).toISOString()
                : new Date(row.created_at).toISOString(),
            });
          }
        }
      }

      const presence = presenceMap.get(agent.id);

      return {
        agent: {
          id: agent.id,
          fullName: agent.full_name,
          email: agent.email,
          role: agent.role,
          supervisorName: agent.supervisor_name,
          onlineStatus: presence?.status ?? 'offline',
          lastSeenAt: presence?.lastSeenAt ?? null,
        },
        dateRange: { from: range.fromYmd, to: range.toYmd, days: range.days, timezone: slaConfig.timezone },
        summary: {
          assignedCount,
          resolvedCount,
          openCount,
          resolutionRate: assignedCount > 0 ? Math.round((resolvedCount / assignedCount) * 100) : 0,
          avgHumanFrtMinutes: frtCnt > 0 ? round1(frtSum / frtCnt / 60) : 0,
          avgArtMinutes: artCnt > 0 ? round1(artSum / artCnt / 60) : 0,
          avgResolutionMinutes: resCnt > 0 ? round1(resSum / resCnt / 60) : 0,
          slaCompliancePct: frtCnt > 0 ? Math.round((slaMet / frtCnt) * 100) : 100,
          slaBreachCount: slaBreach,
          slaBreachRatePct: frtCnt > 0 ? Math.round((slaBreach / frtCnt) * 100) : 0,
          csatAvg: csatCnt > 0 ? round1(csatSum / csatCnt) : 0,
          csatCount: csatCnt,
        },
        breachedTickets,
        csatReviews,
      };
    });
  }

  async getSlaConfig(tenantId: string): Promise<TenantSlaConfig & { scheduleSummary: string }> {
    const cfg = await this.loadTenantSlaConfig(tenantId);
    return { ...cfg, scheduleSummary: summarizeBusinessHoursLabel(cfg) };
  }

  async updateSlaConfig(
    tenantId: string,
    user: JwtUserPayload | undefined,
    dto: UpdateSlaConfigInput,
  ): Promise<TenantSlaConfig & { scheduleSummary: string }> {
    if (dto.timezone && !isValidTimezone(dto.timezone.trim())) {
      throw new BadRequestException(`Zona waktu "${dto.timezone}" tidak valid.`);
    }

    const updated = await this.databaseService.runInTenantTransaction(tenantId, async (tx) => {
      const current = await this.loadTenantSlaConfigTx(tx, tenantId);
      const merged = normalizeTenantSlaConfig(
        {
          mode: dto.mode ?? current.mode,
          timezone: dto.timezone ?? current.timezone,
          frtTargetMinutes: dto.frtTargetMinutes ?? current.frtTargetMinutes,
          artTargetMinutes: dto.artTargetMinutes ?? current.artTargetMinutes,
          resolutionTargetMinutes: dto.resolutionTargetMinutes ?? current.resolutionTargetMinutes,
          schedule: dto.schedule ?? current.schedule,
          holidays: dto.holidays ?? current.holidays,
        },
        null,
        dto.timezone ?? current.timezone,
      );

      // Sync legacy tenants.business_hours start/end from Monday (or first active day) for compatibility
      const firstActiveDay = SLA_DAY_KEYS.find((k) => merged.schedule[k].active) ?? 'mon';
      const startHour = Number(merged.schedule[firstActiveDay].start.split(':')[0] ?? 8);
      const endHour = Number(merged.schedule[firstActiveDay].end.split(':')[0] ?? 17);

      const [tRow] = await tx
        .select({ businessHours: tenants.businessHours })
        .from(tenants)
        .where(eq(tenants.id, tenantId))
        .limit(1);

      const nextLegacyHours = {
        startHour: Number.isFinite(startHour) ? startHour : 8,
        endHour: Number.isFinite(endHour) && endHour > startHour ? endHour : Math.min(24, startHour + 8),
        followUpDelayHours: tRow?.businessHours?.followUpDelayHours ?? 4,
      };

      await tx
        .update(tenants)
        .set({
          slaConfig: merged,
          timezone: merged.timezone,
          businessHours: nextLegacyHours,
          updatedAt: new Date(),
        })
        .where(eq(tenants.id, tenantId));

      await this.auditLogService.log(tx, {
        tenantId,
        actorUserId: user?.sub,
        actorEmail: user?.email,
        action: 'reports.sla_config_updated',
        targetType: 'tenant_sla_config',
        targetId: tenantId,
        metadata: {
          mode: merged.mode,
          timezone: merged.timezone,
          frtTargetMinutes: merged.frtTargetMinutes,
          artTargetMinutes: merged.artTargetMinutes,
          resolutionTargetMinutes: merged.resolutionTargetMinutes,
          holidaysCount: merged.holidays.length,
        },
      });

      // Mark recent conversations for SLA recompute
      await tx.execute(sql`
        UPDATE conversations
        SET sla_computed_at = NULL
        WHERE tenant_id = ${tenantId}::uuid
          AND created_at >= NOW() - INTERVAL '90 days'
      `);

      return merged;
    });

    await this.invalidateTenantCache(tenantId);
    await this.reportsQueue
      .add(
        'rollup-tenant',
        { jobType: 'rollup-tenant', tenantId, backfillPendingSla: true },
        { removeOnComplete: 100, removeOnFail: 100 },
      )
      .catch(() => undefined);

    return { ...updated, scheduleSummary: summarizeBusinessHoursLabel(updated) };
  }

  /**
   * Stream CSV directly to Express response (UTF-8 BOM, chunked cursor for large SLA ticket exports).
   */
  async streamCsvExport(
    tenantId: string,
    user: JwtUserPayload | undefined,
    params: ReportQueryInput & { reportType?: string },
    res: Response,
  ): Promise<void> {
    const reportType = (params.reportType ?? 'summary') as ReportType;
    const access = await this.resolveAccessScope(tenantId, user);
    if (reportType === 'business_funnel' && !access.canViewBusiness) {
      throw new ForbiddenException('Anda tidak memiliki izin mengekspor laporan bisnis perusahaan.');
    }

    const fileName = `laporan-${reportType}-${new Date().toISOString().slice(0, 10)}.csv`;
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${fileName}"`);
    res.setHeader('X-Content-Type-Options', 'nosniff');

    const writeRow = (cols: unknown[]) => {
      res.write(`${cols.map(escapeCsvCell).join(',')}\r\n`);
    };

    res.write('\uFEFF');

    if (reportType === 'sla_tickets') {
      const slaConfig = await this.loadTenantSlaConfig(tenantId);
      const range = this.resolveDateRange(params, slaConfig.timezone);
      const channelId = toSafeUuid(params.channelId);
      const effectiveAgentIds = await this.resolveEffectiveAgentFilter(
        tenantId,
        access,
        access.scope === 'tenant' ? params.supervisorId : undefined,
      );

      writeRow([
        'ID Percakapan',
        'Tanggal Masuk',
        'Channel WA',
        'Pelanggan',
        'Nomor WA',
        'Agen',
        'Status Tiket',
        'Bot FRT (Detik)',
        'Human FRT (Menit Kerja)',
        'ART (Menit Kerja)',
        'Resolution Time (Menit Kerja)',
        'Status SLA',
        'Skor CSAT',
        'Komentar CSAT',
      ]);

      let cursorTs: string | null = null;
      let cursorId: string | null = null;
      const batchSize = 500;

      while (true) {
        const batch = await this.databaseService.runInTenantTransaction(tenantId, async (tx) => {
          const agentArr = effectiveAgentIds ? this.buildAgentUuidArraySql(effectiveAgentIds) : null;
          return tx.execute<
            RawConversationSlaRow & {
              contact_name: string | null;
              contact_phone: string | null;
              channel_name: string | null;
              agent_name: string | null;
              csat_comment: string | null;
            }
          >(sql`
            SELECT
              c.id,
              c.created_at,
              c.first_inbound_at,
              c.first_bot_reply_at,
              c.handover_at,
              c.first_human_reply_at,
              c.first_human_agent_id,
              c.resolved_at,
              c.ticket_status,
              c.active_handler,
              c.assigned_agent_id,
              c.channel_id,
              c.csat_score,
              c.csat_comment,
              c.frt_business_seconds,
              c.bot_frt_seconds,
              c.art_business_seconds,
              c.resolution_business_seconds,
              c.sla_breached,
              ct.name AS contact_name,
              ct.phone AS contact_phone,
              wc.name AS channel_name,
              u.full_name AS agent_name
            FROM conversations c
            LEFT JOIN contacts ct ON ct.id = c.contact_id
            LEFT JOIN wa_channels wc ON wc.id = c.channel_id
            LEFT JOIN users u ON u.id = c.assigned_agent_id
            WHERE c.created_at >= ${range.fromUtc} AND c.created_at < ${range.toUtcExclusive}
              ${channelId ? sql`AND c.channel_id = ${channelId}::uuid` : sql``}
              ${agentArr ? sql`AND c.assigned_agent_id = ANY(${agentArr})` : sql``}
              ${cursorTs && cursorId ? sql`AND (c.created_at, c.id) < (${cursorTs}::timestamptz, ${cursorId}::uuid)` : sql``}
            ORDER BY c.created_at DESC, c.id DESC
            LIMIT ${batchSize}
          `).then((r) => r.rows);
        });

        if (batch.length === 0) break;

        for (const r of batch) {
          const calc = this.computeRowSlaFallback(r, slaConfig);
          writeRow([
            r.id,
            new Date(r.created_at).toISOString(),
            r.channel_name ?? '-',
            r.contact_name ?? '-',
            r.contact_phone ?? '-',
            r.agent_name ?? 'Belum Ditugaskan',
            r.ticket_status,
            calc.botFrtSec ?? '',
            calc.frtSec !== null ? round1(calc.frtSec / 60) : '',
            calc.artSec !== null ? round1(calc.artSec / 60) : '',
            calc.resSec !== null ? round1(calc.resSec / 60) : '',
            calc.breached === null ? 'Belum Terukur' : calc.breached ? 'Melanggar SLA' : 'Patuh SLA',
            r.csat_score ?? '',
            r.csat_comment ?? '',
          ]);
        }

        if (batch.length < batchSize) break;
        const last = batch[batch.length - 1];
        cursorTs = new Date(last.created_at).toISOString();
        cursorId = last.id;
      }

      res.end();
      return;
    }

    const overview = await this.getOverview(tenantId, user, params);

    if (reportType === 'agent_scorecard') {
      writeRow([
        'Nama Agen',
        'Peran',
        'Supervisor',
        'Status Online',
        'Tiket Ditangani',
        'Tiket Selesai',
        'Tiket Terbuka',
        'Rasio Resolusi (%)',
        'FRT Rata-rata (Menit)',
        'ART Rata-rata (Menit)',
        'Resolution Time (Menit)',
        'Kepatuhan SLA (%)',
        'Jumlah Breach',
        'Breach Rate (%)',
        'CSAT Rata-rata',
        'Jumlah Ulasan CSAT',
        'Total Balasan Agen',
      ]);
      for (const a of overview.agentScorecard) {
        writeRow([
          a.fullName,
          a.role,
          a.supervisorName ?? '-',
          a.onlineStatus === 'online' ? 'Online' : 'Offline',
          a.assignedCount,
          a.resolvedCount,
          a.openCount,
          a.resolutionRate,
          a.avgHumanFrtMinutes,
          a.avgArtMinutes,
          a.avgResolutionMinutes,
          a.slaCompliancePct,
          a.slaBreachCount,
          a.slaBreachRatePct,
          a.csatAvg,
          a.csatCount,
          a.messagesSentCount,
        ]);
      }
      res.end();
      return;
    }

    if (reportType === 'daily_trend') {
      writeRow(['Tanggal', 'Pesan Masuk', 'Pesan Keluar', 'Total Pesan']);
      for (const d of overview.dailySeries) {
        writeRow([d.day, d.inbound, d.outbound, d.inbound + d.outbound]);
      }
      res.end();
      return;
    }

    if (reportType === 'business_funnel') {
      writeRow(['Metrik Funnel & Broadcast', 'Nilai']);
      writeRow(['Klik Iklan CTWA', overview.commerceFunnel.ctwaClicks]);
      writeRow(['Lead CTWA', overview.commerceFunnel.ctwaLeads]);
      writeRow(['Percakapan CTWA', overview.commerceFunnel.ctwaConversations]);
      writeRow(['Total Order Commerce', overview.commerceFunnel.commerceOrdersCount]);
      writeRow(['Order Terbayar', overview.commerceFunnel.commercePaidOrdersCount]);
      writeRow(['Omzet Commerce (Rp)', overview.commerceFunnel.commerceRevenue]);
      writeRow(['Rata-rata Order / AOV (Rp)', overview.commerceFunnel.averageOrderValue]);
      writeRow(['Order Tersinkron SYSPRO', overview.commerceFunnel.sysproSyncedOrdersCount]);
      writeRow(['Omzet Tersinkron SYSPRO (Rp)', overview.commerceFunnel.sysproSyncedRevenue]);
      writeRow(['Konversi Klik ke Lead (%)', overview.commerceFunnel.clickToLeadRatePct]);
      writeRow(['Konversi Lead ke Order (%)', overview.commerceFunnel.leadToOrderRatePct]);
      writeRow(['Kampanye Broadcast', overview.broadcastPerformance.campaignsCount]);
      writeRow(['Broadcast Terkirim', overview.broadcastPerformance.totalSent]);
      writeRow(['Broadcast Gagal', overview.broadcastPerformance.totalFailed]);
      writeRow(['Delivery Rate Broadcast (%)', overview.broadcastPerformance.deliveryRatePct]);
      writeRow(['Klik CTA', overview.broadcastPerformance.ctaClicks]);
      writeRow(['CTA CTR (%)', overview.broadcastPerformance.ctaCtrPct]);
      writeRow(['Balasan Broadcast', overview.broadcastPerformance.repliedCount]);
      writeRow(['Reply Rate Broadcast (%)', overview.broadcastPerformance.replyRatePct]);
      writeRow(['Deal Menang', overview.funnel.wonDeals]);
      writeRow(['Nilai Deal Menang (Rp)', overview.funnel.wonValue]);
      res.end();
      return;
    }

    // Default: summary
    writeRow(['Metrik', 'Nilai']);
    writeRow(['Periode', `${overview.dateRange.from} s/d ${overview.dateRange.to} (${overview.dateRange.days} hari)`]);
    writeRow(['Mode SLA', overview.businessHoursMeta.mode === 'business_hours' ? 'Jam Operasional' : '24/7']);
    writeRow(['Jadwal Jam Kerja', overview.businessHoursMeta.scheduleSummary]);
    writeRow(['Pesan Masuk', overview.messages.inbound]);
    writeRow(['Pesan Keluar', overview.messages.outbound]);
    writeRow(['Balasan AI Bot', overview.messages.aiReplies]);
    writeRow(['Balasan Agen Manusia', overview.messages.humanReplies]);
    writeRow(['Bot FRT Rata-rata (Detik)', overview.slaDetailed.avgBotFrtSeconds]);
    writeRow(['Human FRT Rata-rata (Menit Kerja)', overview.slaDetailed.avgHumanFrtMinutes]);
    writeRow(['ART Rata-rata (Menit Kerja)', overview.slaDetailed.avgArtMinutes]);
    writeRow(['Resolution Time Rata-rata (Menit Kerja)', overview.slaDetailed.avgResolutionMinutes]);
    writeRow(['Kepatuhan SLA (%)', overview.slaDetailed.slaCompliancePct]);
    writeRow(['Pelanggaran SLA (Jumlah)', overview.slaDetailed.slaBreachCount]);
    writeRow(['SLA Breach Rate (%)', overview.slaDetailed.slaBreachRatePct]);
    writeRow(['AI Deflection Rate (%)', overview.slaDetailed.aiDeflectionRatePct]);
    writeRow(['CSAT Rata-rata (1-5)', overview.slaDetailed.csatAvg]);
    writeRow(['Tiket Terbuka', overview.sla.openTickets]);
    writeRow(['Tiket Selesai', overview.sla.resolvedTickets]);
    if (overview.accessScope.canViewBusiness) {
      writeRow(['Omzet Commerce (Rp)', overview.commerceFunnel.commerceRevenue]);
      writeRow(['Order Tersinkron SYSPRO', overview.commerceFunnel.sysproSyncedOrdersCount]);
      writeRow(['Nilai Deal Menang (Rp)', overview.funnel.wonValue]);
      writeRow(['Broadcast Delivery Rate (%)', overview.broadcastPerformance.deliveryRatePct]);
    }
    res.end();
  }

  async enqueueExportJob(
    tenantId: string,
    user: JwtUserPayload | undefined,
    body: {
      reportType?: ReportType;
      format?: ReportExportFormat;
      filters?: ReportQueryInput;
    },
  ) {
    const access = await this.resolveAccessScope(tenantId, user);
    const reportType: ReportType = body.reportType ?? 'summary';
    const format: ReportExportFormat = body.format ?? 'xlsx';

    if (!['csv', 'xlsx', 'pdf'].includes(format)) {
      throw new BadRequestException('Format export tidak didukung. Pilih csv, xlsx, atau pdf.');
    }
    if (reportType === 'business_funnel' && !access.canViewBusiness) {
      throw new ForbiddenException('Anda tidak memiliki izin mengekspor laporan bisnis perusahaan.');
    }

    const fileName = `laporan-${reportType}-${new Date().toISOString().slice(0, 10)}.${format}`;
    const [job] = await this.databaseService.runInTenantTransaction(tenantId, async (tx) =>
      tx
        .insert(reportExportJobs)
        .values({
          tenantId,
          requestedBy: toSafeUuid(user?.sub),
          roleScope: access.scope,
          reportType,
          format,
          status: 'queued',
          fileName,
          filters: (body.filters ?? {}) as Record<string, unknown>,
        })
        .returning({
          id: reportExportJobs.id,
          reportType: reportExportJobs.reportType,
          format: reportExportJobs.format,
          status: reportExportJobs.status,
          fileName: reportExportJobs.fileName,
          rowCount: reportExportJobs.rowCount,
          createdAt: reportExportJobs.createdAt,
        }),
    );

    await this.reportsQueue.add(
      'export-report',
      { jobType: 'export-report', tenantId, jobId: job.id },
      {
        jobId: `report-export-${job.id}`,
        removeOnComplete: 200,
        removeOnFail: 200,
        attempts: 2,
        backoff: { type: 'exponential', delay: 2000 },
      },
    );

    return job;
  }

  async listExportJobs(tenantId: string, user: JwtUserPayload | undefined) {
    const access = await this.resolveAccessScope(tenantId, user);
    return this.databaseService.runInTenantTransaction(tenantId, async (tx) => {
      const baseWhere =
        access.scope === 'tenant'
          ? undefined
          : eq(reportExportJobs.requestedBy, access.userId);

      const rows = await tx
        .select({
          id: reportExportJobs.id,
          reportType: reportExportJobs.reportType,
          format: reportExportJobs.format,
          status: reportExportJobs.status,
          fileName: reportExportJobs.fileName,
          rowCount: reportExportJobs.rowCount,
          errorMessage: reportExportJobs.errorMessage,
          hasFile: sql<boolean>`${reportExportJobs.resultFilePath} IS NOT NULL`,
          completedAt: reportExportJobs.completedAt,
          expiresAt: reportExportJobs.expiresAt,
          createdAt: reportExportJobs.createdAt,
        })
        .from(reportExportJobs)
        .where(baseWhere)
        .orderBy(desc(reportExportJobs.createdAt))
        .limit(20);

      return rows;
    });
  }

  async getExportJobForDownload(
    tenantId: string,
    user: JwtUserPayload | undefined,
    jobId: string,
  ) {
    const safeJobId = toSafeUuid(jobId);
    if (!safeJobId) throw new BadRequestException('ID export job tidak valid.');
    const access = await this.resolveAccessScope(tenantId, user);

    const [job] = await this.databaseService.runInTenantTransaction(tenantId, async (tx) =>
      tx
        .select()
        .from(reportExportJobs)
        .where(eq(reportExportJobs.id, safeJobId))
        .limit(1),
    );
    if (!job) throw new NotFoundException('Job export laporan tidak ditemukan.');
    if (access.scope !== 'tenant' && job.requestedBy !== access.userId) {
      throw new ForbiddenException('Anda tidak memiliki akses untuk mengunduh file ini.');
    }
    if (!job.resultFilePath || !fs.existsSync(job.resultFilePath)) {
      throw new NotFoundException('File export sudah tidak tersedia atau kedaluwarsa.');
    }
    const safeFull = path.resolve(job.resultFilePath);
    if (!safeFull.startsWith(REPORT_EXPORTS_DIR)) {
      throw new ForbiddenException('Lokasi file tidak valid.');
    }

    return {
      filePath: safeFull,
      fileName: job.fileName || `laporan-${job.reportType}.${job.format}`,
      format: job.format,
    };
  }

  async getQueueRef(): Promise<Queue<ReportsQueueJobPayload>> {
    return this.reportsQueue;
  }

  async onModuleDestroy(): Promise<void> {
    await this.reportsQueue.close();
  }
}
