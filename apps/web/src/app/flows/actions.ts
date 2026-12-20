'use server';

import { cookies } from 'next/headers';
import type { FlowSubmission, WaFlow } from './types';

const TOKEN_COOKIE = 'crm_access_token';
const TENANT_COOKIE = 'crm_tenant_id';

function getServerApiBaseUrl(): string {
  return (
    process.env.INTERNAL_API_URL ||
    process.env.NEXT_PUBLIC_API_URL ||
    'http://localhost:3001/api/v1'
  ).replace(/\/$/, '');
}

export type ServerActionResult<T> =
  | { ok: true; data: T }
  | { ok: false; fallbackToClient?: boolean; error: string };

async function serverApiFetch<T>(
  path: string,
  init: RequestInit = {},
): Promise<ServerActionResult<T>> {
  const cookieStore = await cookies();
  const token = cookieStore.get(TOKEN_COOKIE)?.value?.trim();
  const tenantId = cookieStore.get(TENANT_COOKIE)?.value?.trim();

  if (!token || !tenantId) {
    return {
      ok: false,
      fallbackToClient: true,
      error: 'Sesi server belum tersinkronisasi.',
    };
  }

  const baseUrl = getServerApiBaseUrl();
  const headers = new Headers(init.headers);
  headers.set('Authorization', `Bearer ${token}`);
  headers.set('X-Tenant-Id', tenantId);
  if (init.body && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  try {
    const res = await fetch(`${baseUrl}${path}`, {
      ...init,
      headers,
      cache: 'no-store',
      signal: init.signal ?? AbortSignal.timeout(25000),
    });

    if (res.status === 401) {
      return {
        ok: false,
        fallbackToClient: true,
        error: 'Sesi tidak valid atau kedaluwarsa.',
      };
    }

    const text = await res.text();
    let parsed: unknown = null;
    if (text) {
      try {
        parsed = JSON.parse(text);
      } catch {
        parsed = text;
      }
    }

    if (!res.ok) {
      const msg =
        parsed && typeof parsed === 'object' && 'message' in parsed
          ? Array.isArray((parsed as { message: unknown }).message)
            ? (parsed as { message: string[] }).message.join(', ')
            : String((parsed as { message: unknown }).message)
          : `Permintaan gagal (HTTP ${res.status})`;
      return { ok: false, error: msg };
    }

    return { ok: true, data: parsed as T };
  } catch (err) {
    return {
      ok: false,
      fallbackToClient: true,
      error: err instanceof Error ? err.message : 'Gagal menghubungi server API.',
    };
  }
}

export async function listFlowsAction() {
  return serverApiFetch<WaFlow[]>('/flows');
}

export async function createFlowAction(payload: Record<string, unknown>) {
  return serverApiFetch<WaFlow>('/flows', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export async function updateFlowAction(id: string, payload: Record<string, unknown>) {
  return serverApiFetch<WaFlow>(`/flows/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    body: JSON.stringify(payload),
  });
}

export async function toggleFlowAction(id: string, isActive: boolean) {
  return serverApiFetch<WaFlow>(`/flows/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    body: JSON.stringify({ isActive }),
  });
}

export async function duplicateFlowAction(id: string) {
  return serverApiFetch<WaFlow>(`/flows/${encodeURIComponent(id)}/duplicate`, {
    method: 'POST',
  });
}

export async function deleteFlowAction(id: string) {
  return serverApiFetch<{ deleted: boolean }>(`/flows/${encodeURIComponent(id)}`, {
    method: 'DELETE',
  });
}

export async function listFlowSubmissionsAction(id: string) {
  return serverApiFetch<FlowSubmission[]>(`/flows/${encodeURIComponent(id)}/submissions`);
}
