export type ReportScopeKind = 'tenant' | 'team' | 'self';
export type ReportType =
  | 'summary'
  | 'agent_scorecard'
  | 'sla_tickets'
  | 'daily_trend'
  | 'business_funnel';
export type ReportExportFormat = 'csv' | 'xlsx' | 'pdf';
export type SlaDayKey = 'mon' | 'tue' | 'wed' | 'thu' | 'fri' | 'sat' | 'sun';

export interface SlaDaySchedule {
  active: boolean;
  start: string;
  end: string;
}

export interface TenantSlaConfigDto {
  mode: 'business_hours' | '24_7';
  timezone: string;
  frtTargetMinutes: number;
  artTargetMinutes: number;
  resolutionTargetMinutes: number;
  schedule: Record<SlaDayKey, SlaDaySchedule>;
  holidays: string[];
  scheduleSummary?: string;
}

export interface ReportAccessScope {
  scope: ReportScopeKind;
  role: string;
  userId: string;
  canViewBusiness: boolean;
  canEditSla: boolean;
  teamSize: number;
}

export interface TrendMetricDelta {
  deltaPct: number;
  deltaAbs: number;
}

export interface AgentScorecardRow {
  id: string;
  fullName: string;
  role: string;
  supervisorName: string | null;
  assignedCount: number;
  resolvedCount: number;
  openCount: number;
  resolutionRate: number;
  avgHumanFrtMinutes: number;
  avgArtMinutes: number;
  avgResolutionMinutes: number;
  slaCompliancePct: number;
  slaBreachCount: number;
  slaBreachRatePct: number;
  csatAvg: number;
  csatCount: number;
  messagesSentCount: number;
  onlineStatus: 'online' | 'offline';
  lastSeenAt: string | null;
}

export interface ChannelDetailRow {
  id: string;
  name: string;
  phoneNumber: string | null;
  engineType: string;
  status: string;
  inboundCount: number;
  outboundCount: number;
  avgFrtMinutes: number;
  slaCompliancePct: number;
}

export interface BroadcastRecentCampaign {
  id: string;
  name: string;
  status: string;
  totalTargets: number;
  sentCount: number;
  failedCount: number;
  deliveryRatePct: number;
  createdAt: string;
}

export interface ReportOverview {
  periodDays: number;
  messages: {
    inbound: number;
    outbound: number;
    aiReplies: number;
    humanReplies: number;
  };
  sla: {
    avgFirstResponseMinutes: number;
    slaTargetMinutes: number;
    slaCompliancePct: number;
    totalMeasured: number;
    openTickets: number;
    resolvedTickets: number;
    escalatedHandover: number;
  };
  dailySeries: Array<{ day: string; inbound: number; outbound: number }>;
  agentScorecard: AgentScorecardRow[];
  channelBreakdown: Array<{
    engine_type: string;
    channels_count: number;
    messages_count: number;
  }>;
  funnel: {
    broadcastCampaigns: number;
    broadcastSent: number;
    broadcastFailed: number;
    ctaClicks: number;
    ctwaClicks: number;
    ctwaLeads: number;
    flowSubmissions: number;
    totalDeals: number;
    wonDeals: number;
    wonValue: number;
  };
  accessScope: ReportAccessScope;
  dateRange: {
    from: string;
    to: string;
    days: number;
    previousFrom: string;
    previousTo: string;
    timezone: string;
  };
  businessHoursMeta: {
    mode: 'business_hours' | '24_7';
    timezone: string;
    frtTargetMinutes: number;
    artTargetMinutes: number;
    resolutionTargetMinutes: number;
    holidaysCount: number;
    scheduleSummary: string;
  };
  slaDetailed: {
    avgHumanFrtMinutes: number;
    avgBotFrtSeconds: number;
    avgArtMinutes: number;
    avgResolutionMinutes: number;
    slaCompliancePct: number;
    slaBreachCount: number;
    slaBreachRatePct: number;
    totalHumanMeasured: number;
    totalBotMeasured: number;
    aiDeflectedCount: number;
    aiDeflectionRatePct: number;
    csatAvg: number;
    csatCount: number;
  };
  comparison: {
    totalMessages: TrendMetricDelta;
    avgHumanFrtMinutes: TrendMetricDelta;
    slaCompliancePct: TrendMetricDelta;
    resolvedTickets: TrendMetricDelta;
    wonValue: TrendMetricDelta;
    commerceRevenue: TrendMetricDelta;
    broadcastDeliveryRate: TrendMetricDelta;
  };
  hourlySeries: Array<{ hour: number; label: string; inbound: number; outbound: number }>;
  commerceFunnel: {
    ctwaClicks: number;
    ctwaLeads: number;
    ctwaConversations: number;
    commerceOrdersCount: number;
    commercePaidOrdersCount: number;
    commerceRevenue: number;
    averageOrderValue: number;
    sysproSyncedOrdersCount: number;
    sysproSyncedRevenue: number;
    clickToLeadRatePct: number;
    leadToOrderRatePct: number;
  };
  broadcastPerformance: {
    campaignsCount: number;
    totalTargets: number;
    totalSent: number;
    totalFailed: number;
    deliveryRatePct: number;
    ctaClicks: number;
    ctaCtrPct: number;
    repliedCount: number;
    replyRatePct: number;
    recentCampaigns: BroadcastRecentCampaign[];
  };
  channelDetails: ChannelDetailRow[];
  meta: {
    cached: boolean;
    generatedAt: string;
    dataSource: 'hybrid_summary' | 'live_indexed';
  };
}

export interface ReportFilterOptions {
  accessScope: ReportAccessScope;
  channels: Array<{
    id: string;
    name: string;
    phoneNumber: string | null;
    engineType: string;
    status: string;
  }>;
  supervisors: Array<{
    id: string;
    fullName: string;
    teamSize: number;
  }>;
}

export interface AgentDetailReport {
  agent: {
    id: string;
    fullName: string;
    email: string;
    role: string;
    supervisorName: string | null;
    onlineStatus: 'online' | 'offline';
    lastSeenAt: string | null;
  };
  dateRange: { from: string; to: string; days: number; timezone: string };
  summary: {
    assignedCount: number;
    resolvedCount: number;
    openCount: number;
    resolutionRate: number;
    avgHumanFrtMinutes: number;
    avgArtMinutes: number;
    avgResolutionMinutes: number;
    slaCompliancePct: number;
    slaBreachCount: number;
    slaBreachRatePct: number;
    csatAvg: number;
    csatCount: number;
  };
  breachedTickets: Array<{
    conversationId: string;
    contactName: string;
    contactPhone: string;
    channelName: string;
    ticketStatus: string;
    frtMinutes: number;
    targetMinutes: number;
    createdAt: string;
  }>;
  csatReviews: Array<{
    conversationId: string;
    contactName: string;
    score: number;
    comment: string | null;
    ratedAt: string;
  }>;
}

export interface ReportExportJob {
  id: string;
  reportType: ReportType;
  format: ReportExportFormat;
  status: 'queued' | 'processing' | 'completed' | 'failed';
  fileName: string | null;
  rowCount: number;
  errorMessage: string | null;
  hasFile: boolean;
  completedAt: string | null;
  expiresAt: string | null;
  createdAt: string;
}

export interface ReportQueryParams {
  days?: number;
  from?: string;
  to?: string;
  channelId?: string;
  supervisorId?: string;
  refresh?: boolean;
}
