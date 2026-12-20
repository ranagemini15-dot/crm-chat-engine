'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { Calculator, Loader2, Plus, ShoppingCart, Trash2, X } from 'lucide-react';
import { useUiFeedback } from '@/components/UiFeedback';
import { createOrderAction, quoteOrderAction } from '../actions';
import type { CommerceProduct, OrderQuoteResult } from '../types';

interface CartRow {
  rowId: string;
  productId: string;
  variantSku: string;
  qty: number;
}

interface CreateOrderModalProps {
  open: boolean;
  products: CommerceProduct[];
  defaultTaxRateBps?: number;
  onClose: () => void;
  onCreated: () => void;
}

function makeKey(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `ord-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

export function CreateOrderModal({
  open,
  products,
  defaultTaxRateBps = 0,
  onClose,
  onCreated,
}: CreateOrderModalProps) {
  const { toast } = useUiFeedback();
  const [customerName, setCustomerName] = useState('');
  const [customerPhone, setCustomerPhone] = useState('');
  const [voucherCode, setVoucherCode] = useState('');
  const [shippingAmount, setShippingAmount] = useState('0');
  const [taxRatePct, setTaxRatePct] = useState(
    defaultTaxRateBps > 0 ? String(defaultTaxRateBps / 100) : '',
  );
  const [notes, setNotes] = useState('');
  const [paidNow, setPaidNow] = useState(false);
  const [notifyWa, setNotifyWa] = useState(true);
  const [cart, setCart] = useState<CartRow[]>([]);
  const [quote, setQuote] = useState<OrderQuoteResult | null>(null);
  const [quoting, setQuoting] = useState(false);
  const [quoteError, setQuoteError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const idempotencyKeyRef = useRef<string>('');

  const activeProducts = useMemo(
    () => products.filter((p) => p.isActive !== false),
    [products],
  );

  useEffect(() => {
    if (!open) return;
    idempotencyKeyRef.current = makeKey();
    setCustomerName('');
    setCustomerPhone('');
    setVoucherCode('');
    setShippingAmount('0');
    setTaxRatePct(defaultTaxRateBps > 0 ? String(defaultTaxRateBps / 100) : '');
    setNotes('');
    setPaidNow(false);
    setNotifyWa(true);
    setQuote(null);
    setQuoteError(null);
    if (activeProducts.length > 0) {
      setCart([
        {
          rowId: makeKey(),
          productId: activeProducts[0].id,
          variantSku: '',
          qty: 1,
        },
      ]);
    } else {
      setCart([]);
    }
  }, [open, activeProducts, defaultTaxRateBps]);

  const parsedTaxBps = useMemo(() => {
    if (taxRatePct.trim() === '') return undefined;
    const n = Number(taxRatePct);
    if (!Number.isFinite(n) || n < 0) return undefined;
    return Math.min(10000, Math.round(n * 100));
  }, [taxRatePct]);

  const parsedShipping = useMemo(() => {
    const n = Number(shippingAmount);
    if (!Number.isFinite(n) || n < 0) return 0;
    return Math.round(n);
  }, [shippingAmount]);

  // Live authoritative quote from server (never trust client price math)
  useEffect(() => {
    if (!open) return;
    const validItems = cart.filter((row) => row.productId && row.qty > 0);
    if (validItems.length === 0) {
      setQuote(null);
      setQuoteError(null);
      return;
    }

    const timer = setTimeout(async () => {
      setQuoting(true);
      setQuoteError(null);
      try {
        const res = await quoteOrderAction({
          items: validItems.map((row) => ({
            productId: row.productId,
            variantSku: row.variantSku || null,
            qty: Math.max(1, Math.floor(row.qty)),
          })),
          voucherCode: voucherCode.trim() || null,
          shippingAmount: parsedShipping,
          ...(parsedTaxBps !== undefined ? { taxRateBps: parsedTaxBps } : {}),
        });
        if (!res.ok) {
          setQuote(null);
          setQuoteError(res.error);
          return;
        }
        setQuote(res.data);
      } finally {
        setQuoting(false);
      }
    }, 300);

    return () => clearTimeout(timer);
  }, [open, cart, voucherCode, parsedShipping, parsedTaxBps]);

  if (!open) return null;

  const updateRow = (rowId: string, patch: Partial<CartRow>) => {
    setCart((prev) =>
      prev.map((row) => (row.rowId === rowId ? { ...row, ...patch } : row)),
    );
  };

  const addRow = () => {
    const first = activeProducts[0];
    if (!first) return;
    setCart((prev) => [
      ...prev,
      { rowId: makeKey(), productId: first.id, variantSku: '', qty: 1 },
    ]);
  };

  const removeRow = (rowId: string) => {
    setCart((prev) => prev.filter((row) => row.rowId !== rowId));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const validItems = cart.filter((row) => row.productId && row.qty > 0);
    if (!customerPhone.trim()) {
      toast('Nomor WhatsApp pelanggan wajib diisi.', 'error');
      return;
    }
    if (validItems.length === 0) {
      toast('Tambahkan minimal satu produk ke pesanan.', 'error');
      return;
    }

    setSubmitting(true);
    try {
      const res = await createOrderAction({
        customerName: customerName.trim() || undefined,
        customerPhone: customerPhone.trim(),
        items: validItems.map((row) => ({
          productId: row.productId,
          variantSku: row.variantSku || null,
          qty: Math.max(1, Math.floor(row.qty)),
        })),
        voucherCode: voucherCode.trim() || null,
        shippingAmount: parsedShipping,
        ...(parsedTaxBps !== undefined ? { taxRateBps: parsedTaxBps } : {}),
        paymentStatus: paidNow ? 'paid' : 'unpaid',
        orderStatus: paidNow ? 'processing' : 'pending',
        notes: notes.trim() || undefined,
        notifyWa,
        idempotencyKey: idempotencyKeyRef.current || makeKey(),
      });
      if (!res.ok) {
        toast(res.error, 'error');
        return;
      }
      toast(
        `Pesanan ${res.data.orderCode} berhasil dibuat${notifyWa ? ' & dikirim ke WhatsApp' : ''}.`,
        'success',
      );
      onCreated();
      onClose();
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      onClick={onClose}
      className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-[2px]"
    >
      <form
        onClick={(e) => e.stopPropagation()}
        onSubmit={handleSubmit}
        className="max-h-[92vh] w-full max-w-2xl overflow-y-auto rounded-2xl border border-slate-200 bg-white p-6 shadow-2xl"
      >
        <div className="flex items-start justify-between gap-3 border-b border-slate-200/80 pb-4">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-primary/10 text-primary">
              <ShoppingCart className="h-5 w-5" strokeWidth={1.75} />
            </div>
            <div>
              <h3 className="font-heading text-base font-bold text-slate-900">
                Buat Pesanan Baru
              </h3>
              <p className="text-xs text-slate-500">
                Harga, diskon voucher, pajak, dan stok dikunci otomatis oleh server agar tidak terjadi selisih.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-600"
          >
            <X className="h-4 w-4" strokeWidth={1.75} />
          </button>
        </div>

        <div className="mt-5 space-y-5">
          {/* Customer Info */}
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                Nama Pelanggan
              </label>
              <input
                value={customerName}
                onChange={(e) => setCustomerName(e.target.value)}
                placeholder="Contoh: Budi Santoso"
                className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm outline-none focus:border-primary"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                Nomor WhatsApp <span className="text-rose-500">*</span>
              </label>
              <input
                required
                value={customerPhone}
                onChange={(e) => setCustomerPhone(e.target.value)}
                placeholder="081234567890"
                className="w-full rounded-lg border border-slate-200 px-3 py-2 font-mono text-sm outline-none focus:border-primary"
              />
            </div>
          </div>

          {/* Cart Items */}
          <div>
            <div className="mb-2 flex items-center justify-between">
              <label className="text-xs font-semibold text-slate-700">
                Daftar Produk Pesanan
              </label>
              <button
                type="button"
                disabled={activeProducts.length === 0}
                onClick={addRow}
                className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-100 disabled:opacity-50"
              >
                <Plus className="h-3.5 w-3.5" strokeWidth={1.75} />
                Tambah Item
              </button>
            </div>

            {activeProducts.length === 0 ? (
              <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-800">
                Belum ada produk aktif di katalog. Silakan tambah produk atau lakukan Sinkronisasi Katalog SYSPRO terlebih dahulu.
              </div>
            ) : (
              <div className="space-y-2">
                {cart.map((row) => {
                  const product = activeProducts.find((p) => p.id === row.productId);
                  const variants = product?.variants ?? [];
                  return (
                    <div
                      key={row.rowId}
                      className="grid items-center gap-2 rounded-xl border border-slate-200/80 bg-slate-50/70 p-2.5 sm:grid-cols-12"
                    >
                      <div className={variants.length > 0 ? 'sm:col-span-5' : 'sm:col-span-8'}>
                        <select
                          value={row.productId}
                          onChange={(e) =>
                            updateRow(row.rowId, { productId: e.target.value, variantSku: '' })
                          }
                          className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs outline-none focus:border-primary"
                        >
                          {activeProducts.map((p) => (
                            <option key={p.id} value={p.id}>
                              {p.name} — Rp {Number(p.priceAmount).toLocaleString('id-ID')} (Stok: {p.stockQty})
                            </option>
                          ))}
                        </select>
                      </div>

                      {variants.length > 0 && (
                        <div className="sm:col-span-3">
                          <select
                            value={row.variantSku}
                            onChange={(e) =>
                              updateRow(row.rowId, { variantSku: e.target.value })
                            }
                            className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs outline-none focus:border-primary"
                          >
                            <option value="">Varian Standar</option>
                            {variants.map((v) => (
                              <option key={v.sku} value={v.sku}>
                                {v.label} (Stok: {v.stockQty})
                              </option>
                            ))}
                          </select>
                        </div>
                      )}

                      <div className="sm:col-span-3">
                        <div className="flex items-center gap-1.5">
                          <span className="text-[11px] text-slate-500">Qty</span>
                          <input
                            type="number"
                            min={1}
                            value={row.qty}
                            onChange={(e) =>
                              updateRow(row.rowId, {
                                qty: Math.max(1, Number(e.target.value) || 1),
                              })
                            }
                            className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs tabular-nums outline-none focus:border-primary"
                          />
                        </div>
                      </div>

                      <div className="flex justify-end sm:col-span-1">
                        <button
                          type="button"
                          disabled={cart.length <= 1}
                          onClick={() => removeRow(row.rowId)}
                          className="rounded-lg p-1.5 text-slate-400 hover:bg-rose-50 hover:text-rose-600 disabled:opacity-30"
                        >
                          <Trash2 className="h-3.5 w-3.5" strokeWidth={1.75} />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Voucher, Shipping, Tax */}
          <div className="grid gap-3 sm:grid-cols-3">
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                Kode Voucher
              </label>
              <input
                value={voucherCode}
                onChange={(e) => setVoucherCode(e.target.value.toUpperCase())}
                placeholder="Misal: HEMAT10"
                className="w-full rounded-lg border border-slate-200 px-3 py-2 font-mono text-xs uppercase outline-none focus:border-primary"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                Ongkos Kirim (Rp)
              </label>
              <input
                type="number"
                min={0}
                value={shippingAmount}
                onChange={(e) => setShippingAmount(e.target.value)}
                className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs tabular-nums outline-none focus:border-primary"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                Pajak / PPN (%)
              </label>
              <input
                type="number"
                min={0}
                max={100}
                step="0.5"
                value={taxRatePct}
                onChange={(e) => setTaxRatePct(e.target.value)}
                placeholder="Default toko"
                className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs tabular-nums outline-none focus:border-primary"
              />
            </div>
          </div>

          {/* Notes */}
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">
              Catatan Pesanan (Opsional)
            </label>
            <input
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Alamat singkat, permintaan khusus, atau info pengiriman..."
              className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs outline-none focus:border-primary"
            />
          </div>

          {/* Live Server Quote Summary */}
          <div className="rounded-xl border border-slate-200/80 bg-slate-50 p-4">
            <div className="mb-2 flex items-center justify-between">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-700">
                <Calculator className="h-4 w-4 text-primary" strokeWidth={1.75} />
                Ringkasan Hitungan Server
              </div>
              {quoting && (
                <span className="inline-flex items-center gap-1 text-[11px] text-slate-500">
                  <Loader2 className="h-3 w-3 animate-spin" strokeWidth={1.75} />
                  Menghitung...
                </span>
              )}
            </div>

            {quoteError && (
              <p className="text-xs font-medium text-rose-600">{quoteError}</p>
            )}

            {quote && (
              <div className="space-y-1.5 text-xs">
                <div className="flex justify-between text-slate-600">
                  <span>Subtotal Produk</span>
                  <span className="tabular-nums font-medium">
                    Rp {Number(quote.subtotalAmount).toLocaleString('id-ID')}
                  </span>
                </div>
                {quote.discountAmount > 0 && (
                  <div className="flex justify-between text-emerald-700">
                    <span>Diskon Voucher ({quote.voucherCode})</span>
                    <span className="tabular-nums font-medium">
                      -Rp {Number(quote.discountAmount).toLocaleString('id-ID')}
                    </span>
                  </div>
                )}
                {quote.voucherMessage && (
                  <p className="text-[11px] text-amber-700">{quote.voucherMessage}</p>
                )}
                {quote.taxAmount > 0 && (
                  <div className="flex justify-between text-slate-600">
                    <span>Pajak ({(quote.taxRateBps / 100).toFixed(1)}%)</span>
                    <span className="tabular-nums font-medium">
                      Rp {Number(quote.taxAmount).toLocaleString('id-ID')}
                    </span>
                  </div>
                )}
                {quote.shippingAmount > 0 && (
                  <div className="flex justify-between text-slate-600">
                    <span>Ongkos Kirim</span>
                    <span className="tabular-nums font-medium">
                      Rp {Number(quote.shippingAmount).toLocaleString('id-ID')}
                    </span>
                  </div>
                )}
                <div className="flex justify-between border-t border-slate-200 pt-2 text-sm font-bold text-slate-900">
                  <span>Total Tagihan</span>
                  <span className="tabular-nums">
                    Rp {Number(quote.totalAmount).toLocaleString('id-ID')}
                  </span>
                </div>
              </div>
            )}
          </div>

          {/* Options */}
          <div className="flex flex-wrap gap-4 text-xs text-slate-700">
            <label className="flex cursor-pointer items-center gap-2">
              <input
                type="checkbox"
                checked={paidNow}
                onChange={(e) => setPaidNow(e.target.checked)}
                className="h-4 w-4 rounded border-slate-300 accent-primary"
              />
              <span>Tandai langsung <strong>Lunas</strong> (tambahkan poin loyalty otomatis)</span>
            </label>
            <label className="flex cursor-pointer items-center gap-2">
              <input
                type="checkbox"
                checked={notifyWa}
                onChange={(e) => setNotifyWa(e.target.checked)}
                className="h-4 w-4 rounded border-slate-300 accent-primary"
              />
              <span>Kirim invoice otomatis ke WhatsApp pelanggan</span>
            </label>
          </div>
        </div>

        <div className="mt-6 flex items-center justify-end gap-2 border-t border-slate-200/80 pt-4">
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl border border-slate-200 px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            Batal
          </button>
          <button
            type="submit"
            disabled={submitting || activeProducts.length === 0 || cart.length === 0}
            className="inline-flex items-center gap-1.5 rounded-xl bg-primary px-5 py-2 text-xs font-semibold text-primary-foreground hover:bg-primary-hover disabled:opacity-50"
          >
            {submitting && <Loader2 className="h-3.5 w-3.5 animate-spin" strokeWidth={1.75} />}
            {submitting ? 'Membuat Pesanan...' : 'Simpan & Buat Pesanan'}
          </button>
        </div>
      </form>
    </div>
  );
}
