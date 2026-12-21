'use client';

import { useMemo, useState } from 'react';
import {
  Ban,
  BarChart3,
  Calendar,
  Copy,
  FileText,
  Image as ImageIcon,
  Pause,
  Pencil,
  Play,
  RefreshCw,
  Send,
} from 'lucide-react';
import { EmptyState, SectionSkeleton } from '@/components/shared';
import { CampaignStatusBadge } from '@/components/StatusPill';
import type { CampaignItem } from '../types';

interface CampaignListTableProps {
  campaigns: CampaignItem[];
  loading: boolean;
  busyId: string | null;
  onOpenWizard: () => void;
  onOpenReport: (id: string) => void;
  onEdit: (c: CampaignItem) => void;
  onDuplicate: (c: CampaignItem) => void;
  onPause: (c: CampaignItem) => void;
  onResume: (c: CampaignItem) => void;
  onCancel: (c: CampaignItem) => void;
  onRetryFailed: (c: CampaignItem) => void;
}

export function CampaignListTable({
  campaigns,
  loading,
  busyId,
  onOpenWizard,
  onOpenReport,
  onEdit,
  onDuplicate,
  onPause,
  onResume,
  onCancel,
  onRetryFailed,
}: CampaignListTableProps) {
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [activePreset, setActivePreset] = useState<'all' | 'today' | '7d' | '30d' | 'month'>('all');

  const applyDatePreset = (preset: 'all' | 'today' | '7d' | '30d' | 'month') => {
    setActivePreset(preset);
    if (preset === 'all') {
      setStartDate('');
      setEndDate('');
      return;
    }
    const now = new Date();
    const end = now.toISOString().slice(0, 10);
    const startObj = new Date(now);
    if (preset === '7d') startObj.setDate(now.getDate() - 7);
    else if (preset === '30d') startObj.setDate(now.getDate() - 30);
    else if (preset === 'month') startObj.setDate(1);
    setStartDate(startObj.toISOString().slice(0, 10));
    setEndDate(end);
  };

  const filteredCampaigns = useMemo(() => {
    return campaigns.filter((c) => {
      if (statusFilter !== 'all' && c.status !== statusFilter) return false;
      if (!startDate && !endDate) return true;
      if (!c.createdAt) return true;
      const d = c.createdAt.slice(0, 10);
      if (startDate && d < startDate) return false;
      if (endDate && d > endDate) return false;
      return true;
    });
  }, [campaigns, statusFilter, startDate, endDate]);

  return (
    <div className="space-y-4">
      {/* Filter Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200/80 bg-white px-5 py-3.5 shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <span className="inline-flex items-center gap-1.5 font-medium text-slate-600">
            <Calendar className="h-4 w-4 text-primary" strokeWidth={1.75} />
            Filter:
          </span>
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-700 outline-none focus:border-primary"
          >
            <option value="all">Semua Status</option>
            <option value="running">Sedang Mengirim</option>
            <option value="scheduled">Terjadwal</option>
            <option value="paused">Dijeda</option>
            <option value="completed">Selesai</option>
            <option value="completed_with_errors">Sebagian Gagal</option>
            <option value="failed">Gagal</option>
            <option value="cancelled">Dibatalkan</option>
          </select>
          <input
            type="date"
            value={startDate}
            onChange={(e) => {
              setStartDate(e.target.value);
              setActivePreset('all');
            }}
            className="rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs text-slate-700 outline-none focus:border-primary"
          />
          <span className="text-slate-400">s/d</span>
          <input
            type="date"
            value={endDate}
            onChange={(e) => {
              setEndDate(e.target.value);
              setActivePreset('all');
            }}
            className="rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs text-slate-700 outline-none focus:border-primary"
          />
          {(startDate || endDate || statusFilter !== 'all') && (
            <button
              type="button"
              onClick={() => {
                applyDatePreset('all');
                setStatusFilter('all');
              }}
              className="rounded-lg bg-slate-100 px-2.5 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-200"
            >
              Reset
            </button>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-1.5 text-xs">
          <span className="mr-1 text-slate-400">Preset:</span>
          {[
            { id: 'all', label: 'Semua' },
            { id: 'today', label: 'Hari Ini' },
            { id: '7d', label: '7 Hari' },
            { id: '30d', label: '30 Hari' },
            { id: 'month', label: 'Bulan Ini' },
          ].map((p) => (
            <button
              key={p.id}
              type="button"
              onClick={() => applyDatePreset(p.id as typeof activePreset)}
              className={`rounded-lg px-2.5 py-1 font-medium transition ${
                activePreset === p.id
                  ? 'bg-accent text-accent-foreground'
                  : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
              }`}
            >
              {p.label}
            </button>
          ))}
        </div>
      </div>

      {/* Table */}
      {loading ? (
        <SectionSkeleton rows={5} variant="table" />
      ) : filteredCampaigns.length === 0 ? (
        <EmptyState
          icon={Send}
          title="Belum ada campaign broadcast"
          description="Belum ada aktivitas broadcast pada filter ini. Buat kampanye baru untuk mulai mengirim pesan massal secara aman."
          actionLabel="+ Buat Broadcast Pertama"
          onAction={onOpenWizard}
        />
      ) : (
        <div className="overflow-x-auto rounded-xl border border-slate-200/80 bg-white shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
          <table className="w-full text-left text-sm">
            <thead>
              <tr className="border-b border-slate-100 bg-slate-50/70 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                <th className="px-5 py-3.5">Judul Campaign</th>
                <th className="px-5 py-3.5">Progres Pengiriman</th>
                <th className="px-5 py-3.5">Status</th>
                <th className="px-5 py-3.5 text-right">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filteredCampaigns.map((c) => {
                const pct =
                  c.totalTargets > 0
                    ? Math.round((c.sentCount / c.totalTargets) * 100)
                    : 0;
                const isBusy = busyId === c.id;
                const isPdf = c.ctaPayload?.media?.mimeType === 'application/pdf';
                const canEdit =
                  c.status === 'draft' ||
                  c.status === 'scheduled' ||
                  c.status === 'paused';
                const canPause = c.status === 'running' || c.status === 'scheduled';
                const canResume = c.status === 'paused';
                const canCancel =
                  c.status === 'draft' ||
                  c.status === 'scheduled' ||
                  c.status === 'running' ||
                  c.status === 'paused';

                return (
                  <tr key={c.id} className="transition hover:bg-slate-50/80">
                    <td className="px-5 py-3.5">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="font-semibold text-slate-900">{c.name}</span>
                        {c.ctaPayload?.media && (
                          <span className="inline-flex items-center gap-1 rounded-full bg-indigo-50 px-2 py-0.5 text-[10px] font-semibold text-indigo-700">
                            {isPdf ? (
                              <FileText className="h-3 w-3" strokeWidth={1.75} />
                            ) : (
                              <ImageIcon className="h-3 w-3" strokeWidth={1.75} />
                            )}
                            {isPdf ? 'PDF' : 'Gambar'}
                          </span>
                        )}
                        {c.ctaPayload?.ctas && c.ctaPayload.ctas.length > 0 && (
                          <span className="rounded-full bg-sky-50 px-2 py-0.5 text-[10px] font-semibold text-sky-700 tabular-nums">
                            {c.ctaPayload.ctas.length} CTA
                          </span>
                        )}
                        {c.ctaPayload?.retargetSegment && (
                          <span className="rounded-full bg-amber-50 px-2 py-0.5 text-[10px] font-semibold text-amber-700">
                            Retarget
                          </span>
                        )}
                      </div>
                      {c.scheduledAt && c.status === 'scheduled' && (
                        <div className="mt-0.5 text-[11px] font-medium text-indigo-700 tabular-nums">
                          Dijadwalkan: {new Date(c.scheduledAt).toLocaleString('id-ID')}
                        </div>
                      )}
                      {c.createdAt && (
                        <div className="mt-0.5 text-[11px] text-slate-400 tabular-nums">
                          {new Date(c.createdAt).toLocaleString('id-ID')}
                        </div>
                      )}
                    </td>
                    <td className="px-5 py-3.5">
                      <div className="w-48">
                        <div className="flex justify-between text-xs text-slate-600 tabular-nums">
                          <span>
                            {c.sentCount}/{c.totalTargets} (Gagal: {c.failedCount})
                          </span>
                          <span className="font-semibold">{pct}%</span>
                        </div>
                        <div className="mt-1 h-1.5 w-full overflow-hidden rounded-full bg-slate-100">
                          <div
                            className="h-full rounded-full bg-primary transition-all"
                            style={{ width: `${pct}%` }}
                          />
                        </div>
                      </div>
                    </td>
                    <td className="px-5 py-3.5">
                      <CampaignStatusBadge status={c.status} />
                    </td>
                    <td className="px-5 py-3.5 text-right">
                      <div className="inline-flex flex-wrap items-center justify-end gap-1.5">
                        {canEdit && (
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => onEdit(c)}
                            title="Edit kampanye"
                            className="inline-flex items-center gap-1 rounded-lg border border-amber-200 bg-amber-50 px-2.5 py-1 text-xs font-medium text-amber-800 hover:bg-amber-100 disabled:opacity-50"
                          >
                            <Pencil className="h-3 w-3" strokeWidth={1.75} />
                            Edit
                          </button>
                        )}
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => onDuplicate(c)}
                          title="Duplikat sebagai broadcast baru"
                          className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                        >
                          <Copy className="h-3 w-3" strokeWidth={1.75} />
                          Duplikat
                        </button>
                        {canPause && (
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => onPause(c)}
                            title="Jeda kampanye"
                            className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                          >
                            <Pause className="h-3 w-3" strokeWidth={1.75} />
                            Jeda
                          </button>
                        )}
                        {canResume && (
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => onResume(c)}
                            title="Lanjutkan kampanye"
                            className="inline-flex items-center gap-1 rounded-lg bg-primary px-2.5 py-1 text-xs font-semibold text-primary-foreground hover:bg-primary-hover disabled:opacity-50"
                          >
                            <Play className="h-3 w-3" strokeWidth={1.75} />
                            Lanjutkan
                          </button>
                        )}
                        {canCancel && (
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => onCancel(c)}
                            title="Batalkan kampanye"
                            className="inline-flex items-center gap-1 rounded-lg border border-rose-200 bg-rose-50 px-2.5 py-1 text-xs font-medium text-rose-700 hover:bg-rose-100 disabled:opacity-50"
                          >
                            <Ban className="h-3 w-3" strokeWidth={1.75} />
                            Batal
                          </button>
                        )}
                        {c.failedCount > 0 && c.status !== 'running' && (
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => onRetryFailed(c)}
                            className="inline-flex items-center gap-1 rounded-lg bg-amber-50 px-2.5 py-1 text-xs font-medium text-amber-700 hover:bg-amber-100 disabled:opacity-50"
                          >
                            <RefreshCw className="h-3 w-3" strokeWidth={1.75} />
                            Ulangi Gagal
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => onOpenReport(c.id)}
                          className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50"
                        >
                          <BarChart3 className="h-3.5 w-3.5 text-primary" strokeWidth={1.75} />
                          Laporan
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
