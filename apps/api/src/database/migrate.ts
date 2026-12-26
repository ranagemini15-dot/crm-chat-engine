import { readdirSync, readFileSync } from 'fs';
import { join } from 'path';
import { Pool } from 'pg';

const MIGRATION_LOCK_KEY = 'crm_chat_engine_schema_migrations';

function parseArgs(argv: string[]): { statusOnly: boolean } {
  const flags = new Set(argv.slice(2).map((arg) => arg.trim()));
  return {
    statusOnly: flags.has('--status') || flags.has('--dry-run'),
  };
}

function resolveConnectionString(): string {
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

  return (
    configuredUrl || 'postgresql://postgres:postgres_dev_password@localhost:5433/crm_saas_db'
  );
}

function listMigrationFiles(migrationsDir: string): string[] {
  return readdirSync(migrationsDir)
    .filter((f) => f.endsWith('.sql'))
    .sort();
}

function shouldSkipTransaction(sql: string): boolean {
  return /--\s*no-transaction/i.test(sql) || /\bCONCURRENTLY\b/i.test(sql);
}

async function runMigrations(): Promise<void> {
  const { statusOnly } = parseArgs(process.argv);
  const connectionString = resolveConnectionString();
  const migrationsDir = join(__dirname, 'migrations');
  const files = listMigrationFiles(migrationsDir);

  const pool = new Pool({ connectionString });
  const client = await pool.connect();
  let lockAcquired = false;

  try {
    if (statusOnly) {
      const tableCheck = await client.query<{ exists: string | null }>(
        `SELECT to_regclass('public.schema_migrations')::text AS exists`,
      );
      const applied = new Set<string>();
      if (tableCheck.rows[0]?.exists) {
        const appliedRes = await client.query<{ filename: string }>(
          'SELECT filename FROM schema_migrations',
        );
        for (const row of appliedRes.rows) {
          applied.add(row.filename);
        }
      }
      const pending = files.filter((f) => !applied.has(f));
      console.log(
        JSON.stringify({
          level: 'info',
          mode: 'status',
          total: files.length,
          appliedCount: applied.size,
          pendingCount: pending.length,
          pending,
        }),
      );
      return;
    }

    // Prevent concurrent migration runners on multi-instance deployments
    await client.query('SELECT pg_advisory_lock(hashtext($1))', [MIGRATION_LOCK_KEY]);
    lockAcquired = true;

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

    let appliedNow = 0;
    let alreadyApplied = 0;

    for (const file of files) {
      if (applied.has(file)) {
        alreadyApplied += 1;
        continue;
      }

      const sql = readFileSync(join(migrationsDir, file), 'utf-8');
      const useTx = !shouldSkipTransaction(sql);
      const startedAt = Date.now();

      try {
        if (useTx) {
          await client.query('BEGIN');
        }
        await client.query(sql);
        await client.query(
          'INSERT INTO schema_migrations (filename) VALUES ($1) ON CONFLICT (filename) DO NOTHING',
          [file],
        );
        if (useTx) {
          await client.query('COMMIT');
        }
      } catch (err) {
        if (useTx) {
          try {
            await client.query('ROLLBACK');
          } catch {
            // Preserve original migration error
          }
        }
        const message = err instanceof Error ? err.message : String(err);
        throw new Error(`Migration ${file} failed: ${message}`);
      }

      appliedNow += 1;
      console.log(
        JSON.stringify({
          level: 'info',
          msg: `Migration ${file} applied successfully`,
          file,
          transactional: useTx,
          durationMs: Date.now() - startedAt,
        }),
      );
    }

    console.log(
      JSON.stringify({
        level: 'info',
        msg: 'Migrations completed',
        appliedNow,
        alreadyApplied,
        total: files.length,
      }),
    );
  } finally {
    if (lockAcquired) {
      try {
        await client.query('SELECT pg_advisory_unlock(hashtext($1))', [MIGRATION_LOCK_KEY]);
      } catch {
        // Ignore unlock error during connection teardown
      }
    }
    client.release();
    await pool.end();
  }
}

runMigrations().catch((err) => {
  console.error(
    JSON.stringify({
      level: 'error',
      msg: 'Migration failed',
      error: err instanceof Error ? err.message : String(err),
    }),
  );
  process.exit(1);
});
