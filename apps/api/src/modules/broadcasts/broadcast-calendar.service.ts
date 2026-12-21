import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { and, asc, eq, gte, inArray, lte, sql } from 'drizzle-orm';
import { DatabaseService } from '../../database/database.service';
import {
  broadcastCalendarItems,
  broadcastCampaigns,
  broadcastLogs,
  users,
  waChannels,
} from '../../database/schema';
import type { CreateCalendarItemDto, UpdateCalendarItemDto } from './dto/broadcast.dto';

export type SupportedTimezone = 'Asia/Jakarta' | 'Asia/Makassar' | 'Asia/Jayapura';

const ALLOWED_TIMEZONES = new Set<string>(['Asia/Jakarta', 'Asia/Makassar', 'Asia/Jayapura']);
const DATE_KEY_RE = /^\d{4}-\d{2}-\d{2}$/;
const THREE_DAYS_MS = 72 * 60 * 60 * 1000;
const MAX_RANGE_DAYS = 120;

export function normalizeTimezone(raw?: string | null): SupportedTimezone {
  if (raw && ALLOWED_TIMEZONES.has(raw.trim())) {
    return raw.trim() as SupportedTimezone;
  }
  return 'Asia/Jakarta';
}

export function formatDateKeyInTz(date: Date, tz: string): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: tz,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(date);
}

export function formatTimeInTz(date: Date, tz: string): string {
  return new Intl.DateTimeFormat('en-GB', {
    timeZone: tz,
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(date);
}

export function addDaysToDateKey(dateKey: string, deltaDays: number): string {
  const [y, m, d] = dateKey.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + deltaDays));
  return dt.toISOString().slice(0, 10);
}

function diffDaysBetweenKeys(fromKey: string, toKey: string): number {
  const [fy, fm, fd] = fromKey.split('-').map(Number);
  const [ty, tm, td] = toKey.split('-').map(Number);
  const a = Date.UTC(fy, fm - 1, fd);
  const b = Date.UTC(ty, tm - 1, td);
  return Math.round((b - a) / 86_400_000);
}

function defaultMonthBounds(tz: string): { from: string; to: string } {
  const today = formatDateKeyInTz(new Date(), tz);
  const [y, m] = today.split('-').map(Number);
  const start = `${y}-${String(m).padStart(2, '0')}-01`;
  const lastDay = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const end = `${y}-${String(m).padStart(2, '0')}-${String(lastDay).padStart(2, '0')}`;
  return { from: start, to: end };
}

interface TargetFilterShape {
  mode?: string;
  tags?: string[];
  temperature?: string;
  dealStage?: string;
  customTargets?: Array<{ phone?: string; name?: string }>;
}

function extractAudienceKeysForCap(
  ctaPayload: Record<string, unknown> | null | undefined,
): Array<{ key: string; label: string; rawTag: string }> {
  const filter = (ctaPayload?.targetFilter ?? null) as TargetFilterShape | null;
  if (!filter || !filter.mode || filter.mode === 'all') {
    return [{ key: '__all__', label: 'Seluruh Kontak (Opt-In)', rawTag: 'all' }];
  }
  if (filter.mode === 'tags' && Array.isArray(filter.tags) && filter.tags.length > 0) {
    const unique = new Map<string, { key: string; label: string; rawTag: string }>();
    for (const raw of filter.tags) {
      const trimmed = typeof raw === 'string' ? raw.trim() : '';
      if (!trimmed) continue;
      const key = `tag:${trimmed.toLowerCase()}`;
      if (!unique.has(key)) {
        unique.set(key, { key, label: trimmed, rawTag: trimmed });
      }
    }
    return unique.size > 0
      ? Array.from(unique.values())
      : [{ key: '__all__', label: 'Seluruh Kontak (Opt-In)', rawTag: 'all' }];
  }
  if (filter.mode === 'lead_temperature') {
    const t = filter.temperature || 'hot';
    const label =
      t === 'hot' ? 'Hot Customer' : t === 'warm' ? 'Warm Customer' : 'Cold / Pelanggan Baru';
    return [{ key: `temp:${t}`, label, rawTag: t }];
  }
  if (filter.mode === 'deal_stage') {
    const st = filter.dealStage || 'all_deals';
    return [{ key: `deal:${st}`, label: `Pipeline (${st})`, rawTag: st }];
  }
  return [];
}

export interface FrequencyWarningItem {
  tag: string;
  rawTag: string;
  count: number;
  severity: 'warning' | 'danger';
  windowStartDate: string;
  windowEndDate: string;
  affectedDates: string[];
  campaignIds: string[];
  campaignNames: string[];
  message: string;
}

