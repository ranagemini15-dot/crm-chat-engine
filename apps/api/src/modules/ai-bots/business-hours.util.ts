export interface CustomerBehaviorAnalysis {
  interestLevel: 'high' | 'medium' | 'low';
  sentiment: 'positive' | 'neutral' | 'urgent' | 'frustrated';
  behaviorSummary: string;
  scoreDelta: number;
  suggestedTag?: string;
}

/**
 * Ensures a scheduled follow-up timestamp falls within business hours (default 08:00 - 20:00).
 * If >= 20:00, shifts to next day 08:30 local time. If < 08:00, shifts to same day 08:30 local time.
 */
export function adjustToBusinessHours(
  targetDate: Date,
  timeZone = 'Asia/Jakarta',
  startHour = 8,
  endHour = 20,
): Date {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).formatToParts(targetDate);

  const get = (type: string) => Number(parts.find((p) => p.type === type)?.value ?? 0);
  const localHour = get('hour') === 24 ? 0 : get('hour');
  const localMinute = get('minute');

  if (localHour >= startHour && localHour < endHour) {
    return targetDate;
  }

  // Compute offset in ms to shift to target 08:30 local time
  const result = new Date(targetDate.getTime());
  if (localHour >= endHour) {
    // Shift forward to next day 08:30
    const hoursToMidnight = 24 - localHour;
    const deltaMinutes = hoursToMidnight * 60 - localMinute + startHour * 60 + 30;
    result.setTime(result.getTime() + deltaMinutes * 60 * 1000);
    return result;
  }

  // localHour < startHour -> shift forward to today 08:30
  const deltaMinutes = (startHour - localHour) * 60 - localMinute + 30;
  result.setTime(result.getTime() + deltaMinutes * 60 * 1000);
  return result;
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
