export interface LoyaltyTierRule {
  code: string;
  label: string;
  minThreshold: number;
  multiplier: number;
}

export type LoyaltyRewardType = 'voucher_discount' | 'free_shipping' | 'product' | 'custom';
export type LoyaltyTierEvaluationMode = 'lifetime_points' | 'total_spend';
export type LoyaltySource = 'crm' | 'commerce' | 'pos' | 'syspro' | 'worker' | 'bot';
export type LoyaltyTxType =
  | 'earn_order'
  | 'earn_pos'
  | 'earn_syspro'
  | 'bonus_signup'
  | 'bonus_birthday'
  | 'bonus_interaction'
  | 'redeem_reward'
  | 'manual_adjust'
  | 'expire'
  | 'reversal'
  | 'sync_reconcile'
  | 'merge_transfer';

export const DEFAULT_LOYALTY_TIERS: LoyaltyTierRule[] = [
  { code: 'Silver', label: 'Silver', minThreshold: 0, multiplier: 1 },
  { code: 'Gold', label: 'Gold', minThreshold: 500, multiplier: 1.25 },
  { code: 'Platinum', label: 'Platinum', minThreshold: 2000, multiplier: 1.5 },
];

export function normalizeTierRules(raw: unknown): LoyaltyTierRule[] {
  if (!Array.isArray(raw) || raw.length === 0) {
    return DEFAULT_LOYALTY_TIERS.map((t) => ({ ...t }));
  }

  const parsed: LoyaltyTierRule[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const obj = item as Partial<LoyaltyTierRule>;
    const code = String(obj.code ?? '').trim();
    if (!code) continue;
    const label = String(obj.label ?? code).trim() || code;
    const minThreshold = Math.max(0, Math.floor(Number(obj.minThreshold) || 0));
    const rawMult = Number(obj.multiplier);
    const multiplier =
      Number.isFinite(rawMult) && rawMult > 0 ? Math.min(10, Math.round(rawMult * 100) / 100) : 1;
    parsed.push({ code, label, minThreshold, multiplier });
  }

  if (parsed.length === 0) {
    return DEFAULT_LOYALTY_TIERS.map((t) => ({ ...t }));
  }

  const seen = new Set<string>();
  const deduped: LoyaltyTierRule[] = [];
  for (const row of parsed) {
    const key = row.code.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    deduped.push(row);
  }

  deduped.sort((a, b) => a.minThreshold - b.minThreshold);
  return deduped;
}

export function evaluateLoyaltyTier(
  metricValue: number,
  rawTiers?: unknown,
): {
  tier: string;
  tierLabel: string;
  multiplier: number;
  currentThreshold: number;
  nextTier: string | null;
  nextTierLabel: string | null;
  nextTierThreshold: number | null;
  pointsToNextTier: number;
  progressPercent: number;
} {
  const tiers = normalizeTierRules(rawTiers);
  const safeVal = Math.max(0, Number(metricValue) || 0);

  let currentIdx = 0;
  for (let i = 0; i < tiers.length; i += 1) {
    if (safeVal >= tiers[i].minThreshold) {
      currentIdx = i;
    } else {
      break;
    }
  }

  const current = tiers[currentIdx];
  const next = tiers[currentIdx + 1] ?? null;

  if (!next) {
    return {
      tier: current.code,
      tierLabel: current.label,
      multiplier: current.multiplier,
      currentThreshold: current.minThreshold,
      nextTier: null,
      nextTierLabel: null,
      nextTierThreshold: null,
      pointsToNextTier: 0,
      progressPercent: 100,
    };
  }

  const span = Math.max(1, next.minThreshold - current.minThreshold);
  const achieved = Math.max(0, safeVal - current.minThreshold);
  const progressPercent = Math.min(100, Math.round((achieved / span) * 100));

  return {
    tier: current.code,
    tierLabel: current.label,
    multiplier: current.multiplier,
    currentThreshold: current.minThreshold,
    nextTier: next.code,
    nextTierLabel: next.label,
    nextTierThreshold: next.minThreshold,
    pointsToNextTier: Math.max(0, next.minThreshold - safeVal),
    progressPercent,
  };
}

export function tierRank(tierCode: string | null | undefined, rawTiers?: unknown): number {
  const tiers = normalizeTierRules(rawTiers);
  const needle = (tierCode ?? '').trim().toLowerCase();
  if (!needle) return 0;
  const idx = tiers.findIndex(
    (t) => t.code.toLowerCase() === needle || t.label.toLowerCase() === needle,
  );
  return idx >= 0 ? idx : 0;
}

export function calculateEarnedPoints(input: {
  orderAmount: number;
  currencyPerPoint: number;
  pointsPerUnit?: number;
  minOrderAmount?: number;
  multiplier?: number;
}): number {
  const amount = Math.max(0, Number(input.orderAmount) || 0);
  const minAmount = Math.max(0, Number(input.minOrderAmount) || 0);
  if (amount <= 0 || amount < minAmount) return 0;

  const unit = Math.max(1, Math.floor(Number(input.currencyPerPoint) || 10000));
  const perUnit = Math.max(0, Number(input.pointsPerUnit) || 1);
  if (perUnit <= 0) return 0;

  const rawMult = Number(input.multiplier);
  const mult = Number.isFinite(rawMult) && rawMult > 0 ? rawMult : 1;

  const baseUnits = Math.floor(amount / unit);
  if (baseUnits <= 0) return 0;

  return Math.max(0, Math.floor(baseUnits * perUnit * mult));
}

