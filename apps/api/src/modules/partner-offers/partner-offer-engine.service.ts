import { Injectable, Logger, NotFoundException, OnModuleDestroy, Optional } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Queue } from 'bullmq';
import { and, desc, eq, ilike, or, sql } from 'drizzle-orm';
import { QUEUE_PARTNER_OFFER_SYNC } from '@crm/shared';
import { DatabaseService } from '../../database/database.service';
import {
  contacts,
  partnerOfferRecommendations,
  tenantAiProfiles,
  tenants,
  users,
  type RecommendedSkuItem,
} from '../../database/schema';
import { SysproErpClientService } from '../ai-advisor/syspro-erp-client.service';
import { LlmProviderAdapter } from '../ai-bots/llm-provider.adapter';
import { RedisService } from '../redis/redis.service';

export type AgingStatus =
  | 'CLEAR'
  | 'NEAR_DUE'
  | 'OVERDUE_31_60'
  | 'OVERDUE_61_90'
  | 'OVERDUE_90_PLUS';

export type OfferType =
  | 'RESTOCK'
  | 'CROSS_SELL'
  | 'UP_SELL'
  | 'WIN_BACK'
  | 'NEW_ARRIVAL'
  | 'SUBSTITUTION'
  | 'HOLD_AGING';

export interface ErpProductInput {
  product_code: string;
  name: string;
  category?: string;
  qty_available: number;
  base_price: number;
  is_active?: boolean;
  pricelists?: Array<{ min_qty?: number; price: number; is_active?: boolean }>;
}

export interface ErpOrderInput {
  so_number: string;
  so_date: string;
  partner_code: string;
  grand_total: number;
  items?: Array<{ product_code: string; product_name: string; qty_ordered: number }>;
}

export interface ErpAgingInput {
  partner_code: string;
  days_1_30: number;
  days_31_60: number;
  days_61_90: number;
  days_over_90: number;
  total_outstanding: number;
}

export interface EvaluatedPartnerOffer {
  erpPartnerCode: string;
  erpSalesPersonCode: string | null;
  rfmSegment: string;
  avgReorderCycleDays: number;
  daysSinceLastOrder: number;
  agingStatus: AgingStatus;
  offerType: OfferType;
  priorityScore: number;
  recommendedSkus: RecommendedSkuItem[];
  reasoningSummary: string;
  suggestedMessage: string;
}

