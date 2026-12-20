import {
  BadRequestException,
  Injectable,
  NotFoundException,
  OnModuleDestroy,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Queue } from 'bullmq';
import { and, desc, eq, isNull } from 'drizzle-orm';
import {
  BroadcastLogStatus,
  CampaignStatus,
  QUEUE_OUTBOUND_BROADCAST,
} from '@crm/shared';
import { DatabaseService } from '../../database/database.service';
import { broadcastCampaigns, broadcastLogs, contacts, salesDeals } from '../../database/schema';
import { LlmProviderAdapter } from '../ai-bots/llm-provider.adapter';
import {
  type AnalyzeTargetDto,
  CreateCampaignDto,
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

@Injectable()
export class BroadcastsService implements OnModuleDestroy {
  private readonly broadcastQueue: Queue<BroadcastJobData>;

  constructor(
    private readonly databaseService: DatabaseService,
    private readonly configService: ConfigService,
    private readonly llmAdapter: LlmProviderAdapter,
  ) {
    this.broadcastQueue = new Queue<BroadcastJobData>(QUEUE_OUTBOUND_BROADCAST, {
      connection: {
        host: this.configService.get<string>('REDIS_HOST', 'localhost'),
        port: Number(this.configService.get<string>('REDIS_PORT', '6379')),
        db: Number(this.configService.get<string>('REDIS_BULLMQ_DB', '0')),
        ...(this.configService.get<string>('REDIS_PASSWORD') ? { password: this.configService.get<string>('REDIS_PASSWORD') } : {}),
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
  ): Promise<
    Array<{
      contactId: string | null;
      phone: string;
      name: string | null;
      leadScore: number;
      tags: string[];
      metadata: Record<string, unknown>;
    }>
  > {
    const allOptIn = await tx
      .select()
      .from(contacts)
      .where(
        and(
          eq(contacts.optInBroadcast, true),
          eq(contacts.isActive, true),
          isNull(contacts.deletedAt),
        ),
      );

    if (!targetFilter || targetFilter.mode === 'all') {
      return allOptIn.map((c) => ({
        contactId: c.id,
        phone: c.phone,
        name: c.name,
        leadScore: c.leadScore,
        tags: c.tags ?? [],
        metadata: (c.metadata as Record<string, unknown>) ?? {},
      }));
    }

    if (targetFilter.mode === 'excel') {
      const byPhone = new Map(allOptIn.map((c) => [c.phone.replace(/\D/g, ''), c]));
      const seen = new Set<string>();
      const out: Array<{
        contactId: string | null;
        phone: string;
        name: string | null;
        leadScore: number;
        tags: string[];
        metadata: Record<string, unknown>;
      }> = [];
      for (const item of targetFilter.customTargets ?? []) {
        const clean = item.phone.replace(/\D/g, '').replace(/^0/, '62');
        if (clean.length < 8 || seen.has(clean)) continue;
        seen.add(clean);
        const existing = byPhone.get(clean);
        out.push({
          contactId: existing?.id ?? null,
          phone: clean,
          name: item.name?.trim() || existing?.name || null,
          leadScore: existing?.leadScore ?? 0,
          tags: existing?.tags ?? [],
          metadata: (existing?.metadata as Record<string, unknown>) ?? {},
        });
      }
      return out;
    }

    if (targetFilter.mode === 'tags') {
      const wanted = new Set((targetFilter.tags ?? []).map((t) => t.trim().toLowerCase()).filter(Boolean));
      const wantsHoldAging = wanted.has('offer:hold_aging');
      const hasOfferFilter = Array.from(wanted).some((t) => t.startsWith('offer:'));
      const matched =
        wanted.size === 0
          ? allOptIn
          : allOptIn.filter((c) => {
              const cTags = (c.tags ?? []).map((t) => t.toLowerCase());
              if (hasOfferFilter && !wantsHoldAging && cTags.includes('offer:hold_aging')) {
                return false;
              }
              return cTags.some((t) => wanted.has(t));
            });
      return matched.map((c) => ({
        contactId: c.id,
        phone: c.phone,
        name: c.name,
        leadScore: c.leadScore,
        tags: c.tags ?? [],
        metadata: (c.metadata as Record<string, unknown>) ?? {},
      }));
    }

    if (targetFilter.mode === 'lead_temperature') {
      const temp = targetFilter.temperature ?? 'hot';
      const matched = allOptIn.filter((c) => {
        if (temp === 'hot') return c.leadScore >= 60;
        if (temp === 'warm') return c.leadScore >= 20 && c.leadScore < 60;
        return c.leadScore < 20;
      });
      return matched.map((c) => ({
        contactId: c.id,
        phone: c.phone,
        name: c.name,
        leadScore: c.leadScore,
        tags: c.tags ?? [],
        metadata: (c.metadata as Record<string, unknown>) ?? {},
      }));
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
      const matched = allOptIn.filter((c) => dealContactIds.has(c.id));
      return matched.map((c) => ({
        contactId: c.id,
        phone: c.phone,
        name: c.name,
        leadScore: c.leadScore,
        tags: c.tags ?? [],
        metadata: (c.metadata as Record<string, unknown>) ?? {},
      }));
    }

    return [];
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

      const tagCounts = new Map<string, number>();
      let hot = 0;
      let warm = 0;
      let cold = 0;
      const optInSet = new Set(allOptIn.map((c) => c.id));

      for (const c of allOptIn) {
        if (c.leadScore >= 60) hot += 1;
        else if (c.leadScore >= 20) warm += 1;
        else cold += 1;

        for (const tag of c.tags ?? []) {
          if (!tag) continue;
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
        totalOptIn: allOptIn.length,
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
      const resolved = await this.resolveTargetContacts(tx, targetFilter);
      return {
        count: resolved.length,
        sample: resolved.slice(0, 5).map((r) => ({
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
      const recMode =
        currentMode === 'all' && hasHot
          ? 'lead_temperature'
          : currentMode;
      const recTemp = recMode === 'lead_temperature' ? (hasHot ? 'hot' : hasWarm ? 'warm' : 'cold') : undefined;
      return {
        fitScore: preview.count === 0 ? 25 : currentMode === 'all' && audience.totalOptIn > 50 ? 68 : 84,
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
          'Gunakan sapaan personal {{name}}, tawarkan 1 benefit utama secara singkat, dan sertakan 1 tombol CTA URL atau Balasan Cepat.',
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

  async create(tenantId: string, dto: CreateCampaignDto) {
    const parsedSchedule = dto.scheduledAt ? new Date(dto.scheduledAt) : null;
    const validSchedule =
      parsedSchedule && !Number.isNaN(parsedSchedule.getTime()) ? parsedSchedule : null;

    return this.databaseService.runInTenantTransaction(tenantId, async (tx) => {
      const [row] = await tx
        .insert(broadcastCampaigns)
        .values({
          tenantId,
          channelId: dto.channelId ?? null,
          name: dto.name,
          status: CampaignStatus.DRAFT,
          templateContent: dto.templateContent,
          ctaPayload:
            dto.ctas || dto.media || dto.targetFilter
              ? {
                  ctas: dto.ctas ?? [],
                  mode: dto.ctaFallbackMode ?? 'NUMBERED_TEXT',
                  ...(dto.media ? { media: dto.media } : {}),
                  ...(dto.targetFilter ? { targetFilter: dto.targetFilter } : {}),
                }
              : null,
          scheduledAt: validSchedule,
          throttleConfig: dto.throttleConfig ?? null,
        })
        .returning();
      return row;
    });
  }

  async update(tenantId: string, campaignId: string, dto: UpdateCampaignDto) {
    const parsedSchedule =
      dto.scheduledAt !== undefined ? (dto.scheduledAt ? new Date(dto.scheduledAt) : null) : undefined;
    const validSchedule =
      parsedSchedule === undefined
        ? undefined
        : parsedSchedule && !Number.isNaN(parsedSchedule.getTime())
          ? parsedSchedule
          : null;

    return this.databaseService.runInTenantTransaction(tenantId, async (tx) => {
      const [existing] = await tx
        .select()
        .from(broadcastCampaigns)
        .where(eq(broadcastCampaigns.id, campaignId))
        .limit(1);

      if (!existing) {
        throw new NotFoundException('Kampanye broadcast tidak ditemukan.');
      }

      const [updated] = await tx
        .update(broadcastCampaigns)
        .set({
          name: dto.name ?? existing.name,
          templateContent: dto.templateContent ?? existing.templateContent,
          ctaPayload:
            dto.ctas || dto.media || dto.targetFilter
              ? {
                  ...(existing.ctaPayload ?? {}),
                  ...(dto.ctas ? { ctas: dto.ctas } : {}),
                  ...(dto.media ? { media: dto.media } : {}),
                  ...(dto.targetFilter ? { targetFilter: dto.targetFilter } : {}),
                }
              : existing.ctaPayload,
          ...(validSchedule !== undefined ? { scheduledAt: validSchedule } : {}),
          throttleConfig: dto.throttleConfig ?? existing.throttleConfig,
          updatedAt: new Date(),
        })
        .where(eq(broadcastCampaigns.id, campaignId))
        .returning();

      return updated;
    });
  }

  async launch(tenantId: string, campaignId: string) {
    const { campaign, logsToEnqueue, delayMs, nextStatus } =
      await this.databaseService.runInTenantTransaction(tenantId, async (tx) => {
        const [camp] = await tx
          .select()
          .from(broadcastCampaigns)
          .where(eq(broadcastCampaigns.id, campaignId))
          .limit(1);

        if (!camp) {
          throw new NotFoundException('Kampanye broadcast tidak ditemukan.');
        }

        const targetFilter = camp.ctaPayload?.targetFilter as TargetAudienceFilterDto | undefined;
        const resolvedTargets = await this.resolveTargetContacts(tx, targetFilter);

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
          campaign: camp,
          delayMs: computedDelay,
          nextStatus: targetStatus,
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

    await this.broadcastQueue.addBulk(
      logsToEnqueue.map((data) => ({
        name: `broadcast-${campaign.id}`,
        data,
        opts: {
          ...(delayMs > 5000 ? { delay: delayMs } : {}),
          removeOnComplete: 500,
          removeOnFail: 1000,
        },
      })),
    );

    return {
      campaignId,
      status: nextStatus,
      scheduledAt: campaign.scheduledAt,
      queuedTargets: logsToEnqueue.length,
    };
  }

  async retryFailed(tenantId: string, campaignId: string) {
    const failedJobs = await this.databaseService.runInTenantTransaction(tenantId, async (tx) => {
      const [camp] = await tx
        .select()
        .from(broadcastCampaigns)
        .where(eq(broadcastCampaigns.id, campaignId))
        .limit(1);

      if (!camp) {
        throw new NotFoundException('Kampanye broadcast tidak ditemukan.');
      }

      const failedLogs = await tx
        .select()
        .from(broadcastLogs)
        .where(
          and(
            eq(broadcastLogs.campaignId, campaignId),
            eq(broadcastLogs.status, BroadcastLogStatus.FAILED),
          ),
        );

      if (failedLogs.length === 0) {
        return [];
      }

      await tx
        .update(broadcastLogs)
        .set({ status: BroadcastLogStatus.PENDING, errorReason: null })
        .where(
          and(
            eq(broadcastLogs.campaignId, campaignId),
            eq(broadcastLogs.status, BroadcastLogStatus.FAILED),
          ),
        );

      await tx
        .update(broadcastCampaigns)
        .set({ status: CampaignStatus.RUNNING, updatedAt: new Date() })
        .where(eq(broadcastCampaigns.id, campaignId));

      return failedLogs.map((log, idx) => ({
        tenantId,
        campaignId,
        logId: log.id,
        contactId: log.contactId,
        phone: log.phone,
        contactName: null,
        contactMetadata: {},
        indexInBatch: idx + 1,
      }));
    });

    if (failedJobs.length > 0) {
      await this.broadcastQueue.addBulk(
        failedJobs.map((data) => ({
          name: `retry-${campaignId}`,
          data,
          opts: { removeOnComplete: 500, removeOnFail: 1000 },
        })),
      );
    }

    return {
      campaignId,
      requeuedCount: failedJobs.length,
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

      const logs = await tx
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
        .orderBy(desc(broadcastLogs.createdAt))
        .limit(100);

      const totalTargets = campaign.totalTargets || logs.length;
      const deliveredCount = logs.filter(
        (l) => l.status === BroadcastLogStatus.SENT || l.status === BroadcastLogStatus.CTA_CLICKED,
      ).length;
      const sentCount = Math.max(campaign.sentCount, deliveredCount);
      const failedCount = Math.max(
        campaign.failedCount,
        logs.filter((l) => l.status === BroadcastLogStatus.FAILED).length,
      );
      const pendingCount = Math.max(0, totalTargets - sentCount - failedCount);
      const ctaClicksCount = logs.filter(
        (l) => Boolean(l.ctaClickedAt) || l.status === BroadcastLogStatus.CTA_CLICKED,
      ).length;
      const repliedCount = logs.filter((l) => Boolean(l.repliedAt)).length;

      const deliveryRatePct =
        totalTargets > 0 ? Math.round((sentCount / totalTargets) * 100) : 0;
      const ctaClickRatePct = sentCount > 0 ? Math.round((ctaClicksCount / sentCount) * 100) : 0;
      const replyRatePct = sentCount > 0 ? Math.round((repliedCount / sentCount) * 100) : 0;

      let verdict: 'sangat_tepat' | 'cukup_efektif' | 'perlu_evaluasi' | 'berjalan' = 'berjalan';
      let verdictLabel = 'Masih Berjalan / Terjadwal';
      let recommendation =
        'Kampanye masih dalam antrean atau proses pengiriman. Pantau kembali setelah seluruh pesan terkirim.';

      if (sentCount > 0 && pendingCount === 0) {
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
          failedCount,
          pendingCount,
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
      };
    });
  }

  async onModuleDestroy(): Promise<void> {
    await this.broadcastQueue.close();
  }
}
