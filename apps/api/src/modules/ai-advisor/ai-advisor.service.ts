import {
  BadRequestException,
  ForbiddenException,
  HttpException,
  HttpStatus,
  Injectable,
  NotFoundException,
  OnModuleDestroy,
  Optional,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Queue } from 'bullmq';
import { and, desc, eq, gt, isNull, lte, or } from 'drizzle-orm';
import {
  QUEUE_AI_ADVISOR,
  QUEUE_AI_ADVISOR_NIGHTLY,
  QUEUE_AI_BRIEFING_DISPATCHER,
  RoutingPurpose,
} from '@crm/shared';
import { DatabaseService } from '../../database/database.service';
import {
  aiBotDailyDirectives,
  aiDailyBriefings,
  aiRecommendations,
  tenantAiProfiles,
  tenants,
  users,
} from '../../database/schema';
import { LlmProviderAdapter } from '../ai-bots/llm-provider.adapter';
import { InboxGateway } from '../inbox/inbox.gateway';
import { ChannelRouterService } from '../messaging/channel-router.service';
import { PartnerOfferEngineService } from '../partner-offers/partner-offer-engine.service';
import { RedisService } from '../redis/redis.service';
import {
  llmStrategistOutputSchema,
  type UpdateBriefingRecipientDto,
  type UpdateRecommendationStatusDto,
  type UpsertAiProfileDto,
} from './ai-advisor.dto';
import {
  AiSignalEngineService,
  type CrmSignal,
  type DualSourceCollectionResult,
} from './ai-signal-engine.service';

export interface AiAdvisorJobData {
  tenantId: string;
  trigger: 'manual' | 'scheduled';
}

export interface TokenQuotaStatus {
  used: number;
  limit: number;
  remaining: number;
  usedPct: number;
  advisorUsed: number;
  advisorCap: number | null;
  isLowToken: boolean;
  isExhausted: boolean;
}

@Injectable()
export class AiAdvisorService implements OnModuleDestroy {
  private readonly advisorQueue: Queue<AiAdvisorJobData>;
  private readonly nightlyQueue: Queue<AiAdvisorJobData>;
  private readonly briefingQueue: Queue<{ tenantId: string; dateYmd: string }>;

  constructor(
    private readonly databaseService: DatabaseService,
    private readonly configService: ConfigService,
    private readonly redisService: RedisService,
    private readonly signalEngine: AiSignalEngineService,
    private readonly llmAdapter: LlmProviderAdapter,
    private readonly inboxGateway: InboxGateway,
    private readonly channelRouter: ChannelRouterService,
    @Optional() private readonly partnerOfferEngine?: PartnerOfferEngineService,
  ) {
    const conn = {
      host: this.configService.get<string>('REDIS_HOST', 'localhost'),
      port: Number(this.configService.get<string>('REDIS_PORT', '6379')),
      db: Number(this.configService.get<string>('REDIS_BULLMQ_DB', '0')),
      ...(this.configService.get<string>('REDIS_PASSWORD') ? { password: this.configService.get<string>('REDIS_PASSWORD') } : {}),
    };
    const opts = { removeOnComplete: 200, removeOnFail: 500 };
    this.advisorQueue = new Queue<AiAdvisorJobData>(QUEUE_AI_ADVISOR, {
      connection: conn,
      defaultJobOptions: opts,
    });
    this.nightlyQueue = new Queue<AiAdvisorJobData>(QUEUE_AI_ADVISOR_NIGHTLY, {
      connection: conn,
      defaultJobOptions: opts,
    });
    this.briefingQueue = new Queue<{ tenantId: string; dateYmd: string }>(
      QUEUE_AI_BRIEFING_DISPATCHER,
      { connection: conn, defaultJobOptions: opts },
    );
  }

  async getTokenQuotaStatus(tenantId: string): Promise<TokenQuotaStatus> {
    const monthKey = new Date().toISOString().slice(0, 7);
    const [tenantRow, profileRow, usedRaw, advisorUsedRaw] = await Promise.all([
      this.databaseService.db
        .select({ quotas: tenants.quotas })
        .from(tenants)
        .where(eq(tenants.id, tenantId))
        .limit(1)
        .then((r) => r[0]),
      this.databaseService.runInTenantTransaction(tenantId, (tx) =>
        tx
          .select({ monthlyAdvisorTokenCap: tenantAiProfiles.monthlyAdvisorTokenCap })
          .from(tenantAiProfiles)
          .limit(1)
          .then((r) => r[0]),
      ),
      this.redisService.client.get(`ai_tokens:${tenantId}:${monthKey}`).catch(() => null),
      this.redisService.client.get(`ai_advisor_tokens:${tenantId}:${monthKey}`).catch(() => null),
    ]);

    const limit = Number(tenantRow?.quotas?.monthlyAiTokens ?? 500000);
    const used = usedRaw ? Number(usedRaw) : 0;
    const advisorUsed = advisorUsedRaw ? Number(advisorUsedRaw) : 0;
    const advisorCap = profileRow?.monthlyAdvisorTokenCap ?? null;
    const remaining = Math.max(0, limit - used);
    const usedPct = limit > 0 ? Math.min(100, Math.round((used / limit) * 100)) : 0;
    const advisorExhausted = advisorCap !== null && advisorUsed >= advisorCap;

    return {
      used,
      limit,
      remaining,
      usedPct,
      advisorUsed,
      advisorCap,
      isLowToken: usedPct >= 80 || (advisorCap !== null && advisorUsed >= advisorCap * 0.8),
      isExhausted: used >= limit || advisorExhausted,
    };
  }

  async getProfile(tenantId: string) {
    const [tenantRow, profileRow, tokenQuota] = await Promise.all([
      this.databaseService.db
        .select({
          encryptedAiApiKey: tenants.encryptedAiApiKey,
          aiApiKeys: tenants.aiApiKeys,
        })
        .from(tenants)
        .where(eq(tenants.id, tenantId))
        .limit(1)
        .then((r) => r[0]),
      this.databaseService.runInTenantTransaction(tenantId, (tx) =>
        tx.select().from(tenantAiProfiles).limit(1).then((r) => r[0]),
      ),
      this.getTokenQuotaStatus(tenantId),
    ]);

    const hasAiApiKey = Boolean(
      tenantRow?.encryptedAiApiKey || (tenantRow?.aiApiKeys ?? []).some((k) => k.isActive),
    );

    return {
      hasAiApiKey,
      tokenQuota,
      profile: profileRow ?? {
        tenantId,
        advisorEnabled: false,
        onboardingDismissed: false,
        industry: '',
        businessModel: 'B2C',
        flagshipProducts: '',
        reorderCycleDays: 30,
        priorityGoals: ['repeat_order', 'cold_leads'],
        brandTone: 'warm',
        businessGuardrails: '',
        analysisSchedule: 'daily_morning',
        timezone: 'Asia/Jakarta',
        nightlyAnalysisTime: '00:30',
        morningBriefingTime: '07:30',
        briefingChannelId: null,
        metaBriefingTemplateName: null,
        botDirectiveMode: 'require_approval',
        enableExternalMarketContext: false,
        monthlyAdvisorTokenCap: null,
        lastAnalyzedAt: null,
      },
    };
  }

