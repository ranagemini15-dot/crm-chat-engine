import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { Pool } from 'pg';

const adminUrl =
  process.env.DATABASE_ADMIN_URL ||
  'postgresql://postgres:postgres_dev_password@localhost:5433/crm_saas_db';

const appUrl =
  process.env.DATABASE_URL ||
  'postgresql://crm_app:crm_app_dev_password@localhost:5433/crm_saas_db';

describe('PostgreSQL Multi-Tenant RLS Isolation', () => {
  const adminPool = new Pool({ connectionString: adminUrl });
  const appPool = new Pool({ connectionString: appUrl });

  let tenant1Id: string;
  let tenant2Id: string;

  before(async () => {
    const t1 = await adminPool.query<{ id: string }>(
      `INSERT INTO tenants (short_id, name, slug, api_key_prefix, api_key_hash, quotas)
       VALUES ('rls1', 'RLS Test Tenant 1', 'rls-test-1', 'wb_rls1', 'hash1', '{"maxChannels":5,"monthlyBroadcastLimit":1000,"monthlyAiCalls":1000,"monthlyExternalApiCalls":1000}'::jsonb)
       ON CONFLICT (slug) DO UPDATE SET name = EXCLUDED.name
       RETURNING id`,
    );
    const t2 = await adminPool.query<{ id: string }>(
      `INSERT INTO tenants (short_id, name, slug, api_key_prefix, api_key_hash, quotas)
       VALUES ('rls2', 'RLS Test Tenant 2', 'rls-test-2', 'wb_rls2', 'hash2', '{"maxChannels":5,"monthlyBroadcastLimit":1000,"monthlyAiCalls":1000,"monthlyExternalApiCalls":1000}'::jsonb)
       ON CONFLICT (slug) DO UPDATE SET name = EXCLUDED.name
       RETURNING id`,
    );

    tenant1Id = t1.rows[0].id;
    tenant2Id = t2.rows[0].id;

    // Seed one contact per tenant using admin connection + explicit RLS context
    const client = await adminPool.connect();
    try {
      await client.query('BEGIN');
      await client.query(`SELECT set_config('app.current_tenant_id', $1, true)`, [tenant1Id]);
      await client.query(
        `INSERT INTO contacts (tenant_id, phone, name)
         VALUES ($1, '628111111001', 'Kontak Tenant 1')
         ON CONFLICT (tenant_id, phone) DO NOTHING`,
        [tenant1Id],
      );
      await client.query('COMMIT');

      await client.query('BEGIN');
      await client.query(`SELECT set_config('app.current_tenant_id', $1, true)`, [tenant2Id]);
      await client.query(
        `INSERT INTO contacts (tenant_id, phone, name)
         VALUES ($1, '628222222002', 'Kontak Tenant 2')
         ON CONFLICT (tenant_id, phone) DO NOTHING`,
        [tenant2Id],
      );
      await client.query('COMMIT');
    } finally {
      client.release();
    }
  });

  after(async () => {
    await adminPool.query(`DELETE FROM tenants WHERE slug IN ('rls-test-1', 'rls-test-2')`);
    await adminPool.end();
    await appPool.end();
  });

  it('Tenant #1 transaction only sees Tenant #1 contacts and cannot see Tenant #2 rows', async () => {
    const client = await appPool.connect();
    try {
      await client.query('BEGIN');
      await client.query(`SELECT set_config('app.current_tenant_id', $1, true)`, [tenant1Id]);
      const res = await client.query<{ tenant_id: string; phone: string }>(
        'SELECT tenant_id, phone FROM contacts',
      );
      await client.query('COMMIT');

      assert.ok(res.rows.length >= 1, 'Tenant 1 should see its own contact');
      for (const row of res.rows) {
        assert.equal(row.tenant_id, tenant1Id);
        assert.notEqual(row.phone, '628222222002');
      }
    } finally {
      client.release();
    }
  });

  it('Query without app.current_tenant_id returns 0 rows (fail-closed)', async () => {
    const client = await appPool.connect();
    try {
      const res = await client.query('SELECT id FROM contacts');
      assert.equal(res.rows.length, 0);
    } finally {
      client.release();
    }
  });
});
