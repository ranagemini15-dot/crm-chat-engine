'use server';

import { randomUUID } from 'node:crypto';
import { revalidatePath } from 'next/cache';
import { loyaltyServerFetch } from './loyalty-server';
import type {
  ActionResult,
  ContactLoyaltyDetail,
  CursorPage,
  LoyaltyMember,
  LoyaltyProgramConfig,
  LoyaltyRedemption,
  LoyaltyRedemptionStatus,
  LoyaltyReward,
  LoyaltyRewardType,
  LoyaltySummary,
  LoyaltySyncLog,
  LoyaltyTierEvaluationMode,
  LoyaltyTierRule,
  LoyaltyTransaction,
  ReconcileResult,
} from './types';

export async function fetchLoyaltySummaryAction(): Promise<ActionResult<LoyaltySummary>> {
  return loyaltyServerFetch<LoyaltySummary>('/loyalty/summary');
}

export async function fetchMembersAction(params: {
  search?: string;
  tier?: string;
  cursor?: string | null;
  limit?: number;
}): Promise<ActionResult<CursorPage<LoyaltyMember>>> {
  const sp = new URLSearchParams();
  if (params.search?.trim()) sp.set('search', params.search.trim());
  if (params.tier && params.tier !== 'all') sp.set('tier', params.tier);
  if (params.cursor) sp.set('cursor', params.cursor);
  sp.set('limit', String(params.limit ?? 25));
  return loyaltyServerFetch<CursorPage<LoyaltyMember>>(`/loyalty/members?${sp.toString()}`);
}

export async function fetchTransactionsAction(params: {
  contactId?: string;
  txType?: string;
  source?: string;
  cursor?: string | null;
  limit?: number;
}): Promise<ActionResult<CursorPage<LoyaltyTransaction>>> {
  const sp = new URLSearchParams();
  if (params.contactId) sp.set('contactId', params.contactId);
  if (params.txType && params.txType !== 'all') sp.set('txType', params.txType);
  if (params.source && params.source !== 'all') sp.set('source', params.source);
  if (params.cursor) sp.set('cursor', params.cursor);
  sp.set('limit', String(params.limit ?? 30));
  return loyaltyServerFetch<CursorPage<LoyaltyTransaction>>(`/loyalty/transactions?${sp.toString()}`);
}

export async function fetchRedemptionsAction(params: {
  contactId?: string;
  status?: string;
  cursor?: string | null;
  limit?: number;
}): Promise<ActionResult<CursorPage<LoyaltyRedemption>>> {
  const sp = new URLSearchParams();
  if (params.contactId) sp.set('contactId', params.contactId);
  if (params.status && params.status !== 'all') sp.set('status', params.status);
  if (params.cursor) sp.set('cursor', params.cursor);
  sp.set('limit', String(params.limit ?? 25));
  return loyaltyServerFetch<CursorPage<LoyaltyRedemption>>(`/loyalty/redemptions?${sp.toString()}`);
}

export async function fetchContactLoyaltyDetailAction(
  contactId: string,
): Promise<ActionResult<ContactLoyaltyDetail>> {
  return loyaltyServerFetch<ContactLoyaltyDetail>(
    `/loyalty/contacts/${encodeURIComponent(contactId)}`,
  );
}

export async function reconcileContactAction(
  contactId: string,
): Promise<ActionResult<ReconcileResult>> {
  return loyaltyServerFetch<ReconcileResult>(
    `/loyalty/contacts/${encodeURIComponent(contactId)}/reconcile`,
    { method: 'POST' },
  );
}

export async function fetchLoyaltyConfigAction(): Promise<ActionResult<LoyaltyProgramConfig>> {
  return loyaltyServerFetch<LoyaltyProgramConfig>('/loyalty/config');
}

export async function fetchSyncLogsAction(limit = 30): Promise<ActionResult<LoyaltySyncLog[]>> {
  return loyaltyServerFetch<LoyaltySyncLog[]>(`/loyalty/sync/logs?limit=${Math.min(limit, 100)}`);
}

export async function createRewardAction(input: {
  title: string;
  description?: string;
  rewardType: LoyaltyRewardType;
  discountType?: 'fixed' | 'percent' | null;
  discountValue?: number | null;
  minOrderAmount: number;
  minTier: string;
  maxPerContact?: number | null;
  validDays: number;
  autoGenerateVoucher: boolean;
  pointsRequired: number;
  voucherCode?: string | null;
  stockQty: number;
  isActive: boolean;
}): Promise<ActionResult<LoyaltyReward>> {
  const res = await loyaltyServerFetch<LoyaltyReward>('/loyalty/rewards', {
    method: 'POST',
    body: JSON.stringify(input),
  });
  if (res.ok) revalidatePath('/loyalty');
  return res;
}

