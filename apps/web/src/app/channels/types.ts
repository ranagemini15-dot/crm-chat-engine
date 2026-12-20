import type {
  ChannelAutoReplyConfig,
  ChannelBusinessHours,
  ChannelDayKey,
  ChannelDelayConfig,
  ChannelDiagnosticInfo,
  ChannelRoutingConfig,
} from '@crm/shared';

export type {
  ChannelAutoReplyConfig,
  ChannelBusinessHours,
  ChannelDayKey,
  ChannelDelayConfig,
  ChannelDiagnosticInfo,
  ChannelRoutingConfig,
};

export interface ChannelItem {
  id: string;
  name: string;
  phoneNumber: string | null;
  instanceName: string;
  engineType: 'WHATSAPP_CLOUD' | 'WHATSAPP_BAILEYS';
  numberKey: string;
  numberKeyMasked?: string;
  webhookForwardUrl: string | null;
  hasWebhookSecret?: boolean;
  webhookSecretMasked?: string | null;
  hasCloudCredentials?: boolean;
  cloudNumberIdMasked?: string | null;
  delayConfig: ChannelDelayConfig | null;
  routingConfig?: ChannelRoutingConfig | null;
  autoReplyConfig?: ChannelAutoReplyConfig | null;
  businessHours?: ChannelBusinessHours | null;
  poolGroup: string | null;
  warmupDailyLimit: number;
  status: string;
  effectiveStatus?: string;
  lastErrorCode?: string | null;
  lastErrorMessage?: string | null;
  lastHealthCheckAt?: string | null;
  rateLimitedUntil?: string | null;
  connectedAt?: string | null;
  diagnostic?: ChannelDiagnosticInfo | null;
  createdAt?: string;
  updatedAt?: string;
}

export interface AgentOption {
  id: string;
  fullName: string;
  email: string;
  role: string;
  isActive: boolean;
}

export interface QrPayload {
  base64?: string;
  code?: string;
  pairingCode?: string;
  alreadyConnected?: boolean;
  expiresInSeconds?: number;
  fetchedAt?: string;
}

export interface HealthCheckResult {
  channel: ChannelItem;
  checkedAt: string;
  latencyMs: number;
  diagnostic: ChannelDiagnosticInfo | null;
}

export interface TestMessageResult {
  ok: boolean;
  messageId: string | null;
  phone: string;
  latencyMs: number;
}

export interface RotateWebhookSecretResult {
  secret: string;
  masked: string;
}

export interface BulkWebhookResult {
  updatedCount: number;
  failedCount?: number;
  instances: string[];
  failed?: Array<{ id: string; name: string; reason: string }>;
}

export interface ActionResult<T> {
  ok: boolean;
  data?: T;
  error?: string;
  code?: string;
}

export interface DelayPreset {
  id: 'safe' | 'normal' | 'fast';
  label: string;
  desc: string;
  config: ChannelDelayConfig;
}

export const DELAY_PRESETS: DelayPreset[] = [
  {
    id: 'safe',
    label: 'Aman (Disarankan)',
    desc: 'Jeda 15–45 detik, istirahat 1 menit tiap 50 pesan',
    config: { minDelayMs: 15000, maxDelayMs: 45000, restEveryCount: 50, restDurationMs: 60000 },
  },
  {
    id: 'normal',
    label: 'Normal',
    desc: 'Jeda 8–20 detik, istirahat 45 detik tiap 50 pesan',
    config: { minDelayMs: 8000, maxDelayMs: 20000, restEveryCount: 50, restDurationMs: 45000 },
  },
  {
    id: 'fast',
    label: 'Cepat',
    desc: 'Jeda 3–8 detik, istirahat 30 detik tiap 100 pesan',
    config: { minDelayMs: 3000, maxDelayMs: 8000, restEveryCount: 100, restDurationMs: 30000 },
  },
];

export const DAY_ORDER: ChannelDayKey[] = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'];