export interface DailyLoadItem {
  dateKey: string;
  channelId: string | null;
  channelName: string;
  engineType: string | null;
  totalTargets: number;
  warmupDailyLimit: number;
  ratioPct: number;
  level: 'ok' | 'warning' | 'exceeded';
  campaignCount: number;
}

@Injectable()
export class BroadcastCalendarService {
  constructor(private readonly databaseService: DatabaseService) {}

  async getCalendar(
    tenantId: string,
    query: {
      from?: string;
      to?: string;
      channelId?: string;
      status?: string;
      campaignTag?: string;
      ownerId?: string;
      tz?: string;
    },
  ) {
    const tz = normalizeTimezone(query.tz);
    const defaults = defaultMonthBounds(tz);
    const from =
      query.from && DATE_KEY_RE.test(query.from.trim()) ? query.from.trim() : defaults.from;
    const to = query.to && DATE_KEY_RE.test(query.to.trim()) ? query.to.trim() : defaults.to;

    if (to < from) {
      throw new BadRequestException('Tanggal akhir kalender harus >= tanggal mulai.');
    }
    if (diffDaysBetweenKeys(from, to) > MAX_RANGE_DAYS) {
      throw new BadRequestException(`Rentang kalender maksimal ${MAX_RANGE_DAYS} hari.`);
    }

    const filterChannelId = query.channelId?.trim() || null;
    const filterStatus = query.status?.trim() || null;
    const filterCampaignTag = query.campaignTag?.trim().toLowerCase() || null;
    const filterOwnerId = query.ownerId?.trim() || null;

    // Expanded UTC window covers timezone shifts + 3-day Frequency Cap edge checks
    const expandedFromDate = new Date(`${addDaysToDateKey(from, -4)}T00:00:00.000Z`);
    const expandedToDate = new Date(`${addDaysToDateKey(to, 4)}T23:59:59.999Z`);

    return this.databaseService.runInTenantTransaction(tenantId, async (tx) => {
      const [channelRows, userRows, rawCampaigns, milestoneRows] = await Promise.all([
        tx
          .select({
            id: waChannels.id,
            name: waChannels.name,
            phoneNumber: waChannels.phoneNumber,
            engineType: waChannels.engineType,
            status: waChannels.status,
            warmupDailyLimit: waChannels.warmupDailyLimit,
          })
          .from(waChannels)
          .orderBy(asc(waChannels.name)),
        tx
          .select({
            id: users.id,
            fullName: users.fullName,
            email: users.email,
            role: users.role,
          })
          .from(users)
          .where(sql`${users.deletedAt} IS NULL`)
          .orderBy(asc(users.fullName)),
        tx
          .select()
          .from(broadcastCampaigns)
          .where(
            sql`COALESCE(${broadcastCampaigns.scheduledAt}, ${broadcastCampaigns.completedAt}, ${broadcastCampaigns.createdAt}) BETWEEN ${expandedFromDate} AND ${expandedToDate}`,
          )
          .orderBy(
            sql`COALESCE(${broadcastCampaigns.scheduledAt}, ${broadcastCampaigns.completedAt}, ${broadcastCampaigns.createdAt}) ASC`,
          ),
        tx
          .select()
          .from(broadcastCalendarItems)
          .where(
            and(
              lte(broadcastCalendarItems.startDate, to),
              gte(broadcastCalendarItems.endDate, from),
            ),
          )
          .orderBy(asc(broadcastCalendarItems.startDate), asc(broadcastCalendarItems.createdAt)),
      ]);

      const channelMap = new Map(channelRows.map((c) => [c.id, c]));
      const userMap = new Map(userRows.map((u) => [u.id, u]));

      const campaignIds = rawCampaigns.map((c) => c.id);
      const engagementMap = new Map<string, { ctaClicksCount: number; repliedCount: number }>();

      if (campaignIds.length > 0) {
        const aggRows = await tx
          .select({
            campaignId: broadcastLogs.campaignId,
            ctaClicksCount: sql<number>`count(*) filter (where ${broadcastLogs.ctaClickedAt} is not null or ${broadcastLogs.status} = 'cta_clicked')::int`,
            repliedCount: sql<number>`count(*) filter (where ${broadcastLogs.repliedAt} is not null or ${broadcastLogs.status} = 'replied')::int`,
          })
          .from(broadcastLogs)
          .where(inArray(broadcastLogs.campaignId, campaignIds))
          .groupBy(broadcastLogs.campaignId);

        for (const r of aggRows) {
          engagementMap.set(r.campaignId, {
            ctaClicksCount: Number(r.ctaClicksCount ?? 0),
            repliedCount: Number(r.repliedCount ?? 0),
          });
        }
      }

      // 1. Normalize all campaigns in expanded window
      const allNormalized = rawCampaigns.map((c) => {
        const effectiveDate = c.scheduledAt ?? c.completedAt ?? c.createdAt;
        const dateKey = formatDateKeyInTz(effectiveDate, tz);
        const timeHHmm = formatTimeInTz(effectiveDate, tz);
        const ch = c.channelId ? channelMap.get(c.channelId) : undefined;
        const owner = c.ownerUserId ? userMap.get(c.ownerUserId) : undefined;
        const eng = engagementMap.get(c.id) ?? { ctaClicksCount: 0, repliedCount: 0 };
        const ctaPayload = (c.ctaPayload ?? {}) as Record<string, unknown>;
        const targetFilter = (ctaPayload.targetFilter ?? null) as TargetFilterShape | null;
        const recipientTimezone = normalizeTimezone(
          c.recipientTimezone || (typeof ctaPayload.timezone === 'string' ? ctaPayload.timezone : null),
        );

        return {
          id: c.id,
          name: c.name,
          status: c.status,
          templateContent: c.templateContent,
          ctaPayload: c.ctaPayload,
          throttleConfig: c.throttleConfig,
          totalTargets: c.totalTargets,
          sentCount: c.sentCount,
          failedCount: c.failedCount,
          ctaClicksCount: eng.ctaClicksCount,
          repliedCount: eng.repliedCount,
          channelId: c.channelId,
          channel: ch
            ? {
                id: ch.id,
                name: ch.name,
                phoneNumber: ch.phoneNumber,
                engineType: ch.engineType,
                status: ch.status,
                warmupDailyLimit: ch.warmupDailyLimit,
              }
            : null,
          campaignTag: c.campaignTag ?? null,
          ownerUserId: c.ownerUserId ?? null,
          owner: owner
            ? {
                id: owner.id,
                fullName: owner.fullName,
                email: owner.email,
                role: owner.role,
              }
            : null,
          recipientTimezone,
          scheduledAt: c.scheduledAt ? c.scheduledAt.toISOString() : null,
          completedAt: c.completedAt ? c.completedAt.toISOString() : null,
          createdAt: c.createdAt.toISOString(),
          effectiveAt: effectiveDate.toISOString(),
          effectiveMs: effectiveDate.getTime(),
          dateKey,
          timeHHmm,
          targetFilter,
        };
      });

      // 2. Compute Frequency Cap warnings (anti-spam: > 1 blast within 72h for same target segment/tag)
      const capBuckets = new Map<
        string,
        { label: string; rawTag: string; items: typeof allNormalized }
      >();
      for (const camp of allNormalized) {
        if (camp.status === 'cancelled' || camp.status === 'failed') continue;
        const keys = extractAudienceKeysForCap(
          (camp.ctaPayload ?? null) as Record<string, unknown> | null,
        );
        for (const k of keys) {
          const bucket = capBuckets.get(k.key) ?? {
            label: k.label,
            rawTag: k.rawTag,
            items: [],
          };
          bucket.items.push(camp);
          capBuckets.set(k.key, bucket);
        }
      }

      const frequencyWarnings: FrequencyWarningItem[] = [];
      for (const bucket of capBuckets.values()) {
        const sorted = [...bucket.items].sort((a, b) => a.effectiveMs - b.effectiveMs);
        let i = 0;
        while (i < sorted.length) {
          let j = i;
          while (j + 1 < sorted.length && sorted[j + 1].effectiveMs - sorted[i].effectiveMs <= THREE_DAYS_MS) {
            j += 1;
          }
          const cluster = sorted.slice(i, j + 1);
          if (cluster.length >= 2) {
            const intersectsRange = cluster.some((c) => c.dateKey >= from && c.dateKey <= to);
            if (intersectsRange) {
              const affectedDates = Array.from(new Set(cluster.map((c) => c.dateKey))).sort();
              const severity: 'warning' | 'danger' = cluster.length >= 3 ? 'danger' : 'warning';
              frequencyWarnings.push({
                tag: bucket.label,
                rawTag: bucket.rawTag,
                count: cluster.length,
                severity,
                windowStartDate: affectedDates[0],
                windowEndDate: affectedDates[affectedDates.length - 1],
                affectedDates,
                campaignIds: cluster.map((c) => c.id),
                campaignNames: cluster.map((c) => c.name),
                message: `Segmen "${bucket.label}" dijadwalkan menerima ${cluster.length} blast dalam rentang 3 hari (${affectedDates.join(', ')}).`,
              });
            }
            i = j + 1;
          } else {
            i += 1;
          }
        }
      }

      // 3. Apply user filters & clamp strictly to [from, to] in requested timezone
      const inRangeCampaigns = allNormalized.filter((c) => c.dateKey >= from && c.dateKey <= to);

      const filteredCampaigns = inRangeCampaigns
        .filter((c) => {
          if (filterChannelId && c.channelId !== filterChannelId) return false;
          if (filterStatus && c.status !== filterStatus) return false;
          if (
            filterCampaignTag &&
            (c.campaignTag ?? '').toLowerCase() !== filterCampaignTag
          ) {
            return false;
          }
          if (filterOwnerId && c.ownerUserId !== filterOwnerId) return false;
          return true;
        })
        .map(({ effectiveMs: _ms, targetFilter: _tf, ...rest }) => rest);

      // 4. Compute dailyLoad per date per channel vs warmupDailyLimit
      const loadMap = new Map<string, DailyLoadItem>();
      for (const camp of inRangeCampaigns) {
        if (camp.status === 'cancelled') continue;
        if (filterChannelId && camp.channelId !== filterChannelId) continue;
        const mapKey = `${camp.dateKey}::${camp.channelId ?? 'unassigned'}`;
        const existing = loadMap.get(mapKey);
        const isCloud = camp.channel?.engineType?.toLowerCase().includes('cloud');
        const limit =
          camp.channel?.warmupDailyLimit && camp.channel.warmupDailyLimit > 0
            ? camp.channel.warmupDailyLimit
            : isCloud
              ? 1000
              : 100;
        const total = (existing?.totalTargets ?? 0) + (camp.totalTargets ?? 0);
        const ratioPct = limit > 0 ? Math.round((total / limit) * 100) : 0;
        const level: DailyLoadItem['level'] =
          ratioPct > 100 ? 'exceeded' : ratioPct >= 80 ? 'warning' : 'ok';

        loadMap.set(mapKey, {
          dateKey: camp.dateKey,
          channelId: camp.channelId,
          channelName: camp.channel?.name ?? 'Belum dipilih',
          engineType: camp.channel?.engineType ?? null,
          totalTargets: total,
          warmupDailyLimit: limit,
          ratioPct,
          level,
          campaignCount: (existing?.campaignCount ?? 0) + 1,
        });
      }

      const dailyLoad = Array.from(loadMap.values()).sort((a, b) =>
        a.dateKey.localeCompare(b.dateKey),
      );

      // 5. Enrich milestones & tasks
      const filteredMilestones = milestoneRows
        .filter((m) => {
          if (
            filterCampaignTag &&
            (m.campaignTag ?? '').toLowerCase() !== filterCampaignTag
          ) {
            return false;
          }
          if (filterOwnerId && m.ownerUserId !== filterOwnerId) return false;
          return true;
        })
        .map((m) => {
          const owner = m.ownerUserId ? userMap.get(m.ownerUserId) : undefined;
          return {
            id: m.id,
            type: m.type as 'milestone' | 'task',
            title: m.title,
            description: m.description ?? null,
            campaignTag: m.campaignTag ?? null,
            ownerUserId: m.ownerUserId ?? null,
            ownerName: owner?.fullName ?? null,
            startDate: m.startDate,
            endDate: m.endDate,
            status: m.status as 'pending' | 'in_progress' | 'done',
            colorToken: m.colorToken,
            createdAt: m.createdAt.toISOString(),
            updatedAt: m.updatedAt.toISOString(),
          };
        });

      const availableTagsSet = new Set<string>();
      for (const c of allNormalized) {
        if (c.campaignTag) availableTagsSet.add(c.campaignTag);
      }
      for (const m of milestoneRows) {
        if (m.campaignTag) availableTagsSet.add(m.campaignTag);
      }

      return {
        from,
        to,
        timezone: tz,
        campaigns: filteredCampaigns,
        dailyLoad,
        frequencyWarnings,
        milestonesAndTasks: filteredMilestones,
        channels: channelRows,
        owners: userRows,
        availableTags: Array.from(availableTagsSet).sort((a, b) => a.localeCompare(b)),
      };
    });
  }

