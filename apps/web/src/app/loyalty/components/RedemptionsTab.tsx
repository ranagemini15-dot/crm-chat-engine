'use client';

import { useCallback, useEffect, useState } from 'react';
import { CheckCircle2, RefreshCw, Ticket } from 'lucide-react';
import { CopyableKeyChip, EmptyState, SectionSkeleton } from '@/components/shared';
import { useUiFeedback } from '@/components/UiFeedback';
import { fetchRedemptionsAction, updateRedemptionStatusAction } from '../actions';
import type { LoyaltyRedemption, LoyaltyRedemptionStatus } from '../types';

const STATUS_BADGE: Record<LoyaltyRedemptionStatus, { label: string; cls: string }> = {
  issued: { label: 'Terbit', cls: 'bg-sky-50 text-sky-700 ring-1 ring-sky-600/15' },
  used: { label: 'Sudah Dipakai', cls: 'bg-emerald-50 text-emerald-700 ring-1 ring-emerald-600/15' },
  fulfilled: { label: 'Selesai', cls: 'bg-emerald-50 text-emerald-700 ring-1 ring-emerald-600/15' },
  cancelled: { label: 'Dibatalkan', cls: 'bg-rose-50 text-rose-700 ring-1 ring-rose-600/15' },
  expired: { label: 'Kedaluwarsa', cls: 'bg-amber-50 text-amber-700 ring-1 ring-amber-600/15' },
};

export function RedemptionsTab() {
  const { toast } = useUiFeedback();
  const [items, setItems] = useState<LoyaltyRedemption[]>([]);
  const [statusFilter, setStatusFilter] = useState('all');
  const [cursor, setCursor] = useState<string | null>(null);
  const [hasMore, setHasMore] = useState(false);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);

  const loadData = useCallback(
    async (opts?: { reset?: boolean; nextCursor?: string | null }) => {
      const isReset = opts?.reset !== false;
      if (isReset) setLoading(true);
      else setLoadingMore(true);

      const res = await fetchRedemptionsAction({
        status: statusFilter,
        cursor: isReset ? null : opts?.nextCursor,
        limit: 25,
      });

      if (isReset) setLoading(false);
      else setLoadingMore(false);

      if (!res.ok) {
        toast(res.error, 'error');
        return;
      }
      if (isReset) setItems(res.data.items);
      else setItems((prev) => [...prev, ...res.data.items]);
      setCursor(res.data.nextCursor);
      setHasMore(res.data.hasMore);
    },
    [statusFilter, toast],
  );

  useEffect(() => {
    void loadData({ reset: true });
  }, [loadData]);

  async function handleMarkFulfilled(id: string) {
    const res = await updateRedemptionStatusAction(id, 'fulfilled');
    if (!res.ok) {
      toast(res.error, 'error');
      return;
    }
    toast('Status penukaran berhasil diperbarui menjadi Selesai.', 'success');
    await loadData({ reset: true });
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200/80 bg-white p-4 shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
        <div>
          <h3 className="font-heading text-sm font-bold text-slate-900">Riwayat Penukaran Hadiah</h3>
          <p className="text-xs text-slate-500">
            Pantau kode voucher yang telah diterbitkan untuk pelanggan dan tandai hadiah fisik saat sudah diserahkan.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 outline-none focus:border-primary"
          >
            <option value="all">Semua Status</option>
            <option value="issued">Terbit</option>
            <option value="used">Sudah Dipakai</option>
            <option value="fulfilled">Selesai</option>
            <option value="expired">Kedaluwarsa</option>
            <option value="cancelled">Dibatalkan</option>
          </select>
          <button
            type="button"
            onClick={() => void loadData({ reset: true })}
            className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-50"
          >
            <RefreshCw className="h-3.5 w-3.5" strokeWidth={1.75} />
          </button>
        </div>
      </div>

      <div className="overflow-hidden rounded-xl border border-slate-200/80 bg-white shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
        {loading ? (
          <div className="p-4">
            <SectionSkeleton variant="table" rows={5} />
          </div>
        ) : items.length === 0 ? (
          <div className="p-6">
            <EmptyState
              icon={Ticket}
              title="Belum ada penukaran hadiah"
              description="Saat pelanggan menukar poin dengan voucher atau hadiah, daftar & kode vouchernya akan tampil di sini."
            />
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-100 bg-slate-50/70 font-semibold text-slate-500">
                <tr>
                  <th className="px-5 py-3">Tanggal</th>
                  <th className="px-4 py-3">Pelanggan</th>
                  <th className="px-4 py-3">Hadiah</th>
                  <th className="px-4 py-3">Kode Voucher</th>
                  <th className="px-4 py-3 text-right">Poin Ditukar</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-5 py-3 text-right">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {items.map((item) => {
                  const st = STATUS_BADGE[item.status] ?? STATUS_BADGE.issued;
                  return (
                    <tr key={item.id} className="transition hover:bg-slate-50/80">
                      <td className="whitespace-nowrap px-5 py-3 text-slate-500 tabular-nums">
                        {new Date(item.createdAt).toLocaleDateString('id-ID', {
                          day: '2-digit',
                          month: 'short',
                          year: 'numeric',
                        })}
                      </td>
                      <td className="px-4 py-3">
                        <div className="font-semibold text-slate-900">
                          {item.contactName || item.contactPhone || '-'}
                        </div>
                        <div className="text-[11px] text-slate-400 tabular-nums">
                          {item.contactPhone}
                        </div>
                      </td>
                      <td className="px-4 py-3 font-medium text-slate-800">{item.rewardTitle}</td>
                      <td className="px-4 py-3">
                        {item.voucherCode ? (
                          <CopyableKeyChip
                            value={item.voucherCode}
                            masked={false}
                            onCopied={() => toast('Kode voucher berhasil disalin!', 'success')}
                          />
                        ) : (
                          <span className="text-slate-400">-</span>
                        )}
                      </td>
                      <td className="px-4 py-3 text-right font-heading font-bold text-slate-900 tabular-nums">
                        {item.pointsSpent.toLocaleString('id-ID')}
                      </td>
                      <td className="px-4 py-3">
                        <span className={`inline-flex rounded-full px-2 py-0.5 text-[11px] font-semibold ${st.cls}`}>
                          {st.label}
                        </span>
                      </td>
                      <td className="px-5 py-3 text-right">
                        {item.status === 'issued' ? (
                          <button
                            type="button"
                            onClick={() => void handleMarkFulfilled(item.id)}
                            className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-emerald-700 hover:bg-emerald-50"
                          >
                            <CheckCircle2 className="h-3.5 w-3.5" strokeWidth={1.75} />
                            Tandai Selesai
                          </button>
                        ) : (
                          <span className="text-[11px] text-slate-400">-</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        {hasMore && (
          <div className="border-t border-slate-100 px-5 py-3 text-center">
            <button
              type="button"
              disabled={loadingMore}
              onClick={() => void loadData({ reset: false, nextCursor: cursor })}
              className="rounded-lg border border-slate-200 bg-white px-4 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-60"
            >
              {loadingMore ? 'Memuat...' : 'Muat Lebih Banyak'}
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
