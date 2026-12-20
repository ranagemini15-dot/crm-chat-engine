import assert from 'node:assert/strict';
import { createHash, createHmac } from 'node:crypto';
import { describe, it } from 'node:test';
import {
  computeOrderTotals,
  formatOrderInvoiceWhatsAppText,
  formatProductCardWhatsAppText,
  resolveEffectiveUnitPrice,
} from '@crm/shared';
import {
  decodeCommerceCursor,
  encodeCommerceCursor,
  verifyMidtransSignature,
  verifyStripeSignature,
  verifyTripaySignature,
  verifyXenditCallbackToken,
} from '../../src/modules/crm/commerce.service';

describe('Commerce Pricing, ERP Tiers, Payment Signatures & Cursor Unit Tests', () => {
  describe('resolveEffectiveUnitPrice', () => {
    it('returns base price when no variant or pricelist matches', () => {
      const price = resolveEffectiveUnitPrice({
        basePrice: 125000,
        qty: 1,
        pricelists: [],
      });
      assert.equal(price, 125000);
    });

    it('prioritizes variant price when a variant is selected', () => {
      const price = resolveEffectiveUnitPrice({
        basePrice: 100000,
        variantPrice: 135000,
        qty: 20,
        pricelists: [{ minQty: 10, price: 80000, isActive: true }],
      });
      assert.equal(price, 135000);
    });

    it('applies best active SYSPRO pricelist tier by minQty', () => {
      const pricelists = [
        { minQty: 5, price: 95000, isActive: true },
        { minQty: 20, price: 85000, isActive: true },
        { minQty: 10, price: 70000, isActive: false }, // inactive must be skipped
      ];
      assert.equal(resolveEffectiveUnitPrice({ basePrice: 100000, qty: 4, pricelists }), 100000);
      assert.equal(resolveEffectiveUnitPrice({ basePrice: 100000, qty: 12, pricelists }), 95000);
      assert.equal(resolveEffectiveUnitPrice({ basePrice: 100000, qty: 25, pricelists }), 85000);
    });

    it('computes SYSPRO tier price from discountPct when price is 0', () => {
      const price = resolveEffectiveUnitPrice({
        basePrice: 200000,
        qty: 10,
        pricelists: [{ minQty: 10, price: 0, discountPct: 12.5, isActive: true }],
      });
      assert.equal(price, 175000);
    });
  });

  describe('computeOrderTotals', () => {
    it('computes integer Rupiah subtotal, fixed voucher, PPN 11% (1100 bps), and shipping without float drift', () => {
      const quote = computeOrderTotals({
        items: [
          { productId: 'p1', name: 'Produk A', qty: 3, unitPrice: 33333 },
          { productId: 'p2', name: 'Produk B', qty: 2, unitPrice: 50000 },
        ],
        voucher: {
          code: 'HEMAT15',
          discountType: 'fixed',
          discountValue: 15000,
          minOrderAmount: 100000,
        },
        taxRateBps: 1100,
        shippingAmount: 20000,
      });

      assert.equal(quote.subtotalAmount, 199999);
      assert.equal(quote.voucherApplied, true);
      assert.equal(quote.discountAmount, 15000);
      // taxableBase = 184999; round(184999 * 1100 / 10000) = 20350
      assert.equal(quote.taxAmount, 20350);
      assert.equal(quote.shippingAmount, 20000);
      assert.equal(quote.totalAmount, 225349);
    });

    it('caps percentage voucher discount at maxDiscountAmount', () => {
      const quote = computeOrderTotals({
        items: [{ productId: 'p1', name: 'Mesin Kopi', qty: 1, unitPrice: 1000000 }],
        voucher: {
          code: 'PROMO20',
          discountType: 'percent',
          discountValue: 20,
          maxDiscountAmount: 100000,
          minOrderAmount: 500000,
        },
      });
      assert.equal(quote.voucherApplied, true);
      assert.equal(quote.discountAmount, 100000);
      assert.equal(quote.totalAmount, 900000);
    });

    it('rejects voucher when subtotal is below minOrderAmount', () => {
      const quote = computeOrderTotals({
        items: [{ productId: 'p1', name: 'Aksesoris', qty: 1, unitPrice: 50000 }],
        voucher: {
          code: 'BIGBUY',
          discountType: 'fixed',
          discountValue: 20000,
          minOrderAmount: 200000,
        },
      });
      assert.equal(quote.voucherApplied, false);
      assert.equal(quote.discountAmount, 0);
      assert.ok(quote.voucherMessage && quote.voucherMessage.includes('BIGBUY'));
      assert.equal(quote.totalAmount, 50000);
    });
  });

  describe('Payment gateway signature verification', () => {
    it('verifies Midtrans SHA-512 signature strictly', () => {
      const serverKey = 'SB-Mid-server-TESTKEY';
      const orderId = 'ORD-2026-001';
      const statusCode = '200';
      const grossAmount = '150000.00';
      const validSig = createHash('sha512')
        .update(`${orderId}${statusCode}${grossAmount}${serverKey}`)
        .digest('hex');

      assert.equal(
        verifyMidtransSignature({
          orderId,
          statusCode,
          grossAmount,
          serverKey,
          providedSignature: validSig,
        }),
        true,
      );
      assert.equal(
        verifyMidtransSignature({
          orderId,
          statusCode,
          grossAmount: '150001.00',
          serverKey,
          providedSignature: validSig,
        }),
        false,
      );
    });

    it('verifies Xendit callback token with constant-time comparison', () => {
      assert.equal(
        verifyXenditCallbackToken({
          expectedToken: 'xnd_callback_secret_123',
          providedToken: 'xnd_callback_secret_123',
        }),
        true,
      );
      assert.equal(
        verifyXenditCallbackToken({
          expectedToken: 'xnd_callback_secret_123',
          providedToken: 'wrong_token',
        }),
        false,
      );
    });

    it('verifies Tripay HMAC-SHA256 signature', () => {
      const rawPayload = '{"merchant_ref":"ORD-1","status":"PAID"}';
      const privateKey = 'tripay_private_key';
      const sig = createHmac('sha256', privateKey).update(rawPayload).digest('hex');
      assert.equal(
        verifyTripaySignature({ rawPayload, privateKey, providedSignature: sig }),
        true,
      );
      assert.equal(
        verifyTripaySignature({ rawPayload: `${rawPayload} `, privateKey, providedSignature: sig }),
        false,
      );
    });

    it('verifies Stripe webhook signature header (t=...,v1=...)', () => {
      const rawPayload = '{"id":"evt_1","type":"checkout.session.completed"}';
      const secret = 'whsec_test_secret';
      const ts = '1700000000';
      const v1 = createHmac('sha256', secret).update(`${ts}.${rawPayload}`).digest('hex');
      const header = `t=${ts},v1=${v1}`;

      assert.equal(
        verifyStripeSignature({ rawPayload, secret, stripeSignatureHeader: header }),
        true,
      );
      assert.equal(
        verifyStripeSignature({
          rawPayload,
          secret,
          stripeSignatureHeader: `t=${ts},v1=deadbeef`,
        }),
        false,
      );
    });
  });

  describe('Cursor encoding/decoding', () => {
    it('round-trips valid timestamp + UUID cursor and rejects tampered values', () => {
      const id = '123e4567-e89b-12d3-a456-426614174000';
      const ts = new Date('2026-12-20T10:00:00.000Z');
      const encoded = encodeCommerceCursor(ts, id);
      assert.ok(encoded);
      const decoded = decodeCommerceCursor(encoded);
      assert.deepEqual(decoded, { ts: '2026-12-20T10:00:00.000Z', id });

      assert.equal(decodeCommerceCursor('not-a-valid-cursor'), null);
      assert.equal(encodeCommerceCursor(ts, 'bad-id'), null);
    });
  });

  describe('WhatsApp message formatters', () => {
    it('formats product card with strike-through discount price and variants', () => {
      const text = formatProductCardWhatsAppText({
        name: 'Kopi Arabika Gayo',
        sku: 'KOP-001',
        priceAmount: 85000,
        compareAtPrice: 100000,
        stockQty: 12,
        variants: [{ sku: 'KOP-001-250', label: '250gr Bubuk', priceAmount: 85000, stockQty: 12 }],
      });
      assert.ok(text.includes('*Kopi Arabika Gayo*'));
      assert.ok(text.includes('~Rp 100.000~ *Rp 85.000*'));
      assert.ok(text.includes('250gr Bubuk'));
    });

    it('formats order invoice with item summary and totals', () => {
      const text = formatOrderInvoiceWhatsAppText({
        orderCode: 'ORD-2026-999',
        customerName: 'Siti',
        items: [{ name: 'Kopi Arabika', qty: 2, price: 85000 }],
        subtotalAmount: 170000,
        discountAmount: 10000,
        shippingAmount: 15000,
        taxAmount: 0,
        totalAmount: 175000,
        voucherCode: 'HEMAT10',
        paymentStatus: 'unpaid',
      });
      assert.ok(text.includes('ORD-2026-999'));
      assert.ok(text.includes('175.000'));
      assert.ok(text.includes('HEMAT10'));
    });
  });
});
