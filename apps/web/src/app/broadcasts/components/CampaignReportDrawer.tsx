'use client';

import { useEffect, useState } from 'react';
import { Loader2, Repeat, Search, X } from 'lucide-react';
import { StatusBadge, type BadgeTone } from '@/components/StatusBadge';
import { useUiFeedback } from '@/components/UiFeedback';
import { fetchCampaignLogsAction } from '../actions';
import {
  formatTargetSummary,
  type BroadcastLogItem,
  type BroadcastLogStatusFilter,
  type CampaignReportData,
} from '../types';

interface CampaignReportDrawerProps {
  report: CampaignReportData;
  onClose: () => void;
  onRetarget: (segment: 'failed' | 'not_replied' | 'cta_clicked') => Promise<void>;
}

const LOG_STATUS_MAP: Record<string, { label: string; tone: BadgeTone }> = {
  pending: { label: 'Antrean', tone: 'slate' },
  sent: { label: 'Terkirim', tone: 'emerald' },
  delivered: { label: 'Diterima', tone: 'emerald' },
  read: { label: 'Dibaca', tone: 'sky' },
  replied: { label: 'Membalas', tone: 'indigo' },
  cta_clicked: { label: 'Klik CTA', tone: 'sky' },
  failed: { label: 'Gagal', tone: 'rose' },
  cancelled: { label: 'Dibatalkan', tone: 'slate' },
};

