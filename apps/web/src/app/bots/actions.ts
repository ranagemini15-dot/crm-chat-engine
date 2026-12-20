'use server';

import { cookies } from 'next/headers';
import type { BotSessionItem, SandboxSimResult } from './types';

const TOKEN_COOKIE = 'crm_access_token';
const TENANT_COOKIE = 'crm_tenant_id';

function getServerApiBaseUrl(): string {
  return (
    process.env.INTERNAL_API_URL ||
    process.env.NEXT_PUBLIC_API_URL ||
    'http://localhost:3001/api/v1'
  ).replace(/\/$/, '');
}

type ServerActionResult<T> =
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
          ? String(
              Array.isArray((parsed as { message?: unknown }).message)
                ? (parsed as { message: unknown[] }).message.join(', ')
                : (parsed as { message?: unknown }).message,
            )
          : `Permintaan gagal (HTTP ${res.status}).`;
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

export async function getBotSessionsAction(
  status = 'active',
  limit = 50,
): Promise<ServerActionResult<BotSessionItem[]>> {
  const safeLimit = Math.min(Math.max(Math.round(limit || 50), 1), 200);
  const res = await serverApiFetch<BotSessionItem[]>(
    `/bots/sessions?status=${encodeURIComponent(status)}&limit=${safeLimit}`,
  );
  if (!res.ok) return res;
  return { ok: true, data: Array.isArray(res.data) ? res.data : [] };
}

export async function resetBotSessionAction(
  sessionId: string,
): Promise<ServerActionResult<{ ok: boolean; sessionId: string; conversationId?: string }>> {
  return serverApiFetch<{ ok: boolean; sessionId: string; conversationId?: string }>(
    `/bots/sessions/${encodeURIComponent(sessionId)}/reset`,
    { method: 'POST' },
  );
}

export async function simulateBotChatAction(
  botRole: string,
  payload: {
    message: string;
    history?: Array<{ role: 'user' | 'model'; text: string }>;
    simulateOutsideHours?: boolean;
  },
): Promise<ServerActionResult<SandboxSimResult>> {
  return serverApiFetch<SandboxSimResult>(
    `/bots/${encodeURIComponent(botRole)}/test-chat`,
    {
      method: 'POST',
      body: JSON.stringify(payload),
    },
  );
}

export async function updateBotConfigAction(
  botRole: string,
  payload: Record<string, unknown>,
): Promise<ServerActionResult<Record<string, unknown>>> {
  return serverApiFetch<Record<string, unknown>>(
    `/bots/${encodeURIComponent(botRole)}`,
    {
      method: 'PATCH',
      body: JSON.stringify(payload),
    },
  );
}
