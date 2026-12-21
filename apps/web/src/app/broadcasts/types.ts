import type { CtaAction, CtaFallbackMode } from '@crm/shared';

export type TargetMode = 'all' | 'tags' | 'lead_temperature' | 'deal_stage' | 'excel';

export type BroadcastLogStatusFilter =
  | 'all'
  | 'pending'
  | 'sent'
  | 'delivered'
  | 'read'
  | 'cta_clicked'
  | 'replied'
  | 'failed'
  | 'cancelled';

export interface ActionSuccess<T> {
  ok: true;
  data: T;
}

export interface ActionFailure {
  ok: false;
  error: string;
  unauthorized?: boolean;
}

export type ActionResult<T> = ActionSuccess<T> | ActionFailure;

export interface TargetAudienceFilter {
  mode: TargetMode;
  tags?: string[];
  temperature?: 'hot' | 'warm' | 'cold';
  dealStage?: 'all_deals' | 'new' | 'qualified' | 'negotiation' | 'won' | 'lost';
  customTargets?: Array<{ phone: string; name?: string }>;
}

export interface AudienceOptions {
  totalOptIn: number;
  temperatures: { hot: number; warm: number; cold: number };
  tags: Array<{ name: string; count: number }>;
  dealStages: Record<string, number>;
}

export interface TargetPreviewResult {
  count: number;
  excludedOptOutCount: number;
  sample: Array<{
    name: string | null;
    phone: string;
    leadScore: number;
    tags: string[];
  }>;
}

export interface AiTargetAdvice {
  fitScore: number;
  recommendedMode: TargetMode;
  recommendedTemperature?: 'hot' | 'warm' | 'cold';
  recommendedTag?: string;
  recommendedDealStage?: 'all_deals' | 'new' | 'qualified' | 'negotiation' | 'won' | 'lost';
  recommendedLabel: string;
  analysis: string;
  suggestedAngle: string;
  bestSendTime: string;
  source?: 'ai' | 'rule_fallback';
}

export interface BroadcastMediaPayload {
  base64: string;
  mimeType: string;
  fileName: string;
}

export interface BroadcastThrottleConfig {
  minDelayMs: number;
  maxDelayMs: number;
  batchPauseEvery: number;
  batchPauseMs: number;
}

export interface CampaignItem {
  id: string;
  name: string;
  status: string;
  templateContent?: string;
  throttleConfig?: BroadcastThrottleConfig | null;
  totalTargets: number;
  sentCount: number;
  failedCount: number;
  channelId?: string | null;
  ctaPayload?: {
    ctas?: CtaAction[];
    mode?: CtaFallbackMode;
    media?: { base64?: string; fileName?: string; mimeType?: string };
    timezone?: string;
    targetFilter?: TargetAudienceFilter;
    retargetSegment?: string;
  } | null;
  scheduledAt?: string | null;
  completedAt?: string | null;
  campaignTag?: string | null;
  ownerUserId?: string | null;
  recipientTimezone?: string | null;
  createdAt?: string;
}

export interface ChannelOption {
  id: string;
  name: string;
  phoneNumber?: string | null;
  engineType: string;
  status: string;
  warmupDailyLimit?: number;
}

export interface BroadcastLogItem {
  id: string;
  phone: string;
  status: string;
  errorReason: string | null;
  ctaClickedAt: string | null;
  repliedAt: string | null;
  sentAt: string | null;
  createdAt?: string;
}

export interface PaginatedLogsResponse {
  items: BroadcastLogItem[];
  nextCursor: string | null;
  hasMore: boolean;
}

export interface CampaignMetrics {
  totalTargets: number;
  sentCount: number;
  deliveredCount: number;
  readCount: number;
  failedCount: number;
  pendingCount: number;
  cancelledCount: number;
  ctaClicksCount: number;
  repliedCount: number;
  deliveryRatePct: number;
  ctaClickRatePct: number;
  replyRatePct: number;
}

export interface CampaignReportData {
  campaign: {
    id: string;
    name: string;
    status: string;
    scheduledAt?: string | null;
    createdAt: string;
    targetFilter: TargetAudienceFilter;
  };
  metrics: CampaignMetrics;
  effectiveness: {
    verdict: 'sangat_tepat' | 'cukup_efektif' | 'perlu_evaluasi' | 'berjalan';
    verdictLabel: string;
    recommendation: string;
  };
  logs: BroadcastLogItem[];
  nextCursor: string | null;
  hasMore: boolean;
}

export interface CreateAndLaunchPayload {
  name: string;
  channelId?: string;
  templateContent: string;
  ctas: CtaAction[];
  ctaFallbackMode: CtaFallbackMode;
  targetFilter: TargetAudienceFilter;
  media?: BroadcastMediaPayload;
  scheduledAt?: string;
  timezone?: string;
  campaignTag?: string;
  recipientTimezone?: string;
  idempotencyKey?: string;
  throttleConfig: BroadcastThrottleConfig;
}

export interface BroadcastsBootstrapData {
  campaigns: CampaignItem[];
  channels: ChannelOption[];
  audienceOptions: AudienceOptions | null;
  timezone: string;
}

export function formatTimezoneLabel(tz?: string): string {
  switch (tz) {
    case 'Asia/Makassar':
      return 'WITA (GMT+08:00)';
    case 'Asia/Jayapura':
      return 'WIT (GMT+09:00)';
    case 'Asia/Jakarta':
    default:
      return 'WIB (GMT+07:00)';
  }
}

export function formatTargetSummary(filter?: TargetAudienceFilter): string {
  if (!filter || filter.mode === 'all') return 'Seluruh Kontak Aktif (Opt-In)';
  if (filter.mode === 'tags') {
    return filter.tags?.length ? `Grup/Tag: ${filter.tags.join(', ')}` : 'Semua Grup/Tag';
  }
  if (filter.mode === 'lead_temperature') {
    return filter.temperature === 'hot'
      ? 'Hot Customer (Skor >= 60)'
      : filter.temperature === 'warm'
        ? 'Warm Customer (Skor 20–59)'
        : 'Cold / Pelanggan Baru (Skor < 20)';
  }
  if (filter.mode === 'deal_stage') {
    return `Prospek Pipeline (${filter.dealStage || 'Semua'})`;
  }
  if (filter.mode === 'excel') {
    return `Target Khusus (${filter.customTargets?.length ?? 0} nomor)`;
  }
  return 'Seluruh Kontak Aktif (Opt-In)';
}
