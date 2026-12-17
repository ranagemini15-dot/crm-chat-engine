import { Injectable, OnModuleDestroy } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { drizzle, NodePgDatabase } from 'drizzle-orm/node-postgres';
import { sql } from 'drizzle-orm';
import { Pool } from 'pg';
import * as schema from './schema';

export type TenantDb = NodePgDatabase<typeof schema>;

@Injectable()
export class DatabaseService implements OnModuleDestroy {
  private readonly pool: Pool;
  public readonly db: TenantDb;

  constructor(private readonly configService: ConfigService) {
    const connectionString =
      this.configService.get<string>('DATABASE_URL') ||
      'postgresql://crm_app:crm_app_dev_password@localhost:5433/crm_saas_db';

    this.pool = new Pool({ connectionString });
    this.db = drizzle(this.pool, { schema });
  }

  /**
   * Executes a callback inside a PostgreSQL transaction with
   * `SET LOCAL app.current_tenant_id` enforced for Row-Level Security (RLS).
   */
  async runInTenantTransaction<T>(
    tenantId: string,
    callback: (tx: TenantDb) => Promise<T>,
  ): Promise<T> {
    return this.db.transaction(async (tx) => {
      await tx.execute(sql`SELECT set_config('app.current_tenant_id', ${tenantId}, true)`);
      return callback(tx);
    });
  }

  async ping(): Promise<boolean> {
    await this.pool.query('SELECT 1');
    return true;
  }

  async onModuleDestroy(): Promise<void> {
    await this.pool.end();
  }
}