export async function updateRewardAction(
  id: string,
  input: Partial<{
    title: string;
    description: string;
    rewardType: LoyaltyRewardType;
    discountType: 'fixed' | 'percent' | null;
    discountValue: number | null;
    minOrderAmount: number;
    minTier: string;
    maxPerContact: number | null;
    validDays: number;
    autoGenerateVoucher: boolean;
    pointsRequired: number;
    voucherCode: string | null;
    stockQty: number;
    isActive: boolean;
  }>,
): Promise<ActionResult<LoyaltyReward>> {
  const res = await loyaltyServerFetch<LoyaltyReward>(`/loyalty/rewards/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    body: JSON.stringify(input),
  });
  if (res.ok) revalidatePath('/loyalty');
  return res;
}

export async function deleteRewardAction(id: string): Promise<ActionResult<{ deleted: boolean }>> {
  const res = await loyaltyServerFetch<{ deleted: boolean }>(
    `/loyalty/rewards/${encodeURIComponent(id)}`,
    { method: 'DELETE' },
  );
  if (res.ok) revalidatePath('/loyalty');
  return res;
}

export async function adjustPointsAction(input: {
  contactId: string;
  pointsDelta: number;
  note?: string;
  countTowardsTier?: boolean;
  idempotencyKey?: string;
}): Promise<ActionResult<LoyaltyMember>> {
  const idempotencyKey = input.idempotencyKey || `crm-adj-${randomUUID()}`;
  const res = await loyaltyServerFetch<LoyaltyMember>('/loyalty/adjust', {
    method: 'POST',
    idempotencyKey,
    body: JSON.stringify({
      contactId: input.contactId,
      pointsDelta: input.pointsDelta,
      note: input.note,
      countTowardsTier: input.countTowardsTier,
      idempotencyKey,
    }),
  });
  if (res.ok) revalidatePath('/loyalty');
  return res;
}

export async function redeemRewardAction(input: {
  contactId: string;
  rewardId: string;
  note?: string;
  idempotencyKey?: string;
}): Promise<
  ActionResult<{
    ok: boolean;
    duplicated: boolean;
    redemptionId: string;
    remainingPoints: number;
    tier: string;
    voucherCode: string | null;
    expiresAt: string | null;
    rewardTitle: string;
    pointsSpent: number;
  }>
> {
  const idempotencyKey = input.idempotencyKey || `crm-rdm-${randomUUID()}`;
  const res = await loyaltyServerFetch<{
    ok: boolean;
    duplicated: boolean;
    redemptionId: string;
    remainingPoints: number;
    tier: string;
    voucherCode: string | null;
    expiresAt: string | null;
    rewardTitle: string;
    pointsSpent: number;
  }>('/loyalty/redeem', {
    method: 'POST',
    idempotencyKey,
    body: JSON.stringify({
      contactId: input.contactId,
      rewardId: input.rewardId,
      note: input.note,
      idempotencyKey,
    }),
  });
  if (res.ok) revalidatePath('/loyalty');
  return res;
}

export async function updateRedemptionStatusAction(
  id: string,
  status: LoyaltyRedemptionStatus,
): Promise<ActionResult<LoyaltyRedemption>> {
  const res = await loyaltyServerFetch<LoyaltyRedemption>(
    `/loyalty/redemptions/${encodeURIComponent(id)}`,
    {
      method: 'PATCH',
      body: JSON.stringify({ status }),
    },
  );
  if (res.ok) revalidatePath('/loyalty');
  return res;
}

export async function updateLoyaltyConfigAction(input: {
  isEnabled?: boolean;
  currencyPerPoint?: number;
  pointsPerUnit?: number;
  minOrderAmountForPoints?: number;
  signupBonusPoints?: number;
  birthdayBonusPoints?: number;
  interactionBonusPoints?: number;
  pointExpiryDays?: number | null;
  tierEvaluationMode?: LoyaltyTierEvaluationMode;
  tiers?: LoyaltyTierRule[];
  notifyOnEarn?: boolean;
  notifyOnTierUp?: boolean;
  notifyOnRedeem?: boolean;
  notifyExpiryWarningDays?: number[];
  notifyDailyLimitPerContact?: number;
  erpAutoSyncSalesOrders?: boolean;
  erpSyncIntervalMinutes?: number;
  erpSyncLookbackDays?: number;
  externalWebhookEnabled?: boolean;
  externalWebhookUrl?: string | null;
  webhookSecret?: string | null;
  clearWebhookSecret?: boolean;
}): Promise<ActionResult<LoyaltyProgramConfig>> {
  const res = await loyaltyServerFetch<LoyaltyProgramConfig>('/loyalty/config', {
    method: 'PUT',
    body: JSON.stringify(input),
  });
  if (res.ok) revalidatePath('/loyalty');
  return res;
}

export async function triggerSysproSyncAction(): Promise<
  ActionResult<{ ok: boolean; queued: boolean; message: string }>
> {
  return loyaltyServerFetch<{ ok: boolean; queued: boolean; message: string }>(
    '/loyalty/sync/syspro',
    { method: 'POST' },
  );
}

export async function testLoyaltyWebhookAction(): Promise<
  ActionResult<{ ok: boolean; httpStatus?: number; skipped?: boolean; reason?: string }>
> {
  return loyaltyServerFetch<{ ok: boolean; httpStatus?: number; skipped?: boolean; reason?: string }>(
    '/loyalty/sync/test-webhook',
    { method: 'POST' },
  );
}
