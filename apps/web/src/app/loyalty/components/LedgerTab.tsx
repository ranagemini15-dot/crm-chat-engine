'use client';

import { useCallback, useEffect, useState } from 'react';
import { BookOpen, RefreshCw } from 'lucide-react';
import { EmptyState, SectionSkeleton } from '@/components/shared';
import { useUiFeedback } from '@/components/UiFeedback';
import { fetchTransactionsAction } from '../actions';
import type { LoyaltyTransaction } from '../types';

const TX_TYPE_LABELS: Record<string, { label: string; cls: string }> = {
  earn_order: { label: 'Belanja Commerce', cls: 'bg-emerald-50 text-emerald-700 ring-1 ring-emerald-600/15' },
  earn_pos: { label: 'Belanja POS', cls: 'bg-emerald-50 text-emerald-700 ring-1 ring-emerald-600/15' },
  earn_syspro: { label: 'SYSPRO ERP', cls: 'bg-sky-50 text-sky-700 ring-1 ring-sky-600/15' },
  bonus_signup: { label: 'Bonus Daftar', cls: 'bg-indigo-50 text-indigo-700 ring-1 ring-indigo-600/15' },
  bonus_birthday: { label: 'Bonus Ultah', cls: 'bg-indigo-50 text-indigo-700 ring-1 ring-indigo-600/15' },
  bonus_interaction: { label: 'Bonus Interaksi', cls: 'bg-indigo-50 text-indigo-700 ring-1 ring-indigo-600/15' },
  redeem_reward: { label: 'Tukar Hadiah', cls: 'bg-amber-50 text-amber-700 ring-1 ring-amber-600/15' },
  manual_adjust: { label: 'Penyesuaian Admin', cls: 'bg-slate-100 text-slate-700 ring-1 ring-slate-600/15' },
  expire: { label: 'Kedaluwarsa', cls: 'bg-rose-50 text-rose-700 ring-1 ring-rose-600/15' },
  reversal: { label: 'Pembatalan / Refund', cls: 'bg-rose-50 text-rose-700 ring-1 ring-rose-600/15' },
  sync_reconcile: { label: 'Rekonsiliasi Luar', cls: 'bg-sky-50 text-sky-700 ring-1 ring-sky-600/15' },
  merge_transfer: { label: 'Gabung Kontak', cls: 'bg-slate-100 text-slate-700 ring-1 ring-slate-600/15' },
};

const SOURCE_LABELS: Record<string, string> = {
  crm: 'Admin CRM',
  commerce: 'Commerce',
  pos: 'POS Toko Fisik',
  syspro: 'SYSPRO ERP',
  worker: 'Sistem Otomatis',
  bot: 'Bot WhatsApp',
};

