'use server';

import { revalidatePath } from 'next/cache';
import { cookies } from 'next/headers';
import type {
  ActionResult,
  AgentOption,
  ChannelOption,
  CtwaAssignMode,
  CtwaCampaign,
  CtwaCapiConfig,
  CtwaCapiLogItem,
  CtwaEventItem,
  CtwaOverviewResponse,
  CtwaPlatform,
  FlowOption,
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

function normalizeErrorMessage(status: number, rawMessage?: string | string[]): string {
  const msg = Array.isArray(rawMessage) ? rawMessage.join(', ') : rawMessage ?? '';
  if (status === 401) {
    return 'Sesi Anda telah berakhir. Silakan muat ulang halaman atau masuk kembali.';
  }
  if (status === 403) {
    return msg || 'Peran akun Anda tidak memiliki izin untuk melakukan tindakan ini.';
  }
  if (status >= 500 && (!msg || /^internal server error$/i.test(msg.trim()))) {
    return 'Server sedang mengalami kendala saat memuat data iklan. Pastikan migrasi database 0030 sudah dijalankan.';
  }
  if (msg) return msg;
  return 'Terjadi kendala saat memproses permintaan. Silakan coba lagi.';
}

async function serverApiFetch<T>(
  path: string,
  options: RequestInit = {},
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
    const response = await fetch(`${getServerApiBaseUrl()}${path}`, {
      ...options,
      headers: {
        ...sessionHeaders,
        ...(options.headers as Record<string, string> | undefined),
      },
      cache: 'no-store',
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

export async function fetchCtwaOverviewAction(): Promise<ActionResult<CtwaOverviewResponse>> {
  return serverApiFetch<CtwaOverviewResponse>('/ctwa');
}

export async function fetchCtwaFormOptionsAction(): Promise<{
  channels: ChannelOption[];
  flows: FlowOption[];
  agents: AgentOption[];
}> {
  const [chRes, flRes, agRes] = await Promise.all([
    serverApiFetch<ChannelOption[]>('/channels'),
    serverApiFetch<FlowOption[]>('/flows'),
    serverApiFetch<AgentOption[]>('/ctwa/agents'),
  ]);
  return {
    channels: chRes.ok ? chRes.data : [],
    flows: flRes.ok ? flRes.data : [],
    agents: agRes.ok ? agRes.data : [],
  };
}

export interface UpsertCampaignPayload {
  name: string;
  platform: CtwaPlatform;
  adCode?: string;
  metaAdId?: string | null;
  triggerKeyword?: string | null;
  autoTag: string;
  channelId?: string | null;
  flowId?: string | null;
  defaultGreeting?: string | null;
  assignMode?: CtwaAssignMode;
  assignedAgentId?: string | null;
  assignedAgentIds?: string[];
  handoverToHuman?: boolean;
  capiAutoLead?: boolean;
  capiAutoPurchase?: boolean;
  capiLeadEventName?: string;
  isActive?: boolean;
}

export async function createCtwaCampaignAction(
  payload: UpsertCampaignPayload,
): Promise<ActionResult<CtwaCampaign>> {
  const res = await serverApiFetch<CtwaCampaign>('/ctwa', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
  if (res.ok) revalidatePath('/ctwa');
  return res;
}

export async function updateCtwaCampaignAction(
  id: string,
  payload: Partial<UpsertCampaignPayload>,
): Promise<ActionResult<CtwaCampaign>> {
  const res = await serverApiFetch<CtwaCampaign>(`/ctwa/${id}`, {
    method: 'PATCH',
    body: JSON.stringify(payload),
  });
  if (res.ok) revalidatePath('/ctwa');
  return res;
}

export async function deleteCtwaCampaignAction(
  id: string,
): Promise<ActionResult<{ deleted: boolean }>> {
  const res = await serverApiFetch<{ deleted: boolean }>(`/ctwa/${id}`, {
    method: 'DELETE',
  });
  if (res.ok) revalidatePath('/ctwa');
  return res;
}

export async function fetchCtwaCampaignEventsAction(
  campaignId: string,
): Promise<ActionResult<CtwaEventItem[]>> {
  return serverApiFetch<CtwaEventItem[]>(`/ctwa/${campaignId}/events`);
}

export async function fetchCapiConfigAction(): Promise<ActionResult<CtwaCapiConfig>> {
  return serverApiFetch<CtwaCapiConfig>('/ctwa/capi-config');
}

export async function updateCapiConfigAction(payload: {
  datasetId?: string | null;
  pageId?: string | null;
  wabaId?: string | null;
  graphApiVersion?: string;
  accessToken?: string;
  appSecret?: string;
  testEventCode?: string | null;
  isEnabled?: boolean;
}): Promise<ActionResult<CtwaCapiConfig>> {
  const res = await serverApiFetch<CtwaCapiConfig>('/ctwa/capi-config', {
    method: 'PATCH',
    body: JSON.stringify(payload),
  });
  if (res.ok) revalidatePath('/ctwa');
  return res;
}

export async function verifyCapiConfigAction(): Promise<
  ActionResult<{ ok: boolean; tokenStatus: string; datasetName?: string; message: string }>
> {
  return serverApiFetch('/ctwa/capi-config/verify', { method: 'POST' });
}

export async function fetchCapiLogsAction(
  status = 'all',
  limit = 50,
): Promise<ActionResult<CtwaCapiLogItem[]>> {
  const qs = new URLSearchParams({ status, limit: String(limit) });
  return serverApiFetch<CtwaCapiLogItem[]>(`/ctwa/capi-logs?${qs.toString()}`);
}

export async function retryCapiLogAction(
  logId: string,
): Promise<ActionResult<{ ok: boolean; logId: string; status: string }>> {
  return serverApiFetch(`/ctwa/capi-logs/${logId}/retry`, { method: 'POST' });
}

export async function sendManualCapiEventAction(payload: {
  campaignId?: string | null;
  contactId?: string | null;
  ctwaClid?: string;
  eventName: string;
  valueAmount?: number | null;
  currency?: string;
}): Promise<ActionResult<{ ok: boolean; logId: string }>> {
  return serverApiFetch('/ctwa/capi-events/manual', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}
