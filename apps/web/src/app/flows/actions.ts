'use server';

import { cookies } from 'next/headers';
import type {
  FlowStep,
  FlowSubmission,
  MetaFlowConfig,
  MetaFlowValidationResult,
  PaginatedFlowSubmissions,
  WaFlow,
} from './types';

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

export async function listFlowSubmissionsPaginatedAction(
  id: string,
  params: { cursor?: string | null; limit?: number; q?: string; source?: string },
) {
  const qs = new URLSearchParams({ paginated: '1', limit: String(params.limit ?? 25) });
  if (params.cursor) qs.set('cursor', params.cursor);
  if (params.q?.trim()) qs.set('q', params.q.trim());
  if (params.source && params.source !== 'all') qs.set('source', params.source);
  return serverApiFetch<PaginatedFlowSubmissions>(
    `/flows/${encodeURIComponent(id)}/submissions?${qs.toString()}`,
  );
}

// ===== Meta Flows Config & Lifecycle Server Actions =====

export async function getMetaFlowConfigAction() {
  return serverApiFetch<MetaFlowConfig>('/flows/meta-config');
}

export async function updateMetaFlowConfigAction(payload: Record<string, unknown>) {
  return serverApiFetch<MetaFlowConfig>('/flows/meta-config', {
    method: 'PATCH',
    body: JSON.stringify(payload),
  });
}

export async function generateMetaFlowKeysAction() {
  return serverApiFetch<MetaFlowConfig>('/flows/meta-config/generate-keys', {
    method: 'POST',
  });
}

export async function uploadMetaPublicKeyAction() {
  return serverApiFetch<{ ok: boolean; uploadedAt: string }>(
    '/flows/meta-config/upload-public-key',
    { method: 'POST' },
  );
}

export async function testMetaFlowPingAction() {
  return serverApiFetch<{ ok: boolean; latencyMs: number; status: string; message: string }>(
    '/flows/meta-config/test-ping',
    { method: 'POST' },
  );
}

export async function validateFlowJsonAction(payload: {
  flowJson?: unknown;
  generateFromSteps?: boolean;
  flowName?: string;
  steps?: FlowStep[];
}) {
  return serverApiFetch<{
    flowJson: Record<string, unknown>;
    validation: MetaFlowValidationResult;
  }>('/flows/validate-json', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export async function syncFlowToMetaAction(id: string, publicEndpointBaseUrl?: string) {
  return serverApiFetch<{ flow: WaFlow; validation: MetaFlowValidationResult }>(
    `/flows/${encodeURIComponent(id)}/meta/sync`,
    {
      method: 'POST',
      body: JSON.stringify({ publicEndpointBaseUrl }),
    },
  );
}

export async function publishMetaFlowAction(id: string) {
  return serverApiFetch<WaFlow>(`/flows/${encodeURIComponent(id)}/meta/publish`, {
    method: 'POST',
  });
}

export async function deprecateMetaFlowAction(id: string) {
  return serverApiFetch<WaFlow>(`/flows/${encodeURIComponent(id)}/meta/deprecate`, {
    method: 'POST',
  });
}

export async function refreshMetaFlowStatusAction(id: string) {
  return serverApiFetch<WaFlow>(`/flows/${encodeURIComponent(id)}/meta/refresh-status`, {
    method: 'POST',
  });
}
