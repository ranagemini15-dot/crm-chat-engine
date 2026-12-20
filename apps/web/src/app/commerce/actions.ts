'use server';

import { revalidatePath } from 'next/cache';
import { cookies } from 'next/headers';
import type {
  ActionResult,
  CommerceOrder,
  CommerceProduct,
  CommerceVoucher,
  OrderQuoteResult,
  PaginatedOrdersResponse,
  PaginatedProductsResponse,
  PaymentConfig,
  ProductVariant,
} from './types';

function getServerApiBaseUrl(): string {
  return (
    process.env.INTERNAL_API_URL ||
    process.env.NEXT_PUBLIC_API_URL ||
    'http://localhost:3001/api/v1'
  ).replace(/\/$/, '');
}

async function getServerSessionHeaders(): Promise<{
  headers: Record<string, string>;
  hasAuth: boolean;
}> {
  const cookieStore = await cookies();
  const token = cookieStore.get('crm_access_token')?.value ?? '';
  const tenantId = cookieStore.get('crm_tenant_id')?.value ?? '';

  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };
  if (token) headers.Authorization = `Bearer ${token}`;
  if (tenantId) headers['x-tenant-id'] = tenantId;

  return { headers, hasAuth: Boolean(token && tenantId) };
}

function normalizeErrorMessage(status: number, rawMessage?: string | string[]): string {
  const msg = Array.isArray(rawMessage) ? rawMessage.join(', ') : rawMessage ?? '';
  if (status === 401) {
    return 'Sesi Anda telah berakhir. Silakan muat ulang halaman atau masuk kembali.';
  }
  if (status === 403) {
    return msg || 'Peran akun Anda tidak memiliki izin untuk melakukan tindakan ini.';
  }
  if (status >= 500 && (!msg || /^internal server error$/i.test(msg.trim()))) {
    return 'Server sedang mengalami kendala pada modul Commerce. Pastikan migrasi database 0031 sudah dijalankan.';
  }
  if (msg) return msg;
  return 'Terjadi kendala saat memproses permintaan. Silakan coba lagi.';
}

async function serverApiFetch<T>(
  path: string,
  options: RequestInit = {},
): Promise<ActionResult<T>> {
  const { headers: sessionHeaders, hasAuth } = await getServerSessionHeaders();
  if (!hasAuth) {
    return {
      ok: false,
      code: 'SESSION_MISSING',
      error: 'Sesi login server belum tersinkronisasi.',
    };
  }

  try {
    const response = await fetch(`${getServerApiBaseUrl()}${path}`, {
      ...options,
      headers: {
        ...sessionHeaders,
        ...(options.headers as Record<string, string> | undefined),
      },
      cache: 'no-store',
    });

    const text = await response.text();
    let parsed: unknown = {};
    if (text) {
      try {
        parsed = JSON.parse(text) as unknown;
      } catch {
        parsed = {};
      }
    }

    if (!response.ok) {
      const errObj = parsed as { message?: string | string[]; code?: string };
      return {
        ok: false,
        code: errObj.code ?? `HTTP_${response.status}`,
        error: normalizeErrorMessage(response.status, errObj.message),
      };
    }

    return { ok: true, data: parsed as T };
  } catch {
    return {
      ok: false,
      code: 'NETWORK_ERROR',
      error: 'Tidak dapat terhubung ke server. Periksa koneksi jaringan Anda lalu coba lagi.',
    };
  }
}

export async function fetchProductsPageAction(params: {
  search?: string;
  source?: string;
  lowStock?: boolean;
  cursor?: string | null;
  limit?: number;
}): Promise<ActionResult<PaginatedProductsResponse>> {
  const qs = new URLSearchParams({ paginated: 'true', limit: String(params.limit ?? 50) });
  if (params.search?.trim()) qs.set('search', params.search.trim());
  if (params.source && params.source !== 'all') qs.set('source', params.source);
  if (params.lowStock) qs.set('lowStock', 'true');
  if (params.cursor) qs.set('cursor', params.cursor);
  return serverApiFetch<PaginatedProductsResponse>(`/commerce/products?${qs.toString()}`);
}