function formatPointsNumber(value: number): string {
  return Math.max(0, Math.round(value)).toLocaleString('id-ID');
}

function formatDateId(dateOrIso?: Date | string | null): string | null {
  if (!dateOrIso) return null;
  const d = dateOrIso instanceof Date ? dateOrIso : new Date(dateOrIso);
  if (Number.isNaN(d.getTime())) return null;
  return d.toLocaleDateString('id-ID', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: 'Asia/Jakarta',
  });
}

export function formatLoyaltyEarnWhatsAppText(input: {
  customerName?: string | null;
  pointsEarned: number;
  balanceAfter: number;
  tier: string;
  sourceLabel?: string;
  referenceCode?: string | null;
  expiresAt?: Date | string | null;
}): string {
  const name = input.customerName?.trim() || 'Pelanggan Setia';
  const lines = [
    `Halo *${name}*, terima kasih telah bertransaksi!`,
    '',
    `✨ Anda baru saja mendapatkan *+${formatPointsNumber(input.pointsEarned)} poin*${input.sourceLabel ? ` (${input.sourceLabel})` : ''}.`,
  ];
  if (input.referenceCode) {
    lines.push(`• Referensi: *${input.referenceCode}*`);
  }
  lines.push(`• Saldo Poin Saat Ini: *${formatPointsNumber(input.balanceAfter)} poin*`);
  lines.push(`• Tier Member: *${input.tier}*`);
  const exp = formatDateId(input.expiresAt);
  if (exp) {
    lines.push(`• Berlaku hingga: ${exp}`);
  }
  lines.push('', 'Ketik *cek poin* kapan saja untuk melihat hadiah yang bisa ditukar.');
  return lines.join('\n');
}

export function formatLoyaltyTierUpWhatsAppText(input: {
  customerName?: string | null;
  previousTier: string;
  newTier: string;
  multiplier: number;
  balanceAfter: number;
}): string {
  const name = input.customerName?.trim() || 'Pelanggan Setia';
  return [
    `🎉 *Selamat, ${name}!*`,
    '',
    `Level member Anda naik dari *${input.previousTier}* menjadi *${input.newTier}*!`,
    `• Pengali Poin Baru: *${input.multiplier}x* setiap transaksi`,
    `• Saldo Poin Saat Ini: *${formatPointsNumber(input.balanceAfter)} poin*`,
    '',
    'Nikmati promo & hadiah eksklusif khusus member. Ketik *cek poin* untuk melihat katalog hadiah terbaru.',
  ].join('\n');
}

export function formatLoyaltyRedeemWhatsAppText(input: {
  customerName?: string | null;
  rewardTitle: string;
  pointsSpent: number;
  balanceAfter: number;
  voucherCode?: string | null;
  expiresAt?: Date | string | null;
}): string {
  const name = input.customerName?.trim() || 'Pelanggan Setia';
  const lines = [
    `🎁 *Penukaran Hadiah Berhasil!*`,
    '',
    `Halo *${name}*, Anda telah menukar *${formatPointsNumber(input.pointsSpent)} poin* dengan:`,
    `• Hadiah: *${input.rewardTitle}*`,
  ];
  if (input.voucherCode) {
    lines.push(`• Kode Voucher: *${input.voucherCode}*`);
  }
  const exp = formatDateId(input.expiresAt);
  if (exp) {
    lines.push(`• Berlaku hingga: ${exp}`);
  }
  lines.push(`• Sisa Poin Anda: *${formatPointsNumber(input.balanceAfter)} poin*`);
  lines.push('', 'Silakan tunjukkan atau gunakan kode voucher ini saat transaksi berikutnya.');
  return lines.join('\n');
}

export function formatLoyaltyExpiryWarningWhatsAppText(input: {
  customerName?: string | null;
  expiringPoints: number;
  daysRemaining: number;
  earliestExpiry?: Date | string | null;
  currentBalance: number;
}): string {
  const name = input.customerName?.trim() || 'Pelanggan Setia';
  const exp = formatDateId(input.earliestExpiry);
  return [
    `⏳ *Pengingat Poin Akan Kedaluwarsa*`,
    '',
    `Halo *${name}*, Anda memiliki *${formatPointsNumber(input.expiringPoints)} poin* yang akan hangus dalam *${input.daysRemaining} hari*${exp ? ` (${exp})` : ''}.`,
    `• Total Poin Saat Ini: *${formatPointsNumber(input.currentBalance)} poin*`,
    '',
    'Yuk segera tukarkan poin Anda dengan voucher diskon atau hadiah menarik sebelum masa berlakunya berakhir. Ketik *cek poin* untuk melihat daftar hadiah!',
  ].join('\n');
}

export function formatLoyaltyBirthdayWhatsAppText(input: {
  customerName?: string | null;
  bonusPoints: number;
  balanceAfter: number;
  tier: string;
}): string {
  const name = input.customerName?.trim() || 'Pelanggan Setia';
  return [
    `🎂 *Selamat Ulang Tahun, ${name}!*`,
    '',
    `Sebagai hadiah spesial di hari bahagia Anda, kami menambahkan *+${formatPointsNumber(input.bonusPoints)} poin bonus* ke akun member *${input.tier}* Anda!`,
    `• Saldo Poin Sekarang: *${formatPointsNumber(input.balanceAfter)} poin*`,
    '',
    'Ketik *cek poin* untuk menukarnya dengan hadiah atau voucher pilihan Anda.',
  ].join('\n');
}
