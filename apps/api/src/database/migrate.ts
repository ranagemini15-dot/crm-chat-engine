import { readdirSync, readFileSync } from 'fs';
import { join } from 'path';
import { Pool } from 'pg';

async function runMigrations(): Promise<void> {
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

  const connectionString =
    configuredUrl || 'postgresql://postgres:postgres_dev_password@localhost:5433/crm_saas_db';

  const pool = new Pool({ connectionString });
  const client = await pool.connect();

  try {
    await client.query(`
      CREATE TABLE IF NOT EXISTS schema_migrations (
        filename TEXT PRIMARY KEY,
        applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
    `);

    const appliedRes = await client.query<{ filename: string }>(
      'SELECT filename FROM schema_migrations',
    );
    const applied = new Set(appliedRes.rows.map((r) => r.filename));

    const migrationsDir = join(__dirname, 'migrations');
    const files = readdirSync(migrationsDir)
      .filter((f) => f.endsWith('.sql'))
      .sort();

    for (const file of files) {
      if (applied.has(file)) {
        continue;
      }
      const sql = readFileSync(join(migrationsDir, file), 'utf-8');
      await client.query(sql);
      await client.query(
        'INSERT INTO schema_migrations (filename) VALUES ($1) ON CONFLICT (filename) DO NOTHING',
        [file],
      );
      console.log(JSON.stringify({ level: 'info', msg: `Migration ${file} applied successfully` }));
    }
  } finally {
    client.release();
    await pool.end();
  }
}

runMigrations().catch((err) => {
  console.error(JSON.stringify({ level: 'error', msg: 'Migration failed', error: err.message }));
  process.exit(1);
});