export interface UpsertProductPayload {
  sku?: string | null;
  name: string;
  description?: string | null;
  category?: string | null;
  priceAmount: number;
  compareAtPrice?: number | null;
  stockQty: number;
  variants?: ProductVariant[];
  waCatalogRetailerId?: string | null;
  imageUrl?: string | null;
  isActive?: boolean;
}

export async function createProductAction(
  payload: UpsertProductPayload,
): Promise<ActionResult<CommerceProduct>> {
  const res = await serverApiFetch<CommerceProduct>('/commerce/products', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
  if (res.ok) revalidatePath('/commerce');
  return res;
}

export async function updateProductAction(
  id: string,
  payload: Partial<UpsertProductPayload>,
): Promise<ActionResult<CommerceProduct>> {
  const res = await serverApiFetch<CommerceProduct>(`/commerce/products/${id}`, {
    method: 'PATCH',
    body: JSON.stringify(payload),
  });
  if (res.ok) revalidatePath('/commerce');
  return res;
}

export async function deleteProductAction(
  id: string,
): Promise<ActionResult<{ deleted: boolean }>> {
  const res = await serverApiFetch<{ deleted: boolean }>(`/commerce/products/${id}`, {
    method: 'DELETE',
  });
  if (res.ok) revalidatePath('/commerce');
  return res;
}

export async function sendProductCardAction(
  productId: string,
  phone: string,
): Promise<ActionResult<{ ok: boolean; sentTo: string }>> {
  return serverApiFetch(`/commerce/products/${productId}/send-card`, {
    method: 'POST',
    body: JSON.stringify({ phone }),
  });
}

export async function syncSysproCatalogAction(): Promise<
  ActionResult<{
    ok: boolean;
    queued?: boolean;
    created?: number;
    updated?: number;
    totalFetched?: number;
    message: string;
  }>
> {
  const res = await serverApiFetch('/commerce/sync-syspro', { method: 'POST' });
  if (res.ok) revalidatePath('/commerce');
  return res as ActionResult<{
    ok: boolean;
    queued?: boolean;
    created?: number;
    updated?: number;
    totalFetched?: number;
    message: string;
  }>;
}

export async function fetchOrdersPageAction(params: {
  search?: string;
  paymentStatus?: string;
  orderStatus?: string;
  cursor?: string | null;
  limit?: number;
}): Promise<ActionResult<PaginatedOrdersResponse>> {
  const qs = new URLSearchParams({ paginated: 'true', limit: String(params.limit ?? 50) });
  if (params.search?.trim()) qs.set('search', params.search.trim());
  if (params.paymentStatus && params.paymentStatus !== 'all') {
    qs.set('paymentStatus', params.paymentStatus);
  }
  if (params.orderStatus && params.orderStatus !== 'all') {
    qs.set('orderStatus', params.orderStatus);
  }
  if (params.cursor) qs.set('cursor', params.cursor);
  return serverApiFetch<PaginatedOrdersResponse>(`/commerce/orders?${qs.toString()}`);
}

export async function quoteOrderAction(payload: {
  items: Array<{ productId?: string; variantSku?: string | null; name?: string; qty: number; price?: number }>;
  voucherCode?: string | null;
  shippingAmount?: number;
  taxRateBps?: number;
}): Promise<ActionResult<OrderQuoteResult>> {
  return serverApiFetch<OrderQuoteResult>('/commerce/orders/quote', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export async function createOrderAction(payload: {
  customerName?: string;
  customerPhone: string;
  items: Array<{ productId?: string; variantSku?: string | null; name?: string; qty: number; price?: number }>;
  voucherCode?: string | null;
  shippingAmount?: number;
  taxRateBps?: number;
  paymentStatus?: 'unpaid' | 'paid';
  orderStatus?: 'pending' | 'processing';
  paymentUrl?: string | null;
  notes?: string;
  notifyWa?: boolean;
  idempotencyKey?: string;
}): Promise<ActionResult<CommerceOrder>> {
  const res = await serverApiFetch<CommerceOrder>('/commerce/orders', {
    method: 'POST',
    headers: payload.idempotencyKey
      ? { 'Idempotency-Key': payload.idempotencyKey }
      : undefined,
    body: JSON.stringify(payload),
  });
  if (res.ok) revalidatePath('/commerce');
  return res;
}

export async function markOrderPaidAction(id: string): Promise<ActionResult<CommerceOrder>> {
  const res = await serverApiFetch<CommerceOrder>(`/commerce/orders/${id}`, {
    method: 'PATCH',
    body: JSON.stringify({ paymentStatus: 'paid' }),
  });
  if (res.ok) revalidatePath('/commerce');
  return res;
}

export async function shipOrderAction(
  id: string,
  payload: { shippingCourier: string; trackingNumber: string; notifyWa?: boolean },
): Promise<ActionResult<CommerceOrder>> {
  const res = await serverApiFetch<CommerceOrder>(`/commerce/orders/${id}/ship`, {
    method: 'POST',
    body: JSON.stringify(payload),
  });
  if (res.ok) revalidatePath('/commerce');
  return res;
}

export async function cancelOrderAction(
  id: string,
  reason?: string,
): Promise<ActionResult<CommerceOrder>> {
  const res = await serverApiFetch<CommerceOrder>(`/commerce/orders/${id}/cancel`, {
    method: 'POST',
    body: JSON.stringify({ reason }),
  });
  if (res.ok) revalidatePath('/commerce');
  return res;
}

export async function sendOrderInvoiceAction(
  id: string,
): Promise<ActionResult<{ ok: boolean; sentTo: string }>> {
  return serverApiFetch(`/commerce/orders/${id}/send-invoice`, {
    method: 'POST',
    body: JSON.stringify({}),
  });
}

// Vouchers
export async function fetchVouchersAction(): Promise<ActionResult<CommerceVoucher[]>> {
  return serverApiFetch<CommerceVoucher[]>('/commerce/vouchers');
}

export async function createVoucherAction(payload: {
  code: string;
  name: string;
  discountType: 'fixed' | 'percent';
  discountValue: number;
  maxDiscountAmount?: number | null;
  minOrderAmount?: number;
  usageLimit?: number | null;
}): Promise<ActionResult<CommerceVoucher>> {
  const res = await serverApiFetch<CommerceVoucher>('/commerce/vouchers', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
  if (res.ok) revalidatePath('/commerce');
  return res;
}

export async function toggleVoucherActiveAction(
  id: string,
  isActive: boolean,
): Promise<ActionResult<CommerceVoucher>> {
  const res = await serverApiFetch<CommerceVoucher>(`/commerce/vouchers/${id}`, {
    method: 'PATCH',
    body: JSON.stringify({ isActive }),
  });
  if (res.ok) revalidatePath('/commerce');
  return res;
}

export async function deleteVoucherAction(
  id: string,
): Promise<ActionResult<{ deleted: boolean }>> {
  const res = await serverApiFetch<{ deleted: boolean }>(`/commerce/vouchers/${id}`, {
    method: 'DELETE',
  });
  if (res.ok) revalidatePath('/commerce');
  return res;
}

// Payment & Automation Settings
export async function fetchPaymentConfigAction(): Promise<ActionResult<PaymentConfig>> {
  return serverApiFetch<PaymentConfig>('/commerce/payment-config');
}

export async function updatePaymentConfigAction(payload: {
  provider?: string;
  isSandbox?: boolean;
  isEnabled?: boolean;
  merchantId?: string | null;
  serverKey?: string;
  clientKey?: string;
  webhookSecret?: string;
  defaultExpiryMinutes?: number;
  abandonedReminderMinutes?: number;
  defaultTaxRateBps?: number;
  autoNotifyWa?: boolean;
  erpAutoSync?: boolean;
  erpSyncIntervalMinutes?: number;
}): Promise<ActionResult<PaymentConfig>> {
  const res = await serverApiFetch<PaymentConfig>('/commerce/payment-config', {
    method: 'PATCH',
    body: JSON.stringify(payload),
  });
  if (res.ok) revalidatePath('/commerce');
  return res;
}