export function evaluatePartnerOffer(params: {
  partnerCode: string;
  partnerName: string;
  salesPersonCode?: string;
  orders: ErpOrderInput[];
  aging?: ErpAgingInput;
  isDueSoon?: boolean;
  products: ErpProductInput[];
  now?: Date;
}): EvaluatedPartnerOffer {
  const now = params.now ?? new Date();
  const aging = params.aging;

  let agingStatus: AgingStatus = 'CLEAR';
  if (aging) {
    if (aging.days_over_90 > 0) agingStatus = 'OVERDUE_90_PLUS';
    else if (aging.days_61_90 > 0) agingStatus = 'OVERDUE_61_90';
    else if (aging.days_31_60 > 0) agingStatus = 'OVERDUE_31_60';
    else if (aging.days_1_30 > 0 || params.isDueSoon) agingStatus = 'NEAR_DUE';
  } else if (params.isDueSoon) {
    agingStatus = 'NEAR_DUE';
  }

  const sortedOrders = [...params.orders].sort((a, b) => a.so_date.localeCompare(b.so_date));
  const orderCount = sortedOrders.length;
  const lastOrderDate =
    orderCount > 0 ? new Date(sortedOrders[orderCount - 1].so_date) : null;
  const daysSinceLastOrder = lastOrderDate
    ? Math.max(0, Math.floor((now.getTime() - lastOrderDate.getTime()) / (24 * 60 * 60 * 1000)))
    : 90;

  let avgReorderCycleDays = 30;
  if (orderCount >= 2) {
    const firstDate = new Date(sortedOrders[0].so_date);
    const spanDays = Math.max(
      7,
      Math.floor((lastOrderDate!.getTime() - firstDate.getTime()) / (24 * 60 * 60 * 1000)),
    );
    avgReorderCycleDays = Math.max(7, Math.round(spanDays / (orderCount - 1)));
  }

  const totalRevenue = sortedOrders.reduce((s, o) => s + (o.grand_total || 0), 0);
  const rfmSegment =
    orderCount >= 4 && daysSinceLastOrder <= avgReorderCycleDays
      ? 'Champions'
      : orderCount >= 2 && daysSinceLastOrder <= avgReorderCycleDays * 1.5
        ? 'Loyal'
        : daysSinceLastOrder > avgReorderCycleDays * 2
          ? 'At Risk'
          : orderCount === 0
            ? 'Prospect'
            : 'Potential';

  // GUARDRAIL 1: Aging > 60 hari -> Wajib HOLD_AGING, kosongkan promo kredit
  if (agingStatus === 'OVERDUE_61_90' || agingStatus === 'OVERDUE_90_PLUS') {
    const outstanding = aging?.total_outstanding ?? 0;
    return {
      erpPartnerCode: params.partnerCode,
      erpSalesPersonCode: params.salesPersonCode?.trim() || null,
      rfmSegment,
      avgReorderCycleDays,
      daysSinceLastOrder,
      agingStatus,
      offerType: 'HOLD_AGING',
      priorityScore: agingStatus === 'OVERDUE_90_PLUS' ? 98 : 92,
      recommendedSkus: [],
      reasoningSummary: `Piutang menunggak ${agingStatus === 'OVERDUE_90_PLUS' ? '>90 hari' : '61–90 hari'} (total Rp ${outstanding.toLocaleString('id-ID')}). Penawaran kredit ditahan; prioritaskan penagihan atau pembayaran tunai (CBD).`,
      suggestedMessage: `Halo ${params.partnerName}, izin menginformasikan pengingat tagihan jatuh tempo sebesar Rp ${outstanding.toLocaleString('id-ID')}. Mohon konfirmasi rencana pembayarannya agar pesanan berikutnya dapat segera kami proses ya.`,
    };
  }

  // GUARDRAIL 2: Stok <= 0 dibuang dari seluruh kandidat SKU
  const inStockProducts = params.products.filter(
    (p) => p.is_active !== false && Number(p.qty_available) > 0,
  );
  const productByCode = new Map(params.products.map((p) => [p.product_code, p]));
  const inStockByCode = new Map(inStockProducts.map((p) => [p.product_code, p]));

  const skuStats = new Map<string, { qty: number; count: number; name: string }>();
  for (const o of sortedOrders) {
    for (const it of o.items ?? []) {
      const prev = skuStats.get(it.product_code) ?? { qty: 0, count: 0, name: it.product_name };
      prev.qty += it.qty_ordered || 1;
      prev.count += 1;
      skuStats.set(it.product_code, prev);
    }
  }
  const purchasedCodes = Array.from(skuStats.keys());
  const topPurchased = Array.from(skuStats.entries()).sort((a, b) => b[1].count - a[1].count);

  const toSkuItem = (p: ErpProductInput, reason: string): RecommendedSkuItem => ({
    productCode: p.product_code,
    productName: p.name,
    category: p.category,
    qtyAvailable: p.qty_available,
    basePrice: p.base_price,
    reason,
  });

  // Cek SUBSTITUTION jika SKU favorit partner stoknya 0
  if (topPurchased.length > 0) {
    const [favCode] = topPurchased[0];
    const favProd = productByCode.get(favCode);
    if (favProd && Number(favProd.qty_available) <= 0) {
      const substitutes = inStockProducts
        .filter((p) => p.product_code !== favCode && p.category && p.category === favProd.category)
        .slice(0, 3)
        .map((p) => toSkuItem(p, `Alternatif ${favProd.name} (stok siap)`));

      if (substitutes.length > 0) {
        return {
          erpPartnerCode: params.partnerCode,
          erpSalesPersonCode: params.salesPersonCode?.trim() || null,
          rfmSegment,
          avgReorderCycleDays,
          daysSinceLastOrder,
          agingStatus,
          offerType: 'SUBSTITUTION',
          priorityScore: 88,
          recommendedSkus: substitutes,
          reasoningSummary: `Produk favorit ${favProd.name} sedang kosong (stok 0). Disarankan menawarkan ${substitutes[0].productName} di kategori ${favProd.category}.`,
          suggestedMessage: `Halo ${params.partnerName}, untuk kebutuhan ${favProd.category}, saat ini ${substitutes[0].productName} tersedia siap kirim (${substitutes[0].qtyAvailable} unit). Mau kami siapkan penawarannya?`,
        };
      }
    }
  }

  // WIN_BACK (> 2x siklus)
  if (orderCount > 0 && daysSinceLastOrder > avgReorderCycleDays * 2) {
    const favInStock = topPurchased
      .map(([code]) => inStockByCode.get(code))
      .filter((p): p is ErpProductInput => Boolean(p))
      .slice(0, 3)
      .map((p) => toSkuItem(p, 'Pernah dipesan sebelumnya'));
    const picks =
      favInStock.length > 0
        ? favInStock
        : inStockProducts.slice(0, 3).map((p) => toSkuItem(p, 'Produk unggulan tersedia'));

    return {
      erpPartnerCode: params.partnerCode,
      erpSalesPersonCode: params.salesPersonCode?.trim() || null,
      rfmSegment,
      avgReorderCycleDays,
      daysSinceLastOrder,
      agingStatus,
      offerType: 'WIN_BACK',
      priorityScore: Math.min(90, 70 + Math.round(totalRevenue / 10_000_000)),
      recommendedSkus: picks,
      reasoningSummary: `Sudah ${daysSinceLastOrder} hari tidak order (melewati 2x siklus rata-rata ${avgReorderCycleDays} hari).`,
      suggestedMessage: `Halo ${params.partnerName}, sudah cukup lama tidak ada pesanan baru nih. Kebetulan stok ${picks[0]?.productName ?? 'produk unggulan'} kami sedang lengkap, ada kebutuhan minggu ini?`,
    };
  }

  // RESTOCK (80% - 120% siklus)
  if (
    orderCount > 0 &&
    daysSinceLastOrder >= Math.floor(avgReorderCycleDays * 0.8) &&
    daysSinceLastOrder <= Math.ceil(avgReorderCycleDays * 1.2)
  ) {
    const picks = topPurchased
      .map(([code]) => inStockByCode.get(code))
      .filter((p): p is ErpProductInput => Boolean(p))
      .slice(0, 3)
      .map((p) => toSkuItem(p, 'Siklus restock rutin'));

    if (picks.length > 0) {
      return {
        erpPartnerCode: params.partnerCode,
        erpSalesPersonCode: params.salesPersonCode?.trim() || null,
        rfmSegment,
        avgReorderCycleDays,
        daysSinceLastOrder,
        agingStatus,
        offerType: 'RESTOCK',
        priorityScore: 86,
        recommendedSkus: picks,
        reasoningSummary: `Memasuki jendela siklus repeat order (${daysSinceLastOrder} dari rata-rata ${avgReorderCycleDays} hari).`,
        suggestedMessage: `Halo ${params.partnerName}, mengingatkan stok ${picks[0].productName} kemungkinan sudah mulai menipis sesuai siklus belanja ${avgReorderCycleDays} hari. Mau kami jadwalkan pengiriman ulang minggu ini?`,
      };
    }
  }

  // UP_SELL (frekuensi tinggi, cek tier pricelist)
  if (orderCount >= 3 && topPurchased.length > 0) {
    const [favCode, stats] = topPurchased[0];
    const favProd = inStockByCode.get(favCode);
    const avgQty = stats.qty / Math.max(1, stats.count);
    const nextTier = (favProd?.pricelists ?? []).find(
      (pl) => pl.is_active !== false && (pl.min_qty ?? 0) > avgQty,
    );
    if (favProd && nextTier) {
      const picks = [
        toSkuItem(favProd, `Naik ke tier min. ${nextTier.min_qty} unit (Rp ${nextTier.price.toLocaleString('id-ID')})`),
      ];
      return {
        erpPartnerCode: params.partnerCode,
        erpSalesPersonCode: params.salesPersonCode?.trim() || null,
        rfmSegment,
        avgReorderCycleDays,
        daysSinceLastOrder,
        agingStatus,
        offerType: 'UP_SELL',
        priorityScore: 76,
        recommendedSkus: picks,
        reasoningSummary: `Frekuensi belanja tinggi (${orderCount}x SO); berpotensi naik ke tier harga grosir min. ${nextTier.min_qty} unit.`,
        suggestedMessage: `Halo ${params.partnerName}, untuk ${favProd.name} jika pengambilan mulai ${nextTier.min_qty} unit sudah bisa dapat harga khusus Rp ${nextTier.price.toLocaleString('id-ID')}/unit lho. Mau coba paket ini untuk order berikutnya?`,
      };
    }
  }

  // CROSS_SELL (kategori relevan belum pernah dibeli)
  const boughtCategories = new Set(
    purchasedCodes.map((c) => productByCode.get(c)?.category).filter(Boolean),
  );
  const crossCandidates = inStockProducts
    .filter(
      (p) =>
        !skuStats.has(p.product_code) &&
        (boughtCategories.size === 0 || (p.category && boughtCategories.has(p.category))),
    )
    .slice(0, 3)
    .map((p) => toSkuItem(p, 'Produk pelengkap belum pernah dibeli'));

  if (crossCandidates.length > 0 && orderCount > 0) {
    return {
      erpPartnerCode: params.partnerCode,
      erpSalesPersonCode: params.salesPersonCode?.trim() || null,
      rfmSegment,
      avgReorderCycleDays,
      daysSinceLastOrder,
      agingStatus,
      offerType: 'CROSS_SELL',
      priorityScore: 68,
      recommendedSkus: crossCandidates,
      reasoningSummary: `Partner aktif membeli kategori terkait namun belum pernah mencoba ${crossCandidates[0].productName}.`,
      suggestedMessage: `Halo ${params.partnerName}, selain produk yang biasa dipesan, kami punya ${crossCandidates[0].productName} yang sering dipasangkan bersama order rutin pelanggan lain. Mau kami kirimkan detail harganya?`,
    };
  }

  // NEW_ARRIVAL fallback
  const fallbackPicks = inStockProducts
    .slice(0, 3)
    .map((p) => toSkuItem(p, 'Produk tersedia siap kirim'));
  return {
    erpPartnerCode: params.partnerCode,
    erpSalesPersonCode: params.salesPersonCode?.trim() || null,
    rfmSegment,
    avgReorderCycleDays,
    daysSinceLastOrder,
    agingStatus,
    offerType: 'NEW_ARRIVAL',
    priorityScore: orderCount > 0 ? 55 : 45,
    recommendedSkus: fallbackPicks,
    reasoningSummary:
      fallbackPicks.length > 0
        ? `Terdapat ${fallbackPicks.length} produk siap kirim yang dapat ditawarkan ke partner.`
        : 'Belum ada produk aktif dengan stok tersedia.',
    suggestedMessage:
      fallbackPicks.length > 0
        ? `Halo ${params.partnerName}, kami ingin menginformasikan ketersediaan ${fallbackPicks[0].productName} yang siap kirim minggu ini. Ada kebutuhan pengadaan yang bisa kami bantu?`
        : '',
  };
}

