import 'reflect-metadata';
import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { ForbiddenException, type INestApplication } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { Pool } from 'pg';
import { ActiveHandler, BotRole, ChannelStatus, EngineType } from '@crm/shared';
import { AppModule } from '../../src/app.module';
import { BotOrchestratorService } from '../../src/modules/ai-bots/bot-orchestrator.service';
import { HandoverService } from '../../src/modules/ai-bots/handover.service';
import { LlmProviderAdapter } from '../../src/modules/ai-bots/llm-provider.adapter';
import { EmbeddingService } from '../../src/modules/knowledge/embedding.service';
import { RagSearchService } from '../../src/modules/knowledge/rag-search.service';
import { RedisService } from '../../src/modules/redis/redis.service';

const adminUrl =
  process.env.DATABASE_ADMIN_URL ||
  'postgresql://postgres:postgres_dev_password@localhost:5433/crm_saas_db';

describe('Phase 3A Integration Tests (RAG Isolation, Human Handover, AI Token Quota)', () => {
  let app: INestApplication;
  const adminPool = new Pool({ connectionString: adminUrl });

  let tenant1Id: string;
  let tenant2Id: string;
  let channel1Id: string;

  before(async () => {
    app = await NestFactory.create(AppModule, { logger: false });
    await app.init();

    const t1 = await adminPool.query<{ id: string }>(
      `INSERT INTO tenants (short_id, name, slug, api_key_prefix, api_key_hash, quotas)
       VALUES ('p3a1', 'Phase3A Tenant 1', 'p3a-tenant-1', 'wb_p3a1', 'hash_p3a1',
         '{"maxChannels":10,"monthlyBroadcastLimit":10000,"monthlyAiCalls":1000,"monthlyAiTokens":100,"monthlyExternalApiCalls":1000}'::jsonb)
       ON CONFLICT (slug) DO UPDATE SET quotas = EXCLUDED.quotas
       RETURNING id`,
    );
    const t2 = await adminPool.query<{ id: string }>(
      `INSERT INTO tenants (short_id, name, slug, api_key_prefix, api_key_hash, quotas)
       VALUES ('p3a2', 'Phase3A Tenant 2', 'p3a-tenant-2', 'wb_p3a2', 'hash_p3a2',
         '{"maxChannels":10,"monthlyBroadcastLimit":10000,"monthlyAiCalls":1000,"monthlyAiTokens":100,"monthlyExternalApiCalls":1000}'::jsonb)
       ON CONFLICT (slug) DO UPDATE SET quotas = EXCLUDED.quotas
       RETURNING id`,
    );
    tenant1Id = t1.rows[0].id;
    tenant2Id = t2.rows[0].id;

    const embeddingService = app.get(EmbeddingService);
    const salesVec1 = await embeddingService.generateEmbedding('Harga paket pro crm');
    const salesVec2 = await embeddingService.generateEmbedding('Harga rahasia tenant dua');
    const csVec1 = await embeddingService.generateEmbedding('SOP refund pengembalian dana');

    const client = await adminPool.connect();
    try {
      await client.query('BEGIN');
      await client.query(`SELECT set_config('app.current_tenant_id', $1, true)`, [tenant1Id]);
      const chRes = await client.query<{ id: string }>(
        `INSERT INTO wa_channels (tenant_id, name, instance_name, engine_type, number_key, status)
         VALUES ($1, 'AI Channel 1', $2, $3, $4, $5)
         RETURNING id`,
        [
          tenant1Id,
          `t_p3a1_${Date.now()}`,
          EngineType.WHATSAPP_BAILEYS,
          `nk_p3a1_${Date.now()}`,
          ChannelStatus.CONNECTED,
        ],
      );
      channel1Id = chRes.rows[0].id;

      await client.query(
        `INSERT INTO knowledge_chunks (tenant_id, bot_role, source_name, content, embedding)
         VALUES
           ($1, 'bot_sales', 'katalog.pdf', 'Harga Paket Pro adalah Rp 499.000/bulan.', $2::vector),
           ($1, 'bot_cs', 'sop.pdf', 'SOP Refund maksimal 7 hari kerja.', $3::vector)`,
        [tenant1Id, `[${salesVec1.join(',')}]`, `[${csVec1.join(',')}]`],
      );
      await client.query('COMMIT');

      await client.query('BEGIN');
      await client.query(`SELECT set_config('app.current_tenant_id', $1, true)`, [tenant2Id]);
      await client.query(
        `INSERT INTO knowledge_chunks (tenant_id, bot_role, source_name, content, embedding)
         VALUES ($1, 'bot_sales', 'rahasia-t2.pdf', 'Harga Rahasia Tenant 2 Rp 999.000.', $2::vector)`,
        [tenant2Id, `[${salesVec2.join(',')}]`],
      );
      await client.query('COMMIT');
    } finally {
      client.release();
    }
  });

  after(async () => {
    const redis = app.get(RedisService);
    const monthKey = new Date().toISOString().slice(0, 7);
    await redis.client.del(`ai_tokens:${tenant1Id}:${monthKey}`);
    await redis.client.del(`conv_handler:${tenant1Id}:628999888777`);

    await adminPool.query(`DELETE FROM tenants WHERE slug IN ('p3a-tenant-1', 'p3a-tenant-2')`);
    await adminPool.end();
    await app.close();
  });

  it('1. RAG pgvector strictly isolates tenant_id and bot_role', async () => {
    const rag = app.get(RagSearchService);
    const results = await rag.search({
      tenantId: tenant1Id,
      botRole: BotRole.BOT_SALES,
      query: 'Harga paket pro crm',
      minSimilarity: 0.1,
    });

    assert.ok(results.length >= 1);
    assert.ok(results.some((r) => r.content.includes('499.000')));
    for (const r of results) {
      assert.ok(!r.content.includes('Tenant 2'), 'Must never leak Tenant 2 chunks');
      assert.ok(!r.content.includes('SOP Refund'), 'Must never leak bot_cs chunks into bot_sales');
    }
  });

  it('2. Human Handover skips LLM completely when active_handler = human', async () => {
    const orchestrator = app.get(BotOrchestratorService);
    const handover = app.get(HandoverService);
    const llm = app.get(LlmProviderAdapter);

    // First message creates conversation
    const first = await orchestrator.handleInboundMessage({
      tenantId: tenant1Id,
      channelId: channel1Id,
      phone: '628999888777',
      text: 'Halo mau tanya',
    });
    assert.equal(first.skippedLlm, false);

    // Trigger human handover via conversation lookup
    const client = await adminPool.connect();
    let convId: string;
    try {
      await client.query('BEGIN');
      await client.query(`SELECT set_config('app.current_tenant_id', $1, true)`, [tenant1Id]);
      const cRes = await client.query<{ id: string }>(
        `SELECT id FROM conversations WHERE tenant_id = $1 LIMIT 1`,
        [tenant1Id],
      );
      convId = cRes.rows[0].id;
      await client.query('COMMIT');
    } finally {
      client.release();
    }

    await handover.takeover(tenant1Id, convId);

    // Spy on LLM generate to prove it is NOT called
    let llmCalled = false;
    const originalGenerate = llm.generate.bind(llm);
    llm.generate = (async (...args: Parameters<typeof llm.generate>) => {
      llmCalled = true;
      return originalGenerate(...args);
    }) as typeof llm.generate;

    try {
      const afterHandover = await orchestrator.handleInboundMessage({
        tenantId: tenant1Id,
        channelId: channel1Id,
        phone: '628999888777',
        text: 'Halo admin, saya tunggu ya',
      });

      assert.equal(afterHandover.handledBy, ActiveHandler.HUMAN);
      assert.equal(afterHandover.skippedLlm, true);
      assert.equal(llmCalled, false);
    } finally {
      llm.generate = originalGenerate;
    }
  });

  it('3. AI Token QuotaGuard rejects LLM calls when monthlyAiTokens is exhausted', async () => {
    const llm = app.get(LlmProviderAdapter);
    const redis = app.get(RedisService);
    const monthKey = new Date().toISOString().slice(0, 7);

    // Set token usage to limit (100)
    await redis.client.set(`ai_tokens:${tenant1Id}:${monthKey}`, '100', 'EX', 3600);

    await assert.rejects(
      () =>
        llm.generate({
          tenantId: tenant1Id,
          modelName: 'gemini-2.5-flash',
          systemPrompt: 'Test prompt',
          userMessage: 'Halo',
        }),
      (err: unknown) => err instanceof ForbiddenException,
    );
  });
});
