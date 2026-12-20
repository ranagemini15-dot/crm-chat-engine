export type ActionResult<T> =
  | { ok: true; data: T }
  | { ok: false; error: string; code?: string };

export interface ProductVariant {
  sku: string;
  label: string;
  priceAmount: number;
  stockQty: number;
}

export interface ErpPricelistTier {
  minQty: number;
  price: number;
  discountPct?: number;
  isActive?: boolean;
}

export interface CommerceProduct {
  id: string;
  sku: string | null;
  name: string;
  description: string | null;
  category: string | null;
  priceAmount: number;
  compareAtPrice?: number | null;
  stockQty: number;
  variants?: ProductVariant[];
  waCatalogRetailerId?: string | null;
  imageUrl?: string | null;
  source?: string;
  erpProductCode?: string | null;
  erpMinStock?: number | null;
  erpPricelists?: ErpPricelistTier[];
  erpSyncedAt?: string | null;
  isActive: boolean;
  updatedAt?: string;
}

export interface ProductStats {
  totalProducts: number;
  lowStockCount: number;
  outOfStockCount: number;
}

export interface PaginatedProductsResponse {
  items: CommerceProduct[];
  nextCursor: string | null;
  hasMore: boolean;
  totalCount: number;
  stats: ProductStats;
}

export interface CommerceOrderItem {
  productId?: string;
  sku?: string;
  variantSku?: string;
  name: string;
  qty: number;
  price: number;
}

export interface CommerceOrder {
  id: string;
  orderCode: string;
  customerName: string | null;
  customerPhone: string;
  items: CommerceOrderItem[];
  subtotalAmount?: number;
  discountAmount?: number;
  shippingAmount?: number;
  taxRateBps?: number;
  taxAmount?: number;
  totalAmount: number;
  voucherCode?: string | null;
  currency?: string;
  pointsEarned: number;
  paymentStatus: 'unpaid' | 'paid' | 'cancelled' | string;
  paymentProvider?: string | null;
  paymentUrl?: string | null;
  paidAt?: string | null;
  orderStatus: 'pending' | 'processing' | 'shipped' | 'completed' | 'cancelled' | string;
  shippingCourier?: string | null;
  trackingNumber?: string | null;
  shippedAt?: string | null;
  expiresAt?: string | null;
  stockReleasedAt?: string | null;
  abandonedReminderSentAt?: string | null;
  notes?: string | null;
  createdAt: string;
}

export interface OrderStats {
  unpaidCount: number;
  paidCount: number;
  paidRevenue: number;
}

export interface PaginatedOrdersResponse {
  items: CommerceOrder[];
  nextCursor: string | null;
  hasMore: boolean;
  totalCount: number;
  stats: OrderStats;
}

export interface OrderQuoteResult {
  items: Array<{
    productId?: string;
    variantSku?: string | null;
    name: string;
    qty: number;
    price: number;
    lineTotal: number;
  }>;
  subtotalAmount: number;
  discountAmount: number;
  shippingAmount: number;
  taxRateBps: number;
  taxAmount: number;
  totalAmount: number;
  voucherCode: string | null;
  voucherApplied: boolean;
  voucherMessage?: string;
}

export interface CommerceVoucher {
  id: string;
  code: string;
  name: string;
  discountType: 'fixed' | 'percent';
  discountValue: number;
  maxDiscountAmount: number | null;
  minOrderAmount: number;
  usageLimit: number | null;
  usedCount: number;
  startsAt: string | null;
  endsAt: string | null;
  isActive: boolean;
}

export interface PaymentConfig {
  tenantShortId: string;
  provider: 'manual' | 'midtrans' | 'xendit' | 'tripay' | 'stripe' | string;
  isSandbox: boolean;
  isEnabled: boolean;
  merchantId: string;
  hasServerKey: boolean;
  maskedServerKey: string;
  hasClientKey: boolean;
  maskedClientKey: string;
  hasWebhookSecret: boolean;
  maskedWebhookSecret: string;
  defaultExpiryMinutes: number;
  abandonedReminderMinutes: number;
  defaultTaxRateBps: number;
  autoNotifyWa: boolean;
  erpAutoSync: boolean;
  erpSyncIntervalMinutes: number;
  erpLastSyncAt: string | null;
  erpLastSyncSummary: {
    created?: number;
    updated?: number;
    totalFetched?: number;
    syncedAt?: string;
  } | null;
}
