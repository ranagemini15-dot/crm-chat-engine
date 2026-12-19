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
  salesDeals,
} from '../../database/schema';

export interface CrmSignal {
  category: 'campaign' | 'customer_maintenance' | 'pipeline_followup' | 'inventory_promo';
  priority: 'high' | 'medium' | 'low';
  fingerprint: string;
  summary: string;
  metrics: Record<string, unknown>;
}

@Injectable()
export class AiSignalEngineService {
  constructor(private readonly databaseService: DatabaseService) {}

  async collectSignals(
    tenantId: string,
    profile: { reorderCycleDays: number; priorityGoals: string[] },
  ): Promise<CrmSignal[]> {
    const cycleDays = Math.max(1, profile.reorderCycleDays || 30);
    const cutoffCycleDate = new Date(Date.now() - cycleDays * 24 * 60 * 60 * 1000);
    const cutoff3Days = new Date(Date.now() - 3 * 24 * 60 * 60 * 1000);
    const cutoff7Days = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000);
    const weekBucket = new Date().toISOString().slice(0, 10);

    return this.databaseService.runInTenantTransaction(tenantId, async (tx) => {
      const recentFingerprintsRows = await tx
        .select({ signalFingerprint: aiRecommendations.signalFingerprint })
        .from(aiRecommendations)
        .where(gte(aiRecommendations.createdAt, cutoff7Days));

      const seenFingerprints = new Set(recentFingerprintsRows.map((r) => r.signalFingerprint));
      const signals: CrmSignal[] = [];

      // 1. Maintenance Pelanggan / Risiko Churn (Opt-in contacts melewati siklus reorder)
      const maintenanceCandidates = await tx
        .select({
          id: contacts.id,
          name: contacts.name,
          phone: contacts.phone,
          leadScore: contacts.leadScore,
          tags: contacts.tags,
        })
        .from(contacts)
        .where(
          and(
            eq(contacts.optInBroadcast, true),
            lt(contacts.updatedAt, cutoffCycleDate),
          ),
        )
        .orderBy(desc(contacts.leadScore))
        .limit(10);

      if (maintenanceCandidates.length > 0) {
        const fp = `churn_cycle_${cycleDays}d_${weekBucket.slice(0, 7)}`;
        if (!seenFingerprints.has(fp)) {
          const topContact = maintenanceCandidates[0];
          signals.push({
            category: 'customer_maintenance',
            priority: 'high',
            fingerprint: fp,
            summary: `${maintenanceCandidates.length} pelanggan aktif melewati siklus repeat order ${cycleDays} hari tanpa interaksi.`,
            metrics: {
              count: maintenanceCandidates.length,
              reorderCycleDays: cycleDays,
              topContactId: topContact.id,
              topContactName: topContact.name || topContact.phone,
              topContactPhone: topContact.phone,
            },
          });
        }
      }

      // 2. Pipeline / Prospek Macet (> 3 hari tanpa tindak lanjut)
      const staleDeals = await tx
        .select({
          dealId: salesDeals.id,
          title: salesDeals.title,
          stage: salesDeals.stage,
          valueAmount: salesDeals.valueAmount,
          contactId: contacts.id,
          contactName: contacts.name,
          contactPhone: contacts.phone,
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
        .limit(5);

      if (staleDeals.length > 0) {
        const leadDeal = staleDeals[0];
        const fp = `stale_pipeline_${leadDeal.dealId}`;
        if (!seenFingerprints.has(fp)) {
          signals.push({
            category: 'pipeline_followup',
            priority: 'high',
            fingerprint: fp,
            summary: `${staleDeals.length} prospek pipeline terbuka belum di-follow-up lebih dari 3 hari (terbesar: ${leadDeal.title}).`,
            metrics: {
              staleDealsCount: staleDeals.length,
              topDealTitle: leadDeal.title,
              topDealValue: leadDeal.valueAmount,
              contactId: leadDeal.contactId,
              contactName: leadDeal.contactName || leadDeal.contactPhone,
              contactPhone: leadDeal.contactPhone,
            },
          });
        }
      }

      // 3. Chat hangat yang belum direspon / idle > 3 hari
      const warmIdleChats = await tx
        .select({
          convId: conversations.id,
          contactId: contacts.id,
          contactName: contacts.name,
          contactPhone: contacts.phone,
          leadScore: contacts.leadScore,
        })
        .from(conversations)
        .innerJoin(contacts, eq(conversations.contactId, contacts.id))
        .where(
          and(
            gte(contacts.leadScore, 40),
            lt(conversations.lastMessageAt, cutoff3Days),
          ),
        )
        .limit(5);

      if (warmIdleChats.length > 0 && signals.length < 4) {
        const top = warmIdleChats[0];
        const fp = `warm_idle_${top.contactId}_${weekBucket.slice(0, 7)}`;
        if (!seenFingerprints.has(fp)) {
          signals.push({
            category: 'pipeline_followup',
            priority: 'medium',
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

      // 4. Momentum Campaign (Opt-in contacts ready, belum ada broadcast 7 hari terakhir)
      const [optInCountRow, recentCampaignRow] = await Promise.all([
        tx
          .select({ count: sql<number>`count(*)::int` })
          .from(contacts)
          .where(eq(contacts.optInBroadcast, true)),
        tx
          .select({ id: broadcastCampaigns.id })
          .from(broadcastCampaigns)
          .where(gte(broadcastCampaigns.createdAt, cutoff7Days))
          .limit(1),
      ]);

      const optInCount = optInCountRow[0]?.count ?? 0;
      if (optInCount > 0 && recentCampaignRow.length === 0) {
        const fp = `campaign_momentum_${weekBucket.slice(0, 7)}`;
        if (!seenFingerprints.has(fp)) {
          signals.push({
            category: 'campaign',
            priority: 'medium',
            fingerprint: fp,
            summary: `Terdapat ${optInCount} kontak aktif (opt-in) dan belum ada broadcast kampanye dalam 7 hari terakhir.`,
            metrics: { optInCount },
          });
        }
      }

      // 5. Produk stok tersedia / slow-moving promo (dari Commerce)
      const [highStockProduct] = await tx
        .select({
          id: commerceProducts.id,
          name: commerceProducts.name,
          stock: commerceProducts.stockQty,
          price: commerceProducts.priceAmount,
        })
        .from(commerceProducts)
        .where(and(eq(commerceProducts.isActive, true), gte(commerceProducts.stockQty, 15)))
        .orderBy(desc(commerceProducts.stockQty))
        .limit(1);

      const recentOrdersCountRow = await tx
        .select({ count: sql<number>`count(*)::int` })
        .from(commerceOrders)
        .where(gte(commerceOrders.createdAt, cutoff7Days));

      if (highStockProduct && optInCount > 0 && signals.length < 5) {
        const fp = `inventory_promo_${highStockProduct.id}_${weekBucket.slice(0, 7)}`;
        if (!seenFingerprints.has(fp)) {
          signals.push({
            category: 'inventory_promo',
            priority: (recentOrdersCountRow[0]?.count ?? 0) === 0 ? 'high' : 'low',
            fingerprint: fp,
            summary: `Produk "${highStockProduct.name}" memiliki stok ${highStockProduct.stock} unit siap dipromosikan ke kontak opt-in.`,
            metrics: {
              productName: highStockProduct.name,
              stock: highStockProduct.stock,
              price: highStockProduct.price,
              optInCount,
            },
          });
        }
      }

      return signals.slice(0, 5);
    });
  }
}
