export type ActionResult<T> =
  | { ok: true; data: T }
  | { ok: false; error: string; code?: string };

export type CtwaPlatform =
  | 'meta_ads'
  | 'instagram_ads'
  | 'tiktok_ads'
  | 'google_ads'
  | 'custom_link';

export type CtwaAssignMode = 'none' | 'specific_agent' | 'round_robin';

export interface CtwaCampaign {
  id: string;
  name: string;
  platform: CtwaPlatform;
  adCode: string;
  metaAdId?: string | null;
  triggerKeyword: string | null;
  autoTag: string;
  channelId: string | null;
  channelName: string | null;
  channelPhone: string | null;
  flowId: string | null;
  flowName: string | null;
  defaultGreeting: string | null;
  assignMode?: CtwaAssignMode;
  assignedAgentId?: string | null;
  assignedAgentIds?: string[];
  handoverToHuman?: boolean;
  capiAutoLead?: boolean;
  capiAutoPurchase?: boolean;
  capiLeadEventName?: string;
  clicksCount: number;
  leadsCount: number;
  respondedCount: number;
  responseRate: number;
  dealsCount: number;
  revenueAmount: number;
  capiSentCount: number;
  capiFailedCount: number;
  isActive: boolean;
  createdAt: string;
}

export interface CtwaTotals {
  totalClicks: number;
  totalLeads: number;
  totalResponded: number;
  avgResponseRate: number;
  totalDeals: number;
  totalRevenue: number;
  capiSent: number;
  capiFailed: number;
}

export interface CtwaCapiStatusSummary {
  isEnabled: boolean;
  tokenStatus: 'valid' | 'expired' | 'error' | 'unconfigured' | string;
  tokenLastError: string | null;
}

export interface CtwaOverviewResponse {
  campaigns: CtwaCampaign[];
  totals: CtwaTotals;
  capiStatus: CtwaCapiStatusSummary;
}

export interface CtwaEventItem {
  id: string;
  eventType: string;
  ctwaClid?: string | null;
  sourceId?: string | null;
  mediaType?: string | null;
  valueAmount?: number | null;
  currency?: string | null;
  referralData: Record<string, unknown>;
  createdAt: string;
  contactId: string | null;
  contactName: string | null;
  contactPhone: string | null;
}

export interface CtwaCapiConfig {
  datasetId: string;
  pageId: string;
  wabaId: string;
  graphApiVersion: string;
  testEventCode: string;
  isEnabled: boolean;
  hasAccessToken: boolean;
  maskedAccessToken: string;
  hasAppSecret: boolean;
  maskedAppSecret: string;
  tokenStatus: 'valid' | 'expired' | 'error' | 'unconfigured' | string;
  tokenLastError: string | null;
  tokenCheckedAt: string | null;
}

export interface CtwaCapiLogItem {
  id: string;
  ctwaCampaignId: string | null;
  campaignName: string | null;
  contactId: string | null;
  contactName: string | null;
  contactPhone: string | null;
  eventName: string;
  eventId: string;
  ctwaClid: string | null;
  valueAmount: number | null;
  currency: string | null;
  status: 'queued' | 'sent' | 'failed' | 'token_expired' | string;
  httpStatus: number | null;
  attempts: number;
  fbtraceId: string | null;
  errorMessage: string | null;
  sentAt: string | null;
  createdAt: string;
}

export interface ChannelOption {
  id: string;
  name: string;
  phoneNumber: string | null;
}

export interface FlowOption {
  id: string;
  name: string;
}

export interface AgentOption {
  id: string;
  fullName: string;
  email: string;
  role: string;
}

export const PLATFORM_LABELS: Record<string, { label: string; badge: string }> = {
  meta_ads: { label: 'Facebook Ads', badge: 'bg-blue-50 text-blue-700 ring-1 ring-blue-600/15' },
  instagram_ads: { label: 'Instagram Ads', badge: 'bg-pink-50 text-pink-700 ring-1 ring-pink-600/15' },
  tiktok_ads: { label: 'TikTok Ads', badge: 'bg-slate-100 text-slate-800 ring-1 ring-slate-600/15' },
  google_ads: { label: 'Google Ads', badge: 'bg-amber-50 text-amber-700 ring-1 ring-amber-600/15' },
  custom_link: { label: 'Tautan Khusus', badge: 'bg-emerald-50 text-emerald-700 ring-1 ring-emerald-600/15' },
};
