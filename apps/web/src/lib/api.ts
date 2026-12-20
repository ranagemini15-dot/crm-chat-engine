'use client';

export const API_BASE_URL =
  process.env.NEXT_PUBLIC_API_URL || 'http://localhost:3001/api/v1';

export interface StoredUser {
  id: string;
  tenantId: string;
  email: string;
  fullName: string;
  role: string;
}

export function getAuthToken(): string | null {
  if (typeof window === 'undefined') return null;
  return localStorage.getItem('crm_access_token');
}

export function getStoredUser(): StoredUser | null {
  if (typeof window === 'undefined') return null;
  const raw = localStorage.getItem('crm_user');
  if (!raw) return null;
  try {
    return JSON.parse(raw) as StoredUser;
  } catch {
    return null;
  }
}

export function syncServerSessionCookie(token: string, tenantId: string): Promise<void> {
  if (typeof window === 'undefined' || !token || !tenantId) return Promise.resolve();
  return fetch('/api/auth/session', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ token, tenantId }),
  })
    .then(() => undefined)
    .catch(() => undefined);
}

export function clearServerSessionCookie(): Promise<void> {
  if (typeof window === 'undefined') return Promise.resolve();
  return fetch('/api/auth/session', { method: 'DELETE' })
    .then(() => undefined)
    .catch(() => undefined);
}

export function ensureServerSessionSynced(): Promise<void> {
  if (typeof window === 'undefined') return Promise.resolve();
  const token = getAuthToken();
  const user = getStoredUser();
  if (!token || !user?.tenantId) return Promise.resolve();
  return syncServerSessionCookie(token, user.tenantId);
}

export function saveAuthSession(token: string, user: StoredUser): void {
  localStorage.setItem('crm_access_token', token);
  localStorage.setItem('crm_user', JSON.stringify(user));
  void syncServerSessionCookie(token, user.tenantId);
}

export interface ImpersonationMeta {
  adminToken: string;
  adminUser: StoredUser;
  adminTenant: string | null;
  targetEmail: string;
  targetName: string;
  tenantName: string;
  tenantShortId: string;
  reason: string;
  expiresAt: string;
}

const IMPERSONATION_KEY = 'crm_impersonation_backup';

export function getImpersonationMeta(): ImpersonationMeta | null {
  if (typeof window === 'undefined') return null;
  const raw = sessionStorage.getItem(IMPERSONATION_KEY);
  if (!raw) return null;
  try {
    return JSON.parse(raw) as ImpersonationMeta;
  } catch {
    return null;
  }
}

export function startImpersonationSession(params: {
  accessToken: string;
  user: StoredUser;
  tenant: { id: string; shortId: string; name: string };
  reason: string;
  expiresAt: string;
}): void {
  const currentToken = getAuthToken();
  const currentUser = getStoredUser();
  if (!currentToken || !currentUser) return;
  const meta: ImpersonationMeta = {
    adminToken: currentToken,
    adminUser: currentUser,
    adminTenant: localStorage.getItem('crm_tenant'),
    targetEmail: params.user.email,
    targetName: params.user.fullName,
    tenantName: params.tenant.name,
    tenantShortId: params.tenant.shortId,
    reason: params.reason,
    expiresAt: params.expiresAt,
  };
  sessionStorage.setItem(IMPERSONATION_KEY, JSON.stringify(meta));
  saveAuthSession(params.accessToken, params.user);
  localStorage.setItem('crm_tenant', JSON.stringify(params.tenant));
}

export function endImpersonationSession(): boolean {
  if (typeof window === 'undefined') return false;
  const meta = getImpersonationMeta();
  if (!meta) return false;
  saveAuthSession(meta.adminToken, meta.adminUser);
  if (meta.adminTenant !== null) {
    localStorage.setItem('crm_tenant', meta.adminTenant);
  } else {
    localStorage.removeItem('crm_tenant');
  }
  sessionStorage.removeItem(IMPERSONATION_KEY);
  return true;
}

export function clearAuthSession(): void {
  localStorage.removeItem('crm_access_token');
  localStorage.removeItem('crm_user');
  localStorage.removeItem('crm_tenant');
  void clearServerSessionCookie();
  if (typeof window !== 'undefined') {
    sessionStorage.removeItem(IMPERSONATION_KEY);
  }
}

export async function apiFetch<T>(
  path: string,
  options: RequestInit = {},
): Promise<T> {
  const token = getAuthToken();
  const user = getStoredUser();

  const headers = new Headers(options.headers);
  if (!(options.body instanceof FormData) && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  if (token) {
    headers.set('Authorization', `Bearer ${token}`);
  }
  if (user?.tenantId) {
    headers.set('x-tenant-id', user.tenantId);
  }

  const res = await fetch(`${API_BASE_URL}${path}`, {
    ...options,
    headers,
  });

  if (res.status === 401 && typeof window !== 'undefined' && !path.startsWith('/auth/login')) {
    if (endImpersonationSession()) {
      window.location.href = '/super-admin';
      throw new Error('Sesi impersonasi berakhir. Mengembalikan ke Super Admin...');
    }
    clearAuthSession();
    window.location.href = '/login';
    throw new Error('Sesi berakhir. Mengalihkan ke halaman masuk...');
  }

  const text = await res.text();
  const data = text ? (JSON.parse(text) as unknown) : {};

  if (!res.ok) {
    const errObj = data as { message?: string | string[] };
    const msg = Array.isArray(errObj.message)
      ? errObj.message.join(', ')
      : errObj.message || 'Terjadi kesalahan saat memproses permintaan.';
    throw new Error(msg);
  }

  return data as T;
}
