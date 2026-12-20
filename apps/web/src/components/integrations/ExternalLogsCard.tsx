'use client';

import { useState } from 'react';
import { Eye, ListChecks, RefreshCw, RotateCcw, Search } from 'lucide-react';
import { DetailDrawer, EmptyState, StatusBadge } from '@/components/shared';
import { useUiFeedback } from '@/components/UiFeedback';
import { apiFetch } from '@/lib/api';
import type { ExternalLogItem } from './types';

interface ExternalLogsCardProps {
  logs: ExternalLogItem[];
  statusFilter: 'all' | 'sent' | 'queued' | 'failed';
  searchQuery: string;
  loading: boolean;
  onStatusFilterChange: (next: 'all' | 'sent' | 'queued' | 'failed') => void;
  onSearchQueryChange: (next: string) => void;
  onRefresh: () => Promise<void>;
}

const STATUS_BADGE_MAP: Record<
  string,
  { tone: 'emerald' | 'amber' | 'rose' | 'slate'; label: string }
> = {
  sent: { tone: 'emerald', label: 'Terkirim' },
  queued: { tone: 'amber', label: 'Dalam Antrean' },
  failed: { tone: 'rose', label: 'Gagal' },
};

function formatDateTime(iso: string): string {
  try {
    return new Date(iso).toLocaleString('id-ID', {
      day: '2-digit',
      month: 'short',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return '-';
  }
}

export function ExternalLogsCard({
  logs,
  statusFilter,
  searchQuery,
  loading,
  onStatusFilterChange,
  onSearchQueryChange,
  onRefresh,
}: ExternalLogsCardProps) {
  const { alertDialog, toast } = useUiFeedback();
  const [selectedLog, setSelectedLog] = useState<ExternalLogItem | null>(null);
  const [retryingId, setRetryingId] = useState<string | null>(null);

  const handleRetry = async (item: ExternalLogItem) => {
    setRetryingId(item.id);
    try {
      await apiFetch(`/external/logs/${item.id}/retry`, { method: 'POST' });
      toast('Pengiriman ulang berhasil dimasukkan ke antrean!', 'success');
      if (selectedLog?.id === item.id) {
        setSelectedLog(null);
      }
      await onRefresh();
    } catch (err) {
      await alertDialog({
        title: 'Gagal Mengirim Ulang',
        message:
          err instanceof Error
            ? err.message
            : 'Permintaan tidak dapat dikirim ulang saat ini.',
        variant: 'warning',
      });
    } finally {
      setRetryingId(null);
    }
  };

  return (
    <>
      <div className="rounded-xl border border-border bg-card p-5 shadow-[0_1px_2px_rgba(15,23,42,0.04)] sm:p-6">
        <div className="flex flex-col gap-3 border-b border-border pb-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h3 className="font-heading font-semibold text-foreground">
              Log Pengiriman API POS / ERP
            </h3>
            <p className="mt-0.5 text-xs text-muted-foreground">
              Pantau status nota, pesan transaksional, tiket, dan sinkronisasi kontak secara real-time.
            </p>
          </div>
          <button
            type="button"
            disabled={loading}
            onClick={() => void onRefresh()}
            className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-background px-3 py-1.5 text-xs font-semibold text-foreground transition hover:bg-muted disabled:opacity-50"
          >
            <RefreshCw
              className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`}
              strokeWidth={1.75}
            />
            Segarkan Log
          </button>
        </div>

        <div className="mt-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex flex-wrap gap-1.5">
            {[
              { id: 'all' as const, label: 'Semua' },
              { id: 'sent' as const, label: 'Terkirim' },
              { id: 'queued' as const, label: 'Antre' },
              { id: 'failed' as const, label: 'Gagal' },
            ].map((pill) => (
              <button
                key={pill.id}
                type="button"
                onClick={() => onStatusFilterChange(pill.id)}
                className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                  statusFilter === pill.id
                    ? 'bg-primary text-primary-foreground'
                    : 'border border-border bg-background text-muted-foreground hover:bg-muted hover:text-foreground'
                }`}
              >
                {pill.label}
              </button>
            ))}
          </div>

          <div className="relative w-full sm:w-72">
            <Search
              className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground"
              strokeWidth={1.75}
            />
            <input
              value={searchQuery}
              onChange={(e) => onSearchQueryChange(e.target.value)}
              placeholder="Cari Idempotency Key / nomor WA..."
              className="w-full rounded-lg border border-border bg-background py-1.5 pl-9 pr-3 text-xs text-foreground outline-none focus:border-primary focus:ring-2 focus:ring-primary/20"
            />
          </div>
        </div>

        <div className="mt-4 overflow-x-auto">
          {logs.length === 0 ? (
            <EmptyState
              icon={ListChecks}
              title="Belum ada log pengiriman"
              description={
                statusFilter !== 'all' || searchQuery.trim()
                  ? 'Tidak ada log yang cocok dengan filter pencarian Anda.'
                  : 'Riwayat request dari aplikasi kasir POS, ERP, atau simulator uji kirim akan muncul di sini.'
              }
            />
          ) : (
            <table className="w-full min-w-[720px] text-left text-xs">
              <thead>
                <tr className="border-b border-border text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                  <th className="py-3 pr-3">Waktu</th>
                  <th className="py-3 px-3">Endpoint &amp; Saluran</th>
                  <th className="py-3 px-3">Tujuan / Referensi</th>
                  <th className="py-3 px-3">Status</th>
                  <th className="py-3 px-3">Catatan</th>
                  <th className="py-3 pl-3 text-right">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {logs.map((item) => {
                  const statusMeta = STATUS_BADGE_MAP[item.status] ?? {
                    tone: 'slate' as const,
                    label: item.status,
                  };
                  return (
                    <tr key={item.id} className="hover:bg-muted/40">
                      <td className="whitespace-nowrap py-3.5 pr-3 tabular-nums text-muted-foreground">
                        {formatDateTime(item.createdAt)}
                      </td>
                      <td className="py-3.5 px-3">
                        <div className="font-mono font-semibold text-foreground">
                          {item.endpoint.replace('/api/v1', '')}
                        </div>
                        <div className="text-[11px] text-muted-foreground">
                          {item.channelName || 'Default / Pool'}
                        </div>
                      </td>
                      <td className="py-3.5 px-3">
                        <div className="font-medium tabular-nums text-foreground">
                          {item.phone || '-'}
                        </div>
                        <div className="truncate text-[11px] text-muted-foreground">
                          {item.idempotencyKey || item.invoiceNumber || '-'}
                        </div>
                      </td>
                      <td className="py-3.5 px-3">
                        <StatusBadge tone={statusMeta.tone}>{statusMeta.label}</StatusBadge>
                      </td>
                      <td className="max-w-[200px] truncate py-3.5 px-3 text-rose-600">
                        {item.errorMessage || (
                          <span className="text-muted-foreground">-</span>
                        )}
                      </td>
                      <td className="whitespace-nowrap py-3.5 pl-3 text-right">
                        <div className="inline-flex items-center gap-1.5">
                          {item.canRetry && (
                            <button
                              type="button"
                              disabled={retryingId === item.id}
                              onClick={() => void handleRetry(item)}
                              className="inline-flex items-center gap-1 rounded-lg bg-primary px-2.5 py-1 text-[11px] font-semibold text-primary-foreground transition hover:bg-primary-hover disabled:opacity-50"
                            >
                              <RotateCcw
                                className={`h-3 w-3 ${retryingId === item.id ? 'animate-spin' : ''}`}
                                strokeWidth={1.75}
                              />
                              {retryingId === item.id ? '...' : 'Kirim Ulang'}
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => setSelectedLog(item)}
                            className="inline-flex items-center gap-1 rounded-lg border border-border bg-background px-2.5 py-1 text-[11px] font-semibold text-foreground transition hover:bg-muted"
                          >
                            <Eye className="h-3 w-3" strokeWidth={1.75} />
                            Detail
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </div>
      </div>

      <DetailDrawer
        open={Boolean(selectedLog)}
        onOpenChange={(open) => {
          if (!open) setSelectedLog(null);
        }}
        title="Detail Log Pengiriman API"
        description={selectedLog ? selectedLog.endpoint.replace('/api/v1', '') : undefined}
        footer={
          selectedLog?.canRetry ? (
            <div className="flex justify-end">
              <button
                type="button"
                disabled={retryingId === selectedLog.id}
                onClick={() => void handleRetry(selectedLog)}
                className="inline-flex items-center gap-1.5 rounded-lg bg-primary px-4 py-2 text-xs font-semibold text-primary-foreground transition hover:bg-primary-hover disabled:opacity-50"
              >
                <RotateCcw
                  className={`h-3.5 w-3.5 ${retryingId === selectedLog.id ? 'animate-spin' : ''}`}
                  strokeWidth={1.75}
                />
                {retryingId === selectedLog.id ? 'Memproses...' : 'Kirim Ulang Sekarang'}
              </button>
            </div>
          ) : undefined
        }
      >
        {selectedLog && (
          <div className="space-y-4 text-xs">
            <div className="space-y-2 rounded-xl border border-border bg-muted/40 p-4">
              <div className="flex justify-between gap-2">
                <span className="text-muted-foreground">ID Log</span>
                <span className="font-mono text-foreground">{selectedLog.id}</span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-muted-foreground">Waktu</span>
                <span className="tabular-nums text-foreground">
                  {new Date(selectedLog.createdAt).toLocaleString('id-ID')}
                </span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-muted-foreground">Saluran</span>
                <span className="text-foreground">
                  {selectedLog.channelName || 'Default / Pool'}
                </span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-muted-foreground">Idempotency Key</span>
                <span className="font-mono text-foreground">
                  {selectedLog.idempotencyKey || '-'}
                </span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-muted-foreground">Status</span>
                <StatusBadge
                  tone={STATUS_BADGE_MAP[selectedLog.status]?.tone ?? 'slate'}
                >
                  {STATUS_BADGE_MAP[selectedLog.status]?.label ?? selectedLog.status}
                </StatusBadge>
              </div>
            </div>

            {selectedLog.errorMessage && (
              <div className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-rose-700">
                <div className="font-semibold">Catatan Error</div>
                <p className="mt-1">{selectedLog.errorMessage}</p>
              </div>
            )}

            <div>
              <h4 className="mb-1.5 font-semibold text-foreground">Data Permintaan (Request)</h4>
              <pre className="overflow-x-auto rounded-xl border border-border bg-slate-950 p-3 font-mono text-[11px] leading-relaxed text-emerald-300">
                {JSON.stringify(selectedLog.requestPayload, null, 2)}
              </pre>
            </div>

            <div>
              <h4 className="mb-1.5 font-semibold text-foreground">Respon Sistem (Response)</h4>
              <pre className="overflow-x-auto rounded-xl border border-border bg-slate-950 p-3 font-mono text-[11px] leading-relaxed text-sky-300">
                {JSON.stringify(selectedLog.responsePayload ?? {}, null, 2)}
              </pre>
            </div>
          </div>
        )}
      </DetailDrawer>
    </>
  );
}
