export type LoyaltyRewardType = 'voucher_discount' | 'free_shipping' | 'product' | 'custom';
export type LoyaltyTierEvaluationMode = 'lifetime_points' | 'total_spend';
export type LoyaltyRedemptionStatus = 'issued' | 'used' | 'fulfilled' | 'cancelled' | 'expired';

export interface LoyaltyTierRule {
  code: string;
  label: string;
  minThreshold: number;
  multiplier: number;
}

export interface LoyaltyProgramConfig {
  isEnabled: boolean;
  currencyPerPoint: number;
  pointsPerUnit: number;
  minOrderAmountForPoints: number;
  signupBonusPoints: number;
  birthdayBonusPoints: number;
  interactionBonusPoints: number;
  pointExpiryDays: number | null;
  tierEvaluationMode: LoyaltyTierEvaluationMode;
  tiers: LoyaltyTierRule[];
  notifyOnEarn: boolean;
  notifyOnTierUp: boolean;
  notifyOnRedeem: boolean;
  notifyExpiryWarningDays: number[];
  notifyDailyLimitPerContact: number;
  erpAutoSyncSalesOrders: boolean;
  erpSyncIntervalMinutes: number;
  erpSyncLookbackDays: number;
  erpLastSyncAt: string | null;
  erpLastSyncSummary: Record<string, unknown> | null;
  externalWebhookEnabled: boolean;
  externalWebhookUrl: string;
  hasWebhookSecret: boolean;
  updatedAt: string | null;
}

export interface LoyaltyMember {
  id: string;
  name: string | null;
  phone: string;
  loyaltyPoints: number;
  loyaltyLifetimePoints?: number;
  loyaltyTotalSpend?: number;
  loyaltyTier: string;
  birthDate?: string | null;
  erpPartnerCode?: string | null;
  externalMemberId?: string | null;
  optInBroadcast?: boolean;
}

export interface LoyaltyReward {
  id: string;
  title: string;
  description: string | null;
  rewardType: LoyaltyRewardType;
  discountType: 'fixed' | 'percent' | null;
  discountValue: number | null;
  minOrderAmount: number;
  minTier: string;
  maxPerContact: number | null;
  validDays: number;
  productId: string | null;
  autoGenerateVoucher: boolean;
  pointsRequired: number;
  voucherCode: string | null;
  stockQty: number;
  isActive: boolean;
}

export interface LoyaltyTransaction {
  id: string;
  contactId: string;
  pointsDelta: number;
  balanceAfter: number | null;
  remainingPoints?: number;
  txType: string;
  source: string;
  externalReference: string | null;
  expiresAt: string | null;
  expiredAt?: string | null;
  note: string | null;
  createdAt: string;
  contactName: string | null;
  contactPhone: string | null;
}

export interface LoyaltyRedemption {
  id: string;
  contactId: string;
  rewardId: string | null;
  pointsSpent: number;
  rewardTitle: string;
  rewardType: string;
  voucherCode: string | null;
  status: LoyaltyRedemptionStatus;
  source: string;
  expiresAt: string | null;
  fulfilledAt: string | null;
  createdAt: string;
  contactName: string | null;
  contactPhone: string | null;
}

export interface LoyaltySyncLog {
  id: string;
  direction: 'inbound' | 'outbound';
  systemType: string;
  eventType: string;
  contactId: string | null;
  referenceCode: string | null;
  idempotencyKey: string | null;
  status: 'pending' | 'success' | 'failed';
  httpStatus: number | null;
  errorMessage: string | null;
  createdAt: string;
}

export interface LoyaltySummary {
  tierCounts: { silver: number; gold: number; platinum: number };
  members: LoyaltyMember[];
  rewards: LoyaltyReward[];
  transactions: LoyaltyTransaction[];
  metrics: {
    totalMembers: number;
    totalPointsCirculating: number;
    expiringPoints7d: number;
    monthlyRedemptions: number;
  };
  config: LoyaltyProgramConfig;
}

export interface ContactLoyaltyDetail {
  contact: LoyaltyMember;
  tierProgress: {
    tier: string;
    tierLabel: string;
    multiplier: number;
    currentThreshold: number;
    nextTier: string | null;
    nextTierLabel: string | null;
    nextTierThreshold: number | null;
    pointsToNextTier: number;
    progressPercent: number;
  };
  evaluationMode: LoyaltyTierEvaluationMode;
  expiring7d: number;
  expiring30d: number;
  earliestExpiry: string | null;
  recentTransactions: Array<Omit<LoyaltyTransaction, 'contactId' | 'contactName' | 'contactPhone'>>;
  recentRedemptions: Array<Omit<LoyaltyRedemption, 'contactName' | 'contactPhone'>>;
}

export interface ReconcileResult {
  contactId: string;
  name: string | null;
  phone: string;
  cachedBalance: number;
  ledgerSum: number;
  difference: number;
  isConsistent: boolean;
  transactionCount: number;
  activeLotSum: number;
  expiringIn7Days: number;
  checkedAt: string;
}

export interface CursorPage<T> {
  items: T[];
  nextCursor: string | null;
  hasMore: boolean;
}

export type ActionResult<T> =
  | { ok: true; data: T }
  | { ok: false; error: string; unauthorized?: boolean };
