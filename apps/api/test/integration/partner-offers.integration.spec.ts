import 'reflect-metadata';
import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { type INestApplication } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { Pool } from 'pg';
import { AppModule } from '../../src/app.module';
import { DatabaseService } from '../../src/database/database.service';
import { partnerOfferRecommendations } from '../../src/database/schema';
import { BotOrchestratorService } from '../../src/modules/ai-bots/bot-orchestrator.service';
import {
  evaluatePartnerOffer,
  PartnerOfferEngineService,
} from '../../src/modules/partner-offers/partner-offer-engine.service';
import { RedisService } from '../../src/modules/redis/redis.service';

const adminUrl =
  process.env.DATABASE_ADMIN_URL ||
  'postgresql://postgres:postgres_dev_password@localhost:5433/crm_saas_db';

describe('Partner Offer Intelligence (RLS & Deterministic Guardrails)', () => {
  let app: INestApplication;
  const adminPool = new Pool({ connectionString: adminUrl });
  let tenant1Id: string;
  let tenant2Id: string;

  before(async () => {
    app = await NestFactory.create(AppModule, { logger: false });
    await app.init();

    const t1 = await adminPool.query<{ id: string }>(
      `INSERT INTO tenants (short_id, name, slug, api_key_prefix, api_key_hash, quotas)
       VALUES ('po1', 'Partner Offer T1', 'po-tenant-1', 'wb_po1', 'hash_po1',
         '{"maxChannels":5,"monthlyBroadcastLimit":5000,"monthlyAiCalls":500,"monthlyAiTokens":50000,"monthlyExternalApiCalls":500}'::jsonb)
       ON CONFLICT (slug) DO UPDATE SET quotas = EXCLUDED.quotas
       RETURNING id`,
    );
    const t2 = await adminPool.query<{ id: string }>(
      `INSERT INTO tenants (short_id, name, slug, api_key_prefix, api_key_hash, quotas)
       VALUES ('po2', 'Partner Offer T2', 'po-tenant-2', 'wb_po2', 'hash_po2',
         '{"maxChannels":5,"monthlyBroadcastLimit":5000,"monthlyAiCalls":500,"monthlyAiTokens":50000,"monthlyExternalApiCalls":500}'::jsonb)
       ON CONFLICT (slug) DO UPDATE SET quotas = EXCLUDED.quotas
       RETURNING id`,
    );
    tenant1Id = t1.rows[0].id;
    tenant2Id = t2.rows[0].id;
  });

  after(async () => {
    await app.close();
    await adminPool.end();
  });

  it('1. PostgreSQL RLS strictly isolates partner_offer_recommendations', async () => {
    await adminPool.query(
      `INSERT INTO partner_offer_recommendations (tenant_id, erp_partner_code, erp_sales_person_code, aging_status, offer_type, priority_score)
       VALUES ($1, 'CUST-PO-01', 'SLS-04', 'CLEAR', 'RESTOCK', 85)
       ON CONFLICT (tenant_id, erp_partner_code) DO UPDATE SET offer_type = 'RESTOCK'`,
      [tenant1Id],
    );

    const dbService = app.get(DatabaseService);
    const t1Rows = await dbService.runInTenantTransaction(tenant1Id, (tx) =>
      tx.select().from(partnerOfferRecommendations),
    );
    const t2Rows = await dbService.runInTenantTransaction(tenant2Id, (tx) =>
      tx.select().from(partnerOfferRecommendations),
    );

    assert.equal(t1Rows.some((r) => r.erpPartnerCode === 'CUST-PO-01'), true);
    assert.equal(t2Rows.some((r) => r.erpPartnerCode === 'CUST-PO-01'), false);
  });

  it('2. Aging Guardrail forces HOLD_AGING and clears promo SKUs for >60d overdue', () => {
    const res = evaluatePartnerOffer({
      partnerCode: 'CUST-OVERDUE',
      partnerName: 'CV Menunggak',
      salesPersonCode: 'SLS-02',
      orders: [
        {
          so_number: 'SO-1',
          so_date: '2026-11-01',
          partner_code: 'CUST-OVERDUE',
          grand_total: 10000000,
          items: [{ product_code: 'PRD-A', product_name: 'Produk A', qty_ordered: 10 }],
        },
      ],
      aging: {
        partner_code: 'CUST-OVERDUE',
        days_1_30: 0,
        days_31_60: 0,
        days_61_90: 5000000,
        days_over_90: 2000000,
        total_outstanding: 7000000,
      },
      products: [
        { product_code: 'PRD-A', name: 'Produk A', category: 'Buku', qty_available: 100, base_price: 50000 },
      ],
      now: new Date('2026-12-19T00:00:00Z'),
    });

    assert.equal(res.offerType, 'HOLD_AGING');
    assert.equal(res.agingStatus, 'OVERDUE_90_PLUS');
    assert.equal(res.recommendedSkus.length, 0);
  });

  it('3. Stock Guardrail excludes 0-stock SKUs and switches to SUBSTITUTION in same category', () => {
    const res = evaluatePartnerOffer({
      partnerCode: 'CUST-SUB',
      partnerName: 'Toko Amanah',
      salesPersonCode: 'SLS-04',
      orders: [
        {
          so_number: 'SO-10',
          so_date: '2026-11-19',
          partner_code: 'CUST-SUB',
          grand_total: 5000000,
          items: [{ product_code: 'PRD-OUT', product_name: 'Quran A5 Kosong', qty_ordered: 20 }],
        },
      ],
      products: [
        { product_code: 'PRD-OUT', name: 'Quran A5 Kosong', category: 'Al Quran', qty_available: 0, base_price: 85000 },
        { product_code: 'PRD-SUB', name: 'Quran A5 Ready', category: 'Al Quran', qty_available: 45, base_price: 89000 },
      ],
      now: new Date('2026-12-19T00:00:00Z'),
    });

    assert.equal(res.offerType, 'SUBSTITUTION');
    assert.equal(res.recommendedSkus.length, 1);
    assert.equal(res.recommendedSkus[0].productCode, 'PRD-SUB');
    assert.equal(res.recommendedSkus.every((s) => s.qtyAvailable > 0), true);
  });

  it('4. Offer Matrix detects RESTOCK within 80%-120% cycle and WIN_BACK > 2x cycle', () => {
    const products = [
      { product_code: 'PRD-1', name: 'Tikrar A5', category: 'Al Quran', qty_available: 200, base_price: 89000 },
    ];
    const restock = evaluatePartnerOffer({
      partnerCode: 'CUST-RST',
      partnerName: 'Mitra Rutin',
      orders: [
        { so_number: 'SO-1', so_date: '2026-10-19', partner_code: 'CUST-RST', grand_total: 2000000, items: [{ product_code: 'PRD-1', product_name: 'Tikrar A5', qty_ordered: 10 }] },
        { so_number: 'SO-2', so_date: '2026-11-19', partner_code: 'CUST-RST', grand_total: 2000000, items: [{ product_code: 'PRD-1', product_name: 'Tikrar A5', qty_ordered: 10 }] },
      ],
      products,
      now: new Date('2026-12-19T00:00:00Z'),
    });
    assert.equal(restock.offerType, 'RESTOCK');

    const winback = evaluatePartnerOffer({
      partnerCode: 'CUST-WB',
      partnerName: 'Mitra Pasif',
      orders: [
        { so_number: 'SO-1', so_date: '2026-08-01', partner_code: 'CUST-WB', grand_total: 2000000, items: [{ product_code: 'PRD-1', product_name: 'Tikrar A5', qty_ordered: 10 }] },
        { so_number: 'SO-2', so_date: '2026-09-01', partner_code: 'CUST-WB', grand_total: 2000000, items: [{ product_code: 'PRD-1', product_name: 'Tikrar A5', qty_ordered: 10 }] },
      ],
      products,
      now: new Date('2026-12-19T00:00:00Z'),
    });
    assert.equal(winback.offerType, 'WIN_BACK');
  });

  it('5. Strict Sales Isolation restricts listOffers & getByContactId to erpSalesPersonCode', async () => {
    const engine = app.get(PartnerOfferEngineService);

    // Seed Sales A (SLS-04) & contact + offer for SLS-02
    const salesARes = await adminPool.query<{ id: string }>(
      `INSERT INTO users (tenant_id, email, password_hash, full_name, role, erp_sales_person_code)
       VALUES ($1, 'salesa@po.test', 'hash', 'Sales A', 'agent', 'SLS-04')
       ON CONFLICT (tenant_id, email) DO UPDATE SET erp_sales_person_code = 'SLS-04', role = 'agent'
       RETURNING id`,
      [tenant1Id],
    );
    const salesAId = salesARes.rows[0].id;

    const c2Res = await adminPool.query<{ id: string }>(
      `INSERT INTO contacts (tenant_id, phone, name, erp_partner_code, erp_sales_person_code)
       VALUES ($1, '628999000222', 'Partner Sales B', 'CUST-PO-02', 'SLS-02')
       ON CONFLICT (tenant_id, phone) DO UPDATE SET erp_partner_code = EXCLUDED.erp_partner_code, erp_sales_person_code = EXCLUDED.erp_sales_person_code
       RETURNING id`,
      [tenant1Id],
    );
    const c2Id = c2Res.rows[0].id;

    await adminPool.query(
      `INSERT INTO partner_offer_recommendations (tenant_id, contact_id, erp_partner_code, erp_sales_person_code, aging_status, offer_type, priority_score, status)
       VALUES ($1, $2, 'CUST-PO-02', 'SLS-02', 'CLEAR', 'WIN_BACK', 90, 'active')
       ON CONFLICT (tenant_id, erp_partner_code) DO UPDATE SET erp_sales_person_code = 'SLS-02', contact_id = $2`,
      [tenant1Id, c2Id],
    );

    const salesAList = await engine.listOffers(
      tenant1Id,
      { sub: salesAId, role: 'agent' },
      {},
    );
    assert.equal(salesAList.items.some((i) => i.erpPartnerCode === 'CUST-PO-01'), true);
    assert.equal(salesAList.items.some((i) => i.erpPartnerCode === 'CUST-PO-02'), false);

    const forbiddenContactOffer = await engine.getByContactId(
      tenant1Id,
      { sub: salesAId, role: 'agent' },
      c2Id,
    );
    assert.equal(forbiddenContactOffer, null);
  });

  it('6. BotOrchestratorService injects Partner Offer context into Bot Sales without modifying bot_configs.system_prompt', async () => {
    const orchestrator = app.get(BotOrchestratorService);
    const redis = app.get(RedisService);

    const cHoldRes = await adminPool.query<{ id: string }>(
      `INSERT INTO contacts (tenant_id, phone, name, erp_partner_code, erp_sales_person_code)
       VALUES ($1, '628999000333', 'CV Tunggakan', 'CUST-PO-HOLD', 'SLS-04')
       ON CONFLICT (tenant_id, phone) DO UPDATE SET erp_partner_code = EXCLUDED.erp_partner_code, erp_sales_person_code = EXCLUDED.erp_sales_person_code
       RETURNING id`,
      [tenant1Id],
    );
    const cHoldId = cHoldRes.rows[0].id;
    await redis.client.del(`partner_offer:${tenant1Id}:${cHoldId}`);

    await adminPool.query(
      `INSERT INTO partner_offer_recommendations (tenant_id, contact_id, erp_partner_code, erp_sales_person_code, aging_status, offer_type, priority_score, reasoning_summary, status)
       VALUES ($1, $2, 'CUST-PO-HOLD', 'SLS-04', 'OVERDUE_90_PLUS', 'HOLD_AGING', 98, 'Piutang >90 hari', 'active')
       ON CONFLICT (tenant_id, erp_partner_code) DO UPDATE SET offer_type = 'HOLD_AGING', contact_id = $2`,
      [tenant1Id, cHoldId],
    );

    await adminPool.query(
      `INSERT INTO bot_configs (tenant_id, bot_role, system_prompt, is_active)
       VALUES ($1, 'bot_sales', 'BASE_SALES_PROMPT', true)
       ON CONFLICT (tenant_id, bot_role) DO UPDATE SET system_prompt = 'BASE_SALES_PROMPT'`,
      [tenant1Id],
    );

    const injected = await orchestrator.buildPromptWithPartnerOffer(
      tenant1Id,
      'bot_sales',
      cHoldId,
      'BASE_SALES_PROMPT',
    );
    assert.equal(injected.includes('## Konteks Penawaran Partner'), true);
    assert.equal(injected.includes('HOLD_AGING'), true);
    assert.equal(injected.includes('Human Handover'), true);

    const cfgCheck = await adminPool.query<{ system_prompt: string }>(
      `SELECT system_prompt FROM bot_configs WHERE tenant_id = $1 AND bot_role = 'bot_sales'`,
      [tenant1Id],
    );
    assert.equal(cfgCheck.rows[0].system_prompt, 'BASE_SALES_PROMPT');
  });
});