  async upsertProfile(tenantId: string, dto: UpsertAiProfileDto) {
    const saved = await this.databaseService.runInTenantTransaction(tenantId, async (tx) => {
      const [existing] = await tx.select().from(tenantAiProfiles).limit(1);
      if (!existing) {
        const [created] = await tx
          .insert(tenantAiProfiles)
          .values({
            tenantId,
            advisorEnabled: dto.advisorEnabled ?? false,
            onboardingDismissed: dto.onboardingDismissed ?? false,
            industry: dto.industry?.trim() ?? null,
            businessModel: dto.businessModel ?? 'B2C',
            flagshipProducts: dto.flagshipProducts?.trim() ?? null,
            reorderCycleDays: dto.reorderCycleDays ?? 30,
            priorityGoals: dto.priorityGoals ?? ['repeat_order', 'cold_leads'],
            brandTone: dto.brandTone ?? 'warm',
            businessGuardrails: dto.businessGuardrails?.trim() ?? null,
            analysisSchedule: dto.analysisSchedule ?? 'daily_morning',
            timezone: dto.timezone?.trim() || 'Asia/Jakarta',
            nightlyAnalysisTime: dto.nightlyAnalysisTime?.trim() || '00:30',
            morningBriefingTime: dto.morningBriefingTime?.trim() || '07:30',
            briefingChannelId: dto.briefingChannelId || null,
            metaBriefingTemplateName: dto.metaBriefingTemplateName?.trim() || null,
            botDirectiveMode: dto.botDirectiveMode ?? 'require_approval',
            enableExternalMarketContext: dto.enableExternalMarketContext ?? false,
            monthlyAdvisorTokenCap: dto.monthlyAdvisorTokenCap ?? null,
          })
          .returning();
        return created;
      }

      const [updated] = await tx
        .update(tenantAiProfiles)
        .set({
          ...(dto.advisorEnabled !== undefined ? { advisorEnabled: dto.advisorEnabled } : {}),
          ...(dto.onboardingDismissed !== undefined
            ? { onboardingDismissed: dto.onboardingDismissed }
            : {}),
          ...(dto.industry !== undefined ? { industry: dto.industry.trim() || null } : {}),
          ...(dto.businessModel !== undefined ? { businessModel: dto.businessModel } : {}),
          ...(dto.flagshipProducts !== undefined
            ? { flagshipProducts: dto.flagshipProducts.trim() || null }
            : {}),
          ...(dto.reorderCycleDays !== undefined ? { reorderCycleDays: dto.reorderCycleDays } : {}),
          ...(dto.priorityGoals !== undefined ? { priorityGoals: dto.priorityGoals } : {}),
          ...(dto.brandTone !== undefined ? { brandTone: dto.brandTone } : {}),
          ...(dto.businessGuardrails !== undefined
            ? { businessGuardrails: dto.businessGuardrails.trim() || null }
            : {}),
          ...(dto.analysisSchedule !== undefined ? { analysisSchedule: dto.analysisSchedule } : {}),
          ...(dto.timezone !== undefined ? { timezone: dto.timezone.trim() || 'Asia/Jakarta' } : {}),
          ...(dto.nightlyAnalysisTime !== undefined
            ? { nightlyAnalysisTime: dto.nightlyAnalysisTime.trim() || '00:30' }
            : {}),
          ...(dto.morningBriefingTime !== undefined
            ? { morningBriefingTime: dto.morningBriefingTime.trim() || '07:30' }
            : {}),
          ...(dto.briefingChannelId !== undefined
            ? { briefingChannelId: dto.briefingChannelId || null }
            : {}),
          ...(dto.metaBriefingTemplateName !== undefined
            ? { metaBriefingTemplateName: dto.metaBriefingTemplateName?.trim() || null }
            : {}),
          ...(dto.botDirectiveMode !== undefined ? { botDirectiveMode: dto.botDirectiveMode } : {}),
          ...(dto.enableExternalMarketContext !== undefined
            ? { enableExternalMarketContext: dto.enableExternalMarketContext }
            : {}),
          ...(dto.monthlyAdvisorTokenCap !== undefined
            ? { monthlyAdvisorTokenCap: dto.monthlyAdvisorTokenCap }
            : {}),
          updatedAt: new Date(),
        })
        .where(eq(tenantAiProfiles.id, existing.id))
        .returning();
      return updated;
    });

    const tokenQuota = await this.getTokenQuotaStatus(tenantId);
    return { profile: saved, tokenQuota };
  }

  async listRecommendations(
    tenantId: string,
    query?: { status?: string; category?: string },
  ) {
    return this.databaseService.runInTenantTransaction(tenantId, async (tx) => {
      const now = new Date();
      // Auto-wake snoozed recommendations whose snoozed_until has passed
      await tx
        .update(aiRecommendations)
        .set({ status: 'unread', snoozedUntil: null })
        .where(
          and(
            eq(aiRecommendations.status, 'snoozed'),
            lte(aiRecommendations.snoozedUntil, now),
          ),
        );

      const allRows = await tx
        .select()
        .from(aiRecommendations)
        .orderBy(desc(aiRecommendations.createdAt))
        .limit(50);

      const items = allRows.filter((item) => {
        if (query?.status && item.status !== query.status) return false;
        if (query?.category && item.category !== query.category) return false;
        return true;
      });

      const unreadCount = allRows.filter((r) => r.status === 'unread').length;
      const pendingToast = allRows.find(
        (r) => r.status === 'unread' && r.priority === 'high' && r.toastShownAt === null,
      );

      return {
        items,
        unreadCount,
        pendingToast: pendingToast ?? null,
      };
    });
  }

  async updateRecommendationStatus(
    tenantId: string,
    id: string,
    dto: UpdateRecommendationStatusDto,
  ) {
    return this.databaseService.runInTenantTransaction(tenantId, async (tx) => {
      const [existing] = await tx
        .select()
        .from(aiRecommendations)
        .where(eq(aiRecommendations.id, id))
        .limit(1);

      if (!existing) {
        throw new NotFoundException('Rekomendasi AI tidak ditemukan.');
      }

      const nextSnoozedUntil =
        dto.status === 'snoozed'
          ? new Date(Date.now() + (dto.snoozeDays ?? 3) * 24 * 60 * 60 * 1000)
          : dto.status
            ? null
            : existing.snoozedUntil;

      const [updated] = await tx
        .update(aiRecommendations)
        .set({
          ...(dto.status ? { status: dto.status } : {}),
          snoozedUntil: nextSnoozedUntil,
          ...(dto.markToastShown ? { toastShownAt: new Date() } : {}),
        })
        .where(eq(aiRecommendations.id, id))
        .returning();

      return updated;
    });
  }

