import {
  BadRequestException,
  ForbiddenException,
  HttpException,
  HttpStatus,
  Injectable,
  NotFoundException,
  OnModuleDestroy,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Queue } from 'bullmq';
import { and, desc, eq, isNull, lte, or } from 'drizzle-orm';
import { QUEUE_AI_ADVISOR } from '@crm/shared';
import { DatabaseService } from '../../database/database.service';
import { aiRecommendations, tenantAiProfiles, tenants } from '../../database/schema';
import { LlmProviderAdapter } from '../ai-bots/llm-provider.adapter';
import { InboxGateway } from '../inbox/inbox.gateway';
import { RedisService } from '../redis/redis.service';
import {
  llmStrategistOutputSchema,
  type UpdateRecommendationStatusDto,
  type UpsertAiProfileDto,
} from './ai-advisor.dto';
import { AiSignalEngineService } from './ai-signal-engine.service';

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

  constructor(
    private readonly databaseService: DatabaseService,
    private readonly configService: ConfigService,
    private readonly redisService: RedisService,
    private readonly signalEngine: AiSignalEngineService,
    private readonly llmAdapter: LlmProviderAdapter,
    private readonly inboxGateway: InboxGateway,
  ) {
    this.advisorQueue = new Queue<AiAdvisorJobData>(QUEUE_AI_ADVISOR, {
      connection: {
        host: this.configService.get<string>('REDIS_HOST', 'localhost'),
        port: Number(this.configService.get<string>('REDIS_PORT', '6379')),
        db: Number(this.configService.get<string>('REDIS_BULLMQ_DB', '0')),
      },
      defaultJobOptions: {
        removeOnComplete: 200,
        removeOnFail: 500,
      },
    });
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

  async runHybridAnalysis(
    tenantId: string,
    options?: { bypassCooldown?: boolean },
  ): Promise<{
    skipped: boolean;
    reason?: string;
    llmCalled: boolean;
    recommendationsCreated: number;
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

    // Langkah A: SQL Signal Engine (0 token LLM)
    const signals = await this.signalEngine.collectSignals(tenantId, {
      reorderCycleDays: profile.reorderCycleDays,
      priorityGoals: profile.priorityGoals ?? ['repeat_order', 'cold_leads'],
    });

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
      'Anda adalah Top-Tier CRM, Retention & Marketing Communications Strategist untuk bisnis di Indonesia.',
      'Analisis sinyal CRM berikut dari sudut pandang Retention, Campaign Momentum, dan Pipeline Coaching.',
      `Gaya bahasa wajib: ${profile.brandTone}.`,
      profile.businessGuardrails
        ? `Aturan & Batasan Bisnis WAJIB dipatuhi: ${profile.businessGuardrails}.`
        : '',
      'Kembalikan HANYA JSON valid (tanpa markdown code block) dengan struktur: { "recommendations": [ { "category": "campaign"|"customer_maintenance"|"pipeline_followup"|"inventory_promo", "priority": "high"|"medium"|"low", "title": "...", "reasoning": "...", "targetSummary": "...", "recommendedTiming": "...", "suggestedActionType": "create_broadcast"|"open_live_chat"|"view_contact", "suggestedActionPayload": { "segmentMode": "all"|"tags"|"lead_temperature"|"deal_stage", "segmentTags": [], "temperature": "hot"|"warm"|"cold", "contactId": "...", "contactName": "...", "contactPhone": "...", "draftMessage": "..." }, "signalFingerprint": "..." } ] }.',
      'Buat 1 hingga 3 rekomendasi paling berdampak. Gunakan {{name}} dan variasi Spintax {Halo|Hai|Selamat pagi} untuk draftMessage bertipe create_broadcast. Gunakan bahasa Indonesia yang natural untuk staf operasional.',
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

    const parsedRecommendations = this.parseAndValidateStrategistOutput(llmRes.text, signals);
    const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);

    const inserted = await this.databaseService.runInTenantTransaction(tenantId, async (tx) => {
      const rows = await tx
        .insert(aiRecommendations)
        .values(
          parsedRecommendations.map((rec) => ({
            tenantId,
            category: rec.category,
            priority: rec.priority,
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

    const highItem = inserted.find((r) => r.priority === 'high');
    if (highItem) {
      this.inboxGateway.emitToTenant(tenantId, 'advisor:new_recommendation', {
        recommendation: highItem,
        unreadCountDelta: inserted.length,
      });
    }

    void options;
    return {
      skipped: false,
      llmCalled: true,
      recommendationsCreated: inserted.length,
      items: inserted,
    };
  }

  private parseAndValidateStrategistOutput(
    rawText: string,
    signals: Array<{
      category: 'campaign' | 'customer_maintenance' | 'pipeline_followup' | 'inventory_promo';
      priority: 'high' | 'medium' | 'low';
      fingerprint: string;
      summary: string;
      metrics: Record<string, unknown>;
    }>,
  ) {
    if (rawText) {
      try {
        const cleaned = rawText.replace(/```json|```/gi, '').trim();
        const jsonObj = JSON.parse(cleaned);
        const validated = llmStrategistOutputSchema.safeParse(jsonObj);
        if (validated.success) {
          return validated.data.recommendations;
        }
      } catch {
        // Fallback to deterministic synthesis from validated signals below
      }
    }

    // Fallback terstruktur dari sinyal SQL bila LLM key belum tersedia / format tidak valid
    return signals.slice(0, 2).map((sig) => {
      const isLiveChatAction =
        sig.category === 'pipeline_followup' && typeof sig.metrics.contactId === 'string';
      return {
        category: sig.category,
        priority: sig.priority,
        title:
          sig.category === 'customer_maintenance'
            ? 'Sapa Pelanggan yang Melewati Siklus Repeat Order'
            : sig.category === 'pipeline_followup'
              ? 'Tindak Lanjut Prospek Hangat yang Tertunda'
              : sig.category === 'inventory_promo'
                ? `Promosikan Produk Stok Siap: ${String(sig.metrics.productName || 'Unggulan')}`
                : 'Jalankan Kampanye Broadcast ke Kontak Aktif',
        reasoning: sig.summary,
        targetSummary: isLiveChatAction
          ? String(sig.metrics.contactName || sig.metrics.contactPhone || 'Prospek')
          : 'Segmen kontak aktif (Opt-In)',
        recommendedTiming: 'Pagi 09:00–11:00 WIB atau Sore 16:00–18:00 WIB',
        suggestedActionType: (isLiveChatAction ? 'open_live_chat' : 'create_broadcast') as
          | 'open_live_chat'
          | 'create_broadcast',
        suggestedActionPayload: isLiveChatAction
          ? {
              contactId: String(sig.metrics.contactId),
              contactName: String(sig.metrics.contactName || ''),
              contactPhone: String(sig.metrics.contactPhone || ''),
              draftMessage: `Halo Kak ${String(sig.metrics.contactName || '')}, izin follow-up terkait ketertarikan sebelumnya ya. Apakah ada yang masih ingin ditanyakan?`,
            }
          : {
              segmentMode: 'all' as const,
              draftMessage:
                '{Halo|Hai|Selamat pagi} {{name}}, kami punya info penawaran spesial minggu ini untuk Anda! Yuk cek detailnya.',
            },
        signalFingerprint: sig.fingerprint,
      };
    });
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
    await this.advisorQueue.close();
  }
}
