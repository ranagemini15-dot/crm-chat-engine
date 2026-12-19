import { Injectable } from '@nestjs/common';
import { and, desc, eq, gte, lt, notInArray, sql } from 'drizzle-orm';
import { DatabaseService } from '../../database/database.service';
import {
  aiRecommendations,
  broadcastCampaigns,
  commerceOrders,
  commerceProducts,
  contacts,
  conversations,
  messages,
  salesDeals,
  waChannels,
} from '../../database/schema';
import { type SysproDailySnapshot, SysproErpClientService } from './syspro-erp-client.service';

export interface CrmSignal {
  category:
    | 'campaign'
    | 'customer_maintenance'
    | 'pipeline_followup'
    | 'inventory_promo'
    | 'shipment_proactive'
    | 'ar_collection'
    | 'stock_promo';
  priority: 'high' | 'medium' | 'low';
  targetRole: 'manager' | 'spv' | 'sales';
  erpSalesPersonCode?: string;
  dataSourceBadges: string[];
  fingerprint: string;
  summary: string;
  metrics: Record<string, unknown>;
}

export interface OmnichannelCrmSummary {
  channels24h: Array<{ channelType: string; messageCount: number; conversationCount: number }>;
  channels7d: Array<{ channelType: string; messageCount: number; conversationCount: number }>;
  handoverCount24h: number;
  topIntentTopics: Array<{ topic: string; count: number }>;
  staleDealsCount: number;
  optInContactsCount: number;
  recentBroadcastCount7d: number;
}

export interface DualSourceCollectionResult {
  signals: CrmSignal[];
  excludedHighRiskPartnerCodes: string[];
  crmSummary: OmnichannelCrmSummary;
  sysproConfigured: boolean;
  sysproReachable: boolean;
  sysproSnapshot: SysproDailySnapshot | null;
}

@Injectable()
export class AiSignalEngineService {
  constructor(
    private readonly databaseService: DatabaseService,
    private readonly sysproClient: SysproErpClientService,
  ) {}

  async collectSignals(
    tenantId: string,
    profile: { reorderCycleDays: number; priorityGoals: string[] },
  ): Promise<CrmSignal[]> {
    const res = await this.collectDualSource(tenantId, profile);
    return res.signals;
  }

  async collectDualSource(
    tenantId: string,
    profile: { reorderCycleDays: number; priorityGoals: string[] },
    dateYmd = new Date().toISOString().slice(0, 10),
  ): Promise<DualSourceCollectionResult> {
    const cycleDays = Math.max(1, profile.reorderCycleDays || 30);
    const cutoff24h = new Date(Date.now() - 24 * 60 * 60 * 1000);
    const cutoffCycleDate = new Date(Date.now() - cycleDays * 24 * 60 * 60 * 1000);
    const cutoff3Days = new Date(Date.now() - 3 * 24 * 60 * 60 * 1000);
    const cutoff7Days = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000);
    const weekBucket = dateYmd.slice(0, 7);

    // 1. Sumber 1: SYSPRO Web ERP (graceful degradation jika belum terhubung / offline)
    const sysproResult = await this.sysproClient.fetchDailySnapshot(tenantId, dateYmd, 30);
    const syspro = sysproResult.snapshot;

    // Partner dengan aging >90 atau 61-90 wajib dikecualikan dari promo kredit
    const excludedHighRiskPartnerCodes = Array.from(
      new Set(
        (syspro?.ar_aging_summary?.high_risk_partners ?? [])
          .filter((p) => p.days_over_90 > 0 || p.days_61_90 > 0)
          .map((p) => p.partner_code)
          .filter(Boolean),
      ),
    );
    const excludedSet = new Set(excludedHighRiskPartnerCodes);