  async requestManualAnalysis(tenantId: string) {
    const cdKey = `advisor_manual_cd:${tenantId}`;
    const existingCd = await this.redisService.client.get(cdKey);
    if (existingCd) {
      throw new HttpException(
        'Analisa AI baru saja dijalankan. Mohon tunggu 10 menit sebelum menjalankan analisa manual berikutnya.',
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }

    const result = await this.runHybridAnalysis(tenantId, { bypassCooldown: true });
    await this.redisService.client.set(cdKey, '1', 'EX', 600);
    return result;
  }

  async enqueueScheduledAnalysis(tenantId: string): Promise<void> {
    await this.advisorQueue.add('analyze-tenant', { tenantId, trigger: 'scheduled' });
  }

  async enqueueNightlyAnalysis(tenantId: string): Promise<void> {
    await this.nightlyQueue.add('nightly-analyze', { tenantId, trigger: 'scheduled' });
  }

  async enqueueBriefingDispatch(tenantId: string, dateYmd: string): Promise<void> {
    await this.briefingQueue.add('dispatch-morning-briefing', { tenantId, dateYmd });
  }

  async runHybridAnalysis(
    tenantId: string,
    _options?: { bypassCooldown?: boolean; generateBriefings?: boolean },
  ): Promise<{
    skipped: boolean;
    reason?: string;
    llmCalled: boolean;
    recommendationsCreated: number;
    briefingsCreated?: number;
    directivesCreated?: number;
    items?: Array<typeof aiRecommendations.$inferSelect>;
  }> {
    const profile = await this.databaseService.runInTenantTransaction(tenantId, (tx) =>
      tx.select().from(tenantAiProfiles).limit(1).then((r) => r[0]),
    );

    if (!profile || !profile.advisorEnabled) {
      return {
        skipped: true,
        reason: 'advisor_disabled',
        llmCalled: false,
        recommendationsCreated: 0,
      };
    }

    const tokenQuota = await this.getTokenQuotaStatus(tenantId);
    if (tokenQuota.isExhausted) {
      throw new ForbiddenException(
        'Kuota token AI bulanan atau batas token AI Strategist telah tercapai.',
      );
    }

    const todayYmd = new Date().toISOString().slice(0, 10);

    // Langkah A: Dual-Source Collector & Cross-Source Signal Engine (0 token LLM)
    const dualSource = await this.signalEngine.collectDualSource(
      tenantId,
      {
        reorderCycleDays: profile.reorderCycleDays,
        priorityGoals: profile.priorityGoals ?? ['repeat_order', 'cold_leads'],
      },
      todayYmd,
    );
    const signals = dualSource.signals;

    if (signals.length === 0) {
      await this.databaseService.runInTenantTransaction(tenantId, (tx) =>
        tx
          .update(tenantAiProfiles)
          .set({ lastAnalyzedAt: new Date(), updatedAt: new Date() })
          .where(eq(tenantAiProfiles.id, profile.id)),
      );
      return {
        skipped: true,
        reason: 'no_new_signals',
        llmCalled: false,
        recommendationsCreated: 0,
      };
    }

    // Langkah B: LLM Strategist Synthesizer (hanya mengirim JSON sinyal ringkas + profil)
    const systemPrompt = [
      'Anda adalah Top-Tier CRM, Revenue & Omnichannel Marketing Strategist untuk bisnis di Indonesia.',
      'Pisahkan secara tegas antara FAKTA DATA INTERNAL (angka riil dari SYSPRO ERP & CRM Omnichannel) dan KONTEKS PASAR EKSTERNAL.',
      profile.enableExternalMarketContext
        ? 'Konteks Pasar Eksternal diaktifkan: Anda boleh menambahkan catatan tren musiman/kalender Indonesia yang relevan, namun DILARANG mengarang angka pasar.'
        : 'Konteks Pasar Eksternal NONAKTIF: Fokus 100% hanya pada fakta data internal SYSPRO & CRM.',
      `Gaya bahasa wajib: ${profile.brandTone}.`,
      profile.businessGuardrails
        ? `Aturan & Batasan Bisnis WAJIB dipatuhi: ${profile.businessGuardrails}.`
        : '',
      'Kembalikan HANYA JSON valid (tanpa markdown code block) dengan struktur: { "recommendations": [ { "category": "campaign"|"customer_maintenance"|"pipeline_followup"|"inventory_promo"|"shipment_proactive"|"ar_collection"|"stock_promo", "priority": "high"|"medium"|"low", "targetRole": "manager"|"spv"|"sales", "dataSourceBadges": ["SYSPRO_STOCK","CRM_WHATSAPP"], "title": "...", "reasoning": "...", "targetSummary": "...", "recommendedTiming": "...", "suggestedActionType": "create_broadcast"|"open_live_chat"|"view_contact", "suggestedActionPayload": { "segmentMode": "all"|"tags"|"lead_temperature"|"deal_stage", "segmentTags": [], "temperature": "hot"|"warm"|"cold", "contactId": "...", "contactName": "...", "contactPhone": "...", "draftMessage": "..." }, "signalFingerprint": "..." } ], "managerBriefing": "...", "spvBriefing": "...", "botDirectives": [ { "botRole": "sales"|"marketing"|"cs", "directiveText": "..." } ] }.',
      'Buat 1 hingga 5 rekomendasi paling berdampak. Gunakan {{name}} dan variasi Spintax {Halo|Hai|Selamat pagi} untuk draftMessage bertipe create_broadcast.',
    ]
      .filter(Boolean)
      .join('\n');

    const userMessage = JSON.stringify({
      businessProfile: {
        industry: profile.industry || 'Umum',
        businessModel: profile.businessModel,
        flagshipProducts: profile.flagshipProducts || '-',
        reorderCycleDays: profile.reorderCycleDays,
        priorityGoals: profile.priorityGoals,
      },
      omnichannelCrmSummary: dualSource.crmSummary,
      sysproConfigured: dualSource.sysproConfigured,
      sysproReachable: dualSource.sysproReachable,
      excludedHighRiskPartnerCodes: dualSource.excludedHighRiskPartnerCodes,
      topSignals: signals,
    });

    const llmRes = await this.llmAdapter.generate({
      tenantId,
      modelName: 'gemini-3.5-flash-lite',
      systemPrompt,
      userMessage,
    });

    if (llmRes.totalTokens > 0) {
      const monthKey = new Date().toISOString().slice(0, 7);
      const advKey = `ai_advisor_tokens:${tenantId}:${monthKey}`;
      await this.redisService.client.incrby(advKey, llmRes.totalTokens);
      await this.redisService.client.expire(advKey, 60 * 60 * 24 * 40);
    }

    const parsedOutput = this.parseFullStrategistOutput(llmRes.text, signals);
    const parsedRecommendations = parsedOutput.recommendations;
    const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);

    const inserted = await this.databaseService.runInTenantTransaction(tenantId, async (tx) => {
      const rows = await tx
        .insert(aiRecommendations)
        .values(
          parsedRecommendations.map((rec) => ({
            tenantId,
            category: rec.category,
            priority: rec.priority,
            targetRole: rec.targetRole ?? 'manager',
            dataSourceBadges: rec.dataSourceBadges ?? [],
            title: rec.title.slice(0, 200),
            reasoning: rec.reasoning,
            targetSummary: rec.targetSummary,
            recommendedTiming: rec.recommendedTiming,
            suggestedActionType: rec.suggestedActionType,
            suggestedActionPayload: rec.suggestedActionPayload,
            signalFingerprint: rec.signalFingerprint.slice(0, 120),
            status: 'unread',
            expiresAt,
          })),
        )
        .returning();

      await tx
        .update(tenantAiProfiles)
        .set({ lastAnalyzedAt: new Date(), updatedAt: new Date() })
        .where(eq(tenantAiProfiles.id, profile.id));

      return rows;
    });

    const { briefingsCreated, directivesCreated } = await this.generateBriefingsAndDirectives(
      tenantId,
      todayYmd,
      profile,
      dualSource,
      parsedOutput,
    );

    const highItem = inserted.find((r) => r.priority === 'high');
    if (highItem) {
      this.inboxGateway.emitToTenant(tenantId, 'advisor:new_recommendation', {
        recommendation: highItem,
        unreadCountDelta: inserted.length,
      });
    }

    return {
      skipped: false,
      llmCalled: true,
      recommendationsCreated: inserted.length,
      briefingsCreated,
      directivesCreated,
      items: inserted,
    };
  }

