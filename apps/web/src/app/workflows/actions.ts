'use server';

import { cookies } from 'next/headers';
import type {
  AutomationWorkflow,
  WaFlowOption,
  WorkflowAnalytics,
  WorkflowExecutionItem,
  WorkflowExecutionStepItem,
  WorkflowLog,
  WorkflowValidationResult,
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

export async function listWorkflowsAction() {
  return serverApiFetch<AutomationWorkflow[]>('/workflows');
}

export async function createWorkflowAction(payload: Record<string, unknown>) {
  return serverApiFetch<AutomationWorkflow>('/workflows', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export async function updateWorkflowAction(id: string, payload: Record<string, unknown>) {
  return serverApiFetch<AutomationWorkflow>(`/workflows/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    body: JSON.stringify(payload),
  });
}

export async function toggleWorkflowAction(id: string, isActive: boolean) {
  return serverApiFetch<AutomationWorkflow>(`/workflows/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    body: JSON.stringify({ isActive }),
  });
}

export async function duplicateWorkflowAction(id: string) {
  return serverApiFetch<AutomationWorkflow>(`/workflows/${encodeURIComponent(id)}/duplicate`, {
    method: 'POST',
  });
}

export async function deleteWorkflowAction(id: string) {
  return serverApiFetch<{ deleted: boolean }>(`/workflows/${encodeURIComponent(id)}`, {
    method: 'DELETE',
  });
}

export async function rotateWorkflowWebhookTokenAction(id: string) {
  return serverApiFetch<{ workflowId: string; webhookTriggerToken: string }>(
    `/workflows/${encodeURIComponent(id)}/rotate-webhook-token`,
    { method: 'POST' },
  );
}

export async function listWorkflowLogsAction(id: string) {
  return serverApiFetch<WorkflowLog[]>(`/workflows/${encodeURIComponent(id)}/logs`);
}

export async function listWorkflowExecutionsAction(
  id: string,
  params?: { status?: string; search?: string },
) {
  const qs = new URLSearchParams();
  if (params?.status && params.status !== 'all') qs.set('status', params.status);
  if (params?.search?.trim()) qs.set('search', params.search.trim());
  const suffix = qs.toString() ? `?${qs.toString()}` : '';
  return serverApiFetch<WorkflowExecutionItem[]>(
    `/workflows/${encodeURIComponent(id)}/executions${suffix}`,
  );
}

export async function getExecutionStepsAction(workflowId: string, executionId: string) {
  return serverApiFetch<WorkflowExecutionStepItem[]>(
    `/workflows/${encodeURIComponent(workflowId)}/executions/${encodeURIComponent(executionId)}/steps`,
  );
}

export async function cancelWorkflowExecutionAction(workflowId: string, executionId: string) {
  return serverApiFetch<{ cancelled: boolean }>(
    `/workflows/${encodeURIComponent(workflowId)}/executions/${encodeURIComponent(executionId)}/cancel`,
    { method: 'POST' },
  );
}

export async function validateWorkflowAction(payload: Record<string, unknown>) {
  return serverApiFetch<WorkflowValidationResult>('/workflows/validate', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export async function getWorkflowAnalyticsAction(id: string) {
  return serverApiFetch<WorkflowAnalytics>(`/workflows/${encodeURIComponent(id)}/analytics`);
}

export async function listWaFlowsForWorkflowAction(): Promise<ServerActionResult<WaFlowOption[]>> {
  const res = await serverApiFetch<unknown>('/flows');
  if (!res.ok) return res;
  const raw = res.data;
  const list = Array.isArray(raw)
    ? raw
    : raw && typeof raw === 'object' && Array.isArray((raw as { data?: unknown }).data)
      ? (raw as { data: unknown[] }).data
      : raw && typeof raw === 'object' && Array.isArray((raw as { items?: unknown }).items)
        ? (raw as { items: unknown[] }).items
        : [];
  const options: WaFlowOption[] = list
    .filter((f): f is Record<string, unknown> => Boolean(f && typeof f === 'object' && 'id' in f))
    .map((f) => ({
      id: String(f.id),
      name: String(f.name ?? f.title ?? 'Flow tanpa nama'),
      isActive: typeof f.isActive === 'boolean' ? f.isActive : undefined,
    }));
  return { ok: true, data: options };
}
