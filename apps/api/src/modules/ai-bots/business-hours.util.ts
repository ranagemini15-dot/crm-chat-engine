export interface CustomerBehaviorAnalysis {
  interestLevel: 'high' | 'medium' | 'low';
  sentiment: 'positive' | 'neutral' | 'urgent' | 'frustrated';
  behaviorSummary: string;
  scoreDelta: number;
  suggestedTag?: string;
}

/**
 * Checks whether targetDate falls inside the configured business hours and optional workDays (0=Sun..6=Sat).
 */
export function isWithinBusinessHours(
  targetDate: Date,
  timeZone = 'Asia/Jakarta',
  startHour = 8,
  endHour = 20,
  workDays?: number[],
): boolean {
  const safeTz = timeZone || 'Asia/Jakarta';
  let parts: Intl.DateTimeFormatPart[];
  try {
    parts = new Intl.DateTimeFormat('en-US', {
      timeZone: safeTz,
      weekday: 'short',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    }).formatToParts(targetDate);
  } catch {
    parts = new Intl.DateTimeFormat('en-US', {
      timeZone: 'Asia/Jakarta',
      weekday: 'short',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    }).formatToParts(targetDate);
  }

  const weekdayStr = parts.find((p) => p.type === 'weekday')?.value ?? '';
  const dayMap: Record<string, number> = {
    Sun: 0,
    Mon: 1,
    Tue: 2,
    Wed: 3,
    Thu: 4,
    Fri: 5,
    Sat: 6,
  };
  const localDay = dayMap[weekdayStr];
  if (Array.isArray(workDays) && workDays.length > 0 && localDay !== undefined) {
    if (!workDays.includes(localDay)) {
      return false;
    }
  }

  const rawHour = Number(parts.find((p) => p.type === 'hour')?.value ?? 0);
  const localHour = rawHour === 24 ? 0 : rawHour;
  if (startHour === endHour) return true;
  if (startHour < endHour) {
    return localHour >= startHour && localHour < endHour;
  }
  return localHour >= startHour || localHour < endHour;
}

function getLocalClockParts(targetDate: Date, timeZone = 'Asia/Jakarta'): {
  localDay: number;
  localHour: number;
  localMinute: number;
} {
  const safeTz = timeZone || 'Asia/Jakarta';
  let parts: Intl.DateTimeFormatPart[];
  try {
    parts = new Intl.DateTimeFormat('en-US', {
      timeZone: safeTz,
      weekday: 'short',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    }).formatToParts(targetDate);
  } catch {
    parts = new Intl.DateTimeFormat('en-US', {
      timeZone: 'Asia/Jakarta',
      weekday: 'short',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    }).formatToParts(targetDate);
  }

  const weekdayStr = parts.find((p) => p.type === 'weekday')?.value ?? '';
  const dayMap: Record<string, number> = {
    Sun: 0,
    Mon: 1,
    Tue: 2,
    Wed: 3,
    Thu: 4,
    Fri: 5,
    Sat: 6,
  };
  const rawHour = Number(parts.find((p) => p.type === 'hour')?.value ?? 0);
  return {
    localDay: dayMap[weekdayStr] ?? targetDate.getUTCDay(),
    localHour: rawHour === 24 ? 0 : rawHour,
    localMinute: Number(parts.find((p) => p.type === 'minute')?.value ?? 0),
  };
}

/**
 * Ensures a scheduled follow-up timestamp falls within business hours (default 08:00 - 20:00)
 * and optional workDays (0=Sun..6=Sat). Safely falls back to Asia/Jakarta if timeZone is invalid.
 */
export function adjustToBusinessHours(
  targetDate: Date,
  timeZone = 'Asia/Jakarta',
  startHour = 8,
  endHour = 20,
  workDays?: number[],
): Date {
  const hasWorkDays = Array.isArray(workDays) && workDays.length > 0;
  if (startHour === endHour && !hasWorkDays) {
    return targetDate;
  }

  if (isWithinBusinessHours(targetDate, timeZone, startHour, endHour, workDays)) {
    return targetDate;
  }

  const safeStart = Math.min(Math.max(Math.floor(startHour), 0), 23);
  const safeEnd = Math.min(Math.max(Math.floor(endHour), 0), 23);
  const candidate = new Date(targetDate.getTime());

  // Shift forward up to 8 days to find the next valid opening window
  for (let i = 0; i < 8; i++) {
    const { localDay, localHour, localMinute } = getLocalClockParts(candidate, timeZone);
    const dayValid = !hasWorkDays || workDays!.includes(localDay);

    if (dayValid) {
      if (isWithinBusinessHours(candidate, timeZone, safeStart, safeEnd, workDays)) {
        return candidate;
      }
      if (safeStart < safeEnd && localHour < safeStart) {
        const deltaMin = (safeStart - localHour) * 60 - localMinute + 5;
        candidate.setTime(candidate.getTime() + deltaMin * 60 * 1000);
        if (isWithinBusinessHours(candidate, timeZone, safeStart, safeEnd, workDays)) {
          return candidate;
        }
      } else if (safeStart > safeEnd && localHour >= safeEnd && localHour < safeStart) {
        const deltaMin = (safeStart - localHour) * 60 - localMinute + 5;
        candidate.setTime(candidate.getTime() + deltaMin * 60 * 1000);
        if (isWithinBusinessHours(candidate, timeZone, safeStart, safeEnd, workDays)) {
          return candidate;
        }
      }
    }

    // Move to next local day at safeStart:05
    const minutesUntilNextStart = (24 - localHour) * 60 - localMinute + safeStart * 60 + 5;
    candidate.setTime(candidate.getTime() + Math.max(minutesUntilNextStart, 60) * 60 * 1000);
  }

  return targetDate;
}

export function analyzeCustomerBehavior(text: string): CustomerBehaviorAnalysis {
  const lower = text.toLowerCase();

  const isFrustrated = ['marah', 'kecewa', 'lambat', 'komplain', 'penipu', 'rusak'].some((w) =>
    lower.includes(w),
  );
  if (isFrustrated) {
    return {
      interestLevel: 'low',
      sentiment: 'frustrated',
      behaviorSummary: 'Pelanggan menunjukkan keluhan atau ketidakpuasan; perlu respons cepat & empatik.',
      scoreDelta: 0,
      suggestedTag: 'perlu-perhatian',
    };
  }

  const isUrgent = ['segera', 'buru', 'hari ini', 'cepat', 'kapan sampai', 'kiriman'].some((w) =>
    lower.includes(w),
  );
  const isHighIntent = [
    'harga',
    'beli',
    'pesan',
    'order',
    'stok',
    'ready',
    'transfer',
    'bayar',
    'cod',
    'ongkir',
    'checkout',
  ].some((w) => lower.includes(w));

  if (isHighIntent) {
    return {
      interestLevel: 'high',
      sentiment: isUrgent ? 'urgent' : 'positive',
      behaviorSummary: `Prospek berminat transaksi tinggi (menanyakan: "${text.slice(0, 70)}").`,
      scoreDelta: 15,
      suggestedTag: 'prospek-panas',
    };
  }

  if (isUrgent) {
    return {
      interestLevel: 'medium',
      sentiment: 'urgent',
      behaviorSummary: `Menanyakan status/kecepatan layanan ("${text.slice(0, 70)}").`,
      scoreDelta: 5,
    };
  }

  return {
    interestLevel: 'low',
    sentiment: 'neutral',
    behaviorSummary: `Interaksi umum / tanya informasi ("${text.slice(0, 70)}").`,
    scoreDelta: 2,
  };
}