  private parseFullStrategistOutput(rawText: string, signals: CrmSignal[]) {
    if (rawText) {
      try {
        const cleaned = rawText.replace(/```json|```/gi, '').trim();
        const jsonObj = JSON.parse(cleaned);
        const validated = llmStrategistOutputSchema.safeParse(jsonObj);
        if (validated.success) {
          return validated.data;
        }
      } catch {
        // Fallback to deterministic synthesis from validated signals below
      }
    }

    const recommendations = signals.slice(0, 3).map((sig) => {
      const isLiveChatAction =
        (sig.category === 'pipeline_followup' || sig.category === 'customer_maintenance') &&
        typeof sig.metrics.contactId === 'string';
      return {
        category: sig.category,
        priority: sig.priority,
        targetRole: sig.targetRole,
        dataSourceBadges: sig.dataSourceBadges,
        title:
          sig.category === 'shipment_proactive'
            ? `Hubungi Proaktif Pengiriman Tertunda (${String(sig.metrics.partnerName || 'Partner')})`
            : sig.category === 'ar_collection'
              ? `Penagihan Piutang Risiko Tinggi (${String(sig.metrics.partnerName || 'Partner')})`
              : sig.category === 'stock_promo'
                ? `Optimasi Stok Produk: ${String(sig.metrics.productName || 'Unggulan')}`
                : sig.category === 'customer_maintenance'
                  ? 'Sapa Pelanggan yang Melewati Siklus Repeat Order'
                  : sig.category === 'pipeline_followup'
                    ? 'Tindak Lanjut Prospek Hangat yang Tertunda'
                    : sig.category === 'inventory_promo'
                      ? `Promosikan Produk Stok Siap: ${String(sig.metrics.productName || 'Unggulan')}`
                      : 'Jalankan Kampanye Broadcast ke Kontak Aktif',
        reasoning: sig.summary,
        targetSummary: isLiveChatAction
          ? String(sig.metrics.contactName || sig.metrics.contactPhone || 'Prospek')
          : String(sig.metrics.partnerName || 'Segmen kontak aktif (Opt-In)'),
        recommendedTiming: 'Pagi 09:00–11:00 WIB atau Sore 16:00–18:00 WIB',
        suggestedActionType: (isLiveChatAction ? 'open_live_chat' : 'create_broadcast') as
          | 'open_live_chat'
          | 'create_broadcast',
        suggestedActionPayload: isLiveChatAction
          ? {
              contactId: String(sig.metrics.contactId),
              contactName: String(sig.metrics.contactName || ''),
              contactPhone: String(sig.metrics.contactPhone || ''),
              draftMessage: `Halo Kak ${String(sig.metrics.contactName || '')}, izin follow-up terkait kebutuhan Anda sebelumnya ya. Apakah ada yang bisa kami bantu proses hari ini?`,
            }
          : {
              segmentMode: 'all' as const,
              draftMessage:
                '{Halo|Hai|Selamat pagi} {{name}}, kami punya info penawaran spesial minggu ini untuk Anda! Yuk cek detailnya.',
            },
        signalFingerprint: sig.fingerprint,
      };
    });

    return {
      recommendations,
      managerBriefing: undefined,
      spvBriefing: undefined,
      botDirectives: undefined,
    };
  }

  private async generateBriefingsAndDirectives(
    tenantId: string,
    dateYmd: string,
    profile: typeof tenantAiProfiles.$inferSelect,
    dualSource: DualSourceCollectionResult,
    parsedOutput: ReturnType<AiAdvisorService['parseFullStrategistOutput']>,
  ): Promise<{ briefingsCreated: number; directivesCreated: number }> {
    const expiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000);
    const directiveStatus =
      profile.botDirectiveMode === 'auto_apply' ? 'active' : 'pending_approval';