export function LedgerTab({ initialTransactions }: { initialTransactions: LoyaltyTransaction[] }) {
  const { toast } = useUiFeedback();
  const [items, setItems] = useState<LoyaltyTransaction[]>(initialTransactions);
  const [txType, setTxType] = useState('all');
  const [source, setSource] = useState('all');
  const [cursor, setCursor] = useState<string | null>(null);
  const [hasMore, setHasMore] = useState(false);
  const [loading, setLoading] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);

  const loadLedger = useCallback(
    async (opts?: { reset?: boolean; nextCursor?: string | null }) => {
      const isReset = opts?.reset !== false;
      if (isReset) setLoading(true);
      else setLoadingMore(true);

      const res = await fetchTransactionsAction({
        txType,
        source,
        cursor: isReset ? null : opts?.nextCursor,
        limit: 30,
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
    [txType, source, toast],
  );

  useEffect(() => {
    void loadLedger({ reset: true });
  }, [loadLedger]);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200/80 bg-white p-4 shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
        <div>
          <h3 className="font-heading text-sm font-bold text-slate-900">
            Buku Besar Mutasi Poin (Tidak Bisa Diubah)
          </h3>
          <p className="text-xs text-slate-500">
            Setiap penambahan, penukaran, pembatalan, dan kedaluwarsa dicatat sebagai baris permanen untuk audit keuangan.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <select
            value={txType}
            onChange={(e) => setTxType(e.target.value)}
            className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 outline-none focus:border-primary"
          >
            <option value="all">Semua Jenis</option>
            <option value="earn_order">Belanja Commerce</option>
            <option value="earn_pos">Belanja POS</option>
            <option value="earn_syspro">SYSPRO ERP</option>
            <option value="redeem_reward">Tukar Hadiah</option>
            <option value="bonus_signup">Bonus Daftar</option>
            <option value="bonus_birthday">Bonus Ultah</option>
            <option value="manual_adjust">Penyesuaian Admin</option>
            <option value="expire">Kedaluwarsa</option>
            <option value="reversal">Pembatalan / Refund</option>
          </select>
          <select
            value={source}
            onChange={(e) => setSource(e.target.value)}
            className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 outline-none focus:border-primary"
          >
            <option value="all">Semua Sumber</option>
            <option value="commerce">Commerce</option>
            <option value="pos">POS Toko Fisik</option>
            <option value="syspro">SYSPRO ERP</option>
            <option value="crm">Admin CRM</option>
            <option value="worker">Sistem Otomatis</option>
          </select>
          <button
            type="button"
            onClick={() => void loadLedger({ reset: true })}
            className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-50"
          >
            <RefreshCw className="h-3.5 w-3.5" strokeWidth={1.75} />
          </button>
        </div>
      </div>

      <div className="overflow-hidden rounded-xl border border-slate-200/80 bg-white shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
        {loading ? (
          <div className="p-4">
            <SectionSkeleton variant="table" rows={6} />
          </div>
        ) : items.length === 0 ? (
          <div className="p-6">
            <EmptyState
              icon={BookOpen}
              title="Belum ada catatan mutasi poin"
              description="Mutasi poin akan tercatat secara otomatis di buku besar ini saat ada transaksi atau penukaran."
            />
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-100 bg-slate-50/70 font-semibold text-slate-500">
                <tr>
                  <th className="px-5 py-3">Waktu</th>
                  <th className="px-4 py-3">Pelanggan</th>
                  <th className="px-4 py-3">Jenis</th>
                  <th className="px-4 py-3">Sumber</th>
                  <th className="px-4 py-3 text-right">Perubahan</th>
                  <th className="px-4 py-3 text-right">Saldo Akhir</th>
                  <th className="px-5 py-3">Catatan / Berlaku</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {items.map((tx) => {
                  const badge = TX_TYPE_LABELS[tx.txType] ?? {
                    label: tx.txType,
                    cls: 'bg-slate-100 text-slate-700',
                  };
                  return (
                    <tr key={tx.id} className="transition hover:bg-slate-50/80">
                      <td className="whitespace-nowrap px-5 py-3 text-slate-500 tabular-nums">
                        {new Date(tx.createdAt).toLocaleString('id-ID', {
                          day: '2-digit',
                          month: 'short',
                          year: 'numeric',
                          hour: '2-digit',
                          minute: '2-digit',
                        })}
                      </td>
                      <td className="px-4 py-3">
                        <div className="font-semibold text-slate-900">
                          {tx.contactName || tx.contactPhone || '-'}
                        </div>
                        {tx.contactPhone && tx.contactName && (
                          <div className="text-[11px] text-slate-400 tabular-nums">
                            {tx.contactPhone}
                          </div>
                        )}
                      </td>
                      <td className="px-4 py-3">
                        <span className={`inline-flex rounded-full px-2 py-0.5 text-[11px] font-semibold ${badge.cls}`}>
                          {badge.label}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-slate-600">
                        {SOURCE_LABELS[tx.source] ?? tx.source}
                        {tx.externalReference && (
                          <div className="text-[10px] font-mono text-slate-400">
                            {tx.externalReference}
                          </div>
                        )}
                      </td>
                      <td
                        className={`px-4 py-3 text-right font-heading font-bold tabular-nums ${
                          tx.pointsDelta >= 0 ? 'text-emerald-700' : 'text-rose-700'
                        }`}
                      >
                        {tx.pointsDelta >= 0 ? '+' : ''}
                        {tx.pointsDelta.toLocaleString('id-ID')}
                      </td>
                      <td className="px-4 py-3 text-right font-semibold text-slate-900 tabular-nums">
                        {tx.balanceAfter !== null && tx.balanceAfter !== undefined
                          ? tx.balanceAfter.toLocaleString('id-ID')
                          : '-'}
                      </td>
                      <td className="max-w-xs px-5 py-3 text-slate-600">
                        <div className="truncate">{tx.note || '-'}</div>
                        {tx.expiresAt && (
                          <div className="text-[10px] text-amber-700 tabular-nums">
                            Berlaku s/d{' '}
                            {new Date(tx.expiresAt).toLocaleDateString('id-ID', {
                              day: 'numeric',
                              month: 'short',
                              year: 'numeric',
                            })}
                          </div>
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
              onClick={() => void loadLedger({ reset: false, nextCursor: cursor })}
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