export const DAY_LABELS_ID: Record<ChannelDayKey, string> = {
  mon: 'Senin',
  tue: 'Selasa',
  wed: 'Rabu',
  thu: 'Kamis',
  fri: 'Jumat',
  sat: 'Sabtu',
  sun: 'Minggu',
};

export const DEFAULT_ROUTING_CONFIG: ChannelRoutingConfig = {
  assignmentMode: 'bot_ai',
  defaultAgentId: null,
  defaultTeam: null,
  fallbackToHumanOnOffline: true,
};

export const DEFAULT_AUTO_REPLY_CONFIG: ChannelAutoReplyConfig = {
  greetingEnabled: false,
  greetingMessage:
    'Halo! Terima kasih sudah menghubungi kami. Ada yang bisa kami bantu hari ini?',
  awayEnabled: false,
  awayMessage:
    'Terima kasih telah mengirim pesan. Saat ini tim kami sedang di luar jam operasional dan akan segera membalas saat jam kerja.',
  cooldownMinutes: 60,
};

export const DEFAULT_BUSINESS_HOURS: ChannelBusinessHours = {
  enabled: false,
  timezone: 'Asia/Jakarta',
  schedule: {
    mon: { active: true, start: '08:00', end: '17:00' },
    tue: { active: true, start: '08:00', end: '17:00' },
    wed: { active: true, start: '08:00', end: '17:00' },
    thu: { active: true, start: '08:00', end: '17:00' },
    fri: { active: true, start: '08:00', end: '17:00' },
    sat: { active: true, start: '09:00', end: '14:00' },
    sun: { active: false, start: '09:00', end: '14:00' },
  },
};

export function getEffectiveStatus(ch: ChannelItem): string {
  return ch.effectiveStatus ?? ch.status;
}

export function isChannelOnline(ch: ChannelItem): boolean {
  const s = getEffectiveStatus(ch);
  return s === 'open' || s === 'connected';
}

export function getDefaultWebhookDisplayUrl(): string {
  const base = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:3001/api/v1';
  return `${base.replace(/\/$/, '')}/webhooks/evolution`;
}

export function formatPhonePreview(phone: string | null | undefined): string {
  if (!phone) return 'Belum terdeteksi';
  const digits = phone.replace(/[^0-9]/g, '');
  if (!digits) return 'Belum terdeteksi';
  if (digits.startsWith('62') && digits.length >= 10) {
    return `+62 ${digits.slice(2, 5)}-${digits.slice(5, 9)}-${digits.slice(9)}`;
  }
  return `+${digits}`;
}

export function isWithinBusinessHours(hours?: ChannelBusinessHours | null): boolean | null {
  if (!hours || !hours.enabled) return null;
  try {
    const now = new Date();
    const tz = hours.timezone || 'Asia/Jakarta';
    const dayFormatter = new Intl.DateTimeFormat('en-US', { timeZone: tz, weekday: 'short' });
    const timeFormatter = new Intl.DateTimeFormat('en-GB', {
      timeZone: tz,
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    });
    const shortDay = dayFormatter.format(now).toLowerCase().slice(0, 3) as ChannelDayKey;
    const slot = hours.schedule[shortDay];
    if (!slot || !slot.active) return false;
    const hhmm = timeFormatter.format(now);
    return hhmm >= slot.start && hhmm <= slot.end;
  } catch {
    return null;
  }
}

export function getRoutingLabel(routing?: ChannelRoutingConfig | null, agents?: AgentOption[]): string {
  if (!routing || routing.assignmentMode === 'bot_ai') return 'Bot AI Otomatis';
  if (routing.assignmentMode === 'round_robin') {
    return routing.defaultTeam ? `Bagi Rata (${routing.defaultTeam})` : 'Bagi Rata (Round-Robin)';
  }
  if (routing.assignmentMode === 'specific_agent') {
    const agent = agents?.find((a) => a.id === routing.defaultAgentId);
    return agent ? agent.fullName : 'Agen Spesifik';
  }
  return 'Antrean Umum';
}