    const defaultDirectives: Array<{ botRole: 'sales' | 'marketing' | 'cs'; directiveText: string }> =
      parsedOutput.botDirectives && parsedOutput.botDirectives.length > 0
        ? parsedOutput.botDirectives
        : [
            {
              botRole: 'sales',
              directiveText:
                dualSource.sysproSnapshot?.stock_health.low_or_out_of_stock?.[0]
                  ? `Perhatikan stok ${dualSource.sysproSnapshot.stock_health.low_or_out_of_stock[0].product_name} sedang menipis/habis; tawarkan alternatif produk unggulan yang tersedia.`
                  : 'Prioritaskan follow-up prospek hangat dan dorong repeat order pelanggan reguler hari ini.',
            },
            {
              botRole: 'marketing',
              directiveText:
                dualSource.excludedHighRiskPartnerCodes.length > 0
                  ? `Fokuskan promosi ke kontak opt-in aktif; hindari penawaran promo kredit ke ${dualSource.excludedHighRiskPartnerCodes.length} partner dengan piutang jatuh tempo >60 hari.`
                  : 'Dorong materi kampanye produk unggulan dengan gaya bahasa hangat dan ajakan diskusi ringan.',
            },
            {
              botRole: 'cs',
              directiveText:
                dualSource.sysproSnapshot?.shipment_alerts?.length
                  ? `Ada ${dualSource.sysproSnapshot.shipment_alerts.length} pengiriman tertunda/parsial di SYSPRO; beri respons proaktif yang menenangkan dan informasikan estimasi kirim terbaru.`
                  : 'Jaga SLA respons cepat di WhatsApp & Telegram dan segera handover jika ada komplain prioritas.',
            },
          ];

    const directivesCount = await this.databaseService.runInTenantTransaction(tenantId, async (tx) => {
      let count = 0;
      for (const dir of defaultDirectives) {
        await tx
          .insert(aiBotDailyDirectives)
          .values({
            tenantId,
            directiveDate: dateYmd,
            botRole: dir.botRole,
            directiveText: dir.directiveText,
            status: directiveStatus,
            expiresAt,
          })
          .onConflictDoUpdate({
            target: [
              aiBotDailyDirectives.tenantId,
              aiBotDailyDirectives.directiveDate,
              aiBotDailyDirectives.botRole,
            ],
            set: {
              directiveText: dir.directiveText,
              status: directiveStatus,
              expiresAt,
            },
          });
        count += 1;
      }
      return count;
    });

    if (directiveStatus === 'active') {
      for (const dir of defaultDirectives) {
        await this.redisService.client.set(
          `ai_bot_directive:${tenantId}:${dir.botRole}`,
          dir.directiveText,
          'EX',
          24 * 60 * 60,
        );
      }
    }

    const recipients = await this.databaseService.runInTenantTransaction(tenantId, (tx) =>
      tx
        .select()
        .from(users)
        .where(and(eq(users.isActive, true), eq(users.briefingOptIn, true))),
    );

    let briefingsCreated = 0;
    const requireApprovalNote =
      profile.botDirectiveMode === 'require_approval'
        ? '\n\n🤖 *Persetujuan Arahan 3 Bot AI:*\nBalas *SETUJU BOT* untuk mengaktifkan fokus taktis Bot Sales, Marketing & CS hari ini.'
        : '';

    const managerText =
      (parsedOutput.managerBriefing ||
        this.buildDefaultManagerBriefing(dateYmd, dualSource, parsedOutput.recommendations)) +
      requireApprovalNote;

    const spvText =
      parsedOutput.spvBriefing || this.buildDefaultSpvBriefing(dateYmd, dualSource);

    await this.databaseService.runInTenantTransaction(tenantId, async (tx) => {
      for (const u of recipients) {
        if (u.briefingRole === 'none') continue;
        let messageText =
          u.briefingRole === 'manager'
            ? managerText
            : u.briefingRole === 'spv'
              ? spvText
              : this.buildSalesBriefingMessage(
                  dateYmd,
                  u.fullName,
                  u.erpSalesPersonCode || '',
                  dualSource,
                );

        if (u.briefingRole === 'sales' && u.erpSalesPersonCode && this.partnerOfferEngine) {
          const topOffers = await this.partnerOfferEngine
            .getTopOffersForSales(tenantId, u.erpSalesPersonCode, 5)
            .catch(() => []);
          if (topOffers.length > 0) {
            const offerLines = topOffers
              .map(
                (o) =>
                  `• ${o.contactName || o.erpPartnerCode} [${o.offerType}] — ${o.recommendedSkus?.[0]?.productName ?? o.agingStatus}`,
              )
              .join('\n');
            messageText += `\n\n🎯 *Peluang Penawaran Partner Anda:*\n${offerLines}`;
          }
        }

        await tx
          .insert(aiDailyBriefings)
          .values({
            tenantId,
            briefingDate: dateYmd,
            recipientUserId: u.id,
            recipientRole: u.briefingRole,
            erpSalesPersonCode: u.erpSalesPersonCode || null,
            whatsappMessageText: messageText,
            structuredSummary: {
              sysproReachable: dualSource.sysproReachable,
              signalsCount: dualSource.signals.length,
            },
            deliveryStatus: 'pending',
          })
          .onConflictDoUpdate({
            target: [
              aiDailyBriefings.tenantId,
              aiDailyBriefings.briefingDate,
              aiDailyBriefings.recipientUserId,
            ],
            set: {
              recipientRole: u.briefingRole,
              erpSalesPersonCode: u.erpSalesPersonCode || null,
              whatsappMessageText: messageText,
              deliveryStatus: 'pending',
              errorReason: null,
            },
          });
        briefingsCreated += 1;
      }
    });