@Injectable()
export class PartnerOfferEngineService implements OnModuleDestroy {
  private readonly logger = new Logger(PartnerOfferEngineService.name);
  private readonly syncQueue: Queue<{ tenantId: string }>;

  constructor(
    private readonly databaseService: DatabaseService,
    private readonly configService: ConfigService,
    private readonly sysproClient: SysproErpClientService,
    private readonly redisService: RedisService,
    @Optional() private readonly llmAdapter?: LlmProviderAdapter,
  ) {
    this.syncQueue = new Queue<{ tenantId: string }>(QUEUE_PARTNER_OFFER_SYNC, {
      connection: {
        host: this.configService.get<string>('REDIS_HOST', 'localhost'),
        port: Number(this.configService.get<string>('REDIS_PORT', '6379')),
        db: Number(this.configService.get<string>('REDIS_BULLMQ_DB', '0')),
        ...(this.configService.get<string>('REDIS_PASSWORD') ? { password: this.configService.get<string>('REDIS_PASSWORD') } : {}),
      },
      defaultJobOptions: { removeOnComplete: 100, removeOnFail: 200 },
    });
  }

  async enqueueSync(tenantId: string): Promise<void> {
    await this.syncQueue.add('sync-partner-offers', { tenantId });
  }

  async recalculateForTenant(
    tenantId: string,
    options?: { bypassCooldown?: boolean },
  ): Promise<{ skipped: boolean; reason?: string; processed: number }> {
    if (!options?.bypassCooldown) {
      const cdKey = `partner_offer_cd:${tenantId}`;
      const locked = await this.redisService.client.set(cdKey, '1', 'EX', 600, 'NX');
      if (!locked) {
        return { skipped: true, reason: 'cooldown_10m', processed: 0 };
      }
    }

    const erpStatus = await this.sysproClient.getIntegrationStatus(tenantId);
    if (!erpStatus.configured || !erpStatus.isActive) {
      return { skipped: true, reason: 'syspro_not_configured', processed: 0 };
    }

    const todayYmd = new Date().toISOString().slice(0, 10);
    const fromDate = new Date(Date.now() - 365 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);

    const [partnersRes, productsRes, ordersRes, agingRes, snapshotRes] = await Promise.all([
      this.sysproClient.fetchAllPartners(tenantId, 5),
      this.sysproClient.fetchProducts(tenantId, 5),
      this.sysproClient.fetchSalesOrders(tenantId, fromDate, 5),
      this.sysproClient.fetchArAging(tenantId, todayYmd, 5),
      this.sysproClient.fetchDailySnapshot(tenantId, todayYmd, 30),
    ]);

    if (!partnersRes.ok || partnersRes.partners.length === 0) {
      this.logger.warn(`Skipping partner offer sync for ${tenantId}: ${partnersRes.message || 'no partners'}`);
      return { skipped: true, reason: 'no_partners_or_erp_unreachable', processed: 0 };
    }

    const ordersByPartner = new Map<string, ErpOrderInput[]>();
    for (const o of ordersRes.items) {
      const list = ordersByPartner.get(o.partner_code) ?? [];
      list.push(o);
      ordersByPartner.set(o.partner_code, list);
    }

    const agingByPartner = new Map<string, ErpAgingInput>();
    for (const a of agingRes.items) {
      agingByPartner.set(a.partner_code, a);
    }

    const dueSoonSet = new Set(
      (snapshotRes.snapshot?.ar_aging_summary?.due_in_3_days ?? []).map((d) => d.partner_code),
    );

    const evaluatedList: EvaluatedPartnerOffer[] = partnersRes.partners
      .filter((p) => p.is_active !== false)
      .map((p) =>
        evaluatePartnerOffer({
          partnerCode: p.partner_code,
          partnerName: p.name,
          salesPersonCode: p.sales_person_code,
          orders: ordersByPartner.get(p.partner_code) ?? [],
          aging: agingByPartner.get(p.partner_code),
          isDueSoon: dueSoonSet.has(p.partner_code),
          products: productsRes.items,
        }),
      );

    const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);

