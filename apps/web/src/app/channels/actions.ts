'use server';

import { revalidatePath, revalidateTag } from 'next/cache';
import { cookies } from 'next/headers';
import type {
  ActionResult,
  AgentOption,
  BulkWebhookResult,
  ChannelAutoReplyConfig,
  ChannelBusinessHours,
  ChannelDelayConfig,
  ChannelItem,
  ChannelRoutingConfig,
  HealthCheckResult,
  QrPayload,
  RotateWebhookSecretResult,
  TestMessageResult,
} from './types';

function getServerApiBaseUrl(): string {
  return (
    process.env.INTERNAL_API_URL ||
    process.env.NEXT_PUBLIC_API_URL ||
    'http://localhost:3001/api/v1'
  ).replace(/\/$/, '');
}

async function getServerSessionHeaders(): Promise<{
  headers: Record<string, string>;
  hasAuth: boolean;
}> {
  const cookieStore = await cookies();
  const token = cookieStore.get('crm_access_token')?.value ?? '';
  const tenantId = cookieStore.get('crm_tenant_id')?.value ?? '';

  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };
  if (token) headers.Authorization = `Bearer ${token}`;
  if (tenantId) headers['x-tenant-id'] = tenantId;

  return { headers, hasAuth: Boolean(token && tenantId) };
}

