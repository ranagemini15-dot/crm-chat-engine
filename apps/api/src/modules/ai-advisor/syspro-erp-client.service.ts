import { Injectable, Logger } from '@nestjs/common';
import { eq } from 'drizzle-orm';
import { CryptoService } from '../../common/crypto.service';
import { DatabaseService } from '../../database/database.service';
import { tenantErpIntegrations } from '../../database/schema';

export interface SysproDailySnapshot {
  date: string;
  window_days: number;
  sales_summary: {
    today_revenue: number;
    today_order_count: number;
    window_avg_daily_revenue: number;
    window_total_revenue: number;
    top_sales_persons: Array<{
      sales_person_code: string;
      sales_person_name: string;
      order_count: number;
      total_revenue: number;
    }>;
    group_trends: Array<{
      customer_group: string;
      city: string;
      order_count: number;
      total_revenue: number;
    }>;
  };
  shipment_alerts: Array<{
    shipment_number: string;
    so_number: string;
    partner_code: string;
    partner_name: string;
    sales_person_code: string;
    delivery_status: string;
    delay_days: number;
    scheduled_date: string;
  }>;
  stock_health: {
    low_or_out_of_stock: Array<{
      product_code: string;
      product_name: string;
      status: string;
      qty_available: number;
      min_stock: number;
      sold_window_qty: number;
      base_price: number;
    }>;
    slow_or_dead_stock: Array<{
      product_code: string;
      product_name: string;
      status?: string;
      qty_available: number;
      sold_window_qty: number;
      base_price: number;
    }>;
  };
  ar_aging_summary: {
    totals: {
      current: number;
      days_1_30: number;
      days_31_60: number;
      days_61_90: number;
      days_over_90: number;
      total_outstanding: number;
    };
    high_risk_partners: Array<{
      partner_id: number;
      partner_code: string;
      partner_name: string;
      sales_person_code: string;
      current: number;
      days_1_30: number;
      days_31_60: number;
      days_61_90: number;
      days_over_90: number;
      total_outstanding: number;
    }>;
    due_in_3_days: Array<{
      invoice_number: string;
      partner_code: string;
      partner_name: string;
      sales_person_code: string;
      due_date: string;
      outstanding_amount: number;
    }>;
  };
  customer_reorder_signals: Array<{
    partner_id: number;
    partner_code: string;
    partner_name: string;
    sales_person_code: string;
    last_so_date: string;
    avg_reorder_days: number;
    days_since_last_order: number;
    total_revenue_90d: number;
  }>;
  generated_at: string;
}

export interface SysproFetchResult {
  configured: boolean;
  reachable: boolean;
  snapshot: SysproDailySnapshot | null;
  error?: string;
}

@Injectable()
export class SysproErpClientService {
  private readonly logger = new Logger(SysproErpClientService.name);

  constructor(
    private readonly databaseService: DatabaseService,
    private readonly cryptoService: CryptoService,
  ) {}

  private maskApiKey(key: string): string {
    if (!key || key.length <= 8) return '••••••••';
    return `${key.slice(0, 4)}••••${key.slice(-4)}`;
  }

  async getIntegrationStatus(tenantId: string) {
    return this.databaseService.runInTenantTransaction(tenantId, async (tx) => {
      const [row] = await tx.select().from(tenantErpIntegrations).limit(1);
      if (!row) {
        return {
          configured: false,
          provider: 'syspro_web',
          baseUrl: '',
          tenantCode: '',
          maskedApiKey: '',
          isActive: false,
          lastSyncAt: null,
          lastHealthStatus: null,
        };
      }
      let masked = '••••••••';
      try {
        masked = this.maskApiKey(this.cryptoService.decrypt(row.encryptedApiKey));
      } catch {
        // ignore decrypt error for display
      }
      return {
        configured: true,
        provider: row.provider,
        baseUrl: row.baseUrl,
        tenantCode: row.tenantCode,
        maskedApiKey: masked,
        isActive: row.isActive,
        lastSyncAt: row.lastSyncAt,
        lastHealthStatus: row.lastHealthStatus,
      };
    });
  }

  async upsertIntegration(
    tenantId: string,
    input: { baseUrl: string; tenantCode: string; apiKey?: string; isActive?: boolean },
  ) {
    const cleanUrl = input.baseUrl.trim().replace(/\/+$/, '');
    const cleanTenantCode = input.tenantCode.trim();

    await this.databaseService.runInTenantTransaction(tenantId, async (tx) => {
      const [existing] = await tx.select().from(tenantErpIntegrations).limit(1);
      if (!existing) {
        if (!input.apiKey?.trim()) {
          throw new Error('API Key SYSPRO wajib diisi saat konfigurasi pertama kali.');
        }
        await tx.insert(tenantErpIntegrations).values({
          tenantId,
          provider: 'syspro_web',
          baseUrl: cleanUrl,
          tenantCode: cleanTenantCode,
          encryptedApiKey: this.cryptoService.encrypt(input.apiKey.trim()),
          isActive: input.isActive ?? true,
        });
      } else {
        const updateSet: Record<string, unknown> = {
          baseUrl: cleanUrl,
          tenantCode: cleanTenantCode,
          updatedAt: new Date(),
        };
        if (input.apiKey?.trim()) {
          updateSet.encryptedApiKey = this.cryptoService.encrypt(input.apiKey.trim());
        }
        if (input.isActive !== undefined) {
          updateSet.isActive = input.isActive;
        }
        await tx
          .update(tenantErpIntegrations)
          .set(updateSet)
          .where(eq(tenantErpIntegrations.id, existing.id));
      }
    });

    return this.getIntegrationStatus(tenantId);
  }