    // 2. Sumber 2: Agregasi Omnichannel CRM (SQL murni, 0 token)
    return this.databaseService.runInTenantTransaction(tenantId, async (tx) => {
      const [
        recentFingerprintsRows,
        channels24hRows,
        channels7dRows,
        handoverRow,
        topicRows,
        staleDeals,
        warmIdleChats,
        maintenanceCandidates,
        optInCountRow,
        recentCampaignRow,
        highStockProductRows,
        recentOrdersCountRow,
      ] = await Promise.all([
        tx
          .select({ signalFingerprint: aiRecommendations.signalFingerprint })
          .from(aiRecommendations)
          .where(gte(aiRecommendations.createdAt, cutoff7Days)),
        tx
          .select({
            channelType: waChannels.engineType,
            messageCount: sql<number>`count(${messages.id})::int`,
            conversationCount: sql<number>`count(distinct ${conversations.id})::int`,
          })
          .from(messages)
          .innerJoin(conversations, eq(messages.conversationId, conversations.id))
          .innerJoin(waChannels, eq(conversations.channelId, waChannels.id))
          .where(gte(messages.createdAt, cutoff24h))
          .groupBy(waChannels.engineType),
        tx
          .select({
            channelType: waChannels.engineType,
            messageCount: sql<number>`count(${messages.id})::int`,
            conversationCount: sql<number>`count(distinct ${conversations.id})::int`,
          })
          .from(messages)
          .innerJoin(conversations, eq(messages.conversationId, conversations.id))
          .innerJoin(waChannels, eq(conversations.channelId, waChannels.id))
          .where(gte(messages.createdAt, cutoff7Days))
          .groupBy(waChannels.engineType),
        tx
          .select({ count: sql<number>`count(*)::int` })
          .from(conversations)
          .where(
            and(
              eq(conversations.activeHandler, 'human'),
              gte(conversations.updatedAt, cutoff24h),
            ),
          ),
        tx
          .select({
            topic: conversations.buyingIntentTopic,
            count: sql<number>`count(*)::int`,
          })
          .from(conversations)
          .where(
            and(
              sql`${conversations.buyingIntentTopic} IS NOT NULL`,
              gte(conversations.updatedAt, cutoff7Days),
            ),
          )
          .groupBy(conversations.buyingIntentTopic)
          .orderBy(desc(sql`count(*)`))
          .limit(5),
        tx
          .select({
            dealId: salesDeals.id,
            title: salesDeals.title,
            stage: salesDeals.stage,
            valueAmount: salesDeals.valueAmount,
            contactId: contacts.id,
            contactName: contacts.name,
            contactPhone: contacts.phone,
            erpPartnerCode: contacts.erpPartnerCode,
            erpSalesPersonCode: contacts.erpSalesPersonCode,
          })
          .from(salesDeals)
          .innerJoin(contacts, eq(salesDeals.contactId, contacts.id))
          .where(
            and(
              notInArray(salesDeals.stage, ['won', 'lost']),
              lt(salesDeals.updatedAt, cutoff3Days),
            ),
          )
          .orderBy(desc(salesDeals.valueAmount))
          .limit(5),
        tx
          .select({
            convId: conversations.id,
            contactId: contacts.id,
            contactName: contacts.name,
            contactPhone: contacts.phone,
            leadScore: contacts.leadScore,
            channelType: waChannels.engineType,
          })
          .from(conversations)
          .innerJoin(contacts, eq(conversations.contactId, contacts.id))
          .innerJoin(waChannels, eq(conversations.channelId, waChannels.id))
          .where(and(gte(contacts.leadScore, 40), lt(conversations.lastMessageAt, cutoff3Days)))
          .limit(5),
        tx
          .select({
            id: contacts.id,
            name: contacts.name,
            phone: contacts.phone,
            leadScore: contacts.leadScore,
            erpPartnerCode: contacts.erpPartnerCode,
            erpSalesPersonCode: contacts.erpSalesPersonCode,
          })
          .from(contacts)
          .where(and(eq(contacts.optInBroadcast, true), lt(contacts.updatedAt, cutoffCycleDate)))
          .orderBy(desc(contacts.leadScore))
          .limit(10),
        tx
          .select({ count: sql<number>`count(*)::int` })
          .from(contacts)
          .where(eq(contacts.optInBroadcast, true)),
        tx
          .select({ id: broadcastCampaigns.id })
          .from(broadcastCampaigns)
          .where(gte(broadcastCampaigns.createdAt, cutoff7Days)),
        tx
          .select({
            id: commerceProducts.id,
            name: commerceProducts.name,
            stock: commerceProducts.stockQty,
            price: commerceProducts.priceAmount,
          })
          .from(commerceProducts)
          .where(and(eq(commerceProducts.isActive, true), gte(commerceProducts.stockQty, 15)))
          .orderBy(desc(commerceProducts.stockQty))
          .limit(1),
        tx
          .select({ count: sql<number>`count(*)::int` })
          .from(commerceOrders)
          .where(gte(commerceOrders.createdAt, cutoff7Days)),
      ]);

      const seenFingerprints = new Set(recentFingerprintsRows.map((r) => r.signalFingerprint));
      const signals: CrmSignal[] = [];

      const activeChannelBadges = Array.from(
        new Set(
          channels7dRows.map((c) =>
            c.channelType === 'TELEGRAM'
              ? 'CRM_TELEGRAM'
              : c.channelType === 'WEB_CHAT'
                ? 'CRM_WEBCHAT'
                : 'CRM_WHATSAPP',
          ),
        ),
      );
      if (activeChannelBadges.length === 0) activeChannelBadges.push('CRM_WHATSAPP');

      const crmSummary: OmnichannelCrmSummary = {
        channels24h: channels24hRows,
        channels7d: channels7dRows,
        handoverCount24h: handoverRow[0]?.count ?? 0,
        topIntentTopics: topicRows
          .filter((t): t is { topic: string; count: number } => Boolean(t.topic))
          .map((t) => ({ topic: t.topic, count: t.count })),
        staleDealsCount: staleDeals.length,
        optInContactsCount: optInCountRow[0]?.count ?? 0,
        recentBroadcastCount7d: recentCampaignRow.length,
      };

      // --- KORELASI LINTAS SUMBER (SYSPRO × CRM) ---

      // A. Pengiriman SYSPRO (delayed/partial) -> Proactive Maintenance ke Sales/SPV
      if (syspro && syspro.shipment_alerts.length > 0) {
        const alert = syspro.shipment_alerts[0];
        const fp = `syspro_shipment_${alert.shipment_number}`;
        if (!seenFingerprints.has(fp)) {
          signals.push({
            category: 'shipment_proactive',
            priority: alert.delay_days >= 2 ? 'high' : 'medium',
            targetRole: alert.sales_person_code ? 'sales' : 'spv',
            erpSalesPersonCode: alert.sales_person_code || undefined,
            dataSourceBadges: ['SYSPRO_SHIPMENT', ...activeChannelBadges.slice(0, 1)],
            fingerprint: fp,
            summary: `${syspro.shipment_alerts.length} pengiriman SYSPRO berstatus ${alert.delivery_status} (contoh: ${alert.partner_name}, terlambat ${alert.delay_days} hari). Segera hubungi proaktif sebelum komplain masuk.`,
            metrics: {
              totalShipmentAlerts: syspro.shipment_alerts.length,
              shipmentNumber: alert.shipment_number,
              soNumber: alert.so_number,
              partnerCode: alert.partner_code,
              partnerName: alert.partner_name,
              salesPersonCode: alert.sales_person_code,
              delayDays: alert.delay_days,
            },
          });
        }
      }

      // B. Aging Piutang Tinggi SYSPRO (61-90 & >90 hari) -> AR Collection SPV/Sales (dan dikecualikan dari promo)
      const highRiskPartners = syspro?.ar_aging_summary?.high_risk_partners ?? [];
      if (highRiskPartners.length > 0) {
        const topRisk = highRiskPartners[0];
        const fp = `syspro_ar_highrisk_${topRisk.partner_code}_${weekBucket}`;
        if (!seenFingerprints.has(fp)) {
          signals.push({
            category: 'ar_collection',
            priority: topRisk.days_over_90 > 0 ? 'high' : 'medium',
            targetRole: 'spv',
            erpSalesPersonCode: topRisk.sales_person_code || undefined,
            dataSourceBadges: ['SYSPRO_AGING', 'CRM_WHATSAPP'],
            fingerprint: fp,
            summary: `${highRiskPartners.length} partner memiliki piutang risiko tinggi (61-90 / >90 hari), termasuk ${topRisk.partner_name} (outstanding Rp ${topRisk.total_outstanding.toLocaleString('id-ID')}). Dikecualikan otomatis dari broadcast promo kredit.`,
            metrics: {
              highRiskCount: highRiskPartners.length,
              partnerCode: topRisk.partner_code,
              partnerName: topRisk.partner_name,
              salesPersonCode: topRisk.sales_person_code,
              totalOutstanding: topRisk.total_outstanding,
              daysOver90: topRisk.days_over_90,
              dueIn3DaysCount: syspro?.ar_aging_summary?.due_in_3_days?.length ?? 0,
            },
          });
        }
      }

      // C. Stok SYSPRO × Minat Chat CRM
      const lowStock = syspro?.stock_health?.low_or_out_of_stock ?? [];
      const slowStock = syspro?.stock_health?.slow_or_dead_stock ?? [];
      if (lowStock.length > 0) {
        const topLow = lowStock[0];
        const fp = `syspro_low_stock_${topLow.product_code}_${weekBucket}`;
        if (!seenFingerprints.has(fp)) {
          signals.push({
            category: 'stock_promo',
            priority: topLow.qty_available <= 0 ? 'high' : 'medium',
            targetRole: 'manager',
            dataSourceBadges: ['SYSPRO_STOCK', ...activeChannelBadges],
            fingerprint: fp,
            summary: `${lowStock.length} produk di SYSPRO menipis/habis (${topLow.product_name}: sisa ${topLow.qty_available}, terjual 30h: ${topLow.sold_window_qty}). Koordinasikan restock & arahkan Bot Sales tawarkan produk alternatif.`,
            metrics: {
              lowStockCount: lowStock.length,
              productCode: topLow.product_code,
              productName: topLow.product_name,
              qtyAvailable: topLow.qty_available,
              topChatTopics: crmSummary.topIntentTopics,
            },
          });
        }
      } else if (slowStock.length > 0 && crmSummary.optInContactsCount > 0) {
        const topSlow = slowStock[0];
        const fp = `syspro_slow_stock_${topSlow.product_code}_${weekBucket}`;
        if (!seenFingerprints.has(fp)) {
          signals.push({
            category: 'stock_promo',
            priority: 'medium',
            targetRole: 'manager',
            dataSourceBadges: ['SYSPRO_STOCK', 'CRM_WHATSAPP'],
            fingerprint: fp,
            summary: `Produk "${topSlow.product_name}" stok tersedia ${topSlow.qty_available} unit (perputaran lambat di SYSPRO). Potensial dijadikan Campaign Broadcast (kecuali ${excludedHighRiskPartnerCodes.length} partner piutang macet).`,
            metrics: {
              productCode: topSlow.product_code,
              productName: topSlow.product_name,
              qtyAvailable: topSlow.qty_available,
              optInContactsCount: crmSummary.optInContactsCount,
              excludedHighRiskCount: excludedHighRiskPartnerCodes.length,
            },
          });
        }
      }

      // D. Siklus Reorder SYSPRO (atau Fallback CRM) × Keheningan Chat
      const sysproReorders = (syspro?.customer_reorder_signals ?? []).filter(
        (r) => !excludedSet.has(r.partner_code),
      );
      if (sysproReorders.length > 0) {
        const topReorder = sysproReorders[0];
        const fp = `syspro_reorder_${topReorder.partner_code}_${weekBucket}`;
        if (!seenFingerprints.has(fp)) {
          signals.push({
            category: 'customer_maintenance',
            priority: 'high',
            targetRole: 'sales',
            erpSalesPersonCode: topReorder.sales_person_code || undefined,
            dataSourceBadges: ['SYSPRO_SO', ...activeChannelBadges],
            fingerprint: fp,
            summary: `${sysproReorders.length} partner rutin di SYSPRO melewati jeda reorder (${topReorder.partner_name} sudah ${topReorder.days_since_last_order} hari sejak SO terakhir).`,
            metrics: {
              count: sysproReorders.length,
              partnerCode: topReorder.partner_code,
              partnerName: topReorder.partner_name,
              salesPersonCode: topReorder.sales_person_code,
              daysSinceLastOrder: topReorder.days_since_last_order,
              avgReorderDays: topReorder.avg_reorder_days,
            },
          });
        }
      } else {
        const safeMaintenance = maintenanceCandidates.filter(
          (c) => !c.erpPartnerCode || !excludedSet.has(c.erpPartnerCode),
        );
        if (safeMaintenance.length > 0) {
          const fp = `churn_cycle_${cycleDays}d_${weekBucket}`;
          if (!seenFingerprints.has(fp)) {
            const topContact = safeMaintenance[0];
            signals.push({
              category: 'customer_maintenance',
              priority: 'high',
              targetRole: topContact.erpSalesPersonCode ? 'sales' : 'manager',
              erpSalesPersonCode: topContact.erpSalesPersonCode || undefined,
              dataSourceBadges: activeChannelBadges,
              fingerprint: fp,
              summary: `${safeMaintenance.length} pelanggan aktif melewati siklus repeat order ${cycleDays} hari tanpa interaksi.`,
              metrics: {
                count: safeMaintenance.length,
                reorderCycleDays: cycleDays,
                topContactId: topContact.id,
                topContactName: topContact.name || topContact.phone,
                topContactPhone: topContact.phone,
              },
            });
          }
        }
      }

      // E. Pipeline Macet CRM (> 3 hari)
      const safeStaleDeals = staleDeals.filter(
        (d) => !d.erpPartnerCode || !excludedSet.has(d.erpPartnerCode),
      );
      if (safeStaleDeals.length > 0 && signals.length < 5) {
        const leadDeal = safeStaleDeals[0];
        const fp = `stale_pipeline_${leadDeal.dealId}`;
        if (!seenFingerprints.has(fp)) {
          signals.push({
            category: 'pipeline_followup',
            priority: 'high',
            targetRole: leadDeal.erpSalesPersonCode ? 'sales' : 'spv',
            erpSalesPersonCode: leadDeal.erpSalesPersonCode || undefined,
            dataSourceBadges: activeChannelBadges,
            fingerprint: fp,
            summary: `${safeStaleDeals.length} prospek pipeline terbuka belum di-follow-up > 3 hari (terbesar: ${leadDeal.title}).`,
            metrics: {
              staleDealsCount: safeStaleDeals.length,
              topDealTitle: leadDeal.title,
              topDealValue: leadDeal.valueAmount,
              contactId: leadDeal.contactId,
              contactName: leadDeal.contactName || leadDeal.contactPhone,
              contactPhone: leadDeal.contactPhone,
            },
          });
        }
      }

      // F. Chat Hangat Idle > 3 hari
      if (warmIdleChats.length > 0 && signals.length < 5) {
        const top = warmIdleChats[0];
        const fp = `warm_idle_${top.contactId}_${weekBucket}`;
        if (!seenFingerprints.has(fp)) {
          signals.push({
            category: 'pipeline_followup',
            priority: 'medium',
            targetRole: 'sales',
            dataSourceBadges: [
              top.channelType === 'TELEGRAM' ? 'CRM_TELEGRAM' : 'CRM_WHATSAPP',
            ],
            fingerprint: fp,
            summary: `${warmIdleChats.length} kontak hangat (skor >= 40) belum dihubungi lagi dalam 3+ hari.`,
            metrics: {
              count: warmIdleChats.length,
              contactId: top.contactId,
              contactName: top.contactName || top.contactPhone,
              contactPhone: top.contactPhone,
              leadScore: top.leadScore,
            },
          });
        }
      }

      // G. Momentum Campaign / Produk Commerce lokal jika SYSPRO tidak aktif
      if (crmSummary.optInContactsCount > 0 && crmSummary.recentBroadcastCount7d === 0 && signals.length < 5) {
        const fp = `campaign_momentum_${weekBucket}`;
        if (!seenFingerprints.has(fp)) {
          signals.push({
            category: 'campaign',
            priority: 'medium',
            targetRole: 'manager',
            dataSourceBadges: ['CRM_WHATSAPP'],
            fingerprint: fp,
            summary: `Terdapat ${crmSummary.optInContactsCount} kontak aktif (opt-in) dan belum ada broadcast kampanye dalam 7 hari terakhir.`,
            metrics: {
              optInCount: crmSummary.optInContactsCount,
              excludedHighRiskCount: excludedHighRiskPartnerCodes.length,
            },
          });
        }
      }

      if (highStockProductRows[0] && crmSummary.optInContactsCount > 0 && signals.length < 5 && !syspro) {
        const prod = highStockProductRows[0];
        const fp = `inventory_promo_${prod.id}_${weekBucket}`;
        if (!seenFingerprints.has(fp)) {
          signals.push({
            category: 'inventory_promo',
            priority: (recentOrdersCountRow[0]?.count ?? 0) === 0 ? 'high' : 'low',
            targetRole: 'manager',
            dataSourceBadges: ['CRM_COMMERCE', 'CRM_WHATSAPP'],
            fingerprint: fp,
            summary: `Produk "${prod.name}" memiliki stok ${prod.stock} unit siap dipromosikan ke kontak opt-in.`,
            metrics: {
              productName: prod.name,
              stock: prod.stock,
              price: prod.price,
              optInCount: crmSummary.optInContactsCount,
            },
          });
        }
      }

      return {
        signals: signals.slice(0, 5),
        excludedHighRiskPartnerCodes,
        crmSummary,
        sysproConfigured: sysproResult.configured,
        sysproReachable: sysproResult.reachable,
        sysproSnapshot: syspro,
      };
    });
  }
}