  async createCalendarItem(
    tenantId: string,
    dto: CreateCalendarItemDto,
    actorUserId?: string | null,
  ) {
    if (dto.endDate < dto.startDate) {
      throw new BadRequestException('Tanggal selesai harus sama atau setelah tanggal mulai.');
    }
    const title = dto.title.trim();
    if (!title) {
      throw new BadRequestException('Judul milestone/task wajib diisi.');
    }

    return this.databaseService.runInTenantTransaction(tenantId, async (tx) => {
      const [inserted] = await tx
        .insert(broadcastCalendarItems)
        .values({
          tenantId,
          type: dto.type,
          title,
          description: dto.description?.trim() || null,
          campaignTag: dto.campaignTag?.trim() || null,
          ownerUserId: dto.ownerUserId || actorUserId || null,
          startDate: dto.startDate,
          endDate: dto.endDate,
          status: dto.status ?? 'pending',
          colorToken: dto.colorToken ?? (dto.type === 'milestone' ? 'primary' : 'emerald'),
        })
        .returning();

      let ownerName: string | null = null;
      if (inserted.ownerUserId) {
        const [u] = await tx
          .select({ fullName: users.fullName })
          .from(users)
          .where(eq(users.id, inserted.ownerUserId))
          .limit(1);
        ownerName = u?.fullName ?? null;
      }

      return {
        id: inserted.id,
        type: inserted.type as 'milestone' | 'task',
        title: inserted.title,
        description: inserted.description ?? null,
        campaignTag: inserted.campaignTag ?? null,
        ownerUserId: inserted.ownerUserId ?? null,
        ownerName,
        startDate: inserted.startDate,
        endDate: inserted.endDate,
        status: inserted.status as 'pending' | 'in_progress' | 'done',
        colorToken: inserted.colorToken,
        createdAt: inserted.createdAt.toISOString(),
        updatedAt: inserted.updatedAt.toISOString(),
      };
    });
  }

