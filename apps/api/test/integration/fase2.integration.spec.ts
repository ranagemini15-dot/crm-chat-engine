import 'reflect-metadata';
import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { ValidationPipe, type INestApplication } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { Pool } from 'pg';
import { BroadcastLogStatus, CampaignStatus, ChannelStatus, EngineType } from '@crm/shared';
import { AppModule } from '../../src/app.module';

const adminUrl =
  process.env.DATABASE_ADMIN_URL ||
  'postgresql://postgres:postgres_dev_password@localhost:5433/crm_saas_db';

describe('Phase 2 Integration Tests', () => {
  let app: INestApplication;
  let baseUrl: string;
  const adminPool = new Pool({ connectionString: adminUrl });

  let tenant1Id: string;
  let tenant2Id: string;
  let numberKey1: string;
  let logId: string;

  before(async () => {
    try {
    app = await NestFactory.create(AppModule, { logger: false });
    app.setGlobalPrefix('api/v1', { exclude: ['c/:logId'] });
    app.useGlobalPipes(
      new ValidationPipe({ whitelist: true, transform: true, forbidNonWhitelisted: true }),
    );
    await app.listen(0);
    const address = app.getHttpServer().address();
    baseUrl = `http://127.0.0.1:${address.port}`;

    // Seed 2 tenants + channel + campaign + broadcast_log for integration tests
    const t1 = await adminPool.query<{ id: string }>(
      `INSERT INTO tenants (short_id, name, slug, api_key_prefix, api_key_hash, quotas)
       VALUES ('it1', 'Integration Tenant 1', 'it-tenant-1', 'wb_it1', 'hash_it1',
         '{"maxChannels":10,"monthlyBroadcastLimit":10000,"monthlyAiCalls":1000,"monthlyExternalApiCalls":1000}'::jsonb)
       ON CONFLICT (slug) DO UPDATE SET name = EXCLUDED.name
       RETURNING id`,
    );
    const t2 = await adminPool.query<{ id: string }>(
      `INSERT INTO tenants (short_id, name, slug, api_key_prefix, api_key_hash, quotas)
       VALUES ('it2', 'Integration Tenant 2', 'it-tenant-2', 'wb_it2', 'hash_it2',
         '{"maxChannels":10,"monthlyBroadcastLimit":10000,"monthlyAiCalls":1000,"monthlyExternalApiCalls":1000}'::jsonb)
       ON CONFLICT (slug) DO UPDATE SET name = EXCLUDED.name
       RETURNING id`,
    );
    tenant1Id = t1.rows[0].id;
    tenant2Id = t2.rows[0].id;
    numberKey1 = `nk_it_${Date.now()}`;

    const client = await adminPool.connect();
    try {
      await client.query('BEGIN');
      await client.query(`SELECT set_config('app.current_tenant_id', $1, true)`, [tenant1Id]);

      const chRes = await client.query<{ id: string }>(
        `INSERT INTO wa_channels (tenant_id, name, instance_name, engine_type, number_key, status)
         VALUES ($1, 'POS Channel', $2, $3, $4, $5)
         RETURNING id`,
        [
          tenant1Id,
          `t_it1_${Date.now()}`,
          EngineType.WHATSAPP_CLOUD,
          numberKey1,
          ChannelStatus.CONNECTED,
        ],
      );
      const channelId = chRes.rows[0].id;

      const campRes = await client.query<{ id: string }>(
        `INSERT INTO broadcast_campaigns (tenant_id, channel_id, name, status, template_content, cta_payload)
         VALUES ($1, $2, 'Promo Test', $3, 'Halo', $4::jsonb)
         RETURNING id`,
        [
          tenant1Id,
          channelId,
          CampaignStatus.RUNNING,
          JSON.stringify({
            ctas: [{ id: 'act_shop', type: 'cta_url', label: 'Shop', url: 'https://example.com/promo' }],
          }),
        ],
      );
      const campaignId = campRes.rows[0].id;

      const logRes = await client.query<{ id: string }>(
        `INSERT INTO broadcast_logs (tenant_id, campaign_id, channel_id, phone, status)
         VALUES ($1, $2, $3, '628111111111', $4)
         RETURNING id`,
        [tenant1Id, campaignId, channelId, BroadcastLogStatus.SENT],
      );
      logId = logRes.rows[0].id;

      await client.query('COMMIT');
    } finally {
      client.release();
    }
    } catch (err) {
      console.error('BEFORE HOOK ERROR:', err);
      throw err;
    }
  });

  after(async () => {
    await adminPool.query(`DELETE FROM tenants WHERE slug IN ('it-tenant-1', 'it-tenant-2')`);
    await adminPool.end();
    await app.close();
  });

  it('GET /c/:logId updates broadcast_logs to cta_clicked and redirects HTTP 302', async () => {
    const res = await fetch(`${baseUrl}/c/${logId}?a=act_shop`, {
      redirect: 'manual',
    });

    assert.equal(res.status, 302);
    assert.equal(res.headers.get('location'), 'https://example.com/promo');

    const client = await adminPool.connect();
    try {
      await client.query('BEGIN');
      await client.query(`SELECT set_config('app.current_tenant_id', $1, true)`, [tenant1Id]);
      const check = await client.query<{ status: string; cta_action_id: string }>(
        `SELECT status, cta_action_id FROM broadcast_logs WHERE id = $1`,
        [logId],
      );
      await client.query('COMMIT');

      assert.equal(check.rows[0]?.status, BroadcastLogStatus.CTA_CLICKED);
      assert.equal(check.rows[0]?.cta_action_id, 'act_shop');
    } finally {
      client.release();
    }
  });

  it('POST /api/v1/external/send-invoice accepts valid X-Number-Key and deduplicates idempotency_key', async () => {
    const idemKey = `INV-TEST-${Date.now()}`;
    const body = {
      phone: '628123456789',
      invoiceNumber: 'INV-2026-001',
      pdfUrl: 'https://example.com/inv.pdf',
    };

    const res1 = await fetch(`${baseUrl}/api/v1/external/send-invoice`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Number-Key': numberKey1,
        'Idempotency-Key': idemKey,
      },
      body: JSON.stringify(body),
    });

    assert.equal(res1.status, 202);
    const json1 = (await res1.json()) as { ok: boolean; deduplicated: boolean; logId: string };
    assert.equal(json1.ok, true);
    assert.equal(json1.deduplicated, false);

    // Retry with same Idempotency-Key -> deduplicated
    const res2 = await fetch(`${baseUrl}/api/v1/external/send-invoice`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Number-Key': numberKey1,
        'Idempotency-Key': idemKey,
      },
      body: JSON.stringify(body),
    });

    assert.equal(res2.status, 202);
    const json2 = (await res2.json()) as { ok: boolean; deduplicated: boolean; logId: string };
    assert.equal(json2.deduplicated, true);
    assert.equal(json2.logId, json1.logId);
  });

  it('POST /api/v1/external/send-invoice rejects invalid or cross-tenant X-Number-Key with 401', async () => {
    const resInvalid = await fetch(`${baseUrl}/api/v1/external/send-invoice`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Number-Key': 'nk_invalid_key',
      },
      body: JSON.stringify({ phone: '628123', invoiceNumber: 'INV-X' }),
    });
    assert.equal(resInvalid.status, 401);

    // Cross-tenant: Tenant 1's X-Number-Key with Tenant 2's x-tenant-id header
    const resCrossTenant = await fetch(`${baseUrl}/api/v1/external/send-invoice`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Number-Key': numberKey1,
        'x-tenant-id': tenant2Id,
      },
      body: JSON.stringify({ phone: '628123', invoiceNumber: 'INV-Y' }),
    });
    assert.equal(resCrossTenant.status, 401);
  });
});
