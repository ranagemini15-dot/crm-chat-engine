import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
  OnModuleDestroy,
  Optional,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Queue } from 'bullmq';
import { and, desc, eq, ilike, inArray, isNull, or, sql, type SQL } from 'drizzle-orm';
import {
  BroadcastLogStatus,
  CampaignStatus,
  normalizePhoneE164,
  QUEUE_OUTBOUND_BROADCAST,
} from '@crm/shared';
import { AuditLogService } from '../../database/audit-log.service';
import { DatabaseService } from '../../database/database.service';
import {
  broadcastCampaigns,
  broadcastLogs,
  broadcastRescheduleLogs,
  contacts,
  contactSegments,
  salesDeals,
  users,
  type SegmentRuleDef,
} from '../../database/schema';
import { buildBlacklistTagExistsSql, buildSegmentWhereSql } from '../crm/contacts-query.helper';
import { LlmProviderAdapter } from '../ai-bots/llm-provider.adapter';
import { RedisService } from '../redis/redis.service';
import {
  type AnalyzeTargetDto,
  type BroadcastMediaDto,
  CreateCampaignDto,
  type RescheduleCampaignDto,
  type RetargetCampaignDto,
  type TargetAudienceFilterDto,
  UpdateCampaignDto,
} from './dto/broadcast.dto';

export interface BroadcastJobData {
  tenantId: string;
  campaignId: string;
  logId: string;
  contactId: string | null;
  phone: string;
  contactName: string | null;
  contactMetadata: Record<string, unknown>;
  indexInBatch: number;
}

const EXCLUDED_TAGS = new Set([
  'blacklist',
  'unsubscribed',
  'opt-out',
  'opt_out',
  'dnd',
]);

const MAX_EXCEL_TARGETS = 5000;
const ALLOWED_BROADCAST_MIMES = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
  'application/pdf',
]);
const STATE_FLAG_TTL_SEC = 86400;

interface LogCursorPayload {
  ts: string;
  id: string;
}

function normalizePhone(raw: string): string {
  const res = normalizePhoneE164(raw);
  return res.normalized || raw.replace(/\D/g, '').replace(/^0/, '62');
}

function hasExcludedTag(tags?: string[] | null): boolean {
  if (!tags || tags.length === 0) return false;
  return tags.some((t) => EXCLUDED_TAGS.has(t.trim().toLowerCase()));
}

function startsWithBytes(buf: Buffer, sig: number[]): boolean {
  if (buf.length < sig.length) return false;
  return sig.every((b, idx) => buf[idx] === b);
}

function validateBroadcastMedia(media?: BroadcastMediaDto): void {
  if (!media) return;
  const mime = (media.mimeType || '').split(';')[0].trim().toLowerCase();
  if (!ALLOWED_BROADCAST_MIMES.has(mime)) {
    throw new BadRequestException(
      'Format media broadcast tidak didukung. Gunakan gambar (JPG, PNG, WEBP) atau dokumen PDF.',
    );
  }
  const cleanB64 = media.base64.includes(',') ? media.base64.split(',')[1] : media.base64;
  const buffer = Buffer.from(cleanB64, 'base64');
  if (buffer.length === 0) {
    throw new BadRequestException('File media broadcast kosong atau tidak valid.');
  }
  const maxBytes = mime === 'application/pdf' ? 10 * 1024 * 1024 : 5 * 1024 * 1024;
  if (buffer.length > maxBytes) {
    throw new BadRequestException(
      mime === 'application/pdf'
        ? 'Ukuran dokumen PDF maksimal 10 MB.'
        : 'Ukuran gambar broadcast maksimal 5 MB.',
    );
  }

  let validSig = false;
  if (mime === 'image/jpeg') validSig = startsWithBytes(buffer, [0xff, 0xd8, 0xff]);
  else if (mime === 'image/png') validSig = startsWithBytes(buffer, [0x89, 0x50, 0x4e, 0x47]);
  else if (mime === 'image/webp') {
    validSig =
      buffer.length >= 12 &&
      buffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
      buffer.subarray(8, 12).toString('ascii') === 'WEBP';
  } else if (mime === 'application/pdf') {
    validSig = buffer.subarray(0, 4).toString('ascii') === '%PDF';
  }

  if (!validSig) {
    throw new BadRequestException(
      'Isi file media tidak cocok dengan formatnya. Pastikan file gambar atau PDF tidak rusak.',
    );
  }
}

function encodeLogCursor(ts: Date | string | null, id: string): string | null {
  if (!ts) return null;
  const iso = ts instanceof Date ? ts.toISOString() : new Date(ts).toISOString();
  if (Number.isNaN(Date.parse(iso))) return null;
  return Buffer.from(JSON.stringify({ ts: iso, id }), 'utf8').toString('base64url');
}

function decodeLogCursor(raw?: string): LogCursorPayload | null {
  if (!raw || typeof raw !== 'string') return null;
  try {
    const parsed = JSON.parse(
      Buffer.from(raw, 'base64url').toString('utf8'),
    ) as Partial<LogCursorPayload>;
    if (!parsed.ts || !parsed.id) return null;
    if (Number.isNaN(Date.parse(parsed.ts))) return null;
    if (!/^[0-9a-f-]{36}$/i.test(parsed.id)) return null;
    return { ts: parsed.ts, id: parsed.id };
  } catch {
    return null;
  }
}

@Injectable()
export class BroadcastsService implements OnModuleDestroy {
  private readonly broadcastQueue: Queue<BroadcastJobData>;

