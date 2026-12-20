import { BadRequestException, Injectable, Logger } from '@nestjs/common';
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

    if (!/^https?:\/\/.+/i.test(cleanUrl)) {
      throw new BadRequestException('URL Server SYSPRO harus diawali http:// atau https://.');
    }
    if (!cleanTenantCode) {
      throw new BadRequestException('Kode Tenant SYSPRO wajib diisi.');
    }

    await this.databaseService.runInTenantTransaction(tenantId, async (tx) => {
      const [existing] = await tx.select().from(tenantErpIntegrations).limit(1);
      if (!existing) {
        if (!input.apiKey?.trim()) {
          throw new BadRequestException('Kunci integrasi SYSPRO wajib diisi saat konfigurasi pertama kali.');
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

    const baseUrl = config.baseUrl
      .replace(/\/+$/, '')
      .replace(/\/api\/integration\/v1$/i, '')
      .replace(/\/api$/i, '');
    try {
      const res = await fetch(`${baseUrl}/api/integration/v1/health`, {
        method: 'GET',
        headers: {
          'X-ERP-Integration-Key': apiKey,
          'X-Tenant-Code': config.tenantCode,
          'X-ERP-Company': config.tenantCode,
        },
        signal: AbortSignal.timeout(15000),
      });
      const rawText = await res.text();
      let data: {
        success?: boolean;
        ok?: boolean;
        status?: string;
        database?: string;
        tenant_code?: string;
        error?: string;
        message?: string;
      } | null = null;
      try {
        data = JSON.parse(rawText);
      } catch {
        data = null;
      }

      const isHtml = rawText.trim().startsWith('<');
      const ok =
        res.ok &&
        Boolean(data && (data.success === true || data.ok === true || data.status === 'UP'));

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
          : isHtml
            ? 'URL mengembalikan halaman web (HTML), bukan API SYSPRO. Pastikan URL mengarah ke backend API Go SYSPRO (misal http://localhost:8080).'
            : data?.message || data?.error || `SYSPRO merespons HTTP ${res.status} (format tidak sesuai kontrak /api/integration/v1/health).`,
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

    const baseUrl = config.baseUrl
      .replace(/\/+$/, '')
      .replace(/\/api\/integration\/v1$/i, '')
      .replace(/\/api$/i, '');
    const url = `${baseUrl}/api/integration/v1/analytics/daily-snapshot?date=${encodeURIComponent(dateYmd)}&window_days=${windowDays}`;
    try {
      const res = await fetch(url, {
        method: 'GET',
        headers: {
          'X-ERP-Integration-Key': apiKey,
          'X-Tenant-Code': config.tenantCode,
          'X-ERP-Company': config.tenantCode,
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

  async previewPartners(
    tenantId: string,
    limit = 10,
  ): Promise<{
    ok: boolean;
    total: number;
    partners: Array<{
      partner_id: number;
      partner_code: string;
      name: string;
      mobile_phone?: string;
      phone?: string;
      customer_group?: string;
      city?: string;
      sales_person_code?: string;
      sales_person_name?: string;
      is_active?: boolean;
    }>;
    message?: string;
  }> {
    const config = await this.databaseService.runInTenantTransaction(tenantId, async (tx) => {
      const [row] = await tx.select().from(tenantErpIntegrations).limit(1);
      return row ?? null;
    });
    if (!config) {
      return { ok: false, total: 0, partners: [], message: 'Konektor SYSPRO belum dikonfigurasi.' };
    }
    let apiKey: string;
    try {
      apiKey = this.cryptoService.decrypt(config.encryptedApiKey);
    } catch {
      return { ok: false, total: 0, partners: [], message: 'Gagal mendekripsi API Key SYSPRO.' };
    }

    const baseUrl = config.baseUrl
      .replace(/\/+$/, '')
      .replace(/\/api\/integration\/v1$/i, '')
      .replace(/\/api$/i, '');
    try {
      const res = await fetch(`${baseUrl}/api/integration/v1/partners?page=1&limit=${limit}`, {
        method: 'GET',
        headers: {
          'X-ERP-Integration-Key': apiKey,
          'X-Tenant-Code': config.tenantCode,
          'X-ERP-Company': config.tenantCode,
        },
        signal: AbortSignal.timeout(15000),
      });
      const body = (await res.json().catch(() => null)) as {
        success?: boolean;
        data?: Array<{
          partner_id: number;
          partner_code: string;
          name: string;
          mobile_phone?: string;
          phone?: string;
          customer_group?: string;
          city?: string;
          sales_person_code?: string;
          sales_person_name?: string;
          is_active?: boolean;
        }>;
        pagination?: { total?: number };
      } | null;

      if (!res.ok || !body?.success || !Array.isArray(body.data)) {
        return {
          ok: false,
          total: 0,
          partners: [],
          message: `Gagal menarik partner dari SYSPRO (HTTP ${res.status}).`,
        };
      }
      return {
        ok: true,
        total: body.pagination?.total ?? body.data.length,
        partners: body.data,
      };
    } catch (err) {
      return {
        ok: false,
        total: 0,
        partners: [],
        message: err instanceof Error ? err.message : 'Gagal menghubungi server SYSPRO ERP.',
      };
    }
  }

  async listErpTenants(tenantId: string): Promise<{
    ok: boolean;
    tenants: Array<{ db_code: string; db_database?: string; db_active?: string }>;
    message?: string;
  }> {
    const config = await this.databaseService.runInTenantTransaction(tenantId, async (tx) => {
      const [row] = await tx.select().from(tenantErpIntegrations).limit(1);
      return row ?? null;
    });
    if (!config) {
      return { ok: false, tenants: [], message: 'Konektor SYSPRO belum dikonfigurasi.' };
    }
    let apiKey: string;
    try {
      apiKey = this.cryptoService.decrypt(config.encryptedApiKey);
    } catch {
      return { ok: false, tenants: [], message: 'Gagal mendekripsi API Key SYSPRO.' };
    }

    const baseUrl = config.baseUrl
      .replace(/\/+$/, '')
      .replace(/\/api\/integration\/v1$/i, '')
      .replace(/\/api$/i, '');
    try {
      const res = await fetch(`${baseUrl}/api/integration/v1/tenants`, {
        method: 'GET',
        headers: {
          'X-ERP-Integration-Key': apiKey,
        },
        signal: AbortSignal.timeout(15000),
      });
      const body = (await res.json().catch(() => null)) as {
        success?: boolean;
        data?: Array<{ db_code: string; db_database?: string; db_active?: string }>;
      } | null;
      if (!res.ok || !body?.success || !Array.isArray(body.data)) {
        return {
          ok: false,
          tenants: [],
          message: `Gagal mengambil daftar tenant SYSPRO (HTTP ${res.status}).`,
        };
      }
      return { ok: true, tenants: body.data };
    } catch (err) {
      return {
        ok: false,
        tenants: [],
        message: err instanceof Error ? err.message : 'Gagal menghubungi server SYSPRO ERP.',
      };
    }
  }

  async fetchAllPartners(
    tenantId: string,
    maxPages = 10,
  ): Promise<{
    ok: boolean;
    partners: Array<{
      partner_id: number;
      partner_code: string;
      name: string;
      phone?: string;
      mobile_phone?: string;
      email?: string;
      customer_group?: string;
      city?: string;
      region?: string;
      sales_person_code?: string;
      sales_person_name?: string;
      credit_limit?: number;
      term_of_payment_days?: number;
      is_active?: boolean;
    }>;
    message?: string;
  }> {
    const config = await this.databaseService.runInTenantTransaction(tenantId, async (tx) => {
      const [row] = await tx.select().from(tenantErpIntegrations).limit(1);
      return row ?? null;
    });
    if (!config || !config.isActive) {
      return {
        ok: false,
        partners: [],
        message: 'Konektor SYSPRO Web ERP belum dikonfigurasi atau nonaktif di Pengaturan.',
      };
    }

    let apiKey: string;
    try {
      apiKey = this.cryptoService.decrypt(config.encryptedApiKey);
    } catch {
      return { ok: false, partners: [], message: 'Gagal mendekripsi API Key SYSPRO.' };
    }

    const baseUrl = config.baseUrl
      .replace(/\/+$/, '')
      .replace(/\/api\/integration\/v1$/i, '')
      .replace(/\/api$/i, '');

    const allPartners: Array<{
      partner_id: number;
      partner_code: string;
      name: string;
      phone?: string;
      mobile_phone?: string;
      email?: string;
      customer_group?: string;
      city?: string;
      region?: string;
      sales_person_code?: string;
      sales_person_name?: string;
      credit_limit?: number;
      term_of_payment_days?: number;
      is_active?: boolean;
    }> = [];

    try {
      for (let page = 1; page <= maxPages; page += 1) {
        const res = await fetch(`${baseUrl}/api/integration/v1/partners?page=${page}&limit=200`, {
          method: 'GET',
          headers: {
            'X-ERP-Integration-Key': apiKey,
            'X-Tenant-Code': config.tenantCode,
          },
          signal: AbortSignal.timeout(15000),
        });
        const body = (await res.json().catch(() => null)) as {
          success?: boolean;
          data?: typeof allPartners;
          pagination?: { total_pages?: number };
          message?: string;
          error?: string;
        } | null;

        if (!res.ok || !body?.success || !Array.isArray(body.data)) {
          return {
            ok: false,
            partners: allPartners,
            message:
              body?.message ||
              body?.error ||
              `Gagal menarik partner SYSPRO (HTTP ${res.status}).`,
          };
        }

        allPartners.push(...body.data);
        const totalPages = body.pagination?.total_pages ?? 1;
        if (page >= totalPages || body.data.length === 0) break;
      }

      await this.databaseService.runInTenantTransaction(tenantId, async (tx) => {
        await tx
          .update(tenantErpIntegrations)
          .set({ lastSyncAt: new Date(), lastHealthStatus: 'UP', updatedAt: new Date() })
          .where(eq(tenantErpIntegrations.id, config.id));
      });

      return { ok: true, partners: allPartners };
    } catch (err) {
      return {
        ok: false,
        partners: allPartners,
        message: err instanceof Error ? err.message : 'Gagal menghubungi server SYSPRO ERP.',
      };
    }
  }

  private async fetchPaginated<T>(
    tenantId: string,
    pathWithQuery: string,
    maxPages = 5,
  ): Promise<{ ok: boolean; items: T[]; message?: string }> {
    const config = await this.databaseService.runInTenantTransaction(tenantId, async (tx) => {
      const [row] = await tx.select().from(tenantErpIntegrations).limit(1);
      return row ?? null;
    });
    if (!config || !config.isActive) {
      return { ok: false, items: [], message: 'Konektor SYSPRO tidak aktif.' };
    }

    let apiKey: string;
    try {
      apiKey = this.cryptoService.decrypt(config.encryptedApiKey);
    } catch {
      return { ok: false, items: [], message: 'Gagal mendekripsi API Key SYSPRO.' };
    }

    const baseUrl = config.baseUrl
      .replace(/\/+$/, '')
      .replace(/\/api\/integration\/v1$/i, '')
      .replace(/\/api$/i, '');
    const sep = pathWithQuery.includes('?') ? '&' : '?';
    const items: T[] = [];

    try {
      for (let page = 1; page <= maxPages; page += 1) {
        const res = await fetch(`${baseUrl}${pathWithQuery}${sep}page=${page}&limit=200`, {
          method: 'GET',
          headers: {
            'X-ERP-Integration-Key': apiKey,
            'X-Tenant-Code': config.tenantCode,
            'X-ERP-Company': config.tenantCode,
          },
          signal: AbortSignal.timeout(15000),
        });
        const body = (await res.json().catch(() => null)) as {
          success?: boolean;
          data?: T[];
          pagination?: { total_pages?: number };
          message?: string;
        } | null;

        if (!res.ok || !body?.success || !Array.isArray(body.data)) {
          return {
            ok: false,
            items,
            message: body?.message || `SYSPRO HTTP ${res.status}`,
          };
        }
        items.push(...body.data);
        const totalPages = body.pagination?.total_pages ?? 1;
        if (page >= totalPages || body.data.length === 0) break;
      }
      return { ok: true, items };
    } catch (err) {
      return {
        ok: false,
        items,
        message: err instanceof Error ? err.message : 'SYSPRO unreachable',
      };
    }
  }

  async fetchProducts(tenantId: string, maxPages = 5) {
    return this.fetchPaginated<{
      product_id: number;
      product_code: string;
      name: string;
      category?: string;
      qty_available: number;
      min_stock?: number;
      base_price: number;
      is_active?: boolean;
      pricelists?: Array<{ min_qty?: number; price: number; discount_pct?: number; is_active?: boolean }>;
      updated_at?: string;
    }>(tenantId, '/api/integration/v1/products', maxPages);
  }

  async fetchSalesOrders(tenantId: string, fromDateYmd: string, maxPages = 5) {
    return this.fetchPaginated<{
      so_number: string;
      so_date: string;
      partner_id: number;
      partner_code: string;
      sales_person_code?: string;
      grand_total: number;
      items?: Array<{
        product_code: string;
        product_name: string;
        qty_ordered: number;
        unit_price: number;
        line_total: number;
      }>;
    }>(tenantId, `/api/integration/v1/sales-orders?from_date=${encodeURIComponent(fromDateYmd)}`, maxPages);
  }

  async fetchArAging(tenantId: string, asOfDateYmd: string, maxPages = 5) {
    return this.fetchPaginated<{
      partner_id: number;
      partner_code: string;
      partner_name: string;
      sales_person_code?: string;
      current: number;
      days_1_30: number;
      days_31_60: number;
      days_61_90: number;
      days_over_90: number;
      total_outstanding: number;
    }>(tenantId, `/api/integration/v1/ar-aging?as_of_date=${encodeURIComponent(asOfDateYmd)}`, maxPages);
  }
}
