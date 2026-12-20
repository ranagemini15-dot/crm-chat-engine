'use client';

import { useState } from 'react';
import {
  Ban,
  CheckCircle2,
  Loader2,
  Receipt,
  Search,
  ShoppingBag,
  Truck,
  X,
} from 'lucide-react';
import { EmptyState } from '@/components/EmptyState';
import { TableSkeleton } from '@/components/TableSkeleton';
import { useUiFeedback } from '@/components/UiFeedback';
import { sendOrderInvoiceAction, shipOrderAction } from '../actions';
import type { CommerceOrder } from '../types';

interface OrdersTabProps {
  orders: CommerceOrder[];
  loading: boolean;
  loadingMore: boolean;
  hasMore: boolean;
  totalCount: number;
  search: string;
  paymentFilter: string;
  onSearchChange: (val: string) => void;
  onPaymentFilterChange: (val: string) => void;
  onLoadMore: () => void;
  onMarkPaid: (id: string) => void;
  onCancel: (order: CommerceOrder) => void;
  onOrderUpdated: () => void;
}

export function OrdersTab({
  orders,
  loading,
  loadingMore,
  hasMore,
  totalCount,
  search,
  paymentFilter,
  onSearchChange,
  onPaymentFilterChange,
  onLoadMore,
  onMarkPaid,
  onCancel,
  onOrderUpdated,
}: OrdersTabProps) {
  const { toast } = useUiFeedback();
  const [shipOrder, setShipOrder] = useState<CommerceOrder | null>(null);
  const [courier, setCourier] = useState('');
  const [trackingNo, setTrackingNo] = useState('');
  const [shippingBusy, setShippingBusy] = useState(false);

  const handleShipSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!shipOrder || !courier.trim() || !trackingNo.trim()) return;
    setShippingBusy(true);
    try {
      const res = await shipOrderAction(shipOrder.id, {
        shippingCourier: courier.trim(),
        trackingNumber: trackingNo.trim(),
        notifyWa: true,
      });
      if (!res.ok) {
        toast(res.error, 'error');
        return;
      }
      toast('Resi disimpan & notifikasi pengiriman dikirim ke WhatsApp.', 'success');
      setShipOrder(null);
      setCourier('');
      setTrackingNo('');
      onOrderUpdated();
    } finally {
      setShippingBusy(false);
    }
  };

  const handleSendInvoice = async (orderId: string) => {
    const res = await sendOrderInvoiceAction(orderId);
    if (!res.ok) {
      toast(res.error, 'error');
      return;
    }
    toast(`Ringkasan invoice dikirim ke WhatsApp +${res.data.sentTo}.`, 'success');
  };

  return (
    <div className="rounded-xl border border-slate-200/80 bg-white shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200/80 p-4">
        <div className="relative min-w-[220px] flex-1">
          <Search className="pointer-events-none absolute start-3 top-2.5 h-4 w-4 text-slate-400" strokeWidth={1.75} />
          <input
            value={search}
            onChange={(e) => onSearchChange(e.target.value)}
            placeholder="Cari kode order, nama, atau nomor WA..."
            className="w-full rounded-lg border border-slate-200 bg-slate-50 py-2 pe-8 ps-9 text-xs outline-none focus:border-primary focus:bg-white"
          />
          {search && (
            <button
              type="button"
              onClick={() => onSearchChange('')}
              className="absolute end-2.5 top-2.5 text-slate-400 hover:text-slate-600"
            >
              <X className="h-3.5 w-3.5" strokeWidth={1.75} />
            </button>
          )}
        </div>
        <div className="flex flex-wrap gap-1.5">
          {[
            { id: 'all', label: 'Semua' },
            { id: 'unpaid', label: 'Menunggu Bayar' },
            { id: 'paid', label: 'Lunas' },
            { id: 'cancelled', label: 'Batal / Kadaluarsa' },
          ].map((f) => (
            <button
              key={f.id}
              type="button"
              onClick={() => onPaymentFilterChange(f.id)}
              className={`rounded-full px-3 py-1 text-[11px] font-semibold transition ${
                paymentFilter === f.id
                  ? 'bg-primary text-primary-foreground'
                  : 'border border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
              }`}
            >
              {f.label}
            </button>
          ))}
        </div>
      </div>

      {loading && orders.length === 0 ? (
        <div className="p-5">
          <TableSkeleton rows={6} />
        </div>
      ) : orders.length === 0 ? (
        <div className="p-6">
          <EmptyState
            icon={ShoppingBag}
            title="Belum Ada Pesanan"
            description="Pesanan baru dari kasir, agen Live Chat, atau checkout pelanggan akan tampil di sini."
          />
        </div>
      ) : (
        <>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-200 bg-slate-50/70 text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                <tr>
                  <th className="px-5 py-3">Kode Order &amp; Pelanggan</th>
                  <th className="px-4 py-3">Item</th>
                  <th className="px-4 py-3 text-right">Total &amp; Rincian</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-5 py-3 text-right">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {orders.map((o) => (
                  <tr key={o.id} className="hover:bg-slate-50/80">
                    <td className="px-5 py-3.5">
                      <div className="font-mono font-bold text-slate-900">{o.orderCode}</div>
                      <div className="text-[11px] text-slate-500">
                        {o.customerName || o.customerPhone}
                      </div>
                      <div className="mt-0.5 text-[10px] tabular-nums text-slate-400">
                        {new Date(o.createdAt).toLocaleString('id-ID', {
                          dateStyle: 'short',
                          timeStyle: 'short',
                        })}
                      </div>
                    </td>
                    <td className="max-w-[220px] px-4 py-3.5 text-[11px] text-slate-600">
                      {(o.items ?? []).map((i) => `${i.name} x${i.qty}`).join(', ')}
                      {o.trackingNumber && (
                        <div className="mt-1 font-medium text-blue-700">
                          {o.shippingCourier}: <span className="font-mono">{o.trackingNumber}</span>
                        </div>
                      )}
                    </td>
                    <td className="px-4 py-3.5 text-right tabular-nums">
                      <div className="font-bold text-slate-900">
                        Rp {Number(o.totalAmount).toLocaleString('id-ID')}
                      </div>
                      {(Number(o.discountAmount) > 0 || Number(o.shippingAmount) > 0 || Number(o.taxAmount) > 0) && (
                        <div className="mt-0.5 text-[10px] text-slate-400">
                          {Number(o.discountAmount) > 0 ? `Diskon -${Number(o.discountAmount).toLocaleString('id-ID')} ` : ''}
                          {Number(o.taxAmount) > 0 ? `Pajak +${Number(o.taxAmount).toLocaleString('id-ID')} ` : ''}
                          {Number(o.shippingAmount) > 0 ? `Ongkir +${Number(o.shippingAmount).toLocaleString('id-ID')}` : ''}
                        </div>
                      )}
                      {o.pointsEarned > 0 && (
                        <div className="text-[10px] text-amber-600">+{o.pointsEarned} poin</div>
                      )}
                    </td>
                    <td className="px-4 py-3.5">
                      <div className="flex flex-col items-start gap-1">
                        <span
                          className={`rounded-full px-2.5 py-0.5 text-[10px] font-semibold ring-1 ${
                            o.paymentStatus === 'paid'
                              ? 'bg-emerald-50 text-emerald-700 ring-emerald-600/15'
                              : o.paymentStatus === 'cancelled'
                                ? 'bg-rose-50 text-rose-700 ring-rose-600/15'
                                : 'bg-amber-50 text-amber-700 ring-amber-600/15'
                          }`}
                        >
                          {o.paymentStatus === 'paid'
                            ? 'Lunas'
                            : o.paymentStatus === 'cancelled'
                              ? 'Batal'
                              : 'Belum Bayar'}
                        </span>
                        {o.orderStatus === 'shipped' && (
                          <span className="rounded-full bg-blue-50 px-2 py-0.5 text-[10px] font-semibold text-blue-700">
                            Dikirim
                          </span>
                        )}
                      </div>
                    </td>
                    <td className="px-5 py-3.5 text-right">
                      <div className="inline-flex flex-wrap items-center justify-end gap-1">
                        <button
                          type="button"
                          title="Kirim Invoice ke WhatsApp"
                          onClick={() => void handleSendInvoice(o.id)}
                          className="rounded-lg p-1.5 text-slate-500 hover:bg-blue-50 hover:text-blue-600"
                        >
                          <Receipt className="h-4 w-4" strokeWidth={1.75} />
                        </button>
                        {o.paymentStatus === 'unpaid' && (
                          <>
                            <button
                              type="button"
                              onClick={() => onMarkPaid(o.id)}
                              className="inline-flex items-center gap-1 rounded-lg bg-primary px-2.5 py-1 text-[11px] font-semibold text-primary-foreground hover:bg-primary-hover"
                            >
                              <CheckCircle2 className="h-3.5 w-3.5" strokeWidth={1.75} />
                              Lunas
                            </button>
                            <button
                              type="button"
                              title="Batalkan & Kembalikan Stok"
                              onClick={() => onCancel(o)}
                              className="rounded-lg p-1.5 text-rose-500 hover:bg-rose-50"
                            >
                              <Ban className="h-4 w-4" strokeWidth={1.75} />
                            </button>
                          </>
                        )}
                        {o.paymentStatus === 'paid' && o.orderStatus !== 'shipped' && (
                          <button
                            type="button"
                            onClick={() => {
                              setShipOrder(o);
                              setCourier(o.shippingCourier || '');
                              setTrackingNo(o.trackingNumber || '');
                            }}
                            className="inline-flex items-center gap-1 rounded-lg border border-blue-200 bg-blue-50 px-2.5 py-1 text-[11px] font-semibold text-blue-700 hover:bg-blue-100"
                          >
                            <Truck className="h-3.5 w-3.5" strokeWidth={1.75} />
                            Input Resi
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200/80 bg-slate-50/50 px-4 py-3 text-xs text-slate-500">
            <span className="tabular-nums">
              Menampilkan <strong className="text-slate-800">{orders.length}</strong> dari{' '}
              <strong className="text-slate-800">{totalCount}</strong> pesanan
            </span>
            {hasMore && (
              <button
                type="button"
                disabled={loadingMore}
                onClick={onLoadMore}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-4 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
              >
                {loadingMore && <Loader2 className="h-3.5 w-3.5 animate-spin" strokeWidth={1.75} />}
                Muat Lebih Banyak
              </button>
            )}
          </div>
        </>
      )}

      {/* Shipping Resi Modal */}
      {shipOrder && (
        <div
          onClick={() => setShipOrder(null)}
          className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-[2px]"
        >
          <form
            onClick={(e) => e.stopPropagation()}
            onSubmit={handleShipSubmit}
            className="w-full max-w-sm rounded-2xl border border-slate-200 bg-white p-6 shadow-2xl"
          >
            <h3 className="font-heading text-base font-bold text-slate-900">
              Input Pengiriman &amp; Resi
            </h3>
            <p className="mt-1 text-xs text-slate-500">
              Pesanan <strong className="font-mono">{shipOrder.orderCode}</strong> — notifikasi akan dikirim otomatis ke WhatsApp pelanggan.
            </p>
            <div className="mt-4 space-y-3 text-xs">
              <input
                required
                value={courier}
                onChange={(e) => setCourier(e.target.value)}
                placeholder="Nama Kurir (misal: JNE, J&T, SiCepat)"
                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
              />
              <input
                required
                value={trackingNo}
                onChange={(e) => setTrackingNo(e.target.value)}
                placeholder="Nomor Resi Pengiriman"
                className="w-full rounded-xl border border-slate-200 px-3 py-2 font-mono text-sm"
              />
            </div>
            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShipOrder(null)}
                className="rounded-xl border border-slate-200 px-4 py-2 text-xs font-semibold text-slate-700"
              >
                Batal
              </button>
              <button
                type="submit"
                disabled={shippingBusy}
                className="inline-flex items-center gap-1.5 rounded-xl bg-primary px-4 py-2 text-xs font-semibold text-primary-foreground hover:bg-primary-hover disabled:opacity-50"
              >
                <Truck className="h-3.5 w-3.5" strokeWidth={1.75} />
                {shippingBusy ? 'Menyimpan...' : 'Simpan & Kirim WA'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
