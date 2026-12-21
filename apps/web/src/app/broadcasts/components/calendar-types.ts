export type DisplayTimezone = 'Asia/Jakarta' | 'Asia/Makassar' | 'Asia/Jayapura';

export const INDONESIA_TIMEZONES: Array<{
  value: DisplayTimezone;
  shortLabel: string;
  offset: string;
  label: string;
}> = [
  { value: 'Asia/Jakarta', shortLabel: 'WIB', offset: '+07:00', label: 'WIB (GMT+07:00)' },
  { value: 'Asia/Makassar', shortLabel: 'WITA', offset: '+08:00', label: 'WITA (GMT+08:00)' },
  { value: 'Asia/Jayapura', shortLabel: 'WIT', offset: '+09:00', label: 'WIT (GMT+09:00)' },
];

export function getTzShortLabel(tz?: string | null): string {
  switch (tz) {
    case 'Asia/Makassar':
      return 'WITA';
    case 'Asia/Jayapura':
      return 'WIT';
    case 'Asia/Jakarta':
    default:
      return 'WIB';
  }
}

export function getTzOffsetString(tz?: string | null): string {
  switch (tz) {
    case 'Asia/Makassar':
      return '+08:00';
    case 'Asia/Jayapura':
      return '+09:00';
    case 'Asia/Jakarta':
    default:
      return '+07:00';
  }
}

export function formatDateKeyInTz(input: Date | string, tz: DisplayTimezone): string {
  const dt = input instanceof Date ? input : new Date(input);
  if (Number.isNaN(dt.getTime())) return '';
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: tz,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(dt);
}

