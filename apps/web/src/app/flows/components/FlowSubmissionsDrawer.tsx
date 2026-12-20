'use client';

import { useCallback, useEffect, useState } from 'react';
import { ClipboardList, Download, Loader2, Search } from 'lucide-react';
import { DetailDrawer, EmptyState, SectionSkeleton, StatusBadge } from '@/components/shared';
import { useUiFeedback } from '@/components/UiFeedback';
import { apiFetch } from '@/lib/api';
import { listFlowSubmissionsPaginatedAction } from '../actions';
import type { FlowSubmission, PaginatedFlowSubmissions, WaFlow } from '../types';

function escapeCsvCell(val: unknown): string {
  const str = val === null || val === undefined ? '' : String(val);
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function FlowSubmissionsDrawer({
  flow,
  onClose,
}: {
  flow: WaFlow | null;
  onClose: () => void;
}) {
  const { toast } = useUiFeedback();
  const [items, setItems] = useState<FlowSubmission[]>([]);
  const [total, setTotal] = useState(0);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [hasMore, setHasMore] = useState(false);
  const [loading, setLoading] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [search, setSearch] = useState('');
  const [sourceFilter, setSourceFilter] = useState<'all' | 'conversational' | 'native_nfm'>('all');

  const fetchPage = useCallback(
    async (opts: { reset: boolean; cursor?: string | null; q: string; source: string }) => {
      if (!flow) return;
      if (opts.reset) setLoading(true);
      else setLoadingMore(true);

      try {
        const res = await listFlowSubmissionsPaginatedAction(flow.id, {
          cursor: opts.reset ? null : opts.cursor,
          limit: 25,
          q: opts.q,
          source: opts.source,
        });
        let page: PaginatedFlowSubmissions;
        if (res.ok) {
          page = res.data;
        } else if (res.fallbackToClient) {
          const qs = new URLSearchParams({ paginated: '1', limit: '25' });
          if (!opts.reset && opts.cursor) qs.set('cursor', opts.cursor);
          if (opts.q.trim()) qs.set('q', opts.q.trim());
          if (opts.source !== 'all') qs.set('source', opts.source);
          page = await apiFetch<PaginatedFlowSubmissions>(
            `/flows/${flow.id}/submissions?${qs.toString()}`,
          );
        } else {
          throw new Error(res.error);
        }

        setItems((prev) => (opts.reset ? page.items : [...prev, ...page.items]));
        setTotal(page.total);
        setNextCursor(page.nextCursor);
        setHasMore(page.hasMore);
      } catch (err) {
        if (opts.reset) setItems([]);
        toast(err instanceof Error ? err.message : 'Gagal memuat riwayat pengisian.', 'error');
      } finally {
        setLoading(false);
        setLoadingMore(false);
      }
    },
    [flow, toast],
  );

  useEffect(() => {
    if (!flow) return;
    const timer = window.setTimeout(() => {
      void fetchPage({ reset: true, q: search, source: sourceFilter });
    }, 220);
    return () => window.clearTimeout(timer);
  }, [flow, search, sourceFilter, fetchPage]);

  function exportCsv() {
    if (!flow || items.length === 0) return;
    const keys = Array.from(
      new Set(items.flatMap((it) => Object.keys(it.answers ?? {}))),
    );
    const header = ['Tanggal', 'Nama Kontak', 'No. HP', 'Sumber', 'ID Pesan WA', ...keys];
    const rows = items.map((it) => [
      new Date(it.createdAt).toISOString(),
      it.contactName ?? '-',
      it.contactPhone ?? '-',
      it.source === 'native_nfm' ? 'Meta Native Flow' : 'Chat Flow',
      it.waMessageId ?? '',
      ...keys.map((k) => it.answers?.[k] ?? ''),
    ]);
    const csv =
      '\uFEFF' + [header, ...rows].map((r) => r.map(escapeCsvCell).join(',')).join('\r\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `data-flow-${flow.name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  return (
    <DetailDrawer
      open={Boolean(flow)}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
      title={`Data Masuk: ${flow?.name ?? ''}`}
      description={`Riwayat jawaban pelanggan (${total} total, pagination otomatis).`}
      className="sm:max-w-xl"
    >
      <div className="space-y-4">
        <div className="flex flex-col gap-2 sm:flex-row">
          <div className="relative flex-1">
            <Search
              className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground"
              strokeWidth={1.75}
            />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Cari nama, nomor HP, atau isi jawaban..."
              className="h-9 w-full rounded-lg border border-border bg-background pl-9 pr-3 text-xs text-foreground outline-none focus:border-primary"
            />
          </div>
          <select
            value={sourceFilter}
            onChange={(e) => setSourceFilter(e.target.value as typeof sourceFilter)}
            className="h-9 rounded-lg border border-border bg-background px-2.5 text-xs font-medium text-foreground"
          >
            <option value="all">Semua Sumber</option>
            <option value="native_nfm">Native Meta</option>
            <option value="conversational">Chat Flow</option>
          </select>
          <button
            type="button"
            disabled={items.length === 0}
            onClick={exportCsv}
            className="inline-flex h-9 items-center justify-center gap-1 rounded-lg border border-border bg-card px-3 text-xs font-semibold text-foreground hover:bg-muted disabled:opacity-40"
          >
            <Download className="h-3.5 w-3.5" strokeWidth={1.75} />
            CSV
          </button>
        </div>

        {loading ? (
          <SectionSkeleton variant="list" rows={4} />
        ) : items.length === 0 ? (
          <EmptyState
            icon={ClipboardList}
            title="Belum ada data masuk"
            description="Pelanggan yang menyelesaikan formulir ini akan otomatis muncul di sini."
          />
        ) : (
          <div className="space-y-3">
            <div className="text-[11px] text-muted-foreground tabular-nums">
              Menampilkan {items.length} dari {total} pengisian
            </div>
            {items.map((sub) => (
              <div key={sub.id} className="rounded-xl border border-border bg-background p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className="text-sm font-semibold text-foreground">
                      {sub.contactName || sub.contactPhone || 'Pelanggan'}
                    </span>
                    <StatusBadge
                      tone={sub.source === 'native_nfm' ? 'sky' : 'slate'}
                      dot={false}
                    >
                      {sub.source === 'native_nfm' ? 'Meta Native' : 'Chat'}
                    </StatusBadge>
                  </div>
                  <span className="text-[11px] text-muted-foreground tabular-nums">
                    {new Date(sub.createdAt).toLocaleString('id-ID')}
                  </span>
                </div>
                {sub.contactPhone && sub.contactName && (
                  <p className="text-[11px] text-muted-foreground tabular-nums">
                    {sub.contactPhone}
                  </p>
                )}
                <div className="mt-3 grid grid-cols-1 gap-2 text-xs sm:grid-cols-2">
                  {Object.entries(sub.answers ?? {}).map(([k, v]) => (
                    <div key={k} className="rounded-lg bg-muted/60 px-2.5 py-1.5">
                      <span className="font-medium text-muted-foreground">{k}:</span>{' '}
                      <span className="font-semibold text-foreground">{String(v)}</span>
                    </div>
                  ))}
                </div>
              </div>
            ))}

            {hasMore && nextCursor && (
              <button
                type="button"
                disabled={loadingMore}
                onClick={() =>
                  void fetchPage({
                    reset: false,
                    cursor: nextCursor,
                    q: search,
                    source: sourceFilter,
                  })
                }
                className="inline-flex h-9 w-full items-center justify-center gap-1.5 rounded-lg border border-border bg-card text-xs font-semibold text-foreground hover:bg-muted disabled:opacity-50"
              >
                {loadingMore && <Loader2 className="h-3.5 w-3.5 animate-spin" strokeWidth={1.75} />}
                Muat Lebih Banyak
              </button>
            )}
          </div>
        )}
      </div>
    </DetailDrawer>
  );
}
