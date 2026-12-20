import { cookies } from 'next/headers';
import type { ActionResult } from './types';

export const LOYALTY_API_BASE_URL = (
  process.env.INTERNAL_API_URL ||
  process.env.NEXT_PUBLIC_API_URL ||
  'http://localhost:3001/api/v1'
).replace(/\/$/, '');

const TOKEN_COOKIE = 'crm_access_token';
const TENANT_COOKIE = 'crm_tenant_id';

export async function loyaltyServerFetch<T>(
  path: string,
  options: RequestInit & { idempotencyKey?: string } = {},
): Promise<ActionResult<T>> {
  const cookieStore = await cookies();
  const token = cookieStore.get(TOKEN_COOKIE)?.value?.trim();
  const tenantId = cookieStore.get(TENANT_COOKIE)?.value?.trim();

  if (!token || !tenantId) {
    return {
      ok: false,
      unauthorized: true,
      error: 'Sesi login Anda belum tersinkron. Silakan masuk kembali atau muat ulang halaman.',
    };
  }

  const { idempotencyKey, headers: rawHeaders, ...rest } = options;
  const headers = new Headers(rawHeaders);
  if (!(rest.body instanceof FormData) && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  headers.set('Authorization', `Bearer ${token}`);
  headers.set('x-tenant-id', tenantId);
  if (idempotencyKey) {
    headers.set('Idempotency-Key', idempotencyKey);
  }

  try {
    const res = await fetch(`${LOYALTY_API_BASE_URL}${path}`, {
      ...rest,
      headers,
      cache: 'no-store',
    });

    if (res.status === 401) {
      return {
        ok: false,
        unauthorized: true,
        error: 'Sesi Anda telah berakhir. Silakan masuk kembali.',
      };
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
      const rawMsg = Array.isArray(errObj.message)
        ? errObj.message.join(', ')
        : errObj.message || errObj.error || '';
      const friendly =
        res.status >= 500 && (!rawMsg || /^internal server error$/i.test(rawMsg.trim()))
          ? 'Terjadi kendala pada server Loyalty. Pastikan migrasi database 0032 sudah dijalankan.'
          : rawMsg || 'Terjadi kendala saat memproses permintaan.';
      return { ok: false, error: friendly };
    }

    return { ok: true, data: parsed as T };
  } catch {
    return {
      ok: false,
      error: 'Tidak dapat terhubung ke server. Periksa koneksi jaringan lalu coba lagi.',
    };
  }
}
