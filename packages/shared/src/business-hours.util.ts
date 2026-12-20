export type SlaDayKey = 'mon' | 'tue' | 'wed' | 'thu' | 'fri' | 'sat' | 'sun';

export interface SlaDaySchedule {
  active: boolean;
  start: string; // 'HH:mm'
  end: string; // 'HH:mm'
}

export interface TenantSlaConfig {
  mode: 'business_hours' | '24_7';
  timezone: string;
  frtTargetMinutes: number;
  artTargetMinutes: number;
  resolutionTargetMinutes: number;
  schedule: Record<SlaDayKey, SlaDaySchedule>;
  holidays: string[]; // 'YYYY-MM-DD'
}

export interface LegacyBusinessHours {
  startHour?: number;
  endHour?: number;
  followUpDelayHours?: number;
}

export const SLA_DAY_KEYS: SlaDayKey[] = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'];

export const SLA_DAY_LABELS_ID: Record<SlaDayKey, string> = {
  mon: 'Senin',
  tue: 'Selasa',
  wed: 'Rabu',
  thu: 'Kamis',
  fri: 'Jumat',
  sat: 'Sabtu',
  sun: 'Minggu',
};

export const DEFAULT_TENANT_SLA_CONFIG: TenantSlaConfig = {
  mode: 'business_hours',
  timezone: 'Asia/Jakarta',
  frtTargetMinutes: 15,
  artTargetMinutes: 10,
  resolutionTargetMinutes: 240,
  schedule: {
    mon: { active: true, start: '08:00', end: '17:00' },
    tue: { active: true, start: '08:00', end: '17:00' },
    wed: { active: true, start: '08:00', end: '17:00' },
    thu: { active: true, start: '08:00', end: '17:00' },
    fri: { active: true, start: '08:00', end: '17:00' },
    sat: { active: true, start: '08:00', end: '13:00' },
    sun: { active: false, start: '08:00', end: '17:00' },
  },
  holidays: [],
};

const TIME_HHMM_RE = /^([01]\d|2[0-3]):([0-5]\d)$/;
const DATE_YMD_RE = /^\d{4}-\d{2}-\d{2}$/;
const WEEKDAY_MAP: Record<string, SlaDayKey> = {
  Mon: 'mon',
  Tue: 'tue',
  Wed: 'wed',
  Thu: 'thu',
  Fri: 'fri',
  Sat: 'sat',
  Sun: 'sun',
};

function clampInt(val: unknown, fallback: number, min: number, max: number): number {
  const num = Number(val);
  if (!Number.isFinite(num)) return fallback;
  return Math.min(max, Math.max(min, Math.round(num)));
}

function formatHour(hour: number): string {
  const clamped = Math.min(23, Math.max(0, Math.floor(hour)));
  return `${String(clamped).padStart(2, '0')}:00`;
}

function parseTimeToSeconds(hhmm: string, fallback: number): number {
  const trimmed = hhmm.trim();
  if (trimmed === '24:00') return 86400;
  const match = TIME_HHMM_RE.exec(trimmed);
  if (!match) return fallback;
  return Number(match[1]) * 3600 + Number(match[2]) * 60;
}

function sanitizeTimeString(val: unknown, fallback: string): string {
  if (typeof val !== 'string') return fallback;
  const trimmed = val.trim();
  if (trimmed === '24:00' || TIME_HHMM_RE.test(trimmed)) return trimmed;
  return fallback;
}