function isValidHttpUrl(raw: string): boolean {
  try {
    const parsed = new URL(raw);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

function normalizeErrorMessage(status: number, rawMessage?: string | string[]): string {
  const msg = Array.isArray(rawMessage) ? rawMessage.join(', ') : rawMessage ?? '';
  if (status === 401) {
    return 'Sesi Anda telah berakhir. Silakan muat ulang halaman atau masuk kembali.';
  }
  if (status === 403) {
    return 'Anda tidak memiliki izin untuk melakukan tindakan ini.';
  }
  if (msg) return msg;
  return 'Terjadi kendala saat memproses permintaan. Silakan coba lagi.';
}

async function serverApiFetch<T>(
  path: string,
  options: RequestInit & { tags?: string[] } = {},
): Promise<ActionResult<T>> {
  const { headers: sessionHeaders, hasAuth } = await getServerSessionHeaders();
  if (!hasAuth) {
    return {
      ok: false,
      code: 'SESSION_MISSING',
      error: 'Sesi login server belum tersinkronisasi.',
    };
  }

  try {
    const { tags, ...fetchInit } = options;
    const response = await fetch(`${getServerApiBaseUrl()}${path}`, {
      ...fetchInit,
      headers: {
        ...sessionHeaders,
        ...(fetchInit.headers as Record<string, string> | undefined),
      },
      ...(tags ? { next: { tags } } : { cache: 'no-store' }),
    });

    const text = await response.text();
    let parsed: unknown = {};
    if (text) {
      try {
        parsed = JSON.parse(text) as unknown;
      } catch {
        parsed = {};
      }
    }

    if (!response.ok) {
      const errObj = parsed as { message?: string | string[]; code?: string };
      return {
        ok: false,
        code: errObj.code ?? `HTTP_${response.status}`,
        error: normalizeErrorMessage(response.status, errObj.message),
      };
    }

    return { ok: true, data: parsed as T };
  } catch {
    return {
      ok: false,
      code: 'NETWORK_ERROR',
      error: 'Tidak dapat terhubung ke server. Periksa koneksi jaringan Anda lalu coba lagi.',
    };
  }
}

function revalidateChannelsCache() {
  revalidateTag('channels');
  revalidatePath('/channels');
}

export interface CreateChannelInput {
  name: string;
  phoneNumber?: string;
  engineType: 'WHATSAPP_BAILEYS' | 'WHATSAPP_CLOUD';
  poolGroup?: string;
  warmupDailyLimit?: number;
  routingConfig?: ChannelRoutingConfig;
  cloudCredentials?: {
    token?: string;
    numberId?: string;
    businessId?: string;
  };
}

export interface UpdateChannelInput {
  name?: string;
  phoneNumber?: string;
  webhookForwardUrl?: string | null;
  delayConfig?: ChannelDelayConfig | null;
  routingConfig?: ChannelRoutingConfig | null;
  autoReplyConfig?: ChannelAutoReplyConfig | null;
  businessHours?: ChannelBusinessHours | null;
  poolGroup?: string | null;
  warmupDailyLimit?: number;
  cloudCredentials?: {
    token?: string;
    numberId?: string;
    businessId?: string;
  };
}

export async function fetchChannelsAction(): Promise<ActionResult<ChannelItem[]>> {
  return serverApiFetch<ChannelItem[]>('/channels', {
    method: 'GET',
    tags: ['channels'],
  });
}

export async function fetchTenantAgentsAction(): Promise<ActionResult<AgentOption[]>> {
  const res = await serverApiFetch<AgentOption[]>('/users', { method: 'GET' });
  if (!res.ok) {
    // Supervisor mungkin tidak punya akses ke /users — kembalikan daftar kosong tanpa memblokir UI
    if (res.code === 'HTTP_403') {
      return { ok: true, data: [] };
    }
    return res;
  }
  const safeAgents = (Array.isArray(res.data) ? res.data : []).map((u) => ({
    id: u.id,
    fullName: u.fullName,
    email: u.email,
    role: u.role,
    isActive: Boolean(u.isActive),
  }));
  return { ok: true, data: safeAgents };
}

export async function createChannelAction(
  input: CreateChannelInput,
): Promise<ActionResult<ChannelItem>> {
  const name = input.name?.trim();
  if (!name) {
    return { ok: false, error: 'Nama nomor WhatsApp wajib diisi.' };
  }
  if (input.engineType === 'WHATSAPP_CLOUD') {
    if (!input.cloudCredentials?.token?.trim() || !input.cloudCredentials?.numberId?.trim()) {
      return {
        ok: false,
        error: 'Access Token dan Phone Number ID wajib diisi untuk Meta Cloud API.',
      };
    }
  }
  if (input.warmupDailyLimit !== undefined && input.warmupDailyLimit < 1) {
    return { ok: false, error: 'Batas harian minimal 1 pesan.' };
  }

  const res = await serverApiFetch<ChannelItem>('/channels', {
    method: 'POST',
    body: JSON.stringify({
      name,
      phoneNumber: input.phoneNumber?.trim() || undefined,
      engineType: input.engineType,
      poolGroup: input.poolGroup?.trim() || undefined,
      warmupDailyLimit: input.warmupDailyLimit,
      routingConfig: input.routingConfig,
      cloudCredentials:
        input.engineType === 'WHATSAPP_CLOUD'
          ? {
              token: input.cloudCredentials?.token?.trim(),
              numberId: input.cloudCredentials?.numberId?.trim(),
              businessId: input.cloudCredentials?.businessId?.trim() || undefined,
            }
          : undefined,
    }),
  });

  if (res.ok) revalidateChannelsCache();
  return res;
}

export async function updateChannelAction(
  id: string,
  input: UpdateChannelInput,
): Promise<ActionResult<ChannelItem>> {
  if (!id) return { ok: false, error: 'ID nomor tidak valid.' };

  if (input.webhookForwardUrl && !isValidHttpUrl(input.webhookForwardUrl.trim())) {
    return {
      ok: false,
      error: 'Alamat Webhook Forward harus diawali dengan http:// atau https://',
    };
  }
  if (input.delayConfig && input.delayConfig.minDelayMs > input.delayConfig.maxDelayMs) {
    return {
      ok: false,
      error: 'Jeda minimum tidak boleh lebih besar dari jeda maksimum.',
    };
  }
  if (input.warmupDailyLimit !== undefined && input.warmupDailyLimit < 1) {
    return { ok: false, error: 'Batas harian minimal 1 pesan.' };
  }

  const res = await serverApiFetch<ChannelItem>(`/channels/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    body: JSON.stringify(input),
  });

  if (res.ok) revalidateChannelsCache();
  return res;
}

export async function deleteChannelAction(
  id: string,
): Promise<ActionResult<{ deleted: boolean; id: string }>> {
  if (!id) return { ok: false, error: 'ID nomor tidak valid.' };
  const res = await serverApiFetch<{ deleted: boolean; id: string }>(
    `/channels/${encodeURIComponent(id)}`,
    { method: 'DELETE' },
  );
  if (res.ok) revalidateChannelsCache();
  return res;
}

export async function disconnectChannelAction(
  id: string,
): Promise<ActionResult<{ ok: boolean; status: string }>> {
  if (!id) return { ok: false, error: 'ID nomor tidak valid.' };
  const res = await serverApiFetch<{ ok: boolean; status: string }>(
    `/channels/${encodeURIComponent(id)}/disconnect`,
    { method: 'POST' },
  );
  if (res.ok) revalidateChannelsCache();
  return res;
}

export async function restartChannelAction(
  id: string,
): Promise<ActionResult<{ ok: boolean; status: string }>> {
  if (!id) return { ok: false, error: 'ID nomor tidak valid.' };
  const res = await serverApiFetch<{ ok: boolean; status: string }>(
    `/channels/${encodeURIComponent(id)}/restart`,
    { method: 'POST' },
  );
  if (res.ok) revalidateChannelsCache();
  return res;
}

export async function getChannelQrAction(id: string): Promise<ActionResult<QrPayload>> {
  if (!id) return { ok: false, error: 'ID nomor tidak valid.' };
  return serverApiFetch<QrPayload>(`/channels/${encodeURIComponent(id)}/qr`, {
    method: 'GET',
  });
}

export async function checkChannelHealthAction(
  id: string,
): Promise<ActionResult<HealthCheckResult>> {
  if (!id) return { ok: false, error: 'ID nomor tidak valid.' };
  const res = await serverApiFetch<HealthCheckResult>(
    `/channels/${encodeURIComponent(id)}/health`,
    { method: 'GET' },
  );
  if (res.ok) revalidatePath('/channels');
  return res;
}

export async function syncAllChannelStatusAction(): Promise<
  ActionResult<{ synced: number; channels: Array<{ id: string; instanceName: string; status: string }> }>
> {
  const res = await serverApiFetch<{
    synced: number;
    channels: Array<{ id: string; instanceName: string; status: string }>;
  }>('/channels/sync-status', { method: 'POST' });
  if (res.ok) revalidateChannelsCache();
  return res;
}

export async function syncChannelContactsAction(
  id: string,
): Promise<ActionResult<{ ok: boolean; synced: number; totalFetched: number }>> {
  if (!id) return { ok: false, error: 'ID nomor tidak valid.' };
  return serverApiFetch<{ ok: boolean; synced: number; totalFetched: number }>(
    `/channels/${encodeURIComponent(id)}/sync-contacts`,
    { method: 'POST' },
  );
}

export async function sendTestMessageAction(
  id: string,
  payload: { phone: string; message?: string },
): Promise<ActionResult<TestMessageResult>> {
  const digits = payload.phone.replace(/[^0-9]/g, '');
  if (!digits || digits.length < 8) {
    return {
      ok: false,
      error: 'Nomor tujuan tidak valid. Contoh format yang benar: 628123456789.',
    };
  }
  return serverApiFetch<TestMessageResult>(
    `/channels/${encodeURIComponent(id)}/test-message`,
    {
      method: 'POST',
      body: JSON.stringify({
        phone: digits,
        message: payload.message?.trim() || undefined,
      }),
    },
  );
}

export async function rotateWebhookSecretAction(
  id: string,
): Promise<ActionResult<RotateWebhookSecretResult>> {
  if (!id) return { ok: false, error: 'ID nomor tidak valid.' };
  const res = await serverApiFetch<RotateWebhookSecretResult>(
    `/channels/${encodeURIComponent(id)}/rotate-webhook-secret`,
    { method: 'POST' },
  );
  if (res.ok) revalidatePath('/channels');
  return res;
}

export async function updateBulkWebhookAction(
  webhookUrl: string,
): Promise<ActionResult<BulkWebhookResult>> {
  const trimmed = webhookUrl.trim();
  if (!trimmed || !isValidHttpUrl(trimmed)) {
    return {
      ok: false,
      error: 'Masukkan alamat Webhook URL yang valid (diawali http:// atau https://).',
    };
  }
  const res = await serverApiFetch<BulkWebhookResult>('/channels/update-webhook', {
    method: 'POST',
    body: JSON.stringify({ webhookUrl: trimmed }),
  });
  if (res.ok) revalidatePath('/channels');
  return res;
}
