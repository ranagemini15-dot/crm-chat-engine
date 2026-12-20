export type DashboardRange = 'today' | '7d' | '30d';
export type DashboardScopeKind = 'tenant' | 'team' | 'self';

export interface DashboardFilterParams {
  range: DashboardRange;
  channelId: string | null;
}

export interface TrendMetric {
  current: number;
  previous: number;
  deltaPct: number;
  deltaAbs: number;
  positive: boolean;
}

export interface DashboardAccessScope {
  scope: DashboardScopeKind;
  role: string;
  canViewCompanyFinance?: boolean;
  canViewApiKey?: boolean;
  canManageBroadcast?: boolean;
}

export interface DashboardChannelItem {
  id: string;
  name: string;
  phoneNumber: string | null;
  engineType: string;
  status: string;
  numberKey: string;
}

export interface DashboardBotItem {
  botRole: string;
  displayName?: string | null;
  isActive: boolean;
}

export interface DashboardBroadcastItem {
  id: string;
  name: string;
  status: string;
  totalTargets: number;
  sentCount: number;
  failedCount: number;
  deliveryRatePct?: number;
  createdAt: string;
}

export interface DashboardAdvisorRecItem {
  id: string;
  category: string;
  priority: string;
  title: string;
  reasoning: string;
  targetSummary: string;
  recommendedTiming: string;
  suggestedActionType: string;
  suggestedActionPayload: {
    segmentMode?: string;
    segmentTags?: string[];
    temperature?: string;
    draftMessage?: string;
    contactId?: string;
    [key: string]: unknown;
  };
  createdAt: string;
}

export interface DashboardCacheMeta {
  cached: boolean;
  generatedAt: string;
  ttlSeconds: number;
}

export interface DashboardSummaryData {
  kpis: {
    totalChannels: number;
    connectedChannels: number;
    totalContacts: number;
    totalCampaigns: number;
    totalMessagesSent: number;
    ctaClickRate: number;
  };
  aiAnalytics: {
    totalConversations: number;
    aiHandledCount: number;
    handoverCount: number;
    aiResolutionRate: number;
    openTickets: number;
    resolvedTickets: number;
    pipelineTotalValue: number;
    wonDealsCount: number;
  };
  ctwaStats: {
    totalCampaigns: number;
    totalClicks: number;
    totalLeads: number;
  };
  flowStats: {
    totalFlows: number;
    totalSubmissions: number;
  };
  channels: DashboardChannelItem[];
  recentBroadcasts: DashboardBroadcastItem[];
  accessScope: DashboardAccessScope;
  tenantMeta: {
    name: string;
    timezone: string;
    apiKeyPrefix: string | null;
  };
  period: {
    range: DashboardRange;
    label: string;
    fromIso: string;
    toIso: string;
    channelId: string | null;
  };
  inboxQueue: {
    activeChats: number;
    unassignedChats: number;
    handoverChats: number;
    myActiveChats: number;
    myResolvedInPeriod: number;
    resolvedInPeriod: number;
    slaCompliancePct: number;
  };
  channelHealth: {
    total: number;
    connected: number;
    offline: number;
    connecting: number;
    attentionCount: number;
  };
  broadcastToday: {
    totalTargets: number;
    sentCount: number;
    deliveredOrSentCount: number;
    failedCount: number;
    deliveryRatePct: number;
    campaignsCount: number;
  };
  broadcastPeriod: {
    totalTargets: number;
    sentCount: number;
    failedCount: number;
    deliveryRatePct: number;
    ctaClickRatePct: number;
  };
  ctwaPeriod: {
    leadsCount: number;
    clicksCount: number;
    conversationsCount: number;
  };
  commerceSummary: {
    totalOrders: number;
    paidOrders: number;
    revenueAmount: number;
    sysproSyncedOrders: number;
    sysproSyncedRevenue: number;
    averageOrderValue: number;
  };
  trends: {
    activeChats: TrendMetric;
    messagesSent: TrendMetric;
    broadcastDeliveryRate: TrendMetric;
    ctwaLeads: TrendMetric;
    commerceRevenue: TrendMetric;
    resolvedTickets: TrendMetric;
  };
  bots: DashboardBotItem[];
  cacheMeta: DashboardCacheMeta;
}

export interface DashboardAgentItem {
  id: string;
  fullName: string;
  role: string;
  onlineStatus: 'online' | 'offline';
  lastSeenAt: string | null;
  activeChats: number;
  handoverChats: number;
  resolvedToday: number;
}