    return { briefingsCreated, directivesCreated: directivesCount };
  }

  private buildDefaultManagerBriefing(
    dateYmd: string,
    dualSource: DualSourceCollectionResult,
    recs: ReturnType<AiAdvisorService['parseFullStrategistOutput']>['recommendations'],
  ): string {
    const syspro = dualSource.sysproSnapshot;
    const rev = syspro?.sales_summary?.today_revenue ?? 0;
    const orders = syspro?.sales_summary?.today_order_count ?? 0;
    const waMsgs =
      dualSource.crmSummary.channels24h
        .filter((c) => c.channelType !== 'TELEGRAM' && c.channelType !== 'WEB_CHAT')
        .reduce((sum, c) => sum + c.messageCount, 0);
    const tgMsgs =
      dualSource.crmSummary.channels24h
        .filter((c) => c.channelType === 'TELEGRAM')
        .reduce((sum, c) => sum + c.messageCount, 0);

    const topRecLines = recs
      .slice(0, 2)
      .map((r, i) => `${i + 1}. *${r.title}* — ${r.recommendedTiming}`)
      .join('\n');

    return [
      `📊 *Morning Executive Briefing (${dateYmd})*`,
      syspro
        ? `• *SYSPRO ERP:* Omzet terakhir Rp ${rev.toLocaleString('id-ID')} (${orders} SO) | Pengiriman Alert: ${syspro.shipment_alerts.length} | Stok Menipis: ${syspro.stock_health.low_or_out_of_stock.length}`
        : `• *SYSPRO ERP:* Mode CRM-only (ERP belum terhubung)`,
      `• *CRM Omnichannel (24j):* WA ${waMsgs} pesan | Telegram ${tgMsgs} pesan | Handover: ${dualSource.crmSummary.handoverCount24h}`,
      topRecLines ? `\n🎯 *Prioritas Strategi Hari Ini:*\n${topRecLines}` : '',
    ]
      .filter(Boolean)
      .join('\n');
  }

  private buildDefaultSpvBriefing(
    dateYmd: string,
    dualSource: DualSourceCollectionResult,
  ): string {
    const shipments = dualSource.sysproSnapshot?.shipment_alerts?.length ?? 0;
    const arHigh = dualSource.sysproSnapshot?.ar_aging_summary?.high_risk_partners?.length ?? 0;
    return [
      `📋 *Morning Briefing SPV (${dateYmd})*`,
      `• Deal Pipeline Macet (>3h): ${dualSource.crmSummary.staleDealsCount}`,
      `• Pengiriman Tertunda/Parsial SYSPRO: ${shipments}`,
      `• Partner Piutang Risiko Tinggi (61-90/>90h): ${arHigh}`,
      `• Eskalasi Handover 24j: ${dualSource.crmSummary.handoverCount24h}`,
      `\nPastikan tim Sales menindaklanjuti partner prioritas dan mengonfirmasi pengiriman sebelum jam 11:00 WIB.`,
    ].join('\n');
  }

  /**
   * STRICT SALES ISOLATION:
   * Hanya menyertakan data partner, pengiriman, aging, dan reorder yang cocok dengan erpSalesPersonCode Sales tersebut.
   */
  buildSalesBriefingMessage(
    dateYmd: string,
    salesName: string,
    erpSalesPersonCode: string,
    dualSource: DualSourceCollectionResult,
  ): string {
    const code = erpSalesPersonCode.trim();
    const syspro = dualSource.sysproSnapshot;

    const myShipments = code
      ? (syspro?.shipment_alerts ?? []).filter((s) => s.sales_person_code === code).slice(0, 3)
      : [];
    const myReorders = code
      ? (syspro?.customer_reorder_signals ?? [])
          .filter((r) => r.sales_person_code === code)
          .slice(0, 3)
      : [];
    const myDueInvoices = code
      ? (syspro?.ar_aging_summary?.due_in_3_days ?? [])
          .filter((a) => a.sales_person_code === code)
          .slice(0, 3)
      : [];

    const lines: string[] = [
      `☀️ *Selamat Pagi, ${salesName}!* (${dateYmd})`,
      code ? `Kode Sales ERP: *${code}*` : 'Fokus Follow-up CRM Hari Ini:',
    ];

    if (myShipments.length > 0) {
      lines.push(
        `\n🚚 *Pengiriman Perlu Konfirmasi Proaktif:*\n` +
          myShipments
            .map((s) => `• ${s.partner_name} (${s.shipment_number}, telat ${s.delay_days}h)`)
            .join('\n'),
      );
    }

    if (myReorders.length > 0) {
      lines.push(
        `\n🔁 *Partner Siap Repeat Order:*\n` +
          myReorders
            .map((r) => `• ${r.partner_name} (${r.days_since_last_order} hari sejak SO terakhir)`)
            .join('\n'),
      );
    }

    if (myDueInvoices.length > 0) {
      lines.push(
        `\n💳 *Jatuh Tempo <= 3 Hari:*\n` +
          myDueInvoices
            .map(
              (a) =>
                `• ${a.partner_name} — Rp ${a.outstanding_amount.toLocaleString('id-ID')} (${a.due_date})`,
            )
            .join('\n'),
      );
    }

    if (myShipments.length === 0 && myReorders.length === 0 && myDueInvoices.length === 0) {
      lines.push(
        `\nBelum ada alert khusus dari SYSPRO untuk kode sales Anda hari ini. Fokus tindak lanjuti chat aktif & pipeline di Live Chat CRM.`,
      );
    }

    return lines.join('\n');
  }

  async dispatchMorningBriefings(tenantId: string, dateYmd = new Date().toISOString().slice(0, 10)) {
    const profile = await this.databaseService.runInTenantTransaction(tenantId, (tx) =>
      tx.select().from(tenantAiProfiles).limit(1).then((r) => r[0]),
    );
    if (!profile?.advisorEnabled) return { sent: 0, failed: 0 };

    const pendingRows = await this.databaseService.runInTenantTransaction(tenantId, (tx) =>
      tx
        .select({
          briefing: aiDailyBriefings,
          whatsappPhone: users.whatsappPhone,
        })
        .from(aiDailyBriefings)
        .innerJoin(users, eq(aiDailyBriefings.recipientUserId, users.id))
        .where(
          and(
            eq(aiDailyBriefings.briefingDate, dateYmd),
            eq(aiDailyBriefings.deliveryStatus, 'pending'),
          ),
        ),
    );

    let sent = 0;
    let failed = 0;

    for (const row of pendingRows) {
      if (!row.whatsappPhone) {
        await this.databaseService.runInTenantTransaction(tenantId, (tx) =>
          tx
            .update(aiDailyBriefings)
            .set({
              deliveryStatus: 'failed',
              errorReason: 'Nomor WhatsApp penerima belum diisi.',
            })
            .where(eq(aiDailyBriefings.id, row.briefing.id)),
        );
        failed += 1;
        continue;
      }

      try {
        await this.channelRouter.sendMessage({
          tenantId,
          recipientPhone: row.whatsappPhone,
          purpose: RoutingPurpose.SALES_CONVERSATION,
          preferredChannelId: profile.briefingChannelId || undefined,
          text: row.briefing.whatsappMessageText,
          ...(profile.metaBriefingTemplateName
            ? {
                metaTemplate: {
                  name: profile.metaBriefingTemplateName,
                  language: 'id',
                  components: [
                    {
                      type: 'body',
                      parameters: [
                        { type: 'text', text: row.briefing.whatsappMessageText.slice(0, 900) },
                      ],
                    },
                  ],
                },
              }
            : {}),
        });

        await this.databaseService.runInTenantTransaction(tenantId, (tx) =>
          tx
            .update(aiDailyBriefings)
            .set({ deliveryStatus: 'sent', sentAt: new Date(), errorReason: null })
            .where(eq(aiDailyBriefings.id, row.briefing.id)),
        );
        sent += 1;
      } catch (err) {
        await this.databaseService.runInTenantTransaction(tenantId, (tx) =>
          tx
            .update(aiDailyBriefings)
            .set({
              deliveryStatus: 'failed',
              errorReason: err instanceof Error ? err.message : 'Gagal mengirim WA briefing.',
            })
            .where(eq(aiDailyBriefings.id, row.briefing.id)),
        );
        failed += 1;
      }
    }

    return { sent, failed };
  }

  async sendTestBriefing(tenantId: string, userId: string) {
    const [profile, user] = await Promise.all([
      this.databaseService.runInTenantTransaction(tenantId, (tx) =>
        tx.select().from(tenantAiProfiles).limit(1).then((r) => r[0]),
      ),
      this.databaseService.runInTenantTransaction(tenantId, (tx) =>
        tx.select().from(users).where(eq(users.id, userId)).limit(1).then((r) => r[0]),
      ),
    ]);

    if (!user?.whatsappPhone) {
      throw new BadRequestException(
        'Nomor WhatsApp Anda belum diisi pada daftar Penerima Briefing.',
      );
    }

    const todayYmd = new Date().toISOString().slice(0, 10);
    const [existing] = await this.databaseService.runInTenantTransaction(tenantId, (tx) =>
      tx
        .select()
        .from(aiDailyBriefings)
        .where(
          and(
            eq(aiDailyBriefings.briefingDate, todayYmd),
            eq(aiDailyBriefings.recipientUserId, userId),
          ),
        )
        .limit(1),
    );

    const sampleText =
      existing?.whatsappMessageText ||
      `🧪 *Contoh Morning Briefing AI CRM Strategist (${todayYmd})*\nHalo ${user.fullName}, ini adalah uji pengiriman WhatsApp Morning Briefing untuk peran *${user.briefingRole || 'manager'}*.`;

    await this.channelRouter.sendMessage({
      tenantId,
      recipientPhone: user.whatsappPhone,
      purpose: RoutingPurpose.SALES_CONVERSATION,
      preferredChannelId: profile?.briefingChannelId || undefined,
      text: sampleText,
    });

    return { ok: true, sentTo: user.whatsappPhone };
  }

  async listBriefings(tenantId: string) {
    return this.databaseService.runInTenantTransaction(tenantId, (tx) =>
      tx
        .select({
          id: aiDailyBriefings.id,
          briefingDate: aiDailyBriefings.briefingDate,
          recipientUserId: aiDailyBriefings.recipientUserId,
          recipientName: users.fullName,
          recipientRole: aiDailyBriefings.recipientRole,
          erpSalesPersonCode: aiDailyBriefings.erpSalesPersonCode,
          whatsappMessageText: aiDailyBriefings.whatsappMessageText,
          deliveryStatus: aiDailyBriefings.deliveryStatus,
          sentAt: aiDailyBriefings.sentAt,
          errorReason: aiDailyBriefings.errorReason,
          createdAt: aiDailyBriefings.createdAt,
        })
        .from(aiDailyBriefings)
        .innerJoin(users, eq(aiDailyBriefings.recipientUserId, users.id))
        .orderBy(desc(aiDailyBriefings.briefingDate), desc(aiDailyBriefings.createdAt))
        .limit(30),
    );
  }

  async listBriefingRecipients(tenantId: string) {
    return this.databaseService.runInTenantTransaction(tenantId, (tx) =>
      tx
        .select({
          id: users.id,
          fullName: users.fullName,
          email: users.email,
          role: users.role,
          whatsappPhone: users.whatsappPhone,
          briefingRole: users.briefingRole,
          erpSalesPersonCode: users.erpSalesPersonCode,
          spvUserId: users.spvUserId,
          briefingOptIn: users.briefingOptIn,
        })
        .from(users)
        .where(eq(users.isActive, true))
        .orderBy(users.fullName),
    );
  }

  async updateBriefingRecipient(
    tenantId: string,
    targetUserId: string,
    dto: UpdateBriefingRecipientDto,
  ) {
    return this.databaseService.runInTenantTransaction(tenantId, async (tx) => {
      const cleanPhone =
        dto.whatsappPhone !== undefined
          ? dto.whatsappPhone
            ? dto.whatsappPhone.replace(/[^0-9]/g, '')
            : null
          : undefined;
      const [updated] = await tx
        .update(users)
        .set({
          ...(cleanPhone !== undefined ? { whatsappPhone: cleanPhone } : {}),
          ...(dto.briefingRole !== undefined ? { briefingRole: dto.briefingRole } : {}),
          ...(dto.erpSalesPersonCode !== undefined
            ? { erpSalesPersonCode: dto.erpSalesPersonCode?.trim() || null }
            : {}),
          ...(dto.spvUserId !== undefined ? { spvUserId: dto.spvUserId || null } : {}),
          ...(dto.briefingOptIn !== undefined ? { briefingOptIn: dto.briefingOptIn } : {}),
          updatedAt: new Date(),
        })
        .where(eq(users.id, targetUserId))
        .returning({
          id: users.id,
          fullName: users.fullName,
          email: users.email,
          whatsappPhone: users.whatsappPhone,
          briefingRole: users.briefingRole,
          erpSalesPersonCode: users.erpSalesPersonCode,
          spvUserId: users.spvUserId,
          briefingOptIn: users.briefingOptIn,
        });
      if (!updated) throw new NotFoundException('User tidak ditemukan.');
      return updated;
    });
  }

  async listBotDirectives(tenantId: string) {
    return this.databaseService.runInTenantTransaction(tenantId, (tx) =>
      tx
        .select()
        .from(aiBotDailyDirectives)
        .orderBy(desc(aiBotDailyDirectives.directiveDate), aiBotDailyDirectives.botRole)
        .limit(12),
    );
  }

  async decideBotDirective(
    tenantId: string,
    directiveId: string,
    userId: string,
    decision: 'approve' | 'reject',
  ) {
    const nextStatus = decision === 'approve' ? 'active' : 'rejected';
    const updated = await this.databaseService.runInTenantTransaction(tenantId, async (tx) => {
      const [row] = await tx
        .update(aiBotDailyDirectives)
        .set({
          status: nextStatus,
          approvedByUserId: userId,
          approvedAt: new Date(),
        })
        .where(eq(aiBotDailyDirectives.id, directiveId))
        .returning();
      if (!row) throw new NotFoundException('Arahan bot tidak ditemukan.');
      return row;
    });

    const redisKey = `ai_bot_directive:${tenantId}:${updated.botRole}`;
    if (nextStatus === 'active') {
      const ttlSec = Math.max(60, Math.floor((updated.expiresAt.getTime() - Date.now()) / 1000));
      await this.redisService.client.set(redisKey, updated.directiveText, 'EX', ttlSec);
    } else {
      await this.redisService.client.del(redisKey);
    }

    return updated;
  }

  async approveAllBotDirectivesFromWhatsapp(
    tenantId: string,
    senderPhone: string,
  ): Promise<{ approvedCount: number; managerName?: string }> {
    const cleanSender = senderPhone.replace(/[^0-9]/g, '');
    if (!cleanSender) return { approvedCount: 0 };

    const manager = await this.databaseService.runInTenantTransaction(tenantId, (tx) =>
      tx
        .select()
        .from(users)
        .where(and(eq(users.briefingRole, 'manager'), eq(users.isActive, true)))
        .then((rows) =>
          rows.find(
            (u) =>
              u.whatsappPhone &&
              u.whatsappPhone.replace(/[^0-9]/g, '').endsWith(cleanSender.slice(-9)),
          ),
        ),
    );

    if (!manager) return { approvedCount: 0 };

    const now = new Date();
    const updated = await this.databaseService.runInTenantTransaction(tenantId, (tx) =>
      tx
        .update(aiBotDailyDirectives)
        .set({
          status: 'active',
          approvedByUserId: manager.id,
          approvedAt: now,
        })
        .where(
          and(
            eq(aiBotDailyDirectives.status, 'pending_approval'),
            gt(aiBotDailyDirectives.expiresAt, now),
          ),
        )
        .returning(),
    );

    for (const row of updated) {
      const ttlSec = Math.max(60, Math.floor((row.expiresAt.getTime() - Date.now()) / 1000));
      await this.redisService.client.set(
        `ai_bot_directive:${tenantId}:${row.botRole}`,
        row.directiveText,
        'EX',
        ttlSec,
      );
    }

    return { approvedCount: updated.length, managerName: manager.fullName };
  }

  async getActiveBotDirective(tenantId: string, botRole: string): Promise<string> {
    const normalizedRole = botRole.replace(/^bot_/, '');
    const cacheKey = `ai_bot_directive:${tenantId}:${normalizedRole}`;
    const cached = await this.redisService.client.get(cacheKey);
    if (cached) return cached;

    const now = new Date();
    const [activeRow] = await this.databaseService.runInTenantTransaction(tenantId, (tx) =>
      tx
        .select()
        .from(aiBotDailyDirectives)
        .where(
          and(
            eq(aiBotDailyDirectives.botRole, normalizedRole),
            eq(aiBotDailyDirectives.status, 'active'),
            gt(aiBotDailyDirectives.expiresAt, now),
          ),
        )
        .orderBy(desc(aiBotDailyDirectives.createdAt))
        .limit(1),
    );

    if (!activeRow) return '';
    const ttlSec = Math.max(60, Math.floor((activeRow.expiresAt.getTime() - Date.now()) / 1000));
    await this.redisService.client.set(cacheKey, activeRow.directiveText, 'EX', ttlSec);
    return activeRow.directiveText;
  }

  async askStrategist(tenantId: string, question: string) {
    if (!question.trim()) {
      throw new BadRequestException('Pertanyaan tidak boleh kosong.');
    }

    const tokenQuota = await this.getTokenQuotaStatus(tenantId);
    if (tokenQuota.isExhausted) {
      throw new ForbiddenException(
        'Kuota token AI bulanan Anda sudah habis. Silakan tambah kuota atau perbarui batas token di Pengaturan AI.',
      );
    }

    const [profileData, recentRecs] = await Promise.all([
      this.getProfile(tenantId),
      this.databaseService.runInTenantTransaction(tenantId, (tx) =>
        tx
          .select({
            title: aiRecommendations.title,
            category: aiRecommendations.category,
            reasoning: aiRecommendations.reasoning,
            recommendedTiming: aiRecommendations.recommendedTiming,
            status: aiRecommendations.status,
          })
          .from(aiRecommendations)
          .orderBy(desc(aiRecommendations.createdAt))
          .limit(5),
      ),
    ]);

    const p = profileData.profile;
    const systemPrompt = [
      'Anda adalah Agen AI CRM Strategist & Konsultan Marketing Komunikasi untuk bisnis di Indonesia.',
      `Profil Bisnis: Industri=${p.industry || 'Umum'}, Model=${p.businessModel}, Produk Unggulan=${p.flagshipProducts || '-'}, Siklus Repeat Order=${p.reorderCycleDays} hari, Gaya Bahasa=${p.brandTone}.`,
      p.businessGuardrails ? `Batasan Bisnis Wajib: ${p.businessGuardrails}.` : '',
      'Berikan jawaban strategis yang konkret, ringkas, ramah, dan langsung bisa dipraktikkan oleh admin/staf non-teknis.',
    ]
      .filter(Boolean)
      .join('\n');

    const contextSummary =
      recentRecs.length > 0
        ? `Rekomendasi Strategis AI Terbaru:\n${recentRecs
            .map((r, i) => `${i + 1}. [${r.category}] ${r.title} — ${r.reasoning} (Waktu: ${r.recommendedTiming})`)
            .join('\n')}`
        : 'Belum ada rekomendasi tersimpan sebelumnya.';

    const llmRes = await this.llmAdapter.generate({
      tenantId,
      modelName: 'gemini-3.5-flash-lite',
      systemPrompt,
      userMessage: question.trim(),
      contextChunks: [contextSummary],
    });

    if (llmRes.totalTokens > 0) {
      const monthKey = new Date().toISOString().slice(0, 7);
      const advKey = `ai_advisor_tokens:${tenantId}:${monthKey}`;
      await this.redisService.client.incrby(advKey, llmRes.totalTokens);
      await this.redisService.client.expire(advKey, 60 * 60 * 24 * 40);
    }

    const updatedQuota = await this.getTokenQuotaStatus(tenantId);
    return {
      answer:
        llmRes.text ||
        'Maaf, saya belum menerima respons dari AI. Pastikan API Key AI aktif pada Pengaturan Workspace.',
      tokenQuota: updatedQuota,
    };
  }

  async getPromptEnrichmentForBots(tenantId: string): Promise<string> {
    const profile = await this.databaseService.runInTenantTransaction(tenantId, (tx) =>
      tx
        .select()
        .from(tenantAiProfiles)
        .where(or(eq(tenantAiProfiles.advisorEnabled, true), isNull(tenantAiProfiles.onboardingDismissed)))
        .limit(1)
        .then((r) => r[0]),
    );

    if (!profile || (!profile.industry && !profile.flagshipProducts && !profile.businessGuardrails)) {
      return '';
    }

    return [
      'Konteks Profil Bisnis Perusahaan:',
      profile.industry ? `- Bidang Usaha / Industri: ${profile.industry} (${profile.businessModel})` : '',
      profile.flagshipProducts ? `- Produk / Layanan Unggulan: ${profile.flagshipProducts}` : '',
      `- Gaya Komunikasi Resmi: ${profile.brandTone}`,
      profile.businessGuardrails ? `- Batasan Bisnis Wajib: ${profile.businessGuardrails}` : '',
    ]
      .filter(Boolean)
      .join('\n');
  }

  async onModuleDestroy(): Promise<void> {
    await Promise.all([
      this.advisorQueue.close(),
      this.nightlyQueue.close(),
      this.briefingQueue.close(),
    ]);
  }
}