    // Selective LLM Copywriter (maks 5 partner prioritas tinggi >= 80, non-HOLD_AGING)
    await this.polishTopOffersWithLlm(tenantId, evaluatedList);

    const cacheUpdates: Array<{ contactId: string; payload: string }> = [];

    await this.databaseService.runInTenantTransaction(tenantId, async (tx) => {
      const contactRows = await tx
        .select({
          id: contacts.id,
          erpPartnerCode: contacts.erpPartnerCode,
          tags: contacts.tags,
        })
        .from(contacts)
        .where(sql`${contacts.erpPartnerCode} IS NOT NULL`);

      const contactByPartner = new Map<string, { id: string; tags: string[] }>();
      for (const c of contactRows) {
        if (c.erpPartnerCode) {
          contactByPartner.set(c.erpPartnerCode, { id: c.id, tags: c.tags ?? [] });
        }
      }

      for (const ev of evaluatedList) {
        const matchedContact = contactByPartner.get(ev.erpPartnerCode);
        const contactId = matchedContact?.id ?? null;

        await tx
          .insert(partnerOfferRecommendations)
          .values({
            tenantId,
            contactId,
            erpPartnerCode: ev.erpPartnerCode,
            erpSalesPersonCode: ev.erpSalesPersonCode,
            rfmSegment: ev.rfmSegment,
            avgReorderCycleDays: ev.avgReorderCycleDays,
            daysSinceLastOrder: ev.daysSinceLastOrder,
            agingStatus: ev.agingStatus,
            offerType: ev.offerType,
            priorityScore: ev.priorityScore,
            recommendedSkus: ev.recommendedSkus,
            reasoningSummary: ev.reasoningSummary,
            suggestedMessage: ev.suggestedMessage,
            status: 'active',
            generatedAt: new Date(),
            expiresAt,
          })
          .onConflictDoUpdate({
            target: [
              partnerOfferRecommendations.tenantId,
              partnerOfferRecommendations.erpPartnerCode,
            ],
            set: {
              contactId,
              erpSalesPersonCode: ev.erpSalesPersonCode,
              rfmSegment: ev.rfmSegment,
              avgReorderCycleDays: ev.avgReorderCycleDays,
              daysSinceLastOrder: ev.daysSinceLastOrder,
              agingStatus: ev.agingStatus,
              offerType: ev.offerType,
              priorityScore: ev.priorityScore,
              recommendedSkus: ev.recommendedSkus,
              reasoningSummary: ev.reasoningSummary,
              suggestedMessage: ev.suggestedMessage,
              status: 'active',
              generatedAt: new Date(),
              expiresAt,
            },
          });

        // Sinkronisasi tag offer:* di contacts.tags + siapkan Redis cache
        if (matchedContact) {
          const newOfferTag = `offer:${ev.offerType.toLowerCase()}`;
          const cleanedTags = matchedContact.tags.filter((t) => !t.startsWith('offer:'));
          const nextTags = Array.from(new Set([...cleanedTags, newOfferTag]));
          await tx
            .update(contacts)
            .set({ tags: nextTags, updatedAt: new Date() })
            .where(eq(contacts.id, matchedContact.id));

          cacheUpdates.push({
            contactId: matchedContact.id,
            payload: JSON.stringify({
              offerType: ev.offerType,
              agingStatus: ev.agingStatus,
              reasoningSummary: ev.reasoningSummary,
              recommendedSkus: ev.recommendedSkus.slice(0, 3),
            }),
          });
        }
      }
    });

