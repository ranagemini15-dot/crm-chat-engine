'use client';

import { useEffect, useState } from 'react';
import { Activity, RefreshCw, RotateCcw } from 'lucide-react';
import { EmptyState } from '@/components/EmptyState';
import { TableSkeleton } from '@/components/TableSkeleton';
import { useUiFeedback } from '@/components/UiFeedback';
import { fetchCapiLogsAction, retryCapiLogAction } from '../actions';
import type { CtwaCapiLogItem } from '../types';

export function CtwaCapiLogsTab() {
  const { toast } = useUiFeedback();
  const [logs, setLogs] = useState<CtwaCapiLogItem[]>([]);
  const [statusFilter, setStatusFilter] = useState('all');
  const [loading, setLoading] = useState(true);
  const [retryingId, setRetryingId] = useState<string | null>(null);

  const load = async () => {
    setLoading(true);
    try {
      const res = await fetchCapiLogsAction(statusFilter, 60);
      if (res.ok) setLogs(res.data ?? []);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
  }, [statusFilter]);

  const handleRetry = async (logId: string) => {
    setRetryingId(logId);
    try {
      const res = await retryCapiLogAction(logId);
      if (!res.ok) {
        toast(res.error, 'error');
        return;
      }
      toast('Event dimasukkan ulang ke antrean Meta CAPI.', 'success');
      await load();
    } finally {
      setRetryingId(null);
    }
  };

  return (
    <div className="rounded-xl border border-slate-200/80 bg-white shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200/80 p-4">
        <div className="flex flex-wrap items-center gap-1.5">
          {[
            { id: 'all', label: 'Semua' },
            { id: 'sent', label: 'Terkirim' },
            { id: 'queued', label: 'Antre' },
            { id: 'failed', label: 'Gagal' },
            { id: 'token_expired', label: 'Token Kedaluwarsa' },
          ].map((f) => (
            <button
              key={f.id}
              type="button"
              onClick={() => setStatusFilter(f.id)}
              className={`rounded-full px-3 py-1 text-xs font-semibold transition ${
                statusFilter === f.id
                  ? 'bg-primary text-primary-foreground'
                  : 'border border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
              }`}
            >
              {f.label}
            </button>
          ))}
        </div>
        <button
          type="button"
          onClick={() => void load()}
          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
        >
          <RefreshCw className="h-3.5 w-3.5" strokeWidth={1.75} />
          Muat Ulang
        </button>
      </div>

      {loading ? (
        <div className="p-5">
          <TableSkeleton rows={5} />
        </div>
      ) : logs.length === 0 ? (
        <div className="p-6">
          <EmptyState
            icon={Activity}
            title="Belum Ada Log Pengiriman Meta CAPI"
            description="Saat event konversi (LeadSubmitted / Purchase) dikirim ke Meta Graph API, riwayat dan statusnya akan tampil di sini."
          />
        </div>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-slate-200 bg-slate-50/70 text-[11px] font-semibold uppercase tracking-wide text-slate-500">
              <tr>
                <th className="px-5 py-3">Waktu</th>
                <th className="px-4 py-3">Event &amp; Kampanye</th>
                <th className="px-4 py-3">Kontak</th>
                <th className="px-4 py-3 text-right">Nilai</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3">Keterangan / Trace</th>
                <th className="px-5 py-3 text-right">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {logs.map((log) => (
                <tr key={log.id} className="hover:bg-slate-50/80">
                  <td className="whitespace-nowrap px-5 py-3 tabular-nums text-slate-500">
                    {new Date(log.createdAt).toLocaleString('id-ID', {
                      dateStyle: 'short',
                      timeStyle: 'short',
                    })}
                  </td>
                  <td className="px-4 py-3">
                    <div className="font-semibold text-slate-900">{log.eventName}</div>
                    <div className="text-[11px] text-slate-500">
                      {log.campaignName || 'Atribusi Umum'}
                    </div>
                  </td>
                  <td className="px-4 py-3">
                    <div className="text-slate-800">{log.contactName || '-'}</div>
                    {log.contactPhone && (
                      <div className="font-mono text-[10px] text-slate-500">+{log.contactPhone}</div>
                    )}
                  </td>
                  <td className="px-4 py-3 text-right font-semibold tabular-nums text-slate-900">
                    {log.valueAmount !== null && log.valueAmount !== undefined
                      ? `${log.currency || 'IDR'} ${Number(log.valueAmount).toLocaleString('id-ID')}`
                      : '-'}
                  </td>
                  <td className="px-4 py-3">
                    <span
                      className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-semibold ring-1 ${
                        log.status === 'sent'
                          ? 'bg-emerald-50 text-emerald-700 ring-emerald-600/15'
                          : log.status === 'queued'
                            ? 'bg-amber-50 text-amber-700 ring-amber-600/15'
                            : 'bg-rose-50 text-rose-700 ring-rose-600/15'
                      }`}
                    >
                      {log.status === 'sent'
                        ? 'Terkirim'
                        : log.status === 'queued'
                          ? 'Antre'
                          : log.status === 'token_expired'
                            ? 'Token Kedaluwarsa'
                            : 'Gagal'}
                    </span>
                  </td>
                  <td className="max-w-[240px] px-4 py-3 text-[11px] text-slate-600">
                    {log.errorMessage ? (
                      <span className="text-rose-600">{log.errorMessage}</span>
                    ) : log.fbtraceId ? (
                      <span className="font-mono text-slate-500">Trace: {log.fbtraceId}</span>
                    ) : (
                      '-'
                    )}
                  </td>
                  <td className="px-5 py-3 text-right">
                    {(log.status === 'failed' || log.status === 'token_expired') && (
                      <button
                        type="button"
                        disabled={retryingId === log.id}
                        onClick={() => void handleRetry(log.id)}
                        className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                      >
                        <RotateCcw className="h-3 w-3" strokeWidth={1.75} />
                        Kirim Ulang
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
