import 'reflect-metadata';
import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { ForbiddenException, type INestApplication } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { Pool } from 'pg';
import { AppModule } from '../../src/app.module';
import { CryptoService } from '../../src/common/crypto.service';
import { llmStrategistOutputSchema } from '../../src/modules/ai-advisor/ai-advisor.dto';
import { AiAdvisorService } from '../../src/modules/ai-advisor/ai-advisor.service';
import { AiSignalEngineService } from '../../src/modules/ai-advisor/ai-signal-engine.service';
import { SysproErpClientService } from '../../src/modules/ai-advisor/syspro-erp-client.service';
import { BotOrchestratorService } from '../../src/modules/ai-bots/bot-orchestrator.service';
import { RedisService } from '../../src/modules/redis/redis.service';

const adminUrl =
  process.env.DATABASE_ADMIN_URL ||
  'postgresql://postgres:postgres_dev_password@localhost:5433/crm_saas_db';

describe('AI CRM Strategist (RLS, Signal Engine, Zod Validation, Quota & Key Safety)', () => {
  let app: INestApplication;
  const adminPool = new Pool({ connectionString: adminUrl });
  let tenant1Id: string;
  let tenant2Id: string;
  const rawSecretKey = 'AIzaSyTestSecretRawKeyDoNotLeak12345';

  before(async () => {
    app = await NestFactory.create(AppModule, { logger: false });
    await app.init();

    const crypto = app.get(CryptoService);
    const encrypted = crypto.encrypt(rawSecretKey);

    const t1 = await adminPool.query<{ id: string }>(
      `INSERT INTO tenants (short_id, name, slug, api_key_prefix, api_key_hash, encrypted_ai_api_key, quotas)
       VALUES ('adv1', 'Advisor Tenant 1', 'adv-tenant-1', 'wb_adv1', 'hash_adv1', $1,
         '{"maxChannels":10,"monthlyBroadcastLimit":10000,"monthlyAiCalls":1000,"monthlyAiTokens":50000,"monthlyExternalApiCalls":1000}'::jsonb)
       ON CONFLICT (slug) DO UPDATE SET encrypted_ai_api_key = EXCLUDED.encrypted_ai_api_key, quotas = EXCLUDED.quotas
       RETURNING id`,
      [encrypted],
    );
    const t2 = await adminPool.query<{ id: string }>(
      `INSERT INTO tenants (short_id, name, slug, api_key_prefix, api_key_hash, quotas)
       VALUES ('adv2', 'Advisor Tenant 2', 'adv-tenant-2', 'wb_adv2', 'hash_adv2',
         '{"maxChannels":10,"monthlyBroadcastLimit":10000,"monthlyAiCalls":1000,"monthlyAiTokens":50000,"monthlyExternalApiCalls":1000}'::jsonb)
       ON CONFLICT (slug) DO UPDATE SET quotas = EXCLUDED.quotas
       RETURNING id`,
    );
    tenant1Id = t1.rows[0].id;
    tenant2Id = t2.rows[0].id;
  });

  after(async () => {
    await adminPool.query(`DELETE FROM tenants WHERE slug IN ('adv-tenant-1', 'adv-tenant-2')`);
    await adminPool.end();
    await app.close();
  });

  it('1. PostgreSQL RLS strictly isolates tenant_ai_profiles and ai_recommendations', async () => {
    const advisor = app.get(AiAdvisorService);
    await advisor.upsertProfile(tenant1Id, {
      advisorEnabled: true,
      industry: 'Fashion Muslim',
      businessModel: 'B2C',
      reorderCycleDays: 30,
    });

    await adminPool.query(
      `INSERT INTO ai_recommendations (
        tenant_id, category, priority, title, reasoning, target_summary,
        recommended_timing, suggested_action_type, signal_fingerprint
      ) VALUES ($1, 'campaign', 'high', 'Tenant 1 Secret Strategy', 'Reasoning 1', 'VIP', 'Pagi', 'create_broadcast', 'fp_t1_rls')`,
      [tenant1Id],
    );

    const t2Profile = await advisor.getProfile(tenant2Id);
    assert.notEqual(t2Profile.profile.industry, 'Fashion Muslim');

    const t2Recs = await advisor.listRecommendations(tenant2Id);
    assert.equal(
      t2Recs.items.some((r) => r.title === 'Tenant 1 Secret Strategy'),
      false,
    );
  });

  it('2. Hybrid Signal Engine skips LLM (0 tokens) when advisorEnabled is false or no new signals exist', async () => {
    const advisor = app.get(AiAdvisorService);
    const signalEngine = app.get(AiSignalEngineService);

    await advisor.upsertProfile(tenant2Id, { advisorEnabled: false });
    const disabledRes = await advisor.runHybridAnalysis(tenant2Id);
    assert.equal(disabledRes.skipped, true);
    assert.equal(disabledRes.llmCalled, false);
    assert.equal(disabledRes.reason, 'advisor_disabled');

    // Tenant 2 has 0 contacts/deals -> 0 signals -> 0 LLM calls
    await advisor.upsertProfile(tenant2Id, { advisorEnabled: true });
    const signals = await signalEngine.collectSignals(tenant2Id, {
      reorderCycleDays: 30,
      priorityGoals: ['repeat_order'],
    });
    assert.equal(signals.length, 0);

    const noSignalRes = await advisor.runHybridAnalysis(tenant2Id);
    assert.equal(noSignalRes.skipped, true);
    assert.equal(noSignalRes.llmCalled, false);
    assert.equal(noSignalRes.reason, 'no_new_signals');
  });

  it('3. Deduplicates signal_fingerprint within 7 days', async () => {
    const signalEngine = app.get(AiSignalEngineService);
    const oldDate = new Date(Date.now() - 45 * 24 * 60 * 60 * 1000);
    await adminPool.query(
      `INSERT INTO contacts (tenant_id, phone, name, opt_in_broadcast, lead_score, updated_at)
       VALUES ($1, '628111111222', 'Budi Churn Test', true, 80, $2)`,
      [tenant2Id, oldDate],
    );

    const firstSignals = await signalEngine.collectSignals(tenant2Id, {
      reorderCycleDays: 30,
      priorityGoals: ['repeat_order'],
    });
    const churnSig = firstSignals.find((s) => s.category === 'customer_maintenance');
    assert.ok(churnSig, 'Expected customer_maintenance signal on first scan');

    await adminPool.query(
      `INSERT INTO ai_recommendations (
        tenant_id, category, priority, title, reasoning, target_summary,
        recommended_timing, suggested_action_type, signal_fingerprint
      ) VALUES ($1, 'customer_maintenance', 'high', 'Sapa Budi', 'Lewat 30 hari', 'Budi', 'Pagi', 'open_live_chat', $2)`,
      [tenant2Id, churnSig.fingerprint],
    );

    const secondSignals = await signalEngine.collectSignals(tenant2Id, {
      reorderCycleDays: 30,
      priorityGoals: ['repeat_order'],
    });
    assert.equal(
      secondSignals.some((s) => s.fingerprint === churnSig.fingerprint),
      false,
    );
  });

  it('4. Validates strict Zod LLM output schema and enforces QuotaGuard / token cap', async () => {
    const invalidRes = llmStrategistOutputSchema.safeParse({ recommendations: [] });
    assert.equal(invalidRes.success, false);

    const validRes = llmStrategistOutputSchema.safeParse({
      recommendations: [
        {
          category: 'campaign',
          priority: 'high',
          title: 'Promo Akhir Bulan Pelanggan Aktif',
          reasoning: 'Banyak kontak belum menerima broadcast 7 hari terakhir.',
          targetSummary: 'Seluruh kontak opt-in',
          recommendedTiming: 'Pagi 09:00 WIB',
          suggestedActionType: 'create_broadcast',
          suggestedActionPayload: {
            segmentMode: 'all',
            draftMessage: '{Halo|Hai} {{name}}, ada penawaran spesial minggu ini!',
          },
          signalFingerprint: 'campaign_test_fp',
        },
      ],
    });
    assert.equal(validRes.success, true);

    const advisor = app.get(AiAdvisorService);
    const redis = app.get(RedisService);
    const monthKey = new Date().toISOString().slice(0, 7);
    await redis.client.set(`ai_tokens:${tenant1Id}:${monthKey}`, '50000', 'EX', 60);

    await assert.rejects(
      () => advisor.askStrategist(tenant1Id, 'Kapan waktu terbaik broadcast?'),
      ForbiddenException,
    );

    await redis.client.del(`ai_tokens:${tenant1Id}:${monthKey}`);
  });

  it('5. Never exposes raw API key in getProfile response', async () => {
    const advisor = app.get(AiAdvisorService);
    const res = await advisor.getProfile(tenant1Id);
    assert.equal(res.hasAiApiKey, true);
    assert.equal(JSON.stringify(res).includes(rawSecretKey), false);
  });

  it('6. PostgreSQL RLS isolates tenant_erp_integrations, ai_daily_briefings, and ai_bot_daily_directives & masks ERP key', async () => {
    const syspro = app.get(SysproErpClientService);
    const erpSecret = 'syspro_secret_key_999888777';
    await syspro.upsertIntegration(tenant1Id, {
      baseUrl: 'http://localhost:8080',
      tenantCode: 'SEG',
      apiKey: erpSecret,
      isActive: true,
    });

    const t1Status = await syspro.getIntegrationStatus(tenant1Id);
    const t2Status = await syspro.getIntegrationStatus(tenant2Id);
    assert.equal(t1Status.configured, true);
    assert.equal(JSON.stringify(t1Status).includes(erpSecret), false);
    assert.equal(t2Status.configured, false);

    // Seed user & briefing/directive in tenant 1 via adminPool, verify tenant 2 cannot read via RLS
    const userRes = await adminPool.query<{ id: string }>(
      `INSERT INTO users (tenant_id, email, password_hash, full_name, role, whatsapp_phone, briefing_role, erp_sales_person_code, briefing_opt_in)
       VALUES ($1, 'sls04@adv1.test', 'hash', 'Sales 04', 'agent', '62811111111', 'sales', 'SLS-04', true)
       ON CONFLICT (tenant_id, email) DO UPDATE SET erp_sales_person_code = 'SLS-04'
       RETURNING id`,
      [tenant1Id],
    );
    const userId = userRes.rows[0].id;
    const todayYmd = new Date().toISOString().slice(0, 10);

    await adminPool.query(
      `INSERT INTO ai_daily_briefings (tenant_id, briefing_date, recipient_user_id, recipient_role, erp_sales_person_code, whatsapp_message_text)
       VALUES ($1, $2::date, $3, 'sales', 'SLS-04', 'Briefing rahasia SLS-04')
       ON CONFLICT (tenant_id, briefing_date, recipient_user_id) DO NOTHING`,
      [tenant1Id, todayYmd, userId],
    );
    await adminPool.query(
      `INSERT INTO ai_bot_daily_directives (tenant_id, directive_date, bot_role, directive_text, status, expires_at)
       VALUES ($1, $2::date, 'sales', 'Fokus promo A5', 'active', NOW() + interval '24 hours')
       ON CONFLICT (tenant_id, directive_date, bot_role) DO NOTHING`,
      [tenant1Id, todayYmd],
    );

    const dbService = (app as unknown as { get: (t: unknown) => any }).get(
      (await import('../../src/database/database.service')).DatabaseService,
    );
    const t2Rows = await dbService.runInTenantTransaction(tenant2Id, async (tx: any) => {
      const schema = await import('../../src/database/schema');
      const briefings = await tx.select().from(schema.aiDailyBriefings);
      const directives = await tx.select().from(schema.aiBotDailyDirectives);
      return { briefings, directives };
    });
    assert.equal(t2Rows.briefings.length, 0);
    assert.equal(t2Rows.directives.length, 0);
  });

  it('7. Dual-Source Signal Engine correlates SYSPRO x CRM, excludes >90d AR partners, and degrades gracefully', async () => {
    const syspro = app.get(SysproErpClientService);
    const signalEngine = app.get(AiSignalEngineService);

    // Mock fetchDailySnapshot on SysproErpClientService
    const origFetch = syspro.fetchDailySnapshot.bind(syspro);
    syspro.fetchDailySnapshot = async () => ({
      configured: true,
      reachable: true,
      snapshot: {
        date: '2026-12-19',
        window_days: 30,
        sales_summary: {
          today_revenue: 15000000,
          today_order_count: 3,
          window_avg_daily_revenue: 10000000,
          window_total_revenue: 300000000,
          top_sales_persons: [],
          group_trends: [],
        },
        shipment_alerts: [
          {
            shipment_number: 'SJ-TEST-001',
            so_number: 'SO-TEST-001',
            partner_code: 'CUST-0012',
            partner_name: 'Yayasan Salman',
            sales_person_code: 'SLS-04',
            delivery_status: 'delayed',
            delay_days: 3,
            scheduled_date: '2026-12-16',
          },
        ],
        stock_health: {
          low_or_out_of_stock: [
            {
              product_code: 'PRD-01',
              product_name: 'Al Quran A5',
              status: 'out_of_stock',
              qty_available: 0,
              min_stock: 100,
              sold_window_qty: 400,
              base_price: 85000,
            },
          ],
          slow_or_dead_stock: [],
        },
        ar_aging_summary: {
          totals: {
            current: 10000000,
            days_1_30: 5000000,
            days_31_60: 0,
            days_61_90: 0,
            days_over_90: 7000000,
            total_outstanding: 22000000,
          },
          high_risk_partners: [
            {
              partner_id: 99,
              partner_code: 'CUST-MACET',
              partner_name: 'CV Macet',
              sales_person_code: 'SLS-02',
              current: 0,
              days_1_30: 0,
              days_31_60: 0,
              days_61_90: 0,
              days_over_90: 7000000,
              total_outstanding: 7000000,
            },
          ],
          due_in_3_days: [],
        },
        customer_reorder_signals: [
          {
            partner_id: 99,
            partner_code: 'CUST-MACET',
            partner_name: 'CV Macet',
            sales_person_code: 'SLS-02',
            last_so_date: '2026-08-01',
            avg_reorder_days: 30,
            days_since_last_order: 140,
            total_revenue_90d: 0,
          },
          {
            partner_id: 12,
            partner_code: 'CUST-0012',
            partner_name: 'Yayasan Salman',
            sales_person_code: 'SLS-04',
            last_so_date: '2026-11-20',
            avg_reorder_days: 15,
            days_since_last_order: 29,
            total_revenue_90d: 45000000,
          },
        ],
        generated_at: '2026-12-19T08:00:00Z',
      },
    });

    const dualRes = await signalEngine.collectDualSource(tenant1Id, {
      reorderCycleDays: 30,
      priorityGoals: ['repeat_order'],
    });
    assert.equal(dualRes.excludedHighRiskPartnerCodes.includes('CUST-MACET'), true);
    assert.equal(dualRes.signals.some((s) => s.category === 'shipment_proactive'), true);
    assert.equal(dualRes.signals.some((s) => s.category === 'ar_collection'), true);
    assert.equal(dualRes.signals.some((s) => s.category === 'stock_promo'), true);
    const reorderSignal = dualRes.signals.find((s) => s.category === 'customer_maintenance');
    assert.ok(reorderSignal);
    assert.equal(reorderSignal.metrics.partnerCode, 'CUST-0012');

    syspro.fetchDailySnapshot = origFetch;
  });

  it('8. Morning Briefing strictly isolates Sales A (SLS-04) data from Sales B (SLS-02)', async () => {
    const advisor = app.get(AiAdvisorService);
    const mockDualSource = {
      signals: [],
      excludedHighRiskPartnerCodes: [],
      crmSummary: {
        channels24h: [],
        channels7d: [],
        handoverCount24h: 0,
        topIntentTopics: [],
        staleDealsCount: 0,
        optInContactsCount: 0,
        recentBroadcastCount7d: 0,
      },
      sysproConfigured: true,
      sysproReachable: true,
      sysproSnapshot: {
        date: '2026-12-19',
        window_days: 30,
        sales_summary: {
          today_revenue: 0,
          today_order_count: 0,
          window_avg_daily_revenue: 0,
          window_total_revenue: 0,
          top_sales_persons: [],
          group_trends: [],
        },
        shipment_alerts: [
          {
            shipment_number: 'SJ-04',
            so_number: 'SO-04',
            partner_code: 'CUST-0012',
            partner_name: 'Yayasan Salman',
            sales_person_code: 'SLS-04',
            delivery_status: 'delayed',
            delay_days: 2,
            scheduled_date: '2026-12-17',
          },
          {
            shipment_number: 'SJ-02',
            so_number: 'SO-02',
            partner_code: 'CUST-0088',
            partner_name: 'CV Rahasia Sales B',
            sales_person_code: 'SLS-02',
            delivery_status: 'delayed',
            delay_days: 5,
            scheduled_date: '2026-12-14',
          },
        ],
        stock_health: { low_or_out_of_stock: [], slow_or_dead_stock: [] },
        ar_aging_summary: {
          totals: {
            current: 0,
            days_1_30: 0,
            days_31_60: 0,
            days_61_90: 0,
            days_over_90: 0,
            total_outstanding: 0,
          },
          high_risk_partners: [],
          due_in_3_days: [
            {
              invoice_number: 'AR-02',
              partner_code: 'CUST-0088',
              partner_name: 'CV Rahasia Sales B',
              sales_person_code: 'SLS-02',
              due_date: '2026-12-20',
              outstanding_amount: 9000000,
            },
          ],
        },
        customer_reorder_signals: [],
        generated_at: '2026-12-19T08:00:00Z',
      },
    };

    const msgSls04 = advisor.buildSalesBriefingMessage('2026-12-19', 'Deden', 'SLS-04', mockDualSource);
    assert.equal(msgSls04.includes('Yayasan Salman'), true);
    assert.equal(msgSls04.includes('CV Rahasia Sales B'), false);
    assert.equal(msgSls04.includes('AR-02'), false);
  });

  it('9. BotOrchestratorService reads approved 24h directive without modifying bot_configs.system_prompt & respects require_approval', async () => {
    const advisor = app.get(AiAdvisorService);
    const orchestrator = app.get(BotOrchestratorService);
    const redis = app.get(RedisService);

    await redis.client.del(`ai_bot_directive:${tenant1Id}:marketing`);
    const todayYmd = new Date().toISOString().slice(0, 10);

    // Insert pending_approval directive for marketing
    const pendingRes = await adminPool.query<{ id: string }>(
      `INSERT INTO ai_bot_daily_directives (tenant_id, directive_date, bot_role, directive_text, status, expires_at)
       VALUES ($1, $2::date, 'marketing', 'Fokus Promo Akhir Tahun 10%', 'pending_approval', NOW() + interval '24 hours')
       ON CONFLICT (tenant_id, directive_date, bot_role) DO UPDATE
       SET directive_text = EXCLUDED.directive_text, status = 'pending_approval', expires_at = EXCLUDED.expires_at
       RETURNING id`,
      [tenant1Id, todayYmd],
    );
    const directiveId = pendingRes.rows[0].id;

    // Seed bot_configs to verify system_prompt remains untouched
    await adminPool.query(
      `INSERT INTO bot_configs (tenant_id, bot_role, system_prompt, is_active)
       VALUES ($1, 'marketing', 'BASE_MARKETING_PROMPT', true)
       ON CONFLICT (tenant_id, bot_role) DO UPDATE SET system_prompt = 'BASE_MARKETING_PROMPT'`,
      [tenant1Id],
    );

    // While pending_approval, directive MUST NOT be injected
    const beforeApprove = await orchestrator.buildPromptWithDailyDirective(
      tenant1Id,
      'marketing',
      'BASE_MARKETING_PROMPT',
    );
    assert.equal(beforeApprove.includes('Fokus Promo Akhir Tahun 10%'), false);

    // Approve via Manager decision
    const managerRes = await adminPool.query<{ id: string }>(
      `INSERT INTO users (tenant_id, email, password_hash, full_name, role, whatsapp_phone, briefing_role, briefing_opt_in)
       VALUES ($1, 'mgr@adv1.test', 'hash', 'Manager 1', 'owner', '62899999999', 'manager', true)
       ON CONFLICT (tenant_id, email) DO UPDATE SET briefing_role = 'manager'
       RETURNING id`,
      [tenant1Id],
    );
    await advisor.decideBotDirective(tenant1Id, directiveId, managerRes.rows[0].id, 'approve');

    const afterApprove = await orchestrator.buildPromptWithDailyDirective(
      tenant1Id,
      'marketing',
      'BASE_MARKETING_PROMPT',
    );
    assert.equal(afterApprove.includes('Fokus Promo Akhir Tahun 10%'), true);

    // Verify bot_configs.system_prompt was NEVER modified
    const cfgCheck = await adminPool.query<{ system_prompt: string }>(
      `SELECT system_prompt FROM bot_configs WHERE tenant_id = $1 AND bot_role = 'marketing'`,
      [tenant1Id],
    );
    assert.equal(cfgCheck.rows[0].system_prompt, 'BASE_MARKETING_PROMPT');
  });
});