    for (const item of cacheUpdates) {
      await this.redisService.client.set(
        `partner_offer:${tenantId}:${item.contactId}`,
        item.payload,
        'EX',
        6 * 60 * 60,
      );
    }

    return { skipped: false, processed: evaluatedList.length };
  }

  private async polishTopOffersWithLlm(
    tenantId: string,
    evaluatedList: EvaluatedPartnerOffer[],
  ): Promise<void> {
    if (!this.llmAdapter) return;
    const candidates = evaluatedList
      .filter((e) => e.offerType !== 'HOLD_AGING' && e.priorityScore >= 80 && e.recommendedSkus.length > 0)
      .sort((a, b) => b.priorityScore - a.priorityScore)
      .slice(0, 5);
    if (candidates.length === 0) return;

    const [tenantRow, aiProfile] = await Promise.all([
      this.databaseService.db
        .select({
          encryptedAiApiKey: tenants.encryptedAiApiKey,
          aiApiKeys: tenants.aiApiKeys,
          quotas: tenants.quotas,
        })
        .from(tenants)
        .where(eq(tenants.id, tenantId))
        .limit(1)
        .then((r) => r[0]),
      this.databaseService.runInTenantTransaction(tenantId, (tx) =>
        tx.select().from(tenantAiProfiles).limit(1).then((r) => r[0]),
      ),
    ]);

    const hasKey = Boolean(
      tenantRow?.encryptedAiApiKey || (tenantRow?.aiApiKeys ?? []).some((k) => k.isActive),
    );
    if (!hasKey) return;

    const monthKey = new Date().toISOString().slice(0, 7);
    const usedTokens = Number(
      (await this.redisService.client.get(`ai_tokens:${tenantId}:${monthKey}`)) || '0',
    );
    const limitTokens = tenantRow?.quotas?.monthlyAiTokens ?? 500000;
    if (usedTokens >= limitTokens) return;

    try {
      const res = await this.llmAdapter.generate({
        tenantId,
        modelName: 'gemini-3.5-flash-lite',
        systemPrompt: [
          'Anda adalah copywriter WhatsApp B2B/B2C profesional di Indonesia.',
          `Gaya bahasa: ${aiProfile?.brandTone || 'warm'}.`,
          aiProfile?.businessGuardrails ? `Batasan wajib: ${aiProfile.businessGuardrails}` : '',
          'Kembalikan JSON array valid: [{"erpPartnerCode":"...","message":"..."}] berisi pesan WhatsApp singkat (2-3 kalimat, ramah, tidak kaku) untuk masing-masing partner.',
        ]
          .filter(Boolean)
          .join('\n'),
        userMessage: JSON.stringify(
          candidates.map((c) => ({
            erpPartnerCode: c.erpPartnerCode,
            offerType: c.offerType,
            reasoningSummary: c.reasoningSummary,
            topProduct: c.recommendedSkus[0]?.productName,
            qtyAvailable: c.recommendedSkus[0]?.qtyAvailable,
          })),
        ),
      });
      const cleaned = (res.text || '').replace(/```json|```/gi, '').trim();
      const parsed = JSON.parse(cleaned) as Array<{ erpPartnerCode?: string; message?: string }>;
      if (Array.isArray(parsed)) {
        const byCode = new Map(parsed.map((p) => [p.erpPartnerCode, p.message]));
        for (const c of candidates) {
          const polished = byCode.get(c.erpPartnerCode);
          if (polished && polished.trim().length > 10) {
            c.suggestedMessage = polished.trim();
          }
        }
      }
    } catch {
      // Fallback ke template deterministik bila LLM gagal atau format tidak valid
    }
  }

  async getBotSalesOfferContext(
    tenantId: string,
    contactId: string,
  ): Promise<{ offerType: string; agingStatus: string; contextBlock: string } | null> {
    if (!contactId) return null;
    const cacheKey = `partner_offer:${tenantId}:${contactId}`;
    let data: {
      offerType: string;
      agingStatus: string;
      reasoningSummary: string | null;
      recommendedSkus: RecommendedSkuItem[];
    } | null = null;

    const cached = await this.redisService.client.get(cacheKey);
    if (cached) {
      try {
        data = JSON.parse(cached);
      } catch {
        data = null;
      }
    }

    if (!data) {
      const [row] = await this.databaseService.runInTenantTransaction(tenantId, (tx) =>
        tx
          .select()
          .from(partnerOfferRecommendations)
          .where(
            and(
              eq(partnerOfferRecommendations.contactId, contactId),
              eq(partnerOfferRecommendations.status, 'active'),
            ),
          )
          .limit(1),
      );
      if (!row) return null;
      data = {
        offerType: row.offerType,
        agingStatus: row.agingStatus,
        reasoningSummary: row.reasoningSummary,
        recommendedSkus: (row.recommendedSkus ?? []).slice(0, 3),
      };
      await this.redisService.client.set(cacheKey, JSON.stringify(data), 'EX', 6 * 60 * 60);
    }

    const skuLines = data.recommendedSkus
      .slice(0, 3)
      .map(
        (s) =>
          `- ${s.productName} (${s.productCode}) | Stok: ${s.qtyAvailable} | Harga: Rp ${s.basePrice.toLocaleString('id-ID')}${s.reason ? ` (${s.reason})` : ''}`,
      )
      .join('\n');

    const lines = [
      '## Konteks Penawaran Partner (SYSPRO ERP)',
      `- Jenis Peluang: ${data.offerType} | Status Piutang: ${data.agingStatus}`,
      data.reasoningSummary ? `- Analisa: ${data.reasoningSummary}` : '',
      skuLines ? `- Produk Disarankan:\n${skuLines}` : '',
      data.offerType === 'HOLD_AGING'
        ? '- INSTRUKSI WAJIB: Partner sedang memiliki tunggakan piutang >60 hari. DILARANG menawarkan pembayaran tempo/kredit. Jika partner meminta order kredit/tempo baru, segera alihkan ke admin manusia (Human Handover).'
        : '- Tawarkan produk di atas secara natural jika relevan dengan kebutuhan partner.',
    ].filter(Boolean);

    return {
      offerType: data.offerType,
      agingStatus: data.agingStatus,
      contextBlock: lines.join('\n'),
    };
  }

  async getTopOffersForSales(tenantId: string, erpSalesPersonCode: string, limit = 5) {
    const code = erpSalesPersonCode.trim();
    if (!code) return [];
    return this.databaseService.runInTenantTransaction(tenantId, (tx) =>
      tx
        .select({
          erpPartnerCode: partnerOfferRecommendations.erpPartnerCode,
          contactName: contacts.name,
          offerType: partnerOfferRecommendations.offerType,
          agingStatus: partnerOfferRecommendations.agingStatus,
          priorityScore: partnerOfferRecommendations.priorityScore,
          recommendedSkus: partnerOfferRecommendations.recommendedSkus,
          reasoningSummary: partnerOfferRecommendations.reasoningSummary,
        })
        .from(partnerOfferRecommendations)
        .leftJoin(contacts, eq(partnerOfferRecommendations.contactId, contacts.id))
        .where(
          and(
            eq(partnerOfferRecommendations.erpSalesPersonCode, code),
            eq(partnerOfferRecommendations.status, 'active'),
          ),
        )
        .orderBy(desc(partnerOfferRecommendations.priorityScore))
        .limit(limit),
    );
  }

  private async resolveSalesFilterCode(
    tenantId: string,
    user?: { sub: string; role: string },
  ): Promise<string | null | undefined> {
    if (!user || user.role !== 'agent') return undefined;
    const [u] = await this.databaseService.runInTenantTransaction(tenantId, (tx) =>
      tx
        .select({ erpSalesPersonCode: users.erpSalesPersonCode })
        .from(users)
        .where(eq(users.id, user.sub))
        .limit(1),
    );
    return u?.erpSalesPersonCode?.trim() || null;
  }

  async listOffers(
    tenantId: string,
    user: { sub: string; role: string } | undefined,
    query: {
      offerType?: string;
      agingStatus?: string;
      search?: string;
      status?: string;
      page?: number;
      limit?: number;
    },
  ) {
    const salesCodeFilter = await this.resolveSalesFilterCode(tenantId, user);
    if (salesCodeFilter === null) {
      return {
        items: [],
        total: 0,
        kpis: { restock: 0, crossSell: 0, winBack: 0, holdAging: 0 },
      };
    }

    const page = Math.max(1, Number(query.page) || 1);
    const limit = Math.min(100, Math.max(1, Number(query.limit) || 25));
    const offset = (page - 1) * limit;

    return this.databaseService.runInTenantTransaction(tenantId, async (tx) => {
      const baseConds = [eq(partnerOfferRecommendations.status, query.status || 'active')];
      if (salesCodeFilter !== undefined) {
        baseConds.push(eq(partnerOfferRecommendations.erpSalesPersonCode, salesCodeFilter));
      }

      const allActive = await tx
        .select({ offerType: partnerOfferRecommendations.offerType })
        .from(partnerOfferRecommendations)
        .where(and(...baseConds));

      const kpis = {
        restock: allActive.filter((r) => r.offerType === 'RESTOCK').length,
        crossSell: allActive.filter((r) => r.offerType === 'CROSS_SELL').length,
        winBack: allActive.filter((r) => r.offerType === 'WIN_BACK').length,
        holdAging: allActive.filter((r) => r.offerType === 'HOLD_AGING').length,
      };

      const filterConds = [...baseConds];
      if (query.offerType) {
        filterConds.push(eq(partnerOfferRecommendations.offerType, query.offerType));
      }
      if (query.agingStatus) {
        filterConds.push(eq(partnerOfferRecommendations.agingStatus, query.agingStatus));
      }
      if (query.search?.trim()) {
        const pattern = `%${query.search.trim()}%`;
        filterConds.push(
          or(
            ilike(partnerOfferRecommendations.erpPartnerCode, pattern),
            ilike(contacts.name, pattern),
            ilike(contacts.phone, pattern),
          )!,
        );
      }

      const rows = await tx
        .select({
          id: partnerOfferRecommendations.id,
          contactId: partnerOfferRecommendations.contactId,
          contactName: contacts.name,
          contactPhone: contacts.phone,
          erpPartnerCode: partnerOfferRecommendations.erpPartnerCode,
          erpSalesPersonCode: partnerOfferRecommendations.erpSalesPersonCode,
          rfmSegment: partnerOfferRecommendations.rfmSegment,
          avgReorderCycleDays: partnerOfferRecommendations.avgReorderCycleDays,
          daysSinceLastOrder: partnerOfferRecommendations.daysSinceLastOrder,
          agingStatus: partnerOfferRecommendations.agingStatus,
          offerType: partnerOfferRecommendations.offerType,
          priorityScore: partnerOfferRecommendations.priorityScore,
          recommendedSkus: partnerOfferRecommendations.recommendedSkus,
          reasoningSummary: partnerOfferRecommendations.reasoningSummary,
          suggestedMessage: partnerOfferRecommendations.suggestedMessage,
          status: partnerOfferRecommendations.status,
          generatedAt: partnerOfferRecommendations.generatedAt,
          expiresAt: partnerOfferRecommendations.expiresAt,
        })
        .from(partnerOfferRecommendations)
        .leftJoin(contacts, eq(partnerOfferRecommendations.contactId, contacts.id))
        .where(and(...filterConds))
        .orderBy(desc(partnerOfferRecommendations.priorityScore))
        .limit(limit)
        .offset(offset);

      return { items: rows, total: allActive.length, kpis };
    });
  }

  async getByContactId(
    tenantId: string,
    user: { sub: string; role: string } | undefined,
    contactId: string,
  ) {
    const salesCodeFilter = await this.resolveSalesFilterCode(tenantId, user);
    if (salesCodeFilter === null) return null;

    return this.databaseService.runInTenantTransaction(tenantId, async (tx) => {
      const conds = [eq(partnerOfferRecommendations.contactId, contactId)];
      if (salesCodeFilter !== undefined) {
        conds.push(eq(partnerOfferRecommendations.erpSalesPersonCode, salesCodeFilter));
      }
      const [row] = await tx
        .select()
        .from(partnerOfferRecommendations)
        .where(and(...conds))
        .orderBy(desc(partnerOfferRecommendations.generatedAt))
        .limit(1);
      return row ?? null;
    });
  }

  async updateStatus(
    tenantId: string,
    user: { sub: string; role: string } | undefined,
    id: string,
    status: 'sent' | 'converted' | 'dismissed',
  ) {
    const salesCodeFilter = await this.resolveSalesFilterCode(tenantId, user);
    if (salesCodeFilter === null) {
      throw new NotFoundException('Rekomendasi penawaran tidak ditemukan.');
    }

    const updated = await this.databaseService.runInTenantTransaction(tenantId, async (tx) => {
      const conds = [eq(partnerOfferRecommendations.id, id)];
      if (salesCodeFilter !== undefined) {
        conds.push(eq(partnerOfferRecommendations.erpSalesPersonCode, salesCodeFilter));
      }
      const [row] = await tx
        .update(partnerOfferRecommendations)
        .set({ status })
        .where(and(...conds))
        .returning();
      if (!row) throw new NotFoundException('Rekomendasi penawaran tidak ditemukan.');
      return row;
    });

    if (updated.contactId) {
      await this.redisService.client.del(`partner_offer:${tenantId}:${updated.contactId}`);
    }
    return updated;
  }

  async onModuleDestroy(): Promise<void> {
    await this.syncQueue.close();
  }
}
