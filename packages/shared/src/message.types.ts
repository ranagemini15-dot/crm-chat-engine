import { EngineType, RoutingPurpose } from './enums';

export type CtaType = 'cta_url' | 'quick_reply' | 'cta_copy' | 'cta_call';

export interface CtaAction {
  id: string;
  type: CtaType;
  label: string;
  url?: string;
  phoneNumber?: string;
  copyCode?: string;
  payload?: string;
}

export interface MediaAttachment {
  url?: string;
  base64?: string;
  mimeType: string;
  fileName?: string;
  caption?: string;
}

export type CtaFallbackMode = 'POLL' | 'NUMBERED_TEXT';

export interface MetaTemplatePayload {
  name: string;
  language?: string;
  components?: Array<Record<string, unknown>>;
}

export interface UnifiedMessagePayload {
  tenantId: string;
  purpose: RoutingPurpose;
  recipientPhone: string;
  preferredChannelId?: string;
  preferredEngine?: EngineType;
  text?: string;
  media?: MediaAttachment;
  ctas?: CtaAction[];
  ctaFallbackMode?: CtaFallbackMode;
  broadcastLogId?: string;
  metaTemplate?: MetaTemplatePayload;
  templateName?: string;
  templateVariables?: string[];
  idempotencyKey?: string;
  metadata?: Record<string, unknown>;
}

export interface ChannelDelayConfig {
  minDelayMs: number;
  maxDelayMs: number;
  restEveryCount: number;
  restDurationMs: number;
}

export interface ChannelRoutingConfig {
  assignmentMode: 'bot_ai' | 'round_robin' | 'specific_agent' | 'unassigned';
  defaultAgentId?: string | null;
  defaultTeam?: string | null;
  fallbackToHumanOnOffline?: boolean;
}

export interface ChannelAutoReplyConfig {
  greetingEnabled: boolean;
  greetingMessage?: string | null;
  awayEnabled: boolean;
  awayMessage?: string | null;
  cooldownMinutes?: number;
}

export type ChannelDayKey = 'mon' | 'tue' | 'wed' | 'thu' | 'fri' | 'sat' | 'sun';

export interface ChannelDaySchedule {
  active: boolean;
  start: string;
  end: string;
}

export interface ChannelBusinessHours {
  enabled: boolean;
  timezone: string;
  schedule: Record<ChannelDayKey, ChannelDaySchedule>;
}

export interface ChannelDiagnosticInfo {
  code: string;
  summary: string;
  suggestion: string;
  severity: 'info' | 'warning' | 'error';
}

export interface BroadcastThrottleConfig {
  minDelayMs: number;
  maxDelayMs: number;
  batchPauseEvery: number;
  batchPauseMs: number;
}

export interface TenantQuotas {
  maxChannels: number;
  dailyBroadcastLimit?: number;
  monthlyBroadcastLimit: number;
  monthlyAiCalls: number;
  monthlyAiTokens?: number;
  monthlyExternalApiCalls: number;
}

export interface EvolutionWebhookPayload {
  event: string;
  instance: string;
  data: Record<string, unknown>;
  destination?: string;
  date_time?: string;
  sender?: string;
  server_url?: string;
  apikey?: string;
}

export interface InboundQueueJob {
  traceId: string;
  tenantId: string;
  channelId: string;
  instanceName: string;
  event: string;
  receivedAt: string;
  payload: EvolutionWebhookPayload;
}
