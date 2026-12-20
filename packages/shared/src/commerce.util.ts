export interface CommerceVariantItem {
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

export interface CommerceVoucherRule {
  code: string;
  discountType: 'fixed' | 'percent';
  discountValue: number;
  maxDiscountAmount?: number | null;
  minOrderAmount?: number | null;
}

export interface ComputedOrderLine {
  productId?: string;
  sku?: string | null;
  variantSku?: string | null;
  name: string;
  qty: number;
  price: number; // unit price (integer Rupiah) — kept as `price` for backward compat
  lineTotal: number;
}

export interface ComputedOrderQuote {
  items: ComputedOrderLine[];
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

function toSafeInt(value: unknown, fallback = 0): number {
  const num = Number(value);
  if (!Number.isFinite(num)) return fallback;
  return Math.max(0, Math.round(num));
}

/**
 * Resolves the authoritative integer Rupiah unit price for a product line:
 * - Variant price takes precedence when a variant SKU is selected.
 * - Otherwise applies the best active ERP SYSPRO pricelist tier where `minQty <= qty`.
 * - Falls back to base product price.
 */
export function resolveEffectiveUnitPrice(params: {
  basePrice: number;
  variantPrice?: number | null;
  qty: number;
  pricelists?: ErpPricelistTier[] | null;
}): number {
  if (
    params.variantPrice !== null &&
    params.variantPrice !== undefined &&
    Number.isFinite(params.variantPrice) &&
    params.variantPrice >= 0
  ) {
    return toSafeInt(params.variantPrice);
  }

  let effective = toSafeInt(params.basePrice);
  const safeQty = Math.max(1, Math.floor(params.qty || 1));

  if (Array.isArray(params.pricelists) && params.pricelists.length > 0) {
    const eligible = params.pricelists
      .filter((t) => t.isActive !== false && toSafeInt(t.minQty, 1) <= safeQty)
      .sort((a, b) => toSafeInt(b.minQty, 1) - toSafeInt(a.minQty, 1));

    for (const tier of eligible) {
      let tierPrice = toSafeInt(tier.price, -1);
      if (tierPrice <= 0 && typeof tier.discountPct === 'number' && tier.discountPct > 0) {
        const pct = Math.min(100, Math.max(0, tier.discountPct));
        tierPrice = Math.round((effective * (10000 - Math.round(pct * 100))) / 10000);
      }
      if (tierPrice >= 0 && tierPrice < effective) {
        effective = tierPrice;
        break;
      }
    }
  }

  return effective;
}

/**
 * Strictly integer-based order calculation (zero floating-point drift).
 * Tax is expressed in basis points (e.g. `1100` = `11%`).
 */
export function computeOrderTotals(params: {
  items: Array<{
    productId?: string;
    sku?: string | null;
    variantSku?: string | null;
    name: string;
    qty: number;
    unitPrice: number;
  }>;
  shippingAmount?: number;
  taxRateBps?: number;
  voucher?: CommerceVoucherRule | null;
}): ComputedOrderQuote {
  const normalizedItems: ComputedOrderLine[] = params.items.map((item) => {
    const qty = Math.max(1, Math.floor(Number(item.qty) || 1));
    const unitPrice = toSafeInt(item.unitPrice);
    const lineTotal = unitPrice * qty;
    return {
      ...(item.productId ? { productId: item.productId } : {}),
      ...(item.sku ? { sku: item.sku } : {}),
      ...(item.variantSku ? { variantSku: item.variantSku } : {}),
      name: item.name,
      qty,
      price: unitPrice,
      lineTotal,
    };
  });

  const subtotalAmount = normalizedItems.reduce((sum, line) => sum + line.lineTotal, 0);
  const shippingAmount = toSafeInt(params.shippingAmount, 0);
  const taxRateBps = Math.min(10000, toSafeInt(params.taxRateBps, 0));

  let discountAmount = 0;
  let voucherCode: string | null = null;
  let voucherApplied = false;
  let voucherMessage: string | undefined;

  if (params.voucher) {
    const minOrder = toSafeInt(params.voucher.minOrderAmount, 0);
    if (subtotalAmount < minOrder) {
      voucherMessage = `Minimum belanja Rp ${minOrder.toLocaleString('id-ID')} untuk menggunakan voucher ${params.voucher.code}.`;
    } else {
      voucherCode = params.voucher.code;
      voucherApplied = true;
      if (params.voucher.discountType === 'percent') {
        const bps = Math.min(10000, Math.round(Number(params.voucher.discountValue || 0) * 100));
        discountAmount = Math.round((subtotalAmount * bps) / 10000);
        const cap =
          params.voucher.maxDiscountAmount !== null && params.voucher.maxDiscountAmount !== undefined
            ? toSafeInt(params.voucher.maxDiscountAmount)
            : null;
        if (cap !== null && discountAmount > cap) {
          discountAmount = cap;
        }
      } else {
        discountAmount = toSafeInt(params.voucher.discountValue);
      }
      if (discountAmount > subtotalAmount) {
        discountAmount = subtotalAmount;
      }
    }
  }

  const taxableBase = Math.max(0, subtotalAmount - discountAmount);
  const taxAmount = taxRateBps > 0 ? Math.round((taxableBase * taxRateBps) / 10000) : 0;
  const totalAmount = taxableBase + taxAmount + shippingAmount;

  return {
    items: normalizedItems,
    subtotalAmount,
    discountAmount,
    shippingAmount,
    taxRateBps,
    taxAmount,
    totalAmount,
    voucherCode,
    voucherApplied,
    ...(voucherMessage ? { voucherMessage } : {}),
  };
}

export function formatProductCardWhatsAppText(params: {
  name: string;
  sku?: string | null;
  priceAmount: number;
  compareAtPrice?: number | null;
  stockQty: number;
  description?: string | null;
  variants?: CommerceVariantItem[] | null;
}): string {
  const lines: string[] = [`🛍️ *${params.name}*`];
  if (params.sku) lines.push(`Kode SKU: ${params.sku}`);
  if (params.compareAtPrice && params.compareAtPrice > params.priceAmount) {
    lines.push(
      `Harga: ~Rp ${params.compareAtPrice.toLocaleString('id-ID')}~ *Rp ${params.priceAmount.toLocaleString('id-ID')}*`,
    );
  } else {
    lines.push(`Harga: *Rp ${params.priceAmount.toLocaleString('id-ID')}*`);
  }
  lines.push(`Stok tersedia: ${params.stockQty > 0 ? `${params.stockQty} pcs` : 'Habis'}`);
  if (params.variants && params.variants.length > 0) {
    lines.push('\nVarian:');
    for (const v of params.variants.slice(0, 8)) {
      lines.push(
        `• ${v.label} — Rp ${toSafeInt(v.priceAmount).toLocaleString('id-ID')} (Stok: ${toSafeInt(v.stockQty)})`,
      );
    }
  }
  if (params.description?.trim()) {
    lines.push(`\n${params.description.trim()}`);
  }
  lines.push('\nBalas pesan ini untuk memesan atau bertanya ketersediaan 🙏');
  return lines.join('\n');
}

export function formatOrderInvoiceWhatsAppText(params: {
  orderCode: string;
  customerName?: string | null;
  items: Array<{ name: string; qty: number; price: number }>;
  subtotalAmount: number;
  discountAmount: number;
  shippingAmount: number;
  taxAmount: number;
  totalAmount: number;
  voucherCode?: string | null;
  paymentStatus: string;
  paymentUrl?: string | null;
  expiresAt?: Date | string | null;
}): string {
  const lines: string[] = [
    `🧾 *INVOICE PESANAN ${params.orderCode}*`,
    `Halo ${params.customerName || 'Kak'}, berikut rincian pesanan Anda:`,
    '',
  ];

  for (const item of params.items) {
    const lineTotal = toSafeInt(item.price) * Math.max(1, Math.floor(item.qty));
    lines.push(`• ${item.name} x${item.qty} = Rp ${lineTotal.toLocaleString('id-ID')}`);
  }

  lines.push('');
  lines.push(`Subtotal: Rp ${toSafeInt(params.subtotalAmount).toLocaleString('id-ID')}`);
  if (params.discountAmount > 0) {
    lines.push(
      `Diskon${params.voucherCode ? ` (${params.voucherCode})` : ''}: -Rp ${toSafeInt(params.discountAmount).toLocaleString('id-ID')}`,
    );
  }
  if (params.taxAmount > 0) {
    lines.push(`Pajak: Rp ${toSafeInt(params.taxAmount).toLocaleString('id-ID')}`);
  }
  if (params.shippingAmount > 0) {
    lines.push(`Ongkir: Rp ${toSafeInt(params.shippingAmount).toLocaleString('id-ID')}`);
  }
  lines.push(`*Total Tagihan: Rp ${toSafeInt(params.totalAmount).toLocaleString('id-ID')}*`);

  if (params.paymentStatus === 'paid') {
    lines.push('\nStatus: ✅ *LUNAS*. Terima kasih atas pembayaran Anda!');
  } else {
    lines.push('\nStatus: ⏳ Menunggu Pembayaran');
    if (params.paymentUrl) {
      lines.push(`Link Pembayaran: ${params.paymentUrl}`);
    }
    if (params.expiresAt) {
      const d = params.expiresAt instanceof Date ? params.expiresAt : new Date(params.expiresAt);
      if (!Number.isNaN(d.getTime())) {
        lines.push(
          `Batas bayar: ${d.toLocaleString('id-ID', { dateStyle: 'medium', timeStyle: 'short' })}`,
        );
      }
    }
  }

  return lines.join('\n');
}

export function formatOrderStatusWhatsAppText(params: {
  orderCode: string;
  customerName?: string | null;
  type: 'paid' | 'shipped' | 'cancelled' | 'expired';
  totalAmount?: number;
  shippingCourier?: string | null;
  trackingNumber?: string | null;
}): string {
  const greet = `Halo ${params.customerName || 'Kak'},`;
  if (params.type === 'paid') {
    return `${greet}\n✅ Pembayaran untuk pesanan *${params.orderCode}*${params.totalAmount ? ` sebesar *Rp ${toSafeInt(params.totalAmount).toLocaleString('id-ID')}*` : ''} telah kami terima.\nPesanan Anda sedang kami siapkan. Terima kasih! 🙏`;
  }
  if (params.type === 'shipped') {
    return `${greet}\n📦 Pesanan *${params.orderCode}* telah dikirim!\n${params.shippingCourier ? `Kurir: *${params.shippingCourier}*\n` : ''}${params.trackingNumber ? `No. Resi: *${params.trackingNumber}*\n` : ''}Terima kasih telah berbelanja 🙏`;
  }
  if (params.type === 'expired') {
    return `${greet}\n⏰ Pesanan *${params.orderCode}* telah dibatalkan otomatis karena melewati batas waktu pembayaran. Stok produk telah dilepas kembali. Silakan hubungi kami jika ingin memesan ulang 🙏`;
  }
  return `${greet}\nPesanan *${params.orderCode}* telah dibatalkan. Jika ada pertanyaan silakan balas pesan ini 🙏`;
}

export function formatAbandonedCartWhatsAppText(params: {
  orderCode: string;
  customerName?: string | null;
  totalAmount: number;
  paymentUrl?: string | null;
}): string {
  const lines = [
    `Halo ${params.customerName || 'Kak'} 👋`,
    `Pesanan *${params.orderCode}* senilai *Rp ${toSafeInt(params.totalAmount).toLocaleString('id-ID')}* masih menunggu pembayaran.`,
    params.paymentUrl
      ? `Yuk selesaikan pembayaran di tautan berikut agar stok tetap aman:\n${params.paymentUrl}`
      : 'Yuk konfirmasi pembayaran Anda agar pesanan segera kami proses sebelum batas waktu berakhir.',
    'Jika butuh bantuan, silakan balas pesan ini ya 🙏',
  ];
  return lines.join('\n\n');
}