  async testConnection(tenantId: string): Promise<{
    ok: boolean;
    status: string;
    database?: string;
    tenantCode?: string;
    message: string;
  }> {
    const config = await this.databaseService.runInTenantTransaction(tenantId, async (tx) => {
      const [row] = await tx.select().from(tenantErpIntegrations).limit(1);
      return row ?? null;
    });
    if (!config) {
      return {
        ok: false,
        status: 'unconfigured',
        message: 'Integrasi SYSPRO Web ERP belum dikonfigurasi.',
      };
    }

    let apiKey: string;
    try {
      apiKey = this.cryptoService.decrypt(config.encryptedApiKey);
    } catch {
      return {
        ok: false,
        status: 'error',
        message: 'Kunci integrasi SYSPRO gagal didekripsi.',
      };
    }

    const baseUrl = config.baseUrl.replace(/\/+$/, '');
    try {
      const res = await fetch(`${baseUrl}/api/integration/v1/health`, {
        method: 'GET',
        headers: {
          'X-ERP-Integration-Key': apiKey,
          'X-Tenant-Code': config.tenantCode,
        },
        signal: AbortSignal.timeout(15000),
      });
      const data = (await res.json().catch(() => null)) as
        | { success?: boolean; status?: string; database?: string; tenant_code?: string }
        | null;

      const ok = res.ok && Boolean(data?.success);
      await this.databaseService.runInTenantTransaction(tenantId, async (tx) => {
        await tx
          .update(tenantErpIntegrations)
          .set({
            lastHealthStatus: ok ? 'UP' : 'DOWN',
            lastSyncAt: ok ? new Date() : config.lastSyncAt,
            updatedAt: new Date(),
          })
          .where(eq(tenantErpIntegrations.id, config.id));
      });

      return {
        ok,
        status: ok ? 'UP' : 'DOWN',
        database: data?.database,
        tenantCode: data?.tenant_code,
        message: ok
          ? `Terhubung ke SYSPRO (${data?.database ?? config.tenantCode})`
          : `SYSPRO merespons HTTP ${res.status}`,
      };
    } catch (err) {
      await this.databaseService.runInTenantTransaction(tenantId, async (tx) => {
        await tx
          .update(tenantErpIntegrations)
          .set({ lastHealthStatus: 'DOWN', updatedAt: new Date() })
          .where(eq(tenantErpIntegrations.id, config.id));
      });
      return {
        ok: false,
        status: 'DOWN',
        message: err instanceof Error ? err.message : 'Gagal menghubungi server SYSPRO ERP.',
      };
    }
  }

  async fetchDailySnapshot(
    tenantId: string,
    dateYmd: string,
    windowDays = 30,
  ): Promise<SysproFetchResult> {
    const config = await this.databaseService.runInTenantTransaction(tenantId, async (tx) => {
      const [row] = await tx.select().from(tenantErpIntegrations).limit(1);
      return row ?? null;
    });

    if (!config || !config.isActive) {
      return { configured: false, reachable: false, snapshot: null };
    }

    let apiKey: string;
    try {
      apiKey = this.cryptoService.decrypt(config.encryptedApiKey);
    } catch {
      return {
        configured: true,
        reachable: false,
        snapshot: null,
        error: 'Gagal mendekripsi API Key SYSPRO',
      };
    }

    const baseUrl = config.baseUrl.replace(/\/+$/, '');
    const url = `${baseUrl}/api/integration/v1/analytics/daily-snapshot?date=${encodeURIComponent(dateYmd)}&window_days=${windowDays}`;
    try {
      const res = await fetch(url, {
        method: 'GET',
        headers: {
          'X-ERP-Integration-Key': apiKey,
          'X-Tenant-Code': config.tenantCode,
        },
        signal: AbortSignal.timeout(15000),
      });

      if (!res.ok) {
        return {
          configured: true,
          reachable: false,
          snapshot: null,
          error: `HTTP ${res.status}`,
        };
      }

      const body = (await res.json()) as { success?: boolean; data?: SysproDailySnapshot };
      if (!body?.success || !body.data) {
        return {
          configured: true,
          reachable: false,
          snapshot: null,
          error: 'Payload daily-snapshot tidak valid',
        };
      }

      await this.databaseService.runInTenantTransaction(tenantId, async (tx) => {
        await tx
          .update(tenantErpIntegrations)
          .set({
            lastSyncAt: new Date(),
            lastHealthStatus: 'UP',
            updatedAt: new Date(),
          })
          .where(eq(tenantErpIntegrations.id, config.id));
      });

      return {
        configured: true,
        reachable: true,
        snapshot: body.data,
      };
    } catch (err) {
      this.logger.warn(
        { tenantId, error: err instanceof Error ? err.message : String(err) },
        'SYSPRO daily-snapshot unavailable; falling back to CRM-only mode',
      );
      return {
        configured: true,
        reachable: false,
        snapshot: null,
        error: err instanceof Error ? err.message : 'Timeout/unreachable',
      };
    }
  }
}
