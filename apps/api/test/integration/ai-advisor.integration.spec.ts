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
});