export function CampaignReportDrawer({
  report,
  onClose,
  onRetarget,
}: CampaignReportDrawerProps) {
  const { toast } = useUiFeedback();

  const [logs, setLogs] = useState<BroadcastLogItem[]>(report.logs);
  const [cursor, setCursor] = useState<string | null>(report.nextCursor);
  const [hasMore, setHasMore] = useState<boolean>(report.hasMore);
  const [statusFilter, setStatusFilter] = useState<BroadcastLogStatusFilter>('all');
  const [searchInput, setSearchInput] = useState('');
  const [loadingLogs, setLoadingLogs] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [retargetingSeg, setRetargetingSeg] = useState<string | null>(null);

  useEffect(() => {
    setLogs(report.logs);
    setCursor(report.nextCursor);
    setHasMore(report.hasMore);
    setStatusFilter('all');
    setSearchInput('');
  }, [report.campaign.id, report.logs, report.nextCursor, report.hasMore]);

  useEffect(() => {
    const isInitialState = statusFilter === 'all' && !searchInput.trim();
    if (isInitialState) return;

    const timer = setTimeout(() => {
      void (async () => {
        setLoadingLogs(true);
        try {
          const res = await fetchCampaignLogsAction(report.campaign.id, {
            status: statusFilter,
            search: searchInput.trim(),
            limit: 50,
          });
          if (!res.ok) {
            toast(res.error, 'error');
            return;
          }
          setLogs(res.data.items);
          setCursor(res.data.nextCursor);
          setHasMore(res.data.hasMore);
        } finally {
          setLoadingLogs(false);
        }
      })();
    }, 300);

    return () => clearTimeout(timer);
  }, [statusFilter, searchInput, report.campaign.id, toast]);

  const handleLoadMoreLogs = async () => {
    if (!hasMore || !cursor || loadingMore) return;
    setLoadingMore(true);
    try {
      const res = await fetchCampaignLogsAction(report.campaign.id, {
        cursor,
        limit: 50,
        status: statusFilter,
        search: searchInput.trim(),
      });
      if (!res.ok) {
        toast(res.error, 'error');
        return;
      }
      setCursor(res.data.nextCursor);
      setHasMore(res.data.hasMore);
      setLogs((prev) => {
        const seen = new Set(prev.map((l) => l.id));
        return [...prev, ...res.data.items.filter((i) => !seen.has(i.id))];
      });
    } finally {
      setLoadingMore(false);
    }
  };

  const handleRetargetClick = async (segment: 'failed' | 'not_replied' | 'cta_clicked') => {
    setRetargetingSeg(segment);
    try {
      await onRetarget(segment);
    } finally {
      setRetargetingSeg(null);
    }
  };

  const m = report.metrics;

  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-end bg-slate-900/50 backdrop-blur-[2px]">
      <div className="flex h-full w-full max-w-2xl flex-col bg-white shadow-2xl">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-slate-200 px-6 py-4">
          <div className="min-w-0">
            <h3 className="truncate font-heading text-base font-bold text-slate-900">
              Laporan Efektivitas: {report.campaign.name}
            </h3>
            <p className="text-xs text-slate-500">
              Segmen: {formatTargetSummary(report.campaign.targetFilter)}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
          >
            <X className="h-5 w-5" strokeWidth={1.75} />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 space-y-5 overflow-y-auto p-6">
          {/* Verdict */}
          <div className="rounded-xl border border-slate-200 bg-slate-50/80 p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                Evaluasi Ketepatan Sasaran
              </span>
              <StatusBadge
                tone={
                  report.effectiveness.verdict === 'sangat_tepat'
                    ? 'emerald'
                    : report.effectiveness.verdict === 'cukup_efektif'
                      ? 'sky'
                      : report.effectiveness.verdict === 'perlu_evaluasi'
                        ? 'amber'
                        : 'slate'
                }
              >
                {report.effectiveness.verdictLabel}
              </StatusBadge>
            </div>
            <p className="mt-2 text-xs text-slate-700">{report.effectiveness.recommendation}</p>
          </div>

          {/* Granular Metrics */}
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <div className="rounded-xl border border-slate-200/80 bg-white p-3.5">
              <div className="text-[11px] font-medium text-slate-500">Terkirim</div>
              <div className="mt-1 font-heading text-xl font-bold text-emerald-700 tabular-nums">
                {m.deliveryRatePct}%
              </div>
              <div className="text-[11px] text-slate-500 tabular-nums">
                {m.sentCount}/{m.totalTargets} pesan
              </div>
            </div>
            <div className="rounded-xl border border-slate-200/80 bg-white p-3.5">
              <div className="text-[11px] font-medium text-slate-500">Diterima / Dibaca</div>
              <div className="mt-1 font-heading text-xl font-bold text-sky-700 tabular-nums">
                {m.deliveredCount}
              </div>
              <div className="text-[11px] text-slate-500 tabular-nums">
                Dibaca: {m.readCount}
              </div>
            </div>
            <div className="rounded-xl border border-slate-200/80 bg-white p-3.5">
              <div className="text-[11px] font-medium text-slate-500">Klik CTA / Balas</div>
              <div className="mt-1 font-heading text-xl font-bold text-indigo-700 tabular-nums">
                {m.ctaClickRatePct}%
              </div>
              <div className="text-[11px] text-slate-500 tabular-nums">
                {m.ctaClicksCount} klik &bull; {m.repliedCount} balas
              </div>
            </div>
            <div className="rounded-xl border border-slate-200/80 bg-white p-3.5">
              <div className="text-[11px] font-medium text-slate-500">Gagal / Antrean</div>
              <div className="mt-1 font-heading text-xl font-bold text-rose-600 tabular-nums">
                {m.failedCount}
              </div>
              <div className="text-[11px] text-slate-500 tabular-nums">
                Antrean: {m.pendingCount}
                {m.cancelledCount > 0 ? ` • Batal: ${m.cancelledCount}` : ''}
              </div>
            </div>
          </div>

          {/* Retargeting Panel */}
          <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-4">
            <div className="mb-2 flex items-center gap-1.5 text-xs font-semibold text-slate-800">
              <Repeat className="h-3.5 w-3.5 text-primary" strokeWidth={1.75} />
              Tindak Lanjut / Retargeting Cepat
            </div>
            <p className="mb-3 text-[11px] text-slate-500">
              Buat kampanye tindak lanjut otomatis ke segmen tertentu (kontak opt-out/blacklist
              tetap dikecualikan).
            </p>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                disabled={m.failedCount === 0 || retargetingSeg !== null}
                onClick={() => void handleRetargetClick('failed')}
                className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-1.5 text-xs font-semibold text-rose-700 hover:bg-rose-100 disabled:opacity-40"
              >
                {retargetingSeg === 'failed'
                  ? 'Memproses...'
                  : `Kirim ke Gagal (${m.failedCount})`}
              </button>
              <button
                type="button"
                disabled={m.sentCount - m.repliedCount <= 0 || retargetingSeg !== null}
                onClick={() => void handleRetargetClick('not_replied')}
                className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-1.5 text-xs font-semibold text-amber-800 hover:bg-amber-100 disabled:opacity-40"
              >
                {retargetingSeg === 'not_replied'
                  ? 'Memproses...'
                  : `Belum Membalas (${Math.max(0, m.sentCount - m.repliedCount)})`}
              </button>
              <button
                type="button"
                disabled={m.ctaClicksCount === 0 || retargetingSeg !== null}
                onClick={() => void handleRetargetClick('cta_clicked')}
                className="rounded-lg border border-sky-200 bg-sky-50 px-3 py-1.5 text-xs font-semibold text-sky-700 hover:bg-sky-100 disabled:opacity-40"
              >
                {retargetingSeg === 'cta_clicked'
                  ? 'Memproses...'
                  : `Sudah Klik CTA (${m.ctaClicksCount})`}
              </button>
            </div>
          </div>

          {/* Recipient Logs with Cursor Pagination */}
          <div className="overflow-hidden rounded-xl border border-slate-200/80">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-slate-50 px-4 py-2.5">
              <span className="text-xs font-semibold text-slate-700">
                Rincian Log Penerima (<span className="tabular-nums">{logs.length}</span> tampil)
              </span>
              <div className="flex items-center gap-2">
                <div className="relative">
                  <Search
                    className="pointer-events-none absolute left-2 top-1/2 h-3 w-3 -translate-y-1/2 text-slate-400"
                    strokeWidth={1.75}
                  />
                  <input
                    value={searchInput}
                    onChange={(e) => setSearchInput(e.target.value)}
                    placeholder="Cari nomor..."
                    className="w-32 rounded-lg border border-slate-200 bg-white py-1 pl-6 pr-2 text-xs outline-none focus:border-primary"
                  />
                </div>
                <select
                  value={statusFilter}
                  onChange={(e) =>
                    setStatusFilter(e.target.value as BroadcastLogStatusFilter)
                  }
                  className="rounded-lg border border-slate-200 bg-white px-2 py-1 text-xs outline-none focus:border-primary"
                >
                  <option value="all">Semua Status</option>
                  <option value="pending">Antrean</option>
                  <option value="sent">Terkirim</option>
                  <option value="delivered">Diterima</option>
                  <option value="read">Dibaca</option>
                  <option value="cta_clicked">Klik CTA</option>
                  <option value="replied">Membalas</option>
                  <option value="failed">Gagal</option>
                  <option value="cancelled">Dibatalkan</option>
                </select>
              </div>
            </div>

            <div className="max-h-80 overflow-y-auto">
              {loadingLogs ? (
                <div className="flex items-center justify-center gap-2 py-10 text-xs text-slate-500">
                  <Loader2 className="h-4 w-4 animate-spin" strokeWidth={1.75} />
                  Memuat log...
                </div>
              ) : logs.length === 0 ? (
                <div className="py-10 text-center text-xs text-slate-400">
                  Tidak ada log penerima pada filter ini.
                </div>
              ) : (
                <table className="w-full text-left text-xs">
                  <thead className="sticky top-0 border-b border-slate-200 bg-white text-[11px] font-semibold uppercase text-slate-500">
                    <tr>
                      <th className="px-4 py-2">Nomor WA</th>
                      <th className="px-4 py-2">Status</th>
                      <th className="px-4 py-2">Waktu / Alasan</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {logs.map((l) => {
                      const meta = LOG_STATUS_MAP[l.status] ?? {
                        label: l.status,
                        tone: 'slate' as BadgeTone,
                      };
                      return (
                        <tr key={l.id} className="hover:bg-slate-50/80">
                          <td className="px-4 py-2.5 font-medium text-slate-900 tabular-nums">
                            {l.phone}
                          </td>
                          <td className="px-4 py-2.5">
                            <StatusBadge tone={meta.tone}>{meta.label}</StatusBadge>
                          </td>
                          <td className="px-4 py-2.5 text-slate-500">
                            {l.errorReason ? (
                              <span className="text-rose-600">{l.errorReason}</span>
                            ) : l.sentAt ? (
                              <span className="tabular-nums">
                                {new Date(l.sentAt).toLocaleString('id-ID')}
                              </span>
                            ) : (
                              '-'
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              )}
            </div>

            {hasMore && (
              <div className="border-t border-slate-100 bg-slate-50/60 p-2.5 text-center">
                <button
                  type="button"
                  disabled={loadingMore}
                  onClick={() => void handleLoadMoreLogs()}
                  className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                >
                  {loadingMore && (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" strokeWidth={1.75} />
                  )}
                  {loadingMore ? 'Memuat log lainnya...' : 'Muat Lebih Banyak'}
                </button>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