export interface DashboardSlaAlertItem {
  conversationId: string;
  contactName: string;
  contactPhone: string;
  channelName: string;
  assignedAgentName: string | null;
  activeHandler: string;
  ticketPriority: string;
  severity: 'breached' | 'at_risk';
  elapsedMinutes: number;
  remainingMinutes: number;
  waitingSinceIso: string;
}

export interface DashboardOperationsData {
  accessScope: {
    scope: DashboardScopeKind;
    role: string;
  };
  summary: {
    totalAgents: number;
    onlineAgents: number;
    offlineAgents: number;
    totalActiveLoad: number;
    unassignedChats: number;
    handoverChats: number;
  };
  agents: DashboardAgentItem[];
  slaAlerts: {
    frtTargetMinutes: number;
    atRiskThresholdMinutes: number;
    breachedCount: number;
    atRiskCount: number;
    items: DashboardSlaAlertItem[];
  };
  cacheMeta: DashboardCacheMeta;
}

export interface DashboardAnalyticsData {
  accessScope: DashboardAccessScope;
  broadcastChart: DashboardBroadcastItem[];
  recentBroadcasts: DashboardBroadcastItem[];
  aiBreakdown: {
    totalConversations: number;
    aiHandledCount: number;
    handoverCount: number;
    openTickets: number;
    resolvedTickets: number;
    aiResolutionRate: number;
  };
  commerceAndPipeline: {
    pipelineTotalValue: number;
    wonDealsCount: number;
    totalOrders: number;
    paidOrders: number;
    commerceRevenue: number;
    sysproSyncedOrders: number;
    sysproSyncedRevenue: number;
    ctwaLeads: number;
    ctwaClicks: number;
    flowSubmissions: number;
  };
  channels: DashboardChannelItem[];
  advisorRecs: DashboardAdvisorRecItem[];
  cacheMeta: DashboardCacheMeta;
}

export type DashboardActionResult<T> =
  | { ok: true; data: T }
  | { ok: false; error: string; unauthorized?: boolean };

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function normalizeDashboardRange(raw?: string | null): DashboardRange {
  if (raw === 'today' || raw === '7d' || raw === '30d') {
    return raw;
  }
  return '7d';
}

export function normalizeChannelId(raw?: string | null): string | null {
  if (!raw || typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  return UUID_RE.test(trimmed) ? trimmed : null;
}

export function formatRupiahFull(amount: number): string {
  const safe = Number.isFinite(amount) ? Math.round(amount) : 0;
  return `Rp ${safe.toLocaleString('id-ID')}`;
}

export function formatRupiahCompact(amount: number): string {
  const safe = Number.isFinite(amount) ? amount : 0;
  const abs = Math.abs(safe);
  const sign = safe < 0 ? '-' : '';
  if (abs >= 1_000_000_000) {
    return `${sign}Rp ${(abs / 1_000_000_000).toLocaleString('id-ID', {
      maximumFractionDigits: 1,
    })} M`;
  }
  if (abs >= 1_000_000) {
    return `${sign}Rp ${(abs / 1_000_000).toLocaleString('id-ID', {
      maximumFractionDigits: 1,
    })} jt`;
  }
  if (abs >= 100_000) {
    return `${sign}Rp ${Math.round(abs / 1_000).toLocaleString('id-ID')} rb`;
  }
  return formatRupiahFull(safe);
}

export function formatTrendBadge(trend?: TrendMetric | null, suffix = '%'): {
  value: string;
  positive: boolean;
} {
  if (!trend) return { value: `0${suffix}`, positive: true };
  const sign = trend.deltaPct > 0 ? '+' : '';
  return {
    value: `${sign}${trend.deltaPct}${suffix}`,
    positive: trend.positive,
  };
}

export function formatMinutesLabel(minutes: number): string {
  const safe = Math.max(0, Math.round(minutes));
  if (safe < 60) return `${safe} mnt`;
  const hrs = Math.floor(safe / 60);
  const rem = safe % 60;
  return rem > 0 ? `${hrs}j ${rem}m` : `${hrs} jam`;
}

export function formatTimezoneShort(tz?: string | null): string {
  if (tz === 'Asia/Makassar') return 'WITA';
  if (tz === 'Asia/Jayapura') return 'WIT';
  return 'WIB';
}
