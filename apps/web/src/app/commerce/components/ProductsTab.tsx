'use client';

import { useState } from 'react';
import {
  Eye,
  Loader2,
  Package,
  Pencil,
  Search,
  Send,
  Trash2,
  X,
} from 'lucide-react';
import { EmptyState } from '@/components/EmptyState';
import { TableSkeleton } from '@/components/TableSkeleton';
import { useUiFeedback } from '@/components/UiFeedback';
import { sendProductCardAction } from '../actions';
import type { CommerceProduct } from '../types';

interface ProductsTabProps {
  products: CommerceProduct[];
  loading: boolean;
  loadingMore: boolean;
  hasMore: boolean;
  totalCount: number;
  search: string;
  sourceFilter: string;
  lowStockOnly: boolean;
  onSearchChange: (val: string) => void;
  onSourceChange: (val: string) => void;
  onToggleLowStock: () => void;
  onLoadMore: () => void;
  onEdit: (product: CommerceProduct) => void;
  onDelete: (product: CommerceProduct) => void;
  onCreateNew: () => void;
}

export function ProductsTab({
  products,
  loading,
  loadingMore,
  hasMore,
  totalCount,
  search,
  sourceFilter,
  lowStockOnly,
  onSearchChange,
  onSourceChange,
  onToggleLowStock,
  onLoadMore,
  onEdit,
  onDelete,
  onCreateNew,
}: ProductsTabProps) {
  const { alertDialog, toast } = useUiFeedback();
  const [sendModalProd, setSendModalProd] = useState<CommerceProduct | null>(null);
  const [sendPhone, setSendPhone] = useState('');
  const [sendingCard, setSendingCard] = useState(false);

  const handleSendCard = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!sendModalProd || !sendPhone.trim()) return;
    setSendingCard(true);
    try {
      const res = await sendProductCardAction(sendModalProd.id, sendPhone.trim());
      if (!res.ok) {
        toast(res.error, 'error');
        return;
      }
      toast(`Kartu produk dikirim ke WhatsApp +${res.data.sentTo}.`, 'success');
      setSendModalProd(null);
      setSendPhone('');
    } finally {
      setSendingCard(false);
    }
  };

  return (
    <div className="rounded-xl border border-slate-200/80 bg-white shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200/80 p-4">
        <div className="relative min-w-[220px] flex-1">
          <Search className="pointer-events-none absolute start-3 top-2.5 h-4 w-4 text-slate-400" strokeWidth={1.75} />
          <input
            value={search}
            onChange={(e) => onSearchChange(e.target.value)}
            placeholder="Cari nama produk atau SKU..."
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

        <div className="flex flex-wrap items-center gap-1.5">
          {[
            { id: 'all', label: 'Semua' },
            { id: 'manual', label: 'Manual' },
            { id: 'syspro', label: 'SYSPRO ERP' },
          ].map((f) => (
            <button
              key={f.id}
              type="button"
              onClick={() => onSourceChange(f.id)}
              className={`rounded-full px-3 py-1 text-[11px] font-semibold transition ${
                sourceFilter === f.id
                  ? 'bg-primary text-primary-foreground'
                  : 'border border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
              }`}
            >
              {f.label}
            </button>
          ))}
          <button
            type="button"
            onClick={onToggleLowStock}
            className={`rounded-full px-3 py-1 text-[11px] font-semibold transition ${
              lowStockOnly
                ? 'bg-amber-500 text-white'
                : 'border border-amber-200 bg-amber-50 text-amber-700 hover:bg-amber-100'
            }`}
          >
            Stok Menipis (≤5)
          </button>
        </div>
      </div>

      {loading && products.length === 0 ? (
        <div className="p-5">
          <TableSkeleton rows={6} />
        </div>
      ) : products.length === 0 ? (
        <div className="p-6">
          <EmptyState
            icon={Package}
            title="Belum Ada Produk di Katalog"
            description="Tambahkan produk secara manual atau tarik katalog, harga, dan stok otomatis dari SYSPRO ERP."
            actionLabel="+ Tambah Produk"
            onAction={onCreateNew}
          />
        </div>
      ) : (
        <>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-200 bg-slate-50/70 text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                <tr>
                  <th className="px-5 py-3">SKU &amp; Nama Produk</th>
                  <th className="px-4 py-3">Sumber &amp; Kategori</th>
                  <th className="px-4 py-3 text-right">Harga</th>
                  <th className="px-4 py-3 text-center">Stok</th>
                  <th className="px-5 py-3 text-right">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {products.map((p) => {
                  const hasDiscount = p.compareAtPrice && p.compareAtPrice > p.priceAmount;
                  const variantCount = p.variants?.length ?? 0;
                  const pricelistCount = p.erpPricelists?.length ?? 0;
                  return (
                    <tr key={p.id} className="transition hover:bg-slate-50/80">
                      <td className="px-5 py-3.5">
                        <div className="flex items-center gap-3">
                          {p.imageUrl ? (
                            <img
                              src={p.imageUrl}
                              alt={p.name}
                              className="h-9 w-9 shrink-0 rounded-lg border border-slate-200 object-cover"
                            />
                          ) : (
                            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-slate-100 text-slate-400">
                              <Package className="h-4 w-4" strokeWidth={1.75} />
                            </div>
                          )}
                          <div>
                            <div className="font-semibold text-slate-900">{p.name}</div>
                            <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[11px] text-slate-400">
                              {p.sku && <span className="font-mono">SKU: {p.sku}</span>}
                              {variantCount > 0 && (
                                <span className="rounded bg-indigo-50 px-1.5 py-0.5 text-[10px] font-semibold text-indigo-700">
                                  {variantCount} Varian
                                </span>
                              )}
                              {pricelistCount > 0 && (
                                <span className="rounded bg-blue-50 px-1.5 py-0.5 text-[10px] font-semibold text-blue-700">
                                  {pricelistCount} Tier Grosir
                                </span>
                              )}
                            </div>
                          </div>
                        </div>
                      </td>
                      <td className="px-4 py-3.5">
                        <span
                          className={`inline-flex rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                            p.source === 'syspro'
                              ? 'bg-blue-50 text-blue-700 ring-1 ring-blue-600/15'
                              : 'bg-slate-100 text-slate-600'
                          }`}
                        >
                          {p.source === 'syspro' ? 'SYSPRO ERP' : 'Manual'}
                        </span>
                        <div className="mt-0.5 text-[11px] text-slate-500">{p.category || '-'}</div>
                      </td>
                      <td className="px-4 py-3.5 text-right tabular-nums">
                        {hasDiscount && (
                          <div className="text-[10px] text-slate-400 line-through">
                            Rp {Number(p.compareAtPrice).toLocaleString('id-ID')}
                          </div>
                        )}
                        <div className="font-semibold text-slate-900">
                          Rp {Number(p.priceAmount).toLocaleString('id-ID')}
                        </div>
                      </td>
                      <td className="px-4 py-3.5 text-center tabular-nums">
                        <span
                          className={`inline-flex rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                            p.stockQty === 0
                              ? 'bg-rose-50 text-rose-700 ring-1 ring-rose-600/15'
                              : p.stockQty <= 5
                                ? 'bg-amber-50 text-amber-700 ring-1 ring-amber-600/15'
                                : 'bg-emerald-50 text-emerald-700 ring-1 ring-emerald-600/15'
                          }`}
                        >
                          {p.stockQty.toLocaleString('id-ID')}
                        </span>
                      </td>
                      <td className="px-5 py-3.5 text-right">
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            title="Kirim Kartu Produk ke WhatsApp"
                            onClick={() => setSendModalProd(p)}
                            className="rounded-lg p-1.5 text-emerald-600 hover:bg-emerald-50"
                          >
                            <Send className="h-4 w-4" strokeWidth={1.75} />
                          </button>
                          <button
                            type="button"
                            title="Lihat Detail"
                            onClick={() =>
                              void alertDialog({
                                variant: 'info',
                                title: p.name,
                                message: `SKU: ${p.sku || '-'} • Kategori: ${p.category || '-'} • Harga: Rp ${Number(p.priceAmount).toLocaleString('id-ID')} • Stok: ${p.stockQty}`,
                                detail: p.description || undefined,
                              })
                            }
                            className="rounded-lg p-1.5 text-slate-400 hover:bg-blue-50 hover:text-blue-600"
                          >
                            <Eye className="h-4 w-4" strokeWidth={1.75} />
                          </button>
                          <button
                            type="button"
                            title="Edit Produk"
                            onClick={() => onEdit(p)}
                            className="rounded-lg p-1.5 text-slate-400 hover:bg-amber-50 hover:text-amber-600"
                          >
                            <Pencil className="h-4 w-4" strokeWidth={1.75} />
                          </button>
                          <button
                            type="button"
                            title="Hapus Produk"
                            onClick={() => onDelete(p)}
                            className="rounded-lg p-1.5 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                          >
                            <Trash2 className="h-4 w-4" strokeWidth={1.75} />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200/80 bg-slate-50/50 px-4 py-3 text-xs text-slate-500">
            <span className="tabular-nums">
              Menampilkan <strong className="text-slate-800">{products.length}</strong> dari{' '}
              <strong className="text-slate-800">{totalCount}</strong> produk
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

      {/* Send Product Card Modal */}
      {sendModalProd && (
        <div
          onClick={() => setSendModalProd(null)}
          className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-[2px]"
        >
          <form
            onClick={(e) => e.stopPropagation()}
            onSubmit={handleSendCard}
            className="w-full max-w-sm rounded-2xl border border-slate-200 bg-white p-6 shadow-2xl"
          >
            <h3 className="font-heading text-base font-bold text-slate-900">
              Kirim Kartu Produk ke WA
            </h3>
            <p className="mt-1 text-xs text-slate-500">
              Kirim info harga, stok, dan varian <strong>{sendModalProd.name}</strong> ke nomor WhatsApp pelanggan.
            </p>
            <input
              required
              value={sendPhone}
              onChange={(e) => setSendPhone(e.target.value)}
              placeholder="Contoh: 081234567890"
              className="mt-4 w-full rounded-xl border border-slate-200 px-3 py-2 font-mono text-sm"
            />
            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setSendModalProd(null)}
                className="rounded-xl border border-slate-200 px-4 py-2 text-xs font-semibold text-slate-700"
              >
                Batal
              </button>
              <button
                type="submit"
                disabled={sendingCard}
                className="inline-flex items-center gap-1.5 rounded-xl bg-primary px-4 py-2 text-xs font-semibold text-primary-foreground hover:bg-primary-hover disabled:opacity-50"
              >
                <Send className="h-3.5 w-3.5" strokeWidth={1.75} />
                {sendingCard ? 'Mengirim...' : 'Kirim Sekarang'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
