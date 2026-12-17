import { readdirSync, readFileSync } from 'fs';
import { join } from 'path';
import { Pool } from 'pg';

async function runMigrations(): Promise<void> {
  const connectionString =
    process.env.DATABASE_ADMIN_URL ||
    process.env.DATABASE_URL ||
    'postgresql://postgres:postgres_dev_password@localhost:5433/crm_saas_db';

  const pool = new Pool({ connectionString });
  const client = await pool.connect();

  try {
    const migrationsDir = join(__dirname, 'migrations');
    const files = readdirSync(migrationsDir)
      .filter((f) => f.endsWith('.sql'))
      .sort();

    for (const file of files) {
      const sql = readFileSync(join(migrationsDir, file), 'utf-8');
      await client.query(sql);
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