  async updateCalendarItem(tenantId: string, itemId: string, dto: UpdateCalendarItemDto) {
    return this.databaseService.runInTenantTransaction(tenantId, async (tx) => {
      const [existing] = await tx
        .select()
        .from(broadcastCalendarItems)
        .where(eq(broadcastCalendarItems.id, itemId))
        .limit(1);

      if (!existing) {
        throw new NotFoundException('Item kalender (milestone/task) tidak ditemukan.');
      }

      const nextStartDate = dto.startDate ?? existing.startDate;
      const nextEndDate = dto.endDate ?? existing.endDate;
      if (nextEndDate < nextStartDate) {
        throw new BadRequestException('Tanggal selesai harus sama atau setelah tanggal mulai.');
      }

      const nextOwnerUserId =
        dto.ownerUserId !== undefined
          ? dto.ownerUserId && dto.ownerUserId.trim()
            ? dto.ownerUserId.trim()
            : null
          : existing.ownerUserId;

      const [updated] = await tx
        .update(broadcastCalendarItems)
        .set({
          type: dto.type ?? existing.type,
          title: dto.title !== undefined ? dto.title.trim() || existing.title : existing.title,
          description:
            dto.description !== undefined
              ? dto.description?.trim() || null
              : existing.description,
          campaignTag:
            dto.campaignTag !== undefined
              ? dto.campaignTag?.trim() || null
              : existing.campaignTag,
          ownerUserId: nextOwnerUserId,
          startDate: nextStartDate,
          endDate: nextEndDate,
          status: dto.status ?? existing.status,
          colorToken: dto.colorToken ?? existing.colorToken,
          updatedAt: new Date(),
        })
        .where(eq(broadcastCalendarItems.id, itemId))
        .returning();

      let ownerName: string | null = null;
      if (updated.ownerUserId) {
        const [u] = await tx
          .select({ fullName: users.fullName })
          .from(users)
          .where(eq(users.id, updated.ownerUserId))
          .limit(1);
        ownerName = u?.fullName ?? null;
      }

      return {
        id: updated.id,
        type: updated.type as 'milestone' | 'task',
        title: updated.title,
        description: updated.description ?? null,
        campaignTag: updated.campaignTag ?? null,
        ownerUserId: updated.ownerUserId ?? null,
        ownerName,
        startDate: updated.startDate,
        endDate: updated.endDate,
        status: updated.status as 'pending' | 'in_progress' | 'done',
        colorToken: updated.colorToken,
        createdAt: updated.createdAt.toISOString(),
        updatedAt: updated.updatedAt.toISOString(),
      };
    });
  }

  async deleteCalendarItem(tenantId: string, itemId: string) {
    return this.databaseService.runInTenantTransaction(tenantId, async (tx) => {
      const [deleted] = await tx
        .delete(broadcastCalendarItems)
        .where(eq(broadcastCalendarItems.id, itemId))
        .returning({ id: broadcastCalendarItems.id });

      if (!deleted) {
        throw new NotFoundException('Item kalender (milestone/task) tidak ditemukan.');
      }

      return { ok: true, id: deleted.id };
    });
  }
}
