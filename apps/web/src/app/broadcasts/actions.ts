'use server';

import { serverApiFetch } from './broadcasts-server';
import type {
  ActionResult,
  AiTargetAdvice,
  AudienceOptions,
  BroadcastsBootstrapData,
  CampaignItem,
  CampaignReportData,
  ChannelOption,
  PaginatedLogsResponse,
  TargetAudienceFilter,
  TargetPreviewResult,
} from './types';

export async function fetchBroadcastsBootstrapAction(): Promise<
  ActionResult<BroadcastsBootstrapData>
> {
  const [campaignsRes, channelsRes, audienceRes, settingsRes] = await Promise.all([
    serverApiFetch<CampaignItem[]>('/broadcasts'),
    serverApiFetch<ChannelOption[]>('/channels'),
    serverApiFetch<AudienceOptions>('/broadcasts/audience-options'),
    serverApiFetch<{ timezone?: string }>('/settings'),
  ]);

  if (!campaignsRes.ok) {
    return campaignsRes;
  }

  return {
    ok: true,
    data: {
      campaigns: Array.isArray(campaignsRes.data) ? campaignsRes.data : [],
      channels:
        channelsRes.ok && Array.isArray(channelsRes.data) ? channelsRes.data : [],
      audienceOptions: audienceRes.ok ? audienceRes.data : null,
      timezone:
        settingsRes.ok && settingsRes.data?.timezone
          ? settingsRes.data.timezone
          : 'Asia/Jakarta',
    },
  };
}

export async function fetchCampaignsAction(): Promise<ActionResult<CampaignItem[]>> {
  return serverApiFetch<CampaignItem[]>('/broadcasts');
}

export async function updateCampaignAction(
  id: string,
  payload: Record<string, unknown>,
): Promise<ActionResult<CampaignItem>> {
  return serverApiFetch<CampaignItem>(`/broadcasts/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    body: JSON.stringify(payload),
  });
}

export async function launchExistingCampaignAction(
  id: string,
  idempotencyKey?: string,
): Promise<ActionResult<{ campaignId: string; status: string; queuedTargets: number }>> {
  return serverApiFetch(`/broadcasts/${encodeURIComponent(id)}/launch`, {
    method: 'POST',
    headers: idempotencyKey ? { 'Idempotency-Key': idempotencyKey } : undefined,
  });
}

export async function previewTargetsAction(
  filter: TargetAudienceFilter,
): Promise<ActionResult<TargetPreviewResult>> {
  return serverApiFetch<TargetPreviewResult>('/broadcasts/preview-targets', {
    method: 'POST',
    body: JSON.stringify(filter),
  });
}

export async function analyzeTargetAction(input: {
  campaignName?: string;
  targetFilter: TargetAudienceFilter;
}): Promise<ActionResult<AiTargetAdvice>> {
  return serverApiFetch<AiTargetAdvice>('/broadcasts/analyze-target', {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export async function pauseCampaignAction(
  id: string,
): Promise<ActionResult<{ campaignId: string; status: string; pausedPendingCount: number }>> {
  return serverApiFetch(`/broadcasts/${encodeURIComponent(id)}/pause`, {
    method: 'POST',
  });
}

export async function resumeCampaignAction(
  id: string,
): Promise<
  ActionResult<{
    campaignId: string;
    status: string;
    resumedCount: number;
    skippedOptOutCount: number;
  }>
> {
  return serverApiFetch(`/broadcasts/${encodeURIComponent(id)}/resume`, {
    method: 'POST',
  });
}

export async function cancelCampaignAction(
  id: string,
): Promise<ActionResult<{ campaignId: string; status: string; cancelledCount: number }>> {
  return serverApiFetch(`/broadcasts/${encodeURIComponent(id)}/cancel`, {
    method: 'POST',
  });
}

export async function retryFailedCampaignAction(
  id: string,
): Promise<
  ActionResult<{
    campaignId: string;
    requeuedCount: number;
    skippedOptOutCount?: number;
  }>
> {
  return serverApiFetch(`/broadcasts/${encodeURIComponent(id)}/retry-failed`, {
    method: 'POST',
  });
}

export async function retargetCampaignAction(
  id: string,
  payload: {
    segment: 'failed' | 'not_replied' | 'cta_clicked';
    name?: string;
    templateContent?: string;
    autoLaunch?: boolean;
  },
): Promise<
  ActionResult<{
    campaign: CampaignItem;
    targetedCount: number;
    launchResult: { campaignId: string; status: string; queuedTargets: number } | null;
  }>
> {
  return serverApiFetch(`/broadcasts/${encodeURIComponent(id)}/retarget`, {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export async function fetchCampaignReportAction(
  id: string,
): Promise<ActionResult<CampaignReportData>> {
  return serverApiFetch<CampaignReportData>(
    `/broadcasts/${encodeURIComponent(id)}/report`,
  );
}

export async function fetchCampaignLogsAction(
  id: string,
  params: { cursor?: string | null; limit?: number; status?: string; search?: string },
): Promise<ActionResult<PaginatedLogsResponse>> {
  const sp = new URLSearchParams();
  sp.set('limit', String(params.limit ?? 50));
  if (params.cursor) sp.set('cursor', params.cursor);
  if (params.status && params.status !== 'all') sp.set('status', params.status);
  if (params.search?.trim()) sp.set('search', params.search.trim());

  return serverApiFetch<PaginatedLogsResponse>(
    `/broadcasts/${encodeURIComponent(id)}/logs?${sp.toString()}`,
  );
}
