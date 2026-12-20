import { createHash, randomBytes, scryptSync } from 'crypto';
import { Pool } from 'pg';

function hashPassword(password: string): string {
  const salt = randomBytes(16).toString('hex');
  const derived = scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

async function seed(): Promise<void> {
  const connectionString =
    process.env.DATABASE_ADMIN_URL ||
    process.env.DATABASE_URL ||
    'postgresql://postgres:postgres_dev_password@localhost:5433/crm_saas_db';

  const pool = new Pool({ connectionString });
  const client = await pool.connect();

  try {
    await client.query('BEGIN');

    const rawApiKey = `wb_internal_${randomBytes(24).toString('hex')}`;
    const apiKeyPrefix = rawApiKey.slice(0, 16);
    const apiKeyHash = createHash('sha256').update(rawApiKey).digest('hex');

    const highQuotas = {
      maxChannels: 50,
      monthlyBroadcastLimit: 500000,
      monthlyAiCalls: 250000,
      monthlyExternalApiCalls: 500000,
    };

    const tenantResult = await client.query<{ id: string }>(
      `INSERT INTO tenants (short_id, name, slug, api_key_prefix, api_key_hash, quotas, timezone)
       VALUES ($1, $2, $3, $4, $5, $6::jsonb, $7)
       ON CONFLICT (slug) DO UPDATE SET name = EXCLUDED.name
       RETURNING id`,
      ['t001', 'Internal Workspace', 'internal', apiKeyPrefix, apiKeyHash, JSON.stringify(highQuotas), 'Asia/Jakarta'],
    );

    const tenantId = tenantResult.rows[0].id;

    // Set RLS context for Tenant #1 before inserting into tenant-scoped tables
    await client.query(`SELECT set_config('app.current_tenant_id', $1, true)`, [tenantId]);

    const adminPasswordHash = hashPassword(process.env.SEED_ADMIN_PASSWORD || 'Admin12345!');
    await client.query(
      `INSERT INTO users (tenant_id, email, password_hash, full_name, role)
       VALUES ($1, $2, $3, $4, 'owner')
       ON CONFLICT (tenant_id, lower(email)) WHERE deleted_at IS NULL DO NOTHING`,
      [tenantId, 'admin@internal.local', adminPasswordHash, 'Admin Internal'],
    );

    await client.query('COMMIT');

    console.log(
      JSON.stringify({
        level: 'info',
        msg: 'Seed Tenant #1 (Internal) completed',
        tenantId,
        shortId: 't001',
        adminEmail: 'admin@internal.local',
        apiKeyPrefix,
      }),
    );
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
    await pool.end();
  }
}

seed().catch((err) => {
  console.error(JSON.stringify({ level: 'error', msg: 'Seed failed', error: err.message }));
  process.exit(1);
});