export function isValidTimezone(tz: string): boolean {
  try {
    Intl.DateTimeFormat(undefined, { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

export function normalizeTenantSlaConfig(
  rawSlaConfig?: Partial<TenantSlaConfig> | Record<string, unknown> | null,
  legacyBusinessHours?: LegacyBusinessHours | null,
  tenantTimezone?: string | null,
): TenantSlaConfig {
  const raw = (rawSlaConfig ?? {}) as Partial<TenantSlaConfig>;
  const rawTz =
    typeof raw.timezone === 'string' && raw.timezone.trim() && isValidTimezone(raw.timezone.trim())
      ? raw.timezone.trim()
      : tenantTimezone && isValidTimezone(tenantTimezone.trim())
        ? tenantTimezone.trim()
        : DEFAULT_TENANT_SLA_CONFIG.timezone;

  const hasLegacyHours =
    legacyBusinessHours &&
    typeof legacyBusinessHours.startHour === 'number' &&
    typeof legacyBusinessHours.endHour === 'number' &&
    legacyBusinessHours.endHour > legacyBusinessHours.startHour;

  const defaultStart = hasLegacyHours
    ? formatHour(legacyBusinessHours!.startHour!)
    : '08:00';
  const defaultEnd = hasLegacyHours
    ? legacyBusinessHours!.endHour === 24
      ? '23:59'
      : formatHour(legacyBusinessHours!.endHour!)
    : '17:00';

  const rawSchedule = (raw.schedule ?? {}) as Partial<Record<SlaDayKey, Partial<SlaDaySchedule>>>;
  const schedule = {} as Record<SlaDayKey, SlaDaySchedule>;

  for (const day of SLA_DAY_KEYS) {
    const base = DEFAULT_TENANT_SLA_CONFIG.schedule[day];
    const rDay = rawSchedule[day];
    const fallbackStart = hasLegacyHours ? defaultStart : base.start;
    const fallbackEnd =
      hasLegacyHours && day !== 'sat'
        ? defaultEnd
        : day === 'sat' && hasLegacyHours && legacyBusinessHours!.endHour! < 13
          ? defaultEnd
          : base.end;

    const start = sanitizeTimeString(rDay?.start, fallbackStart);
    const end = sanitizeTimeString(rDay?.end, fallbackEnd);
    const active = typeof rDay?.active === 'boolean' ? rDay.active : base.active;

    const startSec = parseTimeToSeconds(start, 8 * 3600);
    const endSec = parseTimeToSeconds(end, 17 * 3600);
    schedule[day] = {
      active: active && endSec > startSec,
      start,
      end: endSec > startSec ? end : fallbackEnd,
    };
  }

  const holidaySet = new Set<string>();
  if (Array.isArray(raw.holidays)) {
    for (const h of raw.holidays) {
      if (typeof h === 'string') {
        const clean = h.trim();
        if (DATE_YMD_RE.test(clean)) holidaySet.add(clean);
      }
    }
  }

  return {
    mode: raw.mode === '24_7' ? '24_7' : 'business_hours',
    timezone: rawTz,
    frtTargetMinutes: clampInt(raw.frtTargetMinutes, DEFAULT_TENANT_SLA_CONFIG.frtTargetMinutes, 1, 1440),
    artTargetMinutes: clampInt(raw.artTargetMinutes, DEFAULT_TENANT_SLA_CONFIG.artTargetMinutes, 1, 1440),
    resolutionTargetMinutes: clampInt(
      raw.resolutionTargetMinutes,
      DEFAULT_TENANT_SLA_CONFIG.resolutionTargetMinutes,
      5,
      10080,
    ),
    schedule,
    holidays: Array.from(holidaySet).sort(),
  };
}

interface LocalDateParts {
  year: number;
  month: number;
  day: number;
  weekday: SlaDayKey;
  hour: number;
  minute: number;
  second: number;
  ymd: string;
  secondsOfDay: number;
}

const dtfCache = new Map<string, Intl.DateTimeFormat>();

function getDateTimeFormatter(timezone: string): Intl.DateTimeFormat {
  let fmt = dtfCache.get(timezone);
  if (!fmt) {
    fmt = new Intl.DateTimeFormat('en-US', {
      timeZone: timezone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      weekday: 'short',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hourCycle: 'h23',
    });
    dtfCache.set(timezone, fmt);
  }
  return fmt;
}

function getLocalParts(utcDate: Date, timezone: string): LocalDateParts {
  const parts = getDateTimeFormatter(timezone).formatToParts(utcDate);
  let year = 1970;
  let month = 1;
  let day = 1;
  let weekday: SlaDayKey = 'mon';
  let hour = 0;
  let minute = 0;
  let second = 0;

  for (const p of parts) {
    switch (p.type) {
      case 'year':
        year = Number(p.value);
        break;
      case 'month':
        month = Number(p.value);
        break;
      case 'day':
        day = Number(p.value);
        break;
      case 'weekday':
        weekday = WEEKDAY_MAP[p.value] ?? 'mon';
        break;
      case 'hour':
        hour = Number(p.value) === 24 ? 0 : Number(p.value);
        break;
      case 'minute':
        minute = Number(p.value);
        break;
      case 'second':
        second = Number(p.value);
        break;
      default:
        break;
    }
  }

  const ymd = `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
  const secondsOfDay = hour * 3600 + minute * 60 + second;
  return { year, month, day, weekday, hour, minute, second, ymd, secondsOfDay };
}

/**
 * Compute UTC epoch ms for local wall-clock midnight (00:00:00) of YYYY-MM-DD in timezone.
 * Uses two-pass offset adjustment to remain accurate across DST transitions as well.
 */
function localMidnightToUtcMs(year: number, month: number, day: number, timezone: string): number {
  const approxUtcMs = Date.UTC(year, month - 1, day, 0, 0, 0);
  const parts = getLocalParts(new Date(approxUtcMs), timezone);
  const localAsUtcMs = Date.UTC(
    parts.year,
    parts.month - 1,
    parts.day,
    parts.hour,
    parts.minute,
    parts.second,
  );
  const offsetMs = localAsUtcMs - approxUtcMs;
  const firstGuess = approxUtcMs - offsetMs;
  const check = getLocalParts(new Date(firstGuess), timezone);
  const checkAsUtcMs = Date.UTC(
    check.year,
    check.month - 1,
    check.day,
    check.hour,
    check.minute,
    check.second,
  );
  return firstGuess - (checkAsUtcMs - Date.UTC(year, month - 1, day, 0, 0, 0));
}

function addCalendarDay(year: number, month: number, day: number): { year: number; month: number; day: number } {
  const next = new Date(Date.UTC(year, month - 1, day + 1));
  return {
    year: next.getUTCFullYear(),
    month: next.getUTCMonth() + 1,
    day: next.getUTCDate(),
  };
}

/**
 * Calculate effective SLA elapsed seconds between two UTC timestamps, respecting
 * tenant timezone, per-day business hours schedule, and holiday dates.
 */
export function calculateBusinessSeconds(
  startUtc: Date,
  endUtc: Date,
  config: TenantSlaConfig,
): number {
  const startMs = startUtc.getTime();
  const endMs = endUtc.getTime();
  if (!Number.isFinite(startMs) || !Number.isFinite(endMs) || endMs <= startMs) {
    return 0;
  }

  if (config.mode === '24_7') {
    return Math.max(0, Math.round((endMs - startMs) / 1000));
  }

  const tz = isValidTimezone(config.timezone) ? config.timezone : 'Asia/Jakarta';
  const holidaySet = new Set(config.holidays ?? []);

  const startParts = getLocalParts(startUtc, tz);
  let cursorYear = startParts.year;
  let cursorMonth = startParts.month;
  let cursorDay = startParts.day;
  let totalSeconds = 0;

  // Guard against degenerate spans (> 366 calendar days)
  for (let i = 0; i < 367; i++) {
    const dayStartMs = localMidnightToUtcMs(cursorYear, cursorMonth, cursorDay, tz);
    if (dayStartMs >= endMs) break;

    const nextDate = addCalendarDay(cursorYear, cursorMonth, cursorDay);
    const dayEndMs = localMidnightToUtcMs(nextDate.year, nextDate.month, nextDate.day, tz);

    const dayParts = getLocalParts(new Date(dayStartMs + 12 * 3600 * 1000), tz);
    const daySchedule = config.schedule[dayParts.weekday];
    const isHoliday = holidaySet.has(dayParts.ymd);

    if (!isHoliday && daySchedule?.active) {
      const openSec = parseTimeToSeconds(daySchedule.start, 8 * 3600);
      const closeSec = parseTimeToSeconds(daySchedule.end, 17 * 3600);
      if (closeSec > openSec) {
        const winStartMs = dayStartMs + openSec * 1000;
        const winEndMs = dayStartMs + closeSec * 1000;
        const overlapStart = Math.max(startMs, winStartMs);
        const overlapEnd = Math.min(endMs, winEndMs);
        if (overlapEnd > overlapStart) {
          totalSeconds += (overlapEnd - overlapStart) / 1000;
        }
      }
    }

    if (dayEndMs >= endMs) break;
    cursorYear = nextDate.year;
    cursorMonth = nextDate.month;
    cursorDay = nextDate.day;
  }

  return Math.max(0, Math.round(totalSeconds));
}

export function isWithinBusinessHours(atUtc: Date, config: TenantSlaConfig): boolean {
  if (config.mode === '24_7') return true;
  const tz = isValidTimezone(config.timezone) ? config.timezone : 'Asia/Jakarta';
  const parts = getLocalParts(atUtc, tz);
  if ((config.holidays ?? []).includes(parts.ymd)) return false;
  const daySchedule = config.schedule[parts.weekday];
  if (!daySchedule?.active) return false;
  const openSec = parseTimeToSeconds(daySchedule.start, 8 * 3600);
  const closeSec = parseTimeToSeconds(daySchedule.end, 17 * 3600);
  return closeSec > openSec && parts.secondsOfDay >= openSec && parts.secondsOfDay < closeSec;
}

export function summarizeBusinessHoursLabel(config: TenantSlaConfig): string {
  if (config.mode === '24_7') return '24/7 Non-Stop';
  const activeDays = SLA_DAY_KEYS.filter((d) => config.schedule[d]?.active);
  if (activeDays.length === 0) return 'Belum diatur';
  const first = activeDays[0];
  const last = activeDays[activeDays.length - 1];
  const sched = config.schedule[first];
  const shortDay: Record<SlaDayKey, string> = {
    mon: 'Sen',
    tue: 'Sel',
    wed: 'Rab',
    thu: 'Kam',
    fri: 'Jum',
    sat: 'Sab',
    sun: 'Min',
  };
  const tzLabel =
    config.timezone === 'Asia/Jakarta'
      ? 'WIB'
      : config.timezone === 'Asia/Makassar'
        ? 'WITA'
        : config.timezone === 'Asia/Jayapura'
          ? 'WIT'
          : config.timezone;
  return `${shortDay[first]}–${shortDay[last]} ${sched.start}–${sched.end} ${tzLabel}`;
}