  constructor(
    private readonly databaseService: DatabaseService,
    private readonly configService: ConfigService,
    private readonly llmAdapter: LlmProviderAdapter,
    private readonly redisService: RedisService,
    @Optional() private readonly auditLogService?: AuditLogService,
  ) {
    this.broadcastQueue = new Queue<BroadcastJobData>(QUEUE_OUTBOUND_BROADCAST, {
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

  async list(tenantId: string) {
    return this.databaseService.runInTenantTransaction(tenantId, async (tx) => {
      return tx.select().from(broadcastCampaigns).orderBy(desc(broadcastCampaigns.createdAt));
    });
  }

  private async resolveTargetContacts(
    tx: Parameters<Parameters<DatabaseService['runInTenantTransaction']>[1]>[0],
    targetFilter?: TargetAudienceFilterDto,
  ): Promise<{
    targets: Array<{
      contactId: string | null;
      phone: string;
      name: string | null;
      leadScore: number;
      tags: string[];
      metadata: Record<string, unknown>;
    }>;
    excludedOptOutCount: number;
  }> {
    const allContacts = await tx
      .select({
        id: contacts.id,
        phone: contacts.phone,
        name: contacts.name,
        leadScore: contacts.leadScore,
        tags: contacts.tags,
        metadata: contacts.metadata,
        optInBroadcast: contacts.optInBroadcast,
        isActive: contacts.isActive,
        deletedAt: contacts.deletedAt,
      })
      .from(contacts);

    const excludedPhones = new Set<string>();
    const activeOptIn: typeof allContacts = [];
    let globalExcludedTagCount = 0;

    for (const c of allContacts) {
      const normalized = normalizePhone(c.phone);
      const isBlacklisted = hasExcludedTag(c.tags);
      if (!c.optInBroadcast || !c.isActive || c.deletedAt !== null || isBlacklisted) {
        if (normalized) excludedPhones.add(normalized);
        if (c.optInBroadcast && c.isActive && c.deletedAt === null && isBlacklisted) {
          globalExcludedTagCount += 1;
        }
        continue;
      }
      activeOptIn.push(c);
    }

    const mapContact = (c: (typeof allContacts)[number]) => ({
      contactId: c.id,
      phone: c.phone,
      name: c.name,
      leadScore: c.leadScore,
      tags: c.tags ?? [],
      metadata: (c.metadata as Record<string, unknown>) ?? {},
    });

    if (!targetFilter || targetFilter.mode === 'all') {
      const totalOptOut = allContacts.length - activeOptIn.length;
      return {
        targets: activeOptIn.map(mapContact),
        excludedOptOutCount: totalOptOut,
      };
    }

    if (targetFilter.mode === 'excel') {
      const customRows = targetFilter.customTargets ?? [];
      if (customRows.length > MAX_EXCEL_TARGETS) {
        throw new BadRequestException(
          `Maksimal ${MAX_EXCEL_TARGETS.toLocaleString('id-ID')} baris nomor per file Excel.`,
        );
      }

      const byPhone = new Map(activeOptIn.map((c) => [normalizePhone(c.phone), c]));
      const seen = new Set<string>();
      const targets: Array<{
        contactId: string | null;
        phone: string;
        name: string | null;
        leadScore: number;
        tags: string[];
        metadata: Record<string, unknown>;
      }> = [];
      let excludedOptOutCount = 0;

      for (const item of customRows) {
        const clean = normalizePhone(item.phone || '');
        if (clean.length < 8 || seen.has(clean)) continue;
        seen.add(clean);
        if (excludedPhones.has(clean)) {
          excludedOptOutCount += 1;
          continue;
        }
        const existing = byPhone.get(clean);
        targets.push({
          contactId: existing?.id ?? null,
          phone: clean,
          name: item.name?.trim() || existing?.name || null,
          leadScore: existing?.leadScore ?? 0,
          tags: existing?.tags ?? [],
          metadata: (existing?.metadata as Record<string, unknown>) ?? {},
        });
      }
      return { targets, excludedOptOutCount };
    }

    if (targetFilter.mode === 'tags') {
      const wanted = new Set(
        (targetFilter.tags ?? []).map((t) => t.trim().toLowerCase()).filter(Boolean),
      );
      const wantsHoldAging = wanted.has('offer:hold_aging');
      const hasOfferFilter = Array.from(wanted).some((t) => t.startsWith('offer:'));
      let excludedByFilter = globalExcludedTagCount;

      const matched =
        wanted.size === 0
          ? activeOptIn
          : activeOptIn.filter((c) => {
              const cTags = (c.tags ?? []).map((t) => t.toLowerCase());
              if (hasOfferFilter && !wantsHoldAging && cTags.includes('offer:hold_aging')) {
                excludedByFilter += 1;
                return false;
              }
              return cTags.some((t) => wanted.has(t));
            });

      return {
        targets: matched.map(mapContact),
        excludedOptOutCount: excludedByFilter,
      };
    }

    if (targetFilter.mode === 'lead_temperature') {
      const temp = targetFilter.temperature ?? 'hot';
      const matched = activeOptIn.filter((c) => {
        if (temp === 'hot') return c.leadScore >= 60;
        if (temp === 'warm') return c.leadScore >= 20 && c.leadScore < 60;
        return c.leadScore < 20;
      });
      return {
        targets: matched.map(mapContact),
        excludedOptOutCount: globalExcludedTagCount,
      };
    }

    if (targetFilter.mode === 'deal_stage') {
      const stage = targetFilter.dealStage ?? 'all_deals';
      const dealRows =
        stage === 'all_deals'
          ? await tx.select({ contactId: salesDeals.contactId }).from(salesDeals)
          : await tx
              .select({ contactId: salesDeals.contactId })
              .from(salesDeals)
              .where(eq(salesDeals.stage, stage));
      const dealContactIds = new Set(dealRows.map((d) => d.contactId));
      const matched = activeOptIn.filter((c) => dealContactIds.has(c.id));
      return {
        targets: matched.map(mapContact),
        excludedOptOutCount: globalExcludedTagCount,
      };
    }

    if (targetFilter.mode === 'segment' && targetFilter.segmentId) {
      const [seg] = await tx
        .select()
        .from(contactSegments)
        .where(
          and(
            eq(contactSegments.id, targetFilter.segmentId),
            isNull(contactSegments.deletedAt),
          ),
        )
        .limit(1);

      if (!seg) {
        return { targets: [], excludedOptOutCount: globalExcludedTagCount };
      }

      const segSql = buildSegmentWhereSql(
        seg.rules as SegmentRuleDef[],
        seg.matchMode === 'any' ? 'any' : 'all',
      );
      const baseCond = segSql ? and(isNull(contacts.deletedAt), segSql) : isNull(contacts.deletedAt);
      const segRows = await tx
        .select({
          id: contacts.id,
          phone: contacts.phone,
          name: contacts.name,
          leadScore: contacts.leadScore,
          tags: contacts.tags,
          metadata: contacts.metadata,
          optInBroadcast: contacts.optInBroadcast,
          isActive: contacts.isActive,
        })
        .from(contacts)
        .where(and(baseCond, eq(contacts.optInBroadcast, true), eq(contacts.isActive, true), sql`NOT ${buildBlacklistTagExistsSql()}`));

      return {
        targets: segRows.map((c) => ({
          contactId: c.id,
          phone: c.phone,
          name: c.name,
          leadScore: c.leadScore,
          tags: c.tags ?? [],
          metadata: (c.metadata as Record<string, unknown>) ?? {},
        })),
        excludedOptOutCount: globalExcludedTagCount,
      };
    }

    return { targets: [], excludedOptOutCount: 0 };
  }

  async getAudienceOptions(tenantId: string) {
    return this.databaseService.runInTenantTransaction(tenantId, async (tx) => {
      const [allOptIn, dealRows] = await Promise.all([
        tx
          .select({
            id: contacts.id,
            leadScore: contacts.leadScore,
            tags: contacts.tags,
          })
          .from(contacts)
          .where(
            and(
              eq(contacts.optInBroadcast, true),
              eq(contacts.isActive, true),
              isNull(contacts.deletedAt),
            ),
          ),
        tx.select({ contactId: salesDeals.contactId, stage: salesDeals.stage }).from(salesDeals),
      ]);

      const eligible = allOptIn.filter((c) => !hasExcludedTag(c.tags));
      const tagCounts = new Map<string, number>();
      let hot = 0;
      let warm = 0;
      let cold = 0;
      const optInSet = new Set(eligible.map((c) => c.id));

      for (const c of eligible) {
        if (c.leadScore >= 60) hot += 1;
        else if (c.leadScore >= 20) warm += 1;
        else cold += 1;

        for (const tag of c.tags ?? []) {
          if (!tag || EXCLUDED_TAGS.has(tag.trim().toLowerCase())) continue;
          tagCounts.set(tag, (tagCounts.get(tag) ?? 0) + 1);
        }
      }

      const stageSets: Record<string, Set<string>> = {
        all_deals: new Set(),
        new: new Set(),
        qualified: new Set(),
        negotiation: new Set(),
        won: new Set(),
        lost: new Set(),
      };
      for (const d of dealRows) {
        if (!optInSet.has(d.contactId)) continue;
        stageSets.all_deals.add(d.contactId);
        if (stageSets[d.stage]) stageSets[d.stage].add(d.contactId);
      }

      return {
        totalOptIn: eligible.length,
        temperatures: { hot, warm, cold },
        tags: Array.from(tagCounts.entries())
          .map(([name, count]) => ({ name, count }))
          .sort((a, b) => b.count - a.count),
        dealStages: Object.fromEntries(
          Object.entries(stageSets).map(([k, s]) => [k, s.size]),
        ),
      };
    });
  }

  async previewTargets(tenantId: string, targetFilter?: TargetAudienceFilterDto) {
    return this.databaseService.runInTenantTransaction(tenantId, async (tx) => {
      const { targets, excludedOptOutCount } = await this.resolveTargetContacts(tx, targetFilter);
      return {
        count: targets.length,
        excludedOptOutCount,
        sample: targets.slice(0, 5).map((r) => ({
          name: r.name,
          phone: r.phone,
          leadScore: r.leadScore,
          tags: r.tags,
        })),
      };
    });
  }

  async analyzeTargetWithAi(tenantId: string, dto: AnalyzeTargetDto) {
    const [audience, preview, recentCampaigns] = await Promise.all([
      this.getAudienceOptions(tenantId),
      this.previewTargets(tenantId, dto.targetFilter),
      this.databaseService.runInTenantTransaction(tenantId, (tx) =>
        tx
          .select({
            name: broadcastCampaigns.name,
            totalTargets: broadcastCampaigns.totalTargets,
            sentCount: broadcastCampaigns.sentCount,
            failedCount: broadcastCampaigns.failedCount,
            status: broadcastCampaigns.status,
          })
          .from(broadcastCampaigns)
          .orderBy(desc(broadcastCampaigns.createdAt))
          .limit(5),
      ),
    ]);

    const currentMode = dto.targetFilter?.mode ?? 'all';
    const fallbackAdvice = (() => {
      const hasHot = audience.temperatures.hot > 0;
      const hasWarm = audience.temperatures.warm > 0;
      const recMode = currentMode === 'all' && hasHot ? 'lead_temperature' : currentMode;
      const recTemp =
        recMode === 'lead_temperature' ? (hasHot ? 'hot' : hasWarm ? 'warm' : 'cold') : undefined;
      return {
        fitScore:
          preview.count === 0 ? 25 : currentMode === 'all' && audience.totalOptIn > 50 ? 68 : 84,
        recommendedMode: recMode,
        recommendedTemperature: recTemp,
        recommendedTag: undefined as string | undefined,
        recommendedDealStage: undefined as string | undefined,
        recommendedLabel:
          recMode === 'lead_temperature'
            ? `Suhu Customer: ${recTemp === 'hot' ? 'Hot Customer' : recTemp === 'warm' ? 'Warm' : 'Cold'}`
            : currentMode === 'tags'
              ? 'Grup / Tag Terpilih'
              : 'Seluruh Kontak Aktif',
        analysis:
          preview.count === 0
            ? 'Segmen yang dipilih saat ini memiliki 0 kontak cocok. Sebaiknya pilih segmen yang memiliki kontak aktif atau gunakan "Seluruh Kontak Aktif".'
            : currentMode === 'all' && hasHot
              ? `Saat ini Anda menargetkan seluruh ${preview.count} kontak. Untuk kampanye konversi tinggi & hemat kuota, Anda memiliki ${audience.temperatures.hot} Hot Customer yang lebih siap beli.`
              : `Target berjumlah ${preview.count} kontak sudah cukup terfokus dan aman dari risiko spam massal.`,
        suggestedAngle:
          'Gunakan sapaan personal {{name|Kak}}, tawarkan 1 benefit utama secara singkat, dan sertakan 1 tombol CTA URL atau Balasan Cepat.',
        bestSendTime: 'Pagi 09:00–11:00 WIB atau Sore 16:00–18:00 WIB',
        source: 'rule_fallback' as const,
      };
    })();

    try {
      const llm = await this.llmAdapter.generate({
        tenantId,
        modelName: 'gemini-3.5-flash-lite',
        systemPrompt:
          'Anda adalah Konsultan Strategi CRM & WhatsApp Broadcast. Analisa data audiens dan rencana kampanye, lalu jawab HANYA dalam format JSON valid (tanpa markdown) dengan key: fitScore (number 0-100), recommendedMode ("all"|"tags"|"lead_temperature"|"deal_stage"), recommendedTemperature ("hot"|"warm"|"cold"|null), recommendedTag (string|null), recommendedDealStage ("all_deals"|"new"|"qualified"|"negotiation"|"won"|null), recommendedLabel (string singkat), analysis (string Bahasa Indonesia 2-3 kalimat), suggestedAngle (string saran penawaran & CTA 1-2 kalimat), bestSendTime (string rekomendasi jam kirim).',
        userMessage: JSON.stringify({
          campaignName: dto.campaignName || '(Belum diisi)',
          selectedTargetFilter: dto.targetFilter ?? { mode: 'all' },
          selectedTargetCount: preview.count,
          audienceSummary: audience,
          recentCampaigns,
        }),
      });

      if (llm.text) {
        const cleaned = llm.text.replace(/```json|```/gi, '').trim();
        const parsed = JSON.parse(cleaned) as Partial<typeof fallbackAdvice>;
        return {
          fitScore:
            typeof parsed.fitScore === 'number'
              ? Math.max(0, Math.min(100, Math.round(parsed.fitScore)))
              : fallbackAdvice.fitScore,
          recommendedMode: parsed.recommendedMode || fallbackAdvice.recommendedMode,
          recommendedTemperature: parsed.recommendedTemperature ?? undefined,
          recommendedTag: parsed.recommendedTag ?? undefined,
          recommendedDealStage: parsed.recommendedDealStage ?? undefined,
          recommendedLabel: parsed.recommendedLabel || fallbackAdvice.recommendedLabel,
          analysis: parsed.analysis || fallbackAdvice.analysis,
          suggestedAngle: parsed.suggestedAngle || fallbackAdvice.suggestedAngle,
          bestSendTime: parsed.bestSendTime || fallbackAdvice.bestSendTime,
          source: 'ai' as const,
        };
      }
    } catch {
      // Return rule-based fallback if tenant has no AI key or LLM output isn't JSON
    }

    return fallbackAdvice;
  }

  async create(
    tenantId: string,
    dto: CreateCampaignDto,
    actor?: { userId?: string | null; email?: string | null },
  ) {
    validateBroadcastMedia(dto.media);

    const parsedSchedule = dto.scheduledAt ? new Date(dto.scheduledAt) : null;
    if (dto.scheduledAt && (!parsedSchedule || Number.isNaN(parsedSchedule.getTime()))) {
      throw new BadRequestException('Format tanggal & jam jadwal broadcast tidak valid.');
    }

    const recipientTz = dto.recipientTimezone || dto.timezone || 'Asia/Jakarta';

    return this.databaseService.runInTenantTransaction(tenantId, async (tx) => {
      const [row] = await tx
        .insert(broadcastCampaigns)
        .values({
          tenantId,
          channelId: dto.channelId ?? null,
          name: dto.name.trim(),
          status: CampaignStatus.DRAFT,
          templateContent: dto.templateContent,
          ctaPayload:
            dto.ctas || dto.media || dto.targetFilter || dto.timezone || dto.recipientTimezone
              ? {
                  ctas: dto.ctas ?? [],
                  mode: dto.ctaFallbackMode ?? 'NUMBERED_TEXT',
                  ...(dto.media ? { media: dto.media } : {}),
                  ...(dto.targetFilter ? { targetFilter: dto.targetFilter } : {}),
                  timezone: recipientTz,
                }
              : null,
          scheduledAt: parsedSchedule,
          throttleConfig: dto.throttleConfig ?? null,
          campaignTag: dto.campaignTag?.trim() || null,
          ownerUserId: dto.ownerUserId ?? actor?.userId ?? null,
          recipientTimezone: recipientTz,
        })
        .returning();
      return row;
    });
  }

  async update(
    tenantId: string,
    campaignId: string,
    dto: UpdateCampaignDto,
    actor?: { userId?: string | null; email?: string | null },
  ) {
    validateBroadcastMedia(dto.media);

    const parsedSchedule =
      dto.scheduledAt !== undefined
        ? dto.scheduledAt.trim()
          ? new Date(dto.scheduledAt)
          : null
        : undefined;
    if (parsedSchedule && Number.isNaN(parsedSchedule.getTime())) {
      throw new BadRequestException('Format tanggal & jam jadwal broadcast tidak valid.');
    }

    const txResult = await this.databaseService.runInTenantTransaction(tenantId, async (tx) => {
      const [existing] = await tx
        .select()
        .from(broadcastCampaigns)
        .where(eq(broadcastCampaigns.id, campaignId))
        .limit(1);

      if (!existing) {
        throw new NotFoundException('Kampanye broadcast tidak ditemukan.');
      }

      if (
        existing.status !== CampaignStatus.DRAFT &&
        existing.status !== CampaignStatus.SCHEDULED &&
        existing.status !== CampaignStatus.PAUSED
      ) {
        throw new BadRequestException(
          'Kampanye yang sedang berjalan, sudah selesai, atau dibatalkan tidak dapat diedit. Gunakan fitur Duplikat untuk membuat kampanye baru.',
        );
      }

      const prevPayload = { ...((existing.ctaPayload ?? {}) as Record<string, unknown>) };
      if (dto.clearMedia) {
        delete prevPayload.media;
      }

      const hasCtaPayloadUpdate =
        dto.ctas !== undefined ||
        dto.ctaFallbackMode !== undefined ||
        dto.media !== undefined ||
        dto.clearMedia === true ||
        dto.targetFilter !== undefined ||
        dto.timezone !== undefined;

      const nextCtaPayload = hasCtaPayloadUpdate
        ? {
            ...prevPayload,
            ...(dto.ctas !== undefined ? { ctas: dto.ctas } : {}),
            ...(dto.ctaFallbackMode !== undefined ? { mode: dto.ctaFallbackMode } : {}),
            ...(dto.media !== undefined ? { media: dto.media } : {}),
            ...(dto.targetFilter !== undefined ? { targetFilter: dto.targetFilter } : {}),
            ...(dto.timezone !== undefined ? { timezone: dto.timezone } : {}),
          }
        : existing.ctaPayload;

      const nextChannelId = dto.channelId !== undefined ? dto.channelId : existing.channelId;
      const nextScheduledAt =
        parsedSchedule !== undefined ? parsedSchedule : existing.scheduledAt;

      let nextStatus = existing.status;
      let nextTotalTargets = existing.totalTargets;
      let oldPendingLogIds: string[] = [];
      let jobsToEnqueue: BroadcastJobData[] = [];
      let delayMs = 0;

      if (existing.status === CampaignStatus.SCHEDULED) {
        const pendingLogs = await tx
          .select({
            id: broadcastLogs.id,
            contactId: broadcastLogs.contactId,
            phone: broadcastLogs.phone,
            contactName: contacts.name,
            contactMetadata: contacts.metadata,
          })
          .from(broadcastLogs)
          .leftJoin(contacts, eq(broadcastLogs.contactId, contacts.id))
          .where(
            and(
              eq(broadcastLogs.campaignId, campaignId),
              eq(broadcastLogs.status, BroadcastLogStatus.PENDING),
            ),
          );

        oldPendingLogIds = pendingLogs.map((l) => l.id);

        if (dto.targetFilter !== undefined && existing.sentCount === 0) {
          const { targets: resolvedTargets } = await this.resolveTargetContacts(
            tx,
            dto.targetFilter,
          );
          if (resolvedTargets.length === 0) {
            throw new BadRequestException(
              'Tidak ada kontak aktif (opt-in) yang cocok dengan segmen target yang dipilih.',
            );
          }

          if (oldPendingLogIds.length > 0) {
            await tx
              .delete(broadcastLogs)
              .where(inArray(broadcastLogs.id, oldPendingLogIds));
          }

          const insertedLogs = await tx
            .insert(broadcastLogs)
            .values(
              resolvedTargets.map((t) => ({
                tenantId,
                campaignId,
                contactId: t.contactId,
                channelId: nextChannelId ?? null,
                phone: t.phone,
                status: BroadcastLogStatus.PENDING,
              })),
            )
            .returning();

          nextTotalTargets = insertedLogs.length;
          const targetByPhone = new Map(resolvedTargets.map((t) => [t.phone, t]));
          jobsToEnqueue = insertedLogs.map((log, idx) => {
            const t = targetByPhone.get(log.phone);
            return {
              tenantId,
              campaignId,
              logId: log.id,
              contactId: log.contactId,
              phone: log.phone,
              contactName: t?.name ?? null,
              contactMetadata: t?.metadata ?? {},
              indexInBatch: idx + 1,
            };
          });
        } else {
          if (dto.channelId !== undefined && oldPendingLogIds.length > 0) {
            await tx
              .update(broadcastLogs)
              .set({ channelId: nextChannelId ?? null })
              .where(inArray(broadcastLogs.id, oldPendingLogIds));
          }
          jobsToEnqueue = pendingLogs.map((row, idx) => ({
            tenantId,
            campaignId,
            logId: row.id,
            contactId: row.contactId,
            phone: row.phone,
            contactName: row.contactName ?? null,
            contactMetadata: (row.contactMetadata as Record<string, unknown>) ?? {},
            indexInBatch: idx + 1,
          }));
        }

        if (nextScheduledAt && nextScheduledAt.getTime() > Date.now() + 5000) {
          delayMs = nextScheduledAt.getTime() - Date.now();
          nextStatus = CampaignStatus.SCHEDULED;
        } else if (dto.scheduledAt !== undefined) {
          delayMs = 0;
          nextStatus = CampaignStatus.RUNNING;
        } else if (nextScheduledAt) {
          delayMs = Math.max(0, nextScheduledAt.getTime() - Date.now());
        }
      } else if (
        existing.status === CampaignStatus.PAUSED &&
        dto.channelId !== undefined
      ) {
        await tx
          .update(broadcastLogs)
          .set({ channelId: nextChannelId ?? null })
          .where(
            and(
              eq(broadcastLogs.campaignId, campaignId),
              eq(broadcastLogs.status, BroadcastLogStatus.PENDING),
            ),
          );
      }

      const nextRecipientTz =
        dto.recipientTimezone ?? dto.timezone ?? existing.recipientTimezone ?? 'Asia/Jakarta';

      const [updated] = await tx
        .update(broadcastCampaigns)
        .set({
          name: dto.name?.trim() || existing.name,
          channelId: nextChannelId,
          templateContent: dto.templateContent ?? existing.templateContent,
          ctaPayload: nextCtaPayload,
          scheduledAt: nextScheduledAt,
          throttleConfig: dto.throttleConfig ?? existing.throttleConfig,
          status: nextStatus,
          totalTargets: nextTotalTargets,
          campaignTag:
            dto.campaignTag !== undefined
              ? dto.campaignTag.trim() || null
              : existing.campaignTag,
          ownerUserId:
            dto.ownerUserId !== undefined ? dto.ownerUserId || null : existing.ownerUserId,
          recipientTimezone: nextRecipientTz,
          updatedAt: new Date(),
        })
        .where(eq(broadcastCampaigns.id, campaignId))
        .returning();

      await this.auditLogService?.log(tx, {
        tenantId,
        actorUserId: actor?.userId,
        actorEmail: actor?.email,
        action: 'broadcast.updated',
        targetType: 'broadcast_campaign',
        targetId: campaignId,
        metadata: {
          previousStatus: existing.status,
          nextStatus: updated.status,
          name: updated.name,
          totalTargets: updated.totalTargets,
          rescheduled: parsedSchedule !== undefined,
          targetsChanged: dto.targetFilter !== undefined && existing.status === CampaignStatus.SCHEDULED,
        },
      });

      return {
        updated,
        rescheduleQueue: existing.status === CampaignStatus.SCHEDULED,
        oldPendingLogIds,
        jobsToEnqueue,
        delayMs,
      };
    });

    if (txResult.rescheduleQueue) {
      await this.removeQueuedJobs(campaignId, txResult.oldPendingLogIds);
      if (txResult.jobsToEnqueue.length > 0) {
        await this.broadcastQueue.addBulk(
          txResult.jobsToEnqueue.map((data) => ({
            name: `broadcast-${campaignId}`,
            data,
            opts: {
              jobId: `bc_${campaignId}_${data.logId}`,
              attempts: 3,
              backoff: { type: 'exponential', delay: 5000 },
              ...(txResult.delayMs > 5000 ? { delay: txResult.delayMs } : {}),
              removeOnComplete: 500,
              removeOnFail: 1000,
            },
          })),
        );
      }
    }

    return txResult.updated;
  }

  async launch(tenantId: string, campaignId: string, idempotencyKey?: string) {
    const cleanIdem = idempotencyKey?.trim().slice(0, 128) || null;
    if (cleanIdem) {
      const cached = await this.redisService.client
        .get(`bc:launch:${tenantId}:${cleanIdem}`)
        .catch(() => null);
      if (cached) {
        try {
          return JSON.parse(cached) as {
            campaignId: string;
            status: string;
            scheduledAt: Date | string | null;
            queuedTargets: number;
            excludedOptOutCount?: number;
          };
        } catch {
          // proceed
        }
      }
    }

    const txResult = await this.databaseService.runInTenantTransaction(tenantId, async (tx) => {
      const [camp] = await tx
        .select()
        .from(broadcastCampaigns)
        .where(eq(broadcastCampaigns.id, campaignId))
        .limit(1);

      if (!camp) {
        throw new NotFoundException('Kampanye broadcast tidak ditemukan.');
      }

      // Guard double-launch
      if (camp.status !== CampaignStatus.DRAFT) {
        if (
          camp.status === CampaignStatus.RUNNING ||
          camp.status === CampaignStatus.SCHEDULED
        ) {
          return {
            alreadyLaunched: true as const,
            response: {
              campaignId: camp.id,
              status: camp.status,
              scheduledAt: camp.scheduledAt,
              queuedTargets: camp.totalTargets,
              excludedOptOutCount: 0,
            },
          };
        }
        throw new ConflictException(
          'Kampanye ini sudah pernah dijalankan atau dibatalkan.',
        );
      }

      const targetFilter = camp.ctaPayload?.targetFilter as TargetAudienceFilterDto | undefined;
      const { targets: resolvedTargets, excludedOptOutCount } =
        await this.resolveTargetContacts(tx, targetFilter);

      if (resolvedTargets.length === 0) {
        throw new BadRequestException(
          'Tidak ada kontak aktif (opt-in) yang cocok dengan segmen target yang dipilih.',
        );
      }

      const insertedLogs = await tx
        .insert(broadcastLogs)
        .values(
          resolvedTargets.map((t) => ({
            tenantId,
            campaignId,
            contactId: t.contactId,
            channelId: camp.channelId ?? null,
            phone: t.phone,
            status: BroadcastLogStatus.PENDING,
          })),
        )
        .returning();

      const computedDelay = camp.scheduledAt
        ? Math.max(0, new Date(camp.scheduledAt).getTime() - Date.now())
        : 0;
      const targetStatus =
        computedDelay > 5000 ? CampaignStatus.SCHEDULED : CampaignStatus.RUNNING;

      await tx
        .update(broadcastCampaigns)
        .set({
          status: targetStatus,
          totalTargets: insertedLogs.length,
          sentCount: 0,
          failedCount: 0,
          updatedAt: new Date(),
        })
        .where(eq(broadcastCampaigns.id, campaignId));

      const targetByPhone = new Map(resolvedTargets.map((t) => [t.phone, t]));
      return {
        alreadyLaunched: false as const,
        campaign: camp,
        delayMs: computedDelay,
        nextStatus: targetStatus,
        excludedOptOutCount,
        logsToEnqueue: insertedLogs.map((log, idx) => {
          const t = targetByPhone.get(log.phone);
          return {
            tenantId,
            campaignId,
            logId: log.id,
            contactId: log.contactId,
            phone: log.phone,
            contactName: t?.name ?? null,
            contactMetadata: t?.metadata ?? {},
            indexInBatch: idx + 1,
          };
        }),
      };
    });

    if (txResult.alreadyLaunched) {
      return txResult.response;
    }

    await this.redisService.client
      .del(`bc:state:${tenantId}:${campaignId}`)
      .catch(() => undefined);

    await this.broadcastQueue.addBulk(
      txResult.logsToEnqueue.map((data) => ({
        name: `broadcast-${txResult.campaign.id}`,
        data,
        opts: {
          jobId: `bc_${txResult.campaign.id}_${data.logId}`,
          attempts: 3,
          backoff: { type: 'exponential', delay: 5000 },
          ...(txResult.delayMs > 5000 ? { delay: txResult.delayMs } : {}),
          removeOnComplete: 500,
          removeOnFail: 1000,
        },
      })),
    );

    const response = {
      campaignId,
      status: txResult.nextStatus,
      scheduledAt: txResult.campaign.scheduledAt,
      queuedTargets: txResult.logsToEnqueue.length,
      excludedOptOutCount: txResult.excludedOptOutCount,
    };

    if (cleanIdem) {
      await this.redisService.client
        .set(`bc:launch:${tenantId}:${cleanIdem}`, JSON.stringify(response), 'EX', 600)
        .catch(() => undefined);
    }

    return response;
  }

  async pause(tenantId: string, campaignId: string) {
    const pendingLogIds = await this.databaseService.runInTenantTransaction(
      tenantId,
      async (tx) => {
        const [camp] = await tx
          .select()
          .from(broadcastCampaigns)
          .where(eq(broadcastCampaigns.id, campaignId))
          .limit(1);

        if (!camp) {
          throw new NotFoundException('Kampanye broadcast tidak ditemukan.');
        }

        if (
          camp.status !== CampaignStatus.RUNNING &&
          camp.status !== CampaignStatus.SCHEDULED
        ) {
          throw new BadRequestException(
            'Hanya kampanye yang sedang berjalan atau terjadwal yang dapat dijeda.',
          );
        }

        await tx
          .update(broadcastCampaigns)
          .set({ status: CampaignStatus.PAUSED, updatedAt: new Date() })
          .where(eq(broadcastCampaigns.id, campaignId));

        const pending = await tx
          .select({ id: broadcastLogs.id })
          .from(broadcastLogs)
          .where(
            and(
              eq(broadcastLogs.campaignId, campaignId),
              eq(broadcastLogs.status, BroadcastLogStatus.PENDING),
            ),
          );

        return pending.map((p) => p.id);
      },
    );

    await this.redisService.client
      .set(`bc:state:${tenantId}:${campaignId}`, 'paused', 'EX', STATE_FLAG_TTL_SEC)
      .catch(() => undefined);

    await this.removeQueuedJobs(campaignId, pendingLogIds);

    return { campaignId, status: CampaignStatus.PAUSED, pausedPendingCount: pendingLogIds.length };
  }

  async resume(tenantId: string, campaignId: string) {
    const { jobsToEnqueue, skippedOptOutCount } =
      await this.databaseService.runInTenantTransaction(tenantId, async (tx) => {
        const [camp] = await tx
          .select()
          .from(broadcastCampaigns)
          .where(eq(broadcastCampaigns.id, campaignId))
          .limit(1);

        if (!camp) {
          throw new NotFoundException('Kampanye broadcast tidak ditemukan.');
        }

        if (camp.status !== CampaignStatus.PAUSED) {
          throw new BadRequestException(
            'Hanya kampanye yang sedang dijeda (paused) yang dapat dilanjutkan.',
          );
        }

        const pendingRows = await tx
          .select({
            logId: broadcastLogs.id,
            contactId: broadcastLogs.contactId,
            phone: broadcastLogs.phone,
            contactName: contacts.name,
            contactMetadata: contacts.metadata,
            contactTags: contacts.tags,
            optInBroadcast: contacts.optInBroadcast,
            isActive: contacts.isActive,
            deletedAt: contacts.deletedAt,
          })
          .from(broadcastLogs)
          .leftJoin(contacts, eq(broadcastLogs.contactId, contacts.id))
          .where(
            and(
              eq(broadcastLogs.campaignId, campaignId),
              eq(broadcastLogs.status, BroadcastLogStatus.PENDING),
            ),
          );

        const validJobs: BroadcastJobData[] = [];
        const optOutLogIds: string[] = [];

        for (const row of pendingRows) {
          const isExcluded =
            row.contactId !== null &&
            (row.optInBroadcast === false ||
              row.isActive === false ||
              row.deletedAt !== null ||
              hasExcludedTag(row.contactTags));
          if (isExcluded) {
            optOutLogIds.push(row.logId);
            continue;
          }
          validJobs.push({
            tenantId,
            campaignId,
            logId: row.logId,
            contactId: row.contactId,
            phone: row.phone,
            contactName: row.contactName ?? null,
            contactMetadata: (row.contactMetadata as Record<string, unknown>) ?? {},
            indexInBatch: validJobs.length + 1,
          });
        }

        if (optOutLogIds.length > 0) {
          await tx
            .update(broadcastLogs)
            .set({
              status: 'cancelled',
              errorReason: 'Dikecualikan otomatis (Opt-Out/Blacklist)',
            })
            .where(inArray(broadcastLogs.id, optOutLogIds));
        }

        await tx
          .update(broadcastCampaigns)
          .set({
            status: validJobs.length > 0 ? CampaignStatus.RUNNING : CampaignStatus.COMPLETED_WITH_ERRORS,
            ...(validJobs.length === 0 ? { completedAt: new Date() } : {}),
            updatedAt: new Date(),
          })
          .where(eq(broadcastCampaigns.id, campaignId));

        return { jobsToEnqueue: validJobs, skippedOptOutCount: optOutLogIds.length };
      });

    await this.redisService.client
      .del(`bc:state:${tenantId}:${campaignId}`)
      .catch(() => undefined);

    if (jobsToEnqueue.length > 0) {
      const resumeStamp = Date.now();
      await this.broadcastQueue.addBulk(
        jobsToEnqueue.map((data) => ({
          name: `resume-${campaignId}`,
          data,
          opts: {
            jobId: `bc_${campaignId}_${data.logId}_r${resumeStamp}`,
            attempts: 3,
            backoff: { type: 'exponential', delay: 5000 },
            removeOnComplete: 500,
            removeOnFail: 1000,
          },
        })),
      );
    }

    return {
      campaignId,
      status: jobsToEnqueue.length > 0 ? CampaignStatus.RUNNING : CampaignStatus.COMPLETED_WITH_ERRORS,
      resumedCount: jobsToEnqueue.length,
      skippedOptOutCount,
    };
  }

  async cancel(tenantId: string, campaignId: string) {
    const cancelledLogIds = await this.databaseService.runInTenantTransaction(
      tenantId,
      async (tx) => {
        const [camp] = await tx
          .select()
          .from(broadcastCampaigns)
          .where(eq(broadcastCampaigns.id, campaignId))
          .limit(1);

        if (!camp) {
          throw new NotFoundException('Kampanye broadcast tidak ditemukan.');
        }

        const cancellable = [
          CampaignStatus.DRAFT,
          CampaignStatus.SCHEDULED,
          CampaignStatus.RUNNING,
          CampaignStatus.PAUSED,
        ] as string[];
        if (!cancellable.includes(camp.status)) {
          throw new BadRequestException('Kampanye yang sudah selesai tidak dapat dibatalkan.');
        }

        const pending = await tx
          .select({ id: broadcastLogs.id })
          .from(broadcastLogs)
          .where(
            and(
              eq(broadcastLogs.campaignId, campaignId),
              eq(broadcastLogs.status, BroadcastLogStatus.PENDING),
            ),
          );

        if (pending.length > 0) {
          await tx
            .update(broadcastLogs)
            .set({
              status: 'cancelled',
              errorReason: 'Dibatalkan oleh admin',
            })
            .where(
              and(
                eq(broadcastLogs.campaignId, campaignId),
                eq(broadcastLogs.status, BroadcastLogStatus.PENDING),
              ),
            );
        }

        await tx
          .update(broadcastCampaigns)
          .set({
            status: 'cancelled',
            completedAt: new Date(),
            updatedAt: new Date(),
          })
          .where(eq(broadcastCampaigns.id, campaignId));

        return pending.map((p) => p.id);
      },
    );

    await this.redisService.client
      .set(`bc:state:${tenantId}:${campaignId}`, 'cancelled', 'EX', STATE_FLAG_TTL_SEC)
      .catch(() => undefined);

    await this.removeQueuedJobs(campaignId, cancelledLogIds);

    return { campaignId, status: 'cancelled', cancelledCount: cancelledLogIds.length };
  }

  async retryFailed(tenantId: string, campaignId: string) {
    const { failedJobs, skippedOptOutCount } =
      await this.databaseService.runInTenantTransaction(tenantId, async (tx) => {
        const [camp] = await tx
          .select()
          .from(broadcastCampaigns)
          .where(eq(broadcastCampaigns.id, campaignId))
          .limit(1);

        if (!camp) {
          throw new NotFoundException('Kampanye broadcast tidak ditemukan.');
        }

        const failedLogs = await tx
          .select({
            id: broadcastLogs.id,
            contactId: broadcastLogs.contactId,
            phone: broadcastLogs.phone,
            contactName: contacts.name,
            contactMetadata: contacts.metadata,
            contactTags: contacts.tags,
            optInBroadcast: contacts.optInBroadcast,
            isActive: contacts.isActive,
            deletedAt: contacts.deletedAt,
          })
          .from(broadcastLogs)
          .leftJoin(contacts, eq(broadcastLogs.contactId, contacts.id))
          .where(
            and(
              eq(broadcastLogs.campaignId, campaignId),
              eq(broadcastLogs.status, BroadcastLogStatus.FAILED),
            ),
          );

        if (failedLogs.length === 0) {
          return { failedJobs: [] as BroadcastJobData[], skippedOptOutCount: 0 };
        }

        const eligibleLogIds: string[] = [];
        const jobs: BroadcastJobData[] = [];
        let skipped = 0;

        for (const row of failedLogs) {
          const isExcluded =
            row.contactId !== null &&
            (row.optInBroadcast === false ||
              row.isActive === false ||
              row.deletedAt !== null ||
              hasExcludedTag(row.contactTags));
          if (isExcluded) {
            skipped += 1;
            continue;
          }
          eligibleLogIds.push(row.id);
          jobs.push({
            tenantId,
            campaignId,
            logId: row.id,
            contactId: row.contactId,
            phone: row.phone,
            contactName: row.contactName ?? null,
            contactMetadata: (row.contactMetadata as Record<string, unknown>) ?? {},
            indexInBatch: jobs.length + 1,
          });
        }

        if (eligibleLogIds.length > 0) {
          await tx
            .update(broadcastLogs)
            .set({ status: BroadcastLogStatus.PENDING, errorReason: null })
            .where(inArray(broadcastLogs.id, eligibleLogIds));

          await tx
            .update(broadcastCampaigns)
            .set({ status: CampaignStatus.RUNNING, updatedAt: new Date() })
            .where(eq(broadcastCampaigns.id, campaignId));
        }

        return { failedJobs: jobs, skippedOptOutCount: skipped };
      });

    if (failedJobs.length > 0) {
      await this.redisService.client
        .del(`bc:state:${tenantId}:${campaignId}`)
        .catch(() => undefined);

      // Clear idempotency keys only for eligible failed recipients
      const delKeys = failedJobs.map(
        (j) => `bc:sent:${tenantId}:${campaignId}:${j.contactId ?? j.phone}`,
      );
      if (delKeys.length > 0) {
        await this.redisService.client.del(...delKeys).catch(() => undefined);
      }

      const retryStamp = Date.now();
      await this.broadcastQueue.addBulk(
        failedJobs.map((data) => ({
          name: `retry-${campaignId}`,
          data,
          opts: {
            jobId: `bc_${campaignId}_${data.logId}_t${retryStamp}`,
            attempts: 3,
            backoff: { type: 'exponential', delay: 5000 },
            removeOnComplete: 500,
            removeOnFail: 1000,
          },
        })),
      );
    }

    return {
      campaignId,
      requeuedCount: failedJobs.length,
      skippedOptOutCount,
    };
  }

  async retarget(
    tenantId: string,
    sourceCampaignId: string,
    dto: RetargetCampaignDto,
  ) {
    const { created, customTargetsCount } =
      await this.databaseService.runInTenantTransaction(tenantId, async (tx) => {
        const [source] = await tx
          .select()
          .from(broadcastCampaigns)
          .where(eq(broadcastCampaigns.id, sourceCampaignId))
          .limit(1);

        if (!source) {
          throw new NotFoundException('Kampanye sumber tidak ditemukan.');
        }

        let segmentCond: SQL;
        if (dto.segment === 'failed') {
          segmentCond = eq(broadcastLogs.status, BroadcastLogStatus.FAILED);
        } else if (dto.segment === 'cta_clicked') {
          segmentCond = or(
            sql`${broadcastLogs.ctaClickedAt} IS NOT NULL`,
            eq(broadcastLogs.status, BroadcastLogStatus.CTA_CLICKED),
          )!;
        } else {
          segmentCond = and(
            inArray(broadcastLogs.status, [
              BroadcastLogStatus.SENT,
              BroadcastLogStatus.DELIVERED,
              BroadcastLogStatus.READ,
              BroadcastLogStatus.CTA_CLICKED,
            ]),
            sql`${broadcastLogs.repliedAt} IS NULL`,
          )!;
        }

        const logRows = await tx
          .select({
            phone: broadcastLogs.phone,
            contactName: contacts.name,
            contactTags: contacts.tags,
            optInBroadcast: contacts.optInBroadcast,
            isActive: contacts.isActive,
            deletedAt: contacts.deletedAt,
            contactId: broadcastLogs.contactId,
          })
          .from(broadcastLogs)
          .leftJoin(contacts, eq(broadcastLogs.contactId, contacts.id))
          .where(and(eq(broadcastLogs.campaignId, sourceCampaignId), segmentCond));

        const seen = new Set<string>();
        const customTargets: Array<{ phone: string; name?: string }> = [];

        for (const r of logRows) {
          const clean = normalizePhone(r.phone);
          if (clean.length < 8 || seen.has(clean)) continue;
          const isExcluded =
            r.contactId !== null &&
            (r.optInBroadcast === false ||
              r.isActive === false ||
              r.deletedAt !== null ||
              hasExcludedTag(r.contactTags));
          if (isExcluded) continue;
          seen.add(clean);
          customTargets.push({
            phone: clean,
            ...(r.contactName ? { name: r.contactName } : {}),
          });
        }

        if (customTargets.length === 0) {
          throw new BadRequestException(
            'Tidak ada kontak aktif (opt-in) pada segmen retargeting yang dipilih.',
          );
        }

        const segLabel =
          dto.segment === 'failed'
            ? 'Kirim Ulang Gagal'
            : dto.segment === 'cta_clicked'
              ? 'Follow-Up Klik CTA'
              : 'Follow-Up Belum Membalas';

        const sourcePayload = (source.ctaPayload ?? {}) as Record<string, unknown>;
        const nextPayload: Record<string, unknown> = {
          ...sourcePayload,
          targetFilter: { mode: 'excel', customTargets },
          retargetFromCampaignId: sourceCampaignId,
          retargetSegment: dto.segment,
        };

        const parsedSchedule = dto.scheduledAt ? new Date(dto.scheduledAt) : null;
        const validSchedule =
          parsedSchedule && !Number.isNaN(parsedSchedule.getTime()) ? parsedSchedule : null;

        const [newCamp] = await tx
          .insert(broadcastCampaigns)
          .values({
            tenantId,
            channelId: dto.channelId ?? source.channelId ?? null,
            name: (dto.name?.trim() || `${source.name} — ${segLabel}`).slice(0, 180),
            status: CampaignStatus.DRAFT,
            templateContent: dto.templateContent?.trim() || source.templateContent,
            ctaPayload: nextPayload,
            scheduledAt: validSchedule,
            throttleConfig: source.throttleConfig ?? null,
          })
          .returning();

        return { created: newCamp, customTargetsCount: customTargets.length };
      });

    const launchResult =
      dto.autoLaunch !== false ? await this.launch(tenantId, created.id) : null;

    return {
      campaign: created,
      launchResult,
      targetedCount: customTargetsCount,
    };
  }

  async getCampaignReport(tenantId: string, campaignId: string) {
    return this.databaseService.runInTenantTransaction(tenantId, async (tx) => {
      const [campaign] = await tx
        .select()
        .from(broadcastCampaigns)
        .where(eq(broadcastCampaigns.id, campaignId))
        .limit(1);

      if (!campaign) {
        throw new NotFoundException('Kampanye broadcast tidak ditemukan.');
      }

      const [agg] = await tx
        .select({
          totalLogs: sql<number>`count(*)::int`,
          pendingCount: sql<number>`count(*) filter (where status = 'pending')::int`,
          sentCount: sql<number>`count(*) filter (where status in ('sent','delivered','read','replied','cta_clicked'))::int`,
          deliveredCount: sql<number>`count(*) filter (where status in ('delivered','read','replied','cta_clicked'))::int`,
          readCount: sql<number>`count(*) filter (where status in ('read','replied','cta_clicked'))::int`,
          ctaClicksCount: sql<number>`count(*) filter (where cta_clicked_at is not null or status = 'cta_clicked')::int`,
          repliedCount: sql<number>`count(*) filter (where replied_at is not null or status = 'replied')::int`,
          failedCount: sql<number>`count(*) filter (where status = 'failed')::int`,
          cancelledCount: sql<number>`count(*) filter (where status = 'cancelled')::int`,
        })
        .from(broadcastLogs)
        .where(eq(broadcastLogs.campaignId, campaignId));

      const pageLimit = 50;
      const logRows = await tx
        .select({
          id: broadcastLogs.id,
          phone: broadcastLogs.phone,
          status: broadcastLogs.status,
          errorReason: broadcastLogs.errorReason,
          ctaClickedAt: broadcastLogs.ctaClickedAt,
          repliedAt: broadcastLogs.repliedAt,
          sentAt: broadcastLogs.sentAt,
          createdAt: broadcastLogs.createdAt,
        })
        .from(broadcastLogs)
        .where(eq(broadcastLogs.campaignId, campaignId))
        .orderBy(desc(broadcastLogs.createdAt), desc(broadcastLogs.id))
        .limit(pageLimit + 1);

      const hasMore = logRows.length > pageLimit;
      const logs = hasMore ? logRows.slice(0, pageLimit) : logRows;
      const tail = logs[logs.length - 1];
      const nextCursor = hasMore && tail ? encodeLogCursor(tail.createdAt, tail.id) : null;

      const totalTargets = Math.max(campaign.totalTargets || 0, agg?.totalLogs ?? 0);
      const sentCount = agg?.sentCount ?? campaign.sentCount ?? 0;
      const deliveredCount = agg?.deliveredCount ?? 0;
      const readCount = agg?.readCount ?? 0;
      const failedCount = agg?.failedCount ?? campaign.failedCount ?? 0;
      const pendingCount = agg?.pendingCount ?? 0;
      const cancelledCount = agg?.cancelledCount ?? 0;
      const ctaClicksCount = agg?.ctaClicksCount ?? 0;
      const repliedCount = agg?.repliedCount ?? 0;

      const deliveryRatePct =
        totalTargets > 0 ? Math.round((sentCount / totalTargets) * 100) : 0;
      const ctaClickRatePct = sentCount > 0 ? Math.round((ctaClicksCount / sentCount) * 100) : 0;
      const replyRatePct = sentCount > 0 ? Math.round((repliedCount / sentCount) * 100) : 0;

      let verdict: 'sangat_tepat' | 'cukup_efektif' | 'perlu_evaluasi' | 'berjalan' = 'berjalan';
      let verdictLabel = 'Masih Berjalan / Terjadwal';
      let recommendation =
        'Kampanye masih dalam antrean atau proses pengiriman. Pantau kembali setelah seluruh pesan terkirim.';

      if (campaign.status === 'cancelled') {
        verdict = 'perlu_evaluasi';
        verdictLabel = 'Kampanye Dibatalkan';
        recommendation =
          'Kampanye dihentikan sebelum seluruh pesan terkirim. Anda dapat menindaklanjuti penerima yang sudah terkirim atau membuat kampanye baru.';
      } else if (sentCount > 0 && pendingCount === 0) {
        if (ctaClickRatePct >= 15 || replyRatePct >= 20) {
          verdict = 'sangat_tepat';
          verdictLabel = 'Sangat Tepat Sasaran';
          recommendation =
            'Respons dan klik CTA sangat tinggi! Pertahankan segmen target dan gaya penawaran pada kampanye ini.';
        } else if (ctaClickRatePct >= 5 || replyRatePct >= 8 || deliveryRatePct >= 85) {
          verdict = 'cukup_efektif';
          verdictLabel = 'Cukup Efektif';
          recommendation =
            'Pengiriman lancar dan ada interaksi. Untuk hasil lebih tinggi, coba kirim ke segmen Hot/Warm atau pertajam tombol CTA.';
        } else {
          verdict = 'perlu_evaluasi';
          verdictLabel = 'Perlu Evaluasi Target / Konten';
          recommendation =
            'Klik CTA dan balasan masih rendah. Pertimbangkan memfilter target lebih spesifik (Tag/Prospek Hot) atau ubah penawaran pesan.';
        }
      }

      return {
        campaign: {
          id: campaign.id,
          name: campaign.name,
          status: campaign.status,
          scheduledAt: campaign.scheduledAt,
          createdAt: campaign.createdAt,
          targetFilter: (campaign.ctaPayload?.targetFilter as TargetAudienceFilterDto | undefined) ?? {
            mode: 'all',
          },
        },
        metrics: {
          totalTargets,
          sentCount,
          deliveredCount,
          readCount,
          failedCount,
          pendingCount,
          cancelledCount,
          ctaClicksCount,
          repliedCount,
          deliveryRatePct,
          ctaClickRatePct,
          replyRatePct,
        },
        effectiveness: {
          verdict,
          verdictLabel,
          recommendation,
        },
        logs,
        nextCursor,
        hasMore,
      };
    });
  }

  async getCampaignLogs(
    tenantId: string,
    campaignId: string,
    query: { cursor?: string; limit?: string; status?: string; search?: string },
  ) {
    const pageLimit = Math.min(Math.max(Number(query.limit) || 50, 1), 100);
    const decodedCursor = decodeLogCursor(query.cursor);

    return this.databaseService.runInTenantTransaction(tenantId, async (tx) => {
      const conditions: SQL[] = [eq(broadcastLogs.campaignId, campaignId)];

      if (
        query.status &&
        query.status !== 'all' &&
        [
          'pending',
          'sent',
          'delivered',
          'read',
          'cta_clicked',
          'replied',
          'failed',
          'cancelled',
        ].includes(query.status)
      ) {
        if (query.status === 'cta_clicked') {
          conditions.push(
            or(
              sql`${broadcastLogs.ctaClickedAt} IS NOT NULL`,
              eq(broadcastLogs.status, BroadcastLogStatus.CTA_CLICKED),
            )!,
          );
        } else if (query.status === 'replied') {
          conditions.push(
            or(
              sql`${broadcastLogs.repliedAt} IS NOT NULL`,
              eq(broadcastLogs.status, BroadcastLogStatus.REPLIED),
            )!,
          );
        } else {
          conditions.push(eq(broadcastLogs.status, query.status));
        }
      }

      const trimmedSearch = query.search?.trim();
      if (trimmedSearch) {
        conditions.push(ilike(broadcastLogs.phone, `%${trimmedSearch}%`));
      }

      if (decodedCursor) {
        const cursorDate = new Date(decodedCursor.ts);
        conditions.push(
          sql`(${broadcastLogs.createdAt}, ${broadcastLogs.id}) < (${cursorDate}, ${decodedCursor.id}::uuid)`,
        );
      }

      const rows = await tx
        .select({
          id: broadcastLogs.id,
          phone: broadcastLogs.phone,
          status: broadcastLogs.status,
          errorReason: broadcastLogs.errorReason,
          ctaClickedAt: broadcastLogs.ctaClickedAt,
          repliedAt: broadcastLogs.repliedAt,
          sentAt: broadcastLogs.sentAt,
          createdAt: broadcastLogs.createdAt,
        })
        .from(broadcastLogs)
        .where(and(...conditions))
        .orderBy(desc(broadcastLogs.createdAt), desc(broadcastLogs.id))
        .limit(pageLimit + 1);

      const hasMore = rows.length > pageLimit;
      const items = hasMore ? rows.slice(0, pageLimit) : rows;
      const tail = items[items.length - 1];
      const nextCursor = hasMore && tail ? encodeLogCursor(tail.createdAt, tail.id) : null;

      return { items, nextCursor, hasMore };
    });
  }

  async reschedule(
    tenantId: string,
    campaignId: string,
    dto: RescheduleCampaignDto,
    actor?: { userId?: string | null; email?: string | null },
  ) {
    const newScheduledAt = new Date(dto.scheduledAt);
    if (Number.isNaN(newScheduledAt.getTime())) {
      throw new BadRequestException('Format tanggal & jam jadwal baru tidak valid.');
    }

    const txResult = await this.databaseService.runInTenantTransaction(tenantId, async (tx) => {
      const [existing] = await tx
        .select()
        .from(broadcastCampaigns)
        .where(eq(broadcastCampaigns.id, campaignId))
        .limit(1);

      if (!existing) {
        throw new NotFoundException('Kampanye broadcast tidak ditemukan.');
      }

      if (
        existing.status !== CampaignStatus.DRAFT &&
        existing.status !== CampaignStatus.SCHEDULED
      ) {
        throw new BadRequestException(
          'Hanya kampanye berstatus draft atau terjadwal yang dapat diubah jadwalnya.',
        );
      }

      if (
        existing.status === CampaignStatus.SCHEDULED &&
        newScheduledAt.getTime() <= Date.now()
      ) {
        throw new BadRequestException('Jadwal baru harus berada di waktu mendatang.');
      }

      const nextTz =
        dto.recipientTimezone || existing.recipientTimezone || 'Asia/Jakarta';
      const prevPayload = { ...((existing.ctaPayload ?? {}) as Record<string, unknown>) };
      const nextPayload = {
        ...prevPayload,
        timezone: nextTz,
      };

      const [log] = await tx
        .insert(broadcastRescheduleLogs)
        .values({
          tenantId,
          campaignId,
          changedByUserId: actor?.userId ?? null,
          previousScheduledAt: existing.scheduledAt,
          newScheduledAt,
          reason: dto.reason?.trim() || null,
        })
        .returning();

      const [updated] = await tx
        .update(broadcastCampaigns)
        .set({
          scheduledAt: newScheduledAt,
          recipientTimezone: nextTz,
          ctaPayload: nextPayload,
          updatedAt: new Date(),
        })
        .where(eq(broadcastCampaigns.id, campaignId))
        .returning();

      let jobsToEnqueue: BroadcastJobData[] = [];
      let pendingLogIds: string[] = [];

      if (existing.status === CampaignStatus.SCHEDULED) {
        const pendingRows = await tx
          .select({
            id: broadcastLogs.id,
            contactId: broadcastLogs.contactId,
            phone: broadcastLogs.phone,
            contactName: contacts.name,
            contactMetadata: contacts.metadata,
          })
          .from(broadcastLogs)
          .leftJoin(contacts, eq(broadcastLogs.contactId, contacts.id))
          .where(
            and(
              eq(broadcastLogs.campaignId, campaignId),
              eq(broadcastLogs.status, BroadcastLogStatus.PENDING),
            ),
          );

        pendingLogIds = pendingRows.map((p) => p.id);
        jobsToEnqueue = pendingRows.map((row, idx) => ({
          tenantId,
          campaignId,
          logId: row.id,
          contactId: row.contactId,
          phone: row.phone,
          contactName: row.contactName ?? null,
          contactMetadata: (row.contactMetadata as Record<string, unknown>) ?? {},
          indexInBatch: idx + 1,
        }));
      }

      await this.auditLogService?.log(tx, {
        tenantId,
        actorUserId: actor?.userId,
        actorEmail: actor?.email,
        action: 'broadcast.rescheduled',
        targetType: 'broadcast_campaign',
        targetId: campaignId,
        metadata: {
          previousScheduledAt: existing.scheduledAt?.toISOString() ?? null,
          newScheduledAt: newScheduledAt.toISOString(),
          recipientTimezone: nextTz,
          reason: dto.reason?.trim() || null,
        },
      });

      return {
        updated,
        log,
        isScheduled: existing.status === CampaignStatus.SCHEDULED,
        pendingLogIds,
        jobsToEnqueue,
      };
    });

    if (txResult.isScheduled) {
      await this.removeQueuedJobs(campaignId, txResult.pendingLogIds);
      if (txResult.jobsToEnqueue.length > 0) {
        const delayMs = Math.max(0, newScheduledAt.getTime() - Date.now());
        const stamp = Date.now();
        await this.broadcastQueue.addBulk(
          txResult.jobsToEnqueue.map((data) => ({
            name: `broadcast-${campaignId}`,
            data,
            opts: {
              jobId: `bc_${campaignId}_${data.logId}_rs${stamp}`,
              attempts: 3,
              backoff: { type: 'exponential', delay: 5000 },
              ...(delayMs > 5000 ? { delay: delayMs } : {}),
              removeOnComplete: 500,
              removeOnFail: 1000,
            },
          })),
        );
      }
    }

    return {
      campaign: txResult.updated,
      log: txResult.log,
      requeuedJobsCount: txResult.isScheduled ? txResult.jobsToEnqueue.length : 0,
    };
  }

  async getRescheduleLogs(tenantId: string, campaignId: string) {
    return this.databaseService.runInTenantTransaction(tenantId, async (tx) => {
      const [existing] = await tx
        .select({ id: broadcastCampaigns.id })
        .from(broadcastCampaigns)
        .where(eq(broadcastCampaigns.id, campaignId))
        .limit(1);

      if (!existing) {
        throw new NotFoundException('Kampanye broadcast tidak ditemukan.');
      }

      const rows = await tx
        .select({
          id: broadcastRescheduleLogs.id,
          campaignId: broadcastRescheduleLogs.campaignId,
          changedByUserId: broadcastRescheduleLogs.changedByUserId,
          changedByName: users.fullName,
          changedByEmail: users.email,
          previousScheduledAt: broadcastRescheduleLogs.previousScheduledAt,
          newScheduledAt: broadcastRescheduleLogs.newScheduledAt,
          reason: broadcastRescheduleLogs.reason,
          createdAt: broadcastRescheduleLogs.createdAt,
        })
        .from(broadcastRescheduleLogs)
        .leftJoin(users, eq(broadcastRescheduleLogs.changedByUserId, users.id))
        .where(eq(broadcastRescheduleLogs.campaignId, campaignId))
        .orderBy(desc(broadcastRescheduleLogs.createdAt));

      return rows.map((r) => ({
        id: r.id,
        campaignId: r.campaignId,
        changedByUserId: r.changedByUserId,
        changedByName: r.changedByName || r.changedByEmail || 'Sistem / Admin',
        previousScheduledAt: r.previousScheduledAt ? r.previousScheduledAt.toISOString() : null,
        newScheduledAt: r.newScheduledAt.toISOString(),
        reason: r.reason ?? null,
        createdAt: r.createdAt.toISOString(),
      }));
    });
  }

  private async removeQueuedJobs(campaignId: string, logIds: string[]): Promise<void> {
    // 1. Remove deterministic jobIds in batches of 500 across all logIds
    for (let i = 0; i < logIds.length; i += 500) {
      const batch = logIds.slice(i, i + 500);
      await Promise.allSettled(
        batch.map(async (logId) => {
          const job = await this.broadcastQueue.getJob(`bc_${campaignId}_${logId}`);
          if (job) {
            await job.remove().catch(() => undefined);
          }
        }),
      );
    }

    // 2. Also remove any delayed/waiting jobs with dynamic suffixes (_rs..., _r..., _t...)
    try {
      const queuedJobs = await this.broadcastQueue.getJobs(['delayed', 'waiting'], 0, 1000);
      const matching = queuedJobs.filter((j) => j.data?.campaignId === campaignId);
      if (matching.length > 0) {
        await Promise.allSettled(matching.map((j) => j.remove().catch(() => undefined)));
      }
    } catch {
      // ignore if queue scan fails transiently
    }
  }

  async onModuleDestroy(): Promise<void> {
    await this.broadcastQueue.close();
  }
}
