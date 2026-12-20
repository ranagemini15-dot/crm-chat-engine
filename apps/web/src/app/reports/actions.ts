'use client';

import { API_BASE_URL, apiFetch, getAuthToken, getStoredUser } from '@/lib/api';
import type {
  AgentDetailReport,
  ReportExportFormat,
  ReportExportJob,
  ReportFilterOptions,
  ReportOverview,
  ReportQueryParams,
  ReportType,
  TenantSlaConfigDto,
} from './types';

function buildQueryString(params: ReportQueryParams): string {
  const qs = new URLSearchParams();
  if (params.from && params.to) {
    qs.set('from', params.from);
    qs.set('to', params.to);
  } else if (params.days) {
    qs.set('days', String(params.days));
  }
  if (params.channelId) qs.set('channelId', params.channelId);
  if (params.supervisorId) qs.set('supervisorId', params.supervisorId);
  if (params.refresh) qs.set('refresh', '1');
  return qs.toString();
}

function buildAuthHeaders(): HeadersInit {
  const token = getAuthToken();
  const user = getStoredUser();
  const headers: Record<string, string> = {};
  if (token) headers.Authorization = `Bearer ${token}`;
  if (user?.tenantId) headers['x-tenant-id'] = user.tenantId;
  return headers;
}

function triggerBlobDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

export function fetchReportOverview(params: ReportQueryParams): Promise<ReportOverview> {
  const qs = buildQueryString(params);
  return apiFetch<ReportOverview>(`/reports/overview${qs ? `?${qs}` : ''}`);
}

export function fetchReportFilters(): Promise<ReportFilterOptions> {
  return apiFetch<ReportFilterOptions>('/reports/filters');
}

export function fetchAgentDetail(
  agentId: string,
  params: ReportQueryParams,
): Promise<AgentDetailReport> {
  const qs = buildQueryString({ ...params, refresh: false });
  return apiFetch<AgentDetailReport>(`/reports/agents/${agentId}${qs ? `?${qs}` : ''}`);
}

export function fetchSlaConfig(): Promise<TenantSlaConfigDto> {
  return apiFetch<TenantSlaConfigDto>('/reports/sla-config');
}

export function saveSlaConfig(
  payload: Partial<TenantSlaConfigDto>,
): Promise<TenantSlaConfigDto> {
  return apiFetch<TenantSlaConfigDto>('/reports/sla-config', {
    method: 'PATCH',
    body: JSON.stringify(payload),
  });
}

export async function downloadStreamingCsv(
  reportType: ReportType,
  params: ReportQueryParams,
): Promise<void> {
  const qs = new URLSearchParams(buildQueryString({ ...params, refresh: false }));
  qs.set('reportType', reportType);
  const res = await fetch(`${API_BASE_URL}/reports/export/stream?${qs.toString()}`, {
    method: 'GET',
    headers: buildAuthHeaders(),
  });
  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    let msg = 'Gagal mengunduh laporan CSV.';
    try {
      const parsed = JSON.parse(errText) as { message?: string };
      if (parsed.message) msg = parsed.message;
    } catch {
      // ignore parse failure
    }
    throw new Error(msg);
  }
  const blob = await res.blob();
  const stamp = new Date().toISOString().slice(0, 10);
  triggerBlobDownload(blob, `laporan-${reportType}-${stamp}.csv`);
}

export function createReportExportJob(payload: {
  reportType: ReportType;
  format: ReportExportFormat;
  filters: ReportQueryParams;
}): Promise<ReportExportJob> {
  return apiFetch<ReportExportJob>('/reports/exports', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function fetchReportExportJobs(): Promise<ReportExportJob[]> {
  return apiFetch<ReportExportJob[]>('/reports/exports');
}

export async function downloadExportJobFile(jobId: string, fileName: string): Promise<void> {
  const res = await fetch(`${API_BASE_URL}/reports/exports/${jobId}/download`, {
    method: 'GET',
    headers: buildAuthHeaders(),
  });
  if (!res.ok) {
    throw new Error('File export sudah kedaluwarsa atau gagal diunduh.');
  }
  const blob = await res.blob();
  triggerBlobDownload(blob, fileName);
}

export function formatMinutesHuman(minutes: number): string {
  if (!Number.isFinite(minutes) || minutes <= 0) return '0 mnt';
  if (minutes < 60) return `${minutes.toLocaleString('id-ID')} mnt`;
  const hrs = Math.floor(minutes / 60);
  const rem = Math.round(minutes % 60);
  return rem > 0 ? `${hrs} j ${rem} mnt` : `${hrs} jam`;
}

export function formatRupiah(amount: number): string {
  if (!Number.isFinite(amount)) return 'Rp 0';
  return `Rp ${Math.round(amount).toLocaleString('id-ID')}`;
}