export function formatTimeInTz(input: Date | string, tz: DisplayTimezone): string {
  const dt = input instanceof Date ? input : new Date(input);
  if (Number.isNaN(dt.getTime())) return '--:--';
  return new Intl.DateTimeFormat('en-GB', {
    timeZone: tz,
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(dt);
}

export function formatDateTimeInTz(input: Date | string, tz: DisplayTimezone): string {
  const dt = input instanceof Date ? input : new Date(input);
  if (Number.isNaN(dt.getTime())) return '-';
  const formatted = new Intl.DateTimeFormat('id-ID', {
    timeZone: tz,
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(dt);
  return `${formatted} ${getTzShortLabel(tz)}`;
}

export function formatLongDateId(dateKey: string): string {
  const [y, m, d] = dateKey.split('-').map(Number);
  if (!y || !m || !d) return dateKey;
  const dt = new Date(Date.UTC(y, m - 1, d, 12, 0, 0));
  return new Intl.DateTimeFormat('id-ID', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(dt);
}

export function formatMonthTitleId(dateKey: string): string {
  const [y, m] = dateKey.split('-').map(Number);
  if (!y || !m) return dateKey;
  const dt = new Date(Date.UTC(y, m - 1, 15, 12, 0, 0));
  return new Intl.DateTimeFormat('id-ID', {
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(dt);
}

export function addDaysToDateKey(dateKey: string, delta: number): string {
  const [y, m, d] = dateKey.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + delta));
  return dt.toISOString().slice(0, 10);
}

export function addMonthsToDateKey(dateKey: string, delta: number): string {
  const [y, m] = dateKey.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1 + delta, 1));
  return dt.toISOString().slice(0, 10);
}

/**
 * Build exact UTC ISO string from a calendar dateKey + HH:mm in an Indonesia TZ.
 * Indonesia has fixed offsets (+07:00 / +08:00 / +09:00) with no DST.
 */
export function buildIsoFromDateKeyAndTime(
  dateKey: string,
  timeHHmm: string,
  tz: DisplayTimezone,
): string {
  const safeTime = /^\d{2}:\d{2}$/.test(timeHHmm) ? timeHHmm : '09:00';
  const offset = getTzOffsetString(tz);
  const dt = new Date(`${dateKey}T${safeTime}:00${offset}`);
  return Number.isNaN(dt.getTime()) ? new Date().toISOString() : dt.toISOString();
}

export function getMonthGridBounds(anchorDateKey: string): {
  from: string;
  to: string;
  monthIndex: number;
  year: number;
  weeks: string[][];
} {
  const [y, m] = anchorDateKey.split('-').map(Number);
  const firstOfMonth = new Date(Date.UTC(y, m - 1, 1));
  // Monday-start week: convert Sun(0)->6, Mon(1)->0, ..., Sat(6)->5
  const startDayOffset = (firstOfMonth.getUTCDay() + 6) % 7;
  const gridStartKey = addDaysToDateKey(
    `${y}-${String(m).padStart(2, '0')}-01`,
    -startDayOffset,
  );
  const lastDay = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const totalCells = startDayOffset + lastDay;
  const numWeeks = Math.ceil(totalCells / 7);

  const weeks: string[][] = [];
  for (let w = 0; w < numWeeks; w++) {
    const row: string[] = [];
    for (let d = 0; d < 7; d++) {
      row.push(addDaysToDateKey(gridStartKey, w * 7 + d));
    }
    weeks.push(row);
  }

  return {
    from: weeks[0][0],
    to: weeks[weeks.length - 1][6],
    monthIndex: m - 1,
    year: y,
    weeks,
  };
}

export function getWeekBounds(anchorDateKey: string): {
  from: string;
  to: string;
  days: string[];
} {
  const [y, m, d] = anchorDateKey.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  const offsetToMonday = (dt.getUTCDay() + 6) % 7;
  const startKey = addDaysToDateKey(anchorDateKey, -offsetToMonday);
  const days = Array.from({ length: 7 }, (_, i) => addDaysToDateKey(startKey, i));
  return { from: days[0], to: days[6], days };
}

export interface CalendarChannelMeta {
  id: string;
  name: string;
  phoneNumber: string | null;
  engineType: string;
  status: string;
  warmupDailyLimit: number;
}

export interface CalendarOwnerOption {
  id: string;
  fullName: string;
  email: string;
  role: string;
}

export interface CalendarCampaignItem {
  id: string;
  name: string;
  status: string;
  templateContent: string;
  ctaPayload: {
    ctas?: Array<{ label?: string; type?: string; url?: string; value?: string }>;
    mode?: string;
    media?: { fileName?: string; mimeType?: string; base64?: string };
    timezone?: string;
    targetFilter?: { mode?: string; tags?: string[]; temperature?: string; dealStage?: string };
  } | null;
  throttleConfig: {
    minDelayMs?: number;
    maxDelayMs?: number;
    batchPauseEvery?: number;
    batchPauseMs?: number;
  } | null;
  totalTargets: number;
  sentCount: number;
  failedCount: number;
  ctaClicksCount: number;
  repliedCount: number;
  channelId: string | null;
  channel: CalendarChannelMeta | null;
  campaignTag: string | null;
  ownerUserId: string | null;
  owner: CalendarOwnerOption | null;
  recipientTimezone: DisplayTimezone;
  scheduledAt: string | null;
  completedAt: string | null;
  createdAt: string;
  effectiveAt: string;
  dateKey: string;
  timeHHmm: string;
}

export interface DailyLoadItem {
  dateKey: string;
  channelId: string | null;
  channelName: string;
  engineType: string | null;
  totalTargets: number;
  warmupDailyLimit: number;
  ratioPct: number;
  level: 'ok' | 'warning' | 'exceeded';
  campaignCount: number;
}

export interface FrequencyWarningItem {
  tag: string;
  rawTag: string;
  count: number;
  severity: 'warning' | 'danger';
  windowStartDate: string;
  windowEndDate: string;
  affectedDates: string[];
  campaignIds: string[];
  campaignNames: string[];
  message: string;
}

export interface CalendarMilestoneTask {
  id: string;
  type: 'milestone' | 'task';
  title: string;
  description: string | null;
  campaignTag: string | null;
  ownerUserId: string | null;
  ownerName: string | null;
  startDate: string;
  endDate: string;
  status: 'pending' | 'in_progress' | 'done';
  colorToken: string;
  createdAt: string;
  updatedAt: string;
}

export interface CalendarResponse {
  from: string;
  to: string;
  timezone: DisplayTimezone;
  campaigns: CalendarCampaignItem[];
  dailyLoad: DailyLoadItem[];
  frequencyWarnings: FrequencyWarningItem[];
  milestonesAndTasks: CalendarMilestoneTask[];
  channels: CalendarChannelMeta[];
  owners: CalendarOwnerOption[];
  availableTags: string[];
}

export interface RescheduleLogItem {
  id: string;
  campaignId: string;
  changedByUserId: string | null;
  changedByName: string;
  previousScheduledAt: string | null;
  newScheduledAt: string;
  reason: string | null;
  createdAt: string;
}

export const CAMPAIGN_STATUS_META: Record<
  string,
  { label: string; dotClass: string; badgeClass: string }
> = {
  completed: {
    label: 'Selesai',
    dotClass: 'bg-emerald-500',
    badgeClass: 'bg-emerald-50 text-emerald-700 ring-1 ring-emerald-600/15',
  },
  completed_with_errors: {
    label: 'Sebagian Gagal',
    dotClass: 'bg-amber-500',
    badgeClass: 'bg-amber-50 text-amber-700 ring-1 ring-amber-600/15',
  },
  failed: {
    label: 'Gagal',
    dotClass: 'bg-rose-500',
    badgeClass: 'bg-rose-50 text-rose-700 ring-1 ring-rose-600/15',
  },
  scheduled: {
    label: 'Terjadwal',
    dotClass: 'bg-sky-500',
    badgeClass: 'bg-sky-50 text-sky-700 ring-1 ring-sky-600/15',
  },
  running: {
    label: 'Berjalan',
    dotClass: 'bg-emerald-500 animate-pulse',
    badgeClass: 'bg-emerald-50 text-emerald-700 ring-1 ring-emerald-600/15',
  },
  paused: {
    label: 'Dijeda',
    dotClass: 'bg-amber-500',
    badgeClass: 'bg-amber-50 text-amber-700 ring-1 ring-amber-600/15',
  },
  cancelled: {
    label: 'Dibatalkan',
    dotClass: 'bg-slate-400',
    badgeClass: 'bg-muted text-muted-foreground ring-1 ring-border',
  },
  draft: {
    label: 'Draft',
    dotClass: 'bg-slate-400',
    badgeClass: 'bg-muted text-muted-foreground ring-1 ring-border',
  },
};

export function getStatusMeta(status: string) {
  return (
    CAMPAIGN_STATUS_META[status] ?? {
      label: status,
      dotClass: 'bg-slate-400',
      badgeClass: 'bg-muted text-muted-foreground ring-1 ring-border',
    }
  );
}

export const MILESTONE_COLOR_CLASSES: Record<
  string,
  { bar: string; dot: string; label: string }
> = {
  primary: {
    bar: 'bg-primary/15 text-primary ring-1 ring-primary/25',
    dot: 'bg-primary',
    label: 'Utama (Tema)',
  },
  emerald: {
    bar: 'bg-emerald-50 text-emerald-800 ring-1 ring-emerald-600/20',
    dot: 'bg-emerald-500',
    label: 'Emerald',
  },
  amber: {
    bar: 'bg-amber-50 text-amber-800 ring-1 ring-amber-600/20',
    dot: 'bg-amber-500',
    label: 'Amber',
  },
  rose: {
    bar: 'bg-rose-50 text-rose-800 ring-1 ring-rose-600/20',
    dot: 'bg-rose-500',
    label: 'Rose',
  },
  sky: {
    bar: 'bg-sky-50 text-sky-800 ring-1 ring-sky-600/20',
    dot: 'bg-sky-500',
    label: 'Sky',
  },
  violet: {
    bar: 'bg-violet-50 text-violet-800 ring-1 ring-violet-600/20',
    dot: 'bg-violet-500',
    label: 'Violet',
  },
  slate: {
    bar: 'bg-muted text-foreground ring-1 ring-border',
    dot: 'bg-slate-500',
    label: 'Netral',
  },
};

export function getMilestoneColor(token?: string | null) {
  return MILESTONE_COLOR_CLASSES[token || 'primary'] ?? MILESTONE_COLOR_CLASSES.primary;
}

export function isCloudApiEngine(engineType?: string | null): boolean {
  return Boolean(engineType && engineType.toLowerCase().includes('cloud'));
}
