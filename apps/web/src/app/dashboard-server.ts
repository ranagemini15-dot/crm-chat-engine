import { unstable_cache } from 'next/cache';
import { cookies } from 'next/headers';
import type {
  DashboardActionResult,
  DashboardAnalyticsData,
  DashboardFilterParams,
  DashboardOperationsData,
  DashboardSummaryData,
} from './dashboard-types';

const TOKEN_COOKIE = 'crm_access_token';
const TENANT_COOKIE = 'crm_tenant_id';

export function getDashboardApiBaseUrl(): string {
  return (
    process.env.INTERNAL_API_URL ||
    process.env.NEXT_PUBLIC_API_URL ||
    'http://localhost:3001/api/v1'
  ).replace(/\/$/, '');
}

export interface DashboardServerSession {
  token: string;
  tenantId: string;
  userId: string;
  role: string;
  scopeKey: string;
}

class DashboardFetchError extends Error {
  constructor(
    message: string,
    public readonly status: number,
    public readonly unauthorized = false,
  ) {
    super(message);
  }
}

function decodeJwtClaims(token: string): { sub?: string; role?: string } {
  try {
    const parts = token.split('.');
    if (parts.length < 2) return {};
    const normalized = parts[1].replace(/-/g, '+').replace(/_/g, '/');
    const padLen = (4 - (normalized.length % 4)) % 4;
    const json = Buffer.from(`${normalized}${'='.repeat(padLen)}`, 'base64').toString('utf8');
    const parsed = JSON.parse(json) as { sub?: unknown; role?: unknown };
    return {
      sub: typeof parsed.sub === 'string' ? parsed.sub : undefined,
      role: typeof parsed.role === 'string' ? parsed.role.toLowerCase() : undefined,
    };
  } catch {
    return {};
  }
}

export async function getDashboardServerSession(): Promise<DashboardServerSession | null> {
  const cookieStore = await cookies();
  const token = cookieStore.get(TOKEN_COOKIE)?.value?.trim();
  const tenantId = cookieStore.get(TENANT_COOKIE)?.value?.trim();

  if (!token || !tenantId) return null;

  const claims = decodeJwtClaims(token);
  const role = claims.role || 'agent';
  const userId = claims.sub || 'unknown';
  const isTenantWide = role === 'owner' || role === 'admin' || role === 'super_admin';
  const scopeKey = isTenantWide ? `tenant:${role}` : `${role}:${userId}`;

  return { token, tenantId, userId, role, scopeKey };
}

function buildQuery(filter: DashboardFilterParams): string {
  const sp = new URLSearchParams();
  sp.set('range', filter.range);
  if (filter.channelId) {
    sp.set('channelId', filter.channelId);
  }
  return sp.toString();
}

async function rawDashboardFetch<T>(
  session: DashboardServerSession,
  endpointPath: string,
  filter: DashboardFilterParams,
): Promise<T> {
  const qs = buildQuery(filter);
  const url = `${getDashboardApiBaseUrl()}${endpointPath}${qs ? `?${qs}` : ''}`;

  const res = await fetch(url, {
    method: 'GET',
    headers: {
      Authorization: `Bearer ${session.token}`,
      'x-tenant-id': session.tenantId,
      'Content-Type': 'application/json',
    },
    cache: 'no-store',
  });

  if (res.status === 401) {
    throw new DashboardFetchError(
      'Sesi Anda telah berakhir. Silakan masuk kembali.',
      401,
      true,
    );
  }

  const text = await res.text();
  let parsed: unknown = {};
  if (text) {
    try {
      parsed = JSON.parse(text);
    } catch {
      parsed = {};
    }
  }

  if (!res.ok) {
    const errObj = parsed as { message?: string | string[]; error?: string };
    const msg = Array.isArray(errObj.message)
      ? errObj.message.join(', ')
      : errObj.message || errObj.error || 'Gagal memuat data Dashboard dari server.';
    throw new DashboardFetchError(msg, res.status, false);
  }

  return parsed as T;
}

async function fetchWithSectionCache<T>(
  section: 'summary' | 'operations' | 'analytics',
  endpointPath: string,
  filter: DashboardFilterParams,
  revalidateSeconds: number,
): Promise<DashboardActionResult<T>> {
  const session = await getDashboardServerSession();
  if (!session) {
    return {
      ok: false,
      unauthorized: true,
      error: 'Sesi login sedang disinkronkan. Mohon tunggu sebentar...',
    };
  }

  const channelKey = filter.channelId ?? 'all';
  const tags = [
    'dashboard',
    `dashboard:${session.tenantId}`,
    `dashboard:${session.tenantId}:${section}`,
  ];

  // Raw JWT token is intentionally NOT included in cache key array.
  const cachedLoader = unstable_cache(
    async () => rawDashboardFetch<T>(session, endpointPath, filter),
    [`dash-v2-${section}`, session.tenantId, session.scopeKey, filter.range, channelKey],
    {
      revalidate: revalidateSeconds,
      tags,
    },
  );

  try {
    const data = await cachedLoader();
    return { ok: true, data };
  } catch (err) {
    if (err instanceof DashboardFetchError) {
      return {
        ok: false,
        unauthorized: err.unauthorized,
        error: err.message,
      };
    }
    return {
      ok: false,
      error: 'Tidak dapat terhubung ke server Dashboard. Periksa koneksi lalu coba segarkan.',
    };
  }
}

export async function fetchDashboardSummaryServer(
  filter: DashboardFilterParams,
): Promise<DashboardActionResult<DashboardSummaryData>> {
  return fetchWithSectionCache<DashboardSummaryData>(
    'summary',
    '/dashboard/summary',
    filter,
    30,
  );
}

export async function fetchDashboardOperationsServer(
  filter: DashboardFilterParams,
): Promise<DashboardActionResult<DashboardOperationsData>> {
  return fetchWithSectionCache<DashboardOperationsData>(
    'operations',
    '/dashboard/operations',
    filter,
    15,
  );
}

export async function fetchDashboardAnalyticsServer(
  filter: DashboardFilterParams,
): Promise<DashboardActionResult<DashboardAnalyticsData>> {
  return fetchWithSectionCache<DashboardAnalyticsData>(
    'analytics',
    '/dashboard/analytics',
    filter,
    30,
  );
}
