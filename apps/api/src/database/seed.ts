import { createHash, randomBytes, scryptSync } from 'crypto';
import { Pool } from 'pg';

const ALLOWED_SEED_ROLES = new Set(['super_admin', 'owner', 'admin']);

function hashPassword(password: string): string {
  const salt = randomBytes(16).toString('hex');
  const derived = scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

function resolveSeedConfig() {
  const isProd = (process.env.NODE_ENV ?? '').trim().toLowerCase() === 'production';
  const configuredUrl = (
    process.env.DATABASE_ADMIN_URL ||
    process.env.DATABASE_URL ||
    ''
  ).trim();

  if (isProd) {
    if (
      !configuredUrl ||
      configuredUrl.includes('postgres_dev_password') ||
      configuredUrl.includes('crm_app_dev_password')
    ) {
      throw new Error(
        'DATABASE_ADMIN_URL (or DATABASE_URL) must be set and must not use dev passwords in production.',
      );
    }
  }

  const adminEmail = (process.env.SEED_ADMIN_EMAIL || '').trim().toLowerCase();
  const adminPassword = process.env.SEED_ADMIN_PASSWORD || '';

  if (isProd) {
    if (!adminEmail || adminEmail.includes('CHANGE_ME')) {
      throw new Error('SEED_ADMIN_EMAIL must be explicitly set in production.');
    }
    if (
      !adminPassword ||
      adminPassword.length < 12 ||
      adminPassword === 'Admin12345!' ||
      adminPassword.includes('CHANGE_ME')
    ) {
      throw new Error(
        'SEED_ADMIN_PASSWORD must be explicitly set (>= 12 chars, non-default) in production.',
      );
    }
  }

  const adminRole = (process.env.SEED_ADMIN_ROLE || 'super_admin').trim().toLowerCase();
  if (!ALLOWED_SEED_ROLES.has(adminRole)) {
    throw new Error(
      `Invalid SEED_ADMIN_ROLE "${adminRole}". Allowed: ${Array.from(ALLOWED_SEED_ROLES).join(', ')}`,
    );
  }

  return {
    connectionString:
      configuredUrl || 'postgresql://postgres:postgres_dev_password@localhost:5433/crm_saas_db',
    tenantShortId: (process.env.SEED_TENANT_SHORT_ID || 't001').trim(),
    tenantName: (process.env.SEED_TENANT_NAME || 'Internal Workspace').trim(),
    tenantSlug: (process.env.SEED_TENANT_SLUG || 'internal').trim().toLowerCase(),
    adminEmail: adminEmail || 'admin@internal.local',
    adminPassword: adminPassword || 'Admin12345!',
    adminName: (process.env.SEED_ADMIN_NAME || 'Admin Internal').trim(),
    adminRole,
  };
}

async function seed(): Promise<void> {
  const cfg = resolveSeedConfig();
  const pool = new Pool({ connectionString: cfg.connectionString });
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
      [
        cfg.tenantShortId,
        cfg.tenantName,
        cfg.tenantSlug,
        apiKeyPrefix,
        apiKeyHash,
        JSON.stringify(highQuotas),
        'Asia/Jakarta',
      ],
    );

    const tenantId = tenantResult.rows[0].id;

    // Set RLS context for Tenant #1 before inserting into tenant-scoped tables
    await client.query(`SELECT set_config('app.current_tenant_id', $1, true)`, [tenantId]);

    const adminPasswordHash = hashPassword(cfg.adminPassword);
    const userRes = await client.query<{ id: string }>(
      `INSERT INTO users (tenant_id, email, password_hash, full_name, role)
       VALUES ($1, $2, $3, $4, $5)
       ON CONFLICT (tenant_id, lower(email)) WHERE deleted_at IS NULL DO NOTHING
       RETURNING id`,
      [tenantId, cfg.adminEmail, adminPasswordHash, cfg.adminName, cfg.adminRole],
    );

    await client.query('COMMIT');

    console.log(
      JSON.stringify({
        level: 'info',
        msg: 'Seed Tenant #1 (Internal) completed',
        tenantId,
        shortId: cfg.tenantShortId,
        slug: cfg.tenantSlug,
        adminEmail: cfg.adminEmail,
        role: cfg.adminRole,
        userCreated: userRes.rowCount === 1,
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
  console.error(
    JSON.stringify({
      level: 'error',
      msg: 'Seed failed',
      error: err instanceof Error ? err.message : String(err),
    }),
  );
  process.exit(1);
});
