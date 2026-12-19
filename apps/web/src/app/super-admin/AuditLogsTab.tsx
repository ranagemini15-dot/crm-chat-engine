'use client';

import * as React from 'react';
import { RefreshCw, Search, ShieldCheck, X } from 'lucide-react';

export interface SuperAdminAuditLogItem {
  id: string;
  actorEmail: string | null;
  action: string;
  targetType: string;
  targetId: string | null;
  targetTenantId: string | null;
  metadata: Record<string, unknown>;
  ipAddress: string | null;
  createdAt: string;
}

interface AuditLogsTabProps {
  loadLogs: (limit: number) => Promise<SuperAdminAuditLogItem[]>;
}

function getActionBadgeClass(action: string): string {
  if (action.endsWith('.delete')) {
    return 'bg-rose-500/10 text-rose-700 border-rose-500/25 dark:text-rose-300';
  }
  if (action.endsWith('.create')) {
    return 'bg-emerald-500/10 text-emerald-700 border-emerald-500/25 dark:text-emerald-300';
  }
  if (action.endsWith('.update')) {
    return 'bg-amber-500/10 text-amber-700 border-amber-500/25 dark:text-amber-300';
  }
  return 'bg-muted text-muted-foreground border-border';
}

function formatDateTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return new Intl.DateTimeFormat('id-ID', {
    dateStyle: 'medium',
    timeStyle: 'medium',
  }).format(date);
}

export function AuditLogsTab({ loadLogs }: AuditLogsTabProps) {
  const [logs, setLogs] = React.useState<SuperAdminAuditLogItem[]>([]);
  const [loading, setLoading] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [limit, setLimit] = React.useState(100);
  const [search, setSearch] = React.useState('');
  const [selected, setSelected] = React.useState<SuperAdminAuditLogItem | null>(null);

  const fetchAudit = React.useCallback(
    async (targetLimit: number) => {
      setLoading(true);
      setError(null);
      try {
        const rows = await loadLogs(targetLimit);
        setLogs(Array.isArray(rows) ? rows : []);
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Gagal memuat audit log.');
      } finally {
        setLoading(false);
      }
    },
    [loadLogs],
  );

  React.useEffect(() => {
    void fetchAudit(limit);
  }, [fetchAudit, limit]);

  const filtered = React.useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return logs;
    return logs.filter((item) => {
      return (
        item.action.toLowerCase().includes(q) ||
        item.targetType.toLowerCase().includes(q) ||
        (item.actorEmail ?? '').toLowerCase().includes(q) ||
        (item.targetId ?? '').toLowerCase().includes(q) ||
        (item.targetTenantId ?? '').toLowerCase().includes(q) ||
        (item.ipAddress ?? '').toLowerCase().includes(q)
      );
    });
  }, [logs, search]);

  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-3 rounded-xl border border-border bg-card p-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-start gap-2.5">
          <div className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-accent text-accent-foreground">
            <ShieldCheck className="h-4 w-4" strokeWidth={1.75} />
          </div>
          <div>
            <h3 className="text-sm font-semibold text-foreground">Immutable Audit Log</h3>
            <p className="text-xs text-muted-foreground">
              Rekam jejak seluruh perubahan tenant, user, dan paket SaaS oleh Super Admin (append-only).
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="relative">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Cari aksi, email, target..."
              className="h-8 w-52 rounded-lg border border-input bg-background pl-8 pr-2.5 text-xs text-foreground placeholder:text-muted-foreground focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/20"
            />
          </div>

          <select
            value={limit}
            onChange={(e) => setLimit(Number(e.target.value))}
            aria-label="Jumlah baris audit log"
            className="h-8 rounded-lg border border-input bg-background px-2 text-xs text-foreground focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/20"
          >
            <option value={50}>50 terbaru</option>
            <option value={100}>100 terbaru</option>
            <option value={200}>200 terbaru</option>
            <option value={500}>500 terbaru</option>
          </select>

          <button
            type="button"
            onClick={() => void fetchAudit(limit)}
            disabled={loading}
            className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-primary px-3 text-xs font-semibold text-primary-foreground transition-colors hover:bg-primary-hover disabled:opacity-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} strokeWidth={1.75} />
            Muat Ulang
          </button>
        </div>
      </div>

      {error ? (
        <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-4 py-3 text-xs text-rose-700 dark:text-rose-300">
          {error}
        </div>
      ) : null}

      <div className="overflow-hidden rounded-xl border border-border bg-card">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[760px] text-left text-xs">
            <thead className="border-b border-border bg-muted/50 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
              <tr>
                <th className="px-4 py-2.5">Waktu</th>
                <th className="px-4 py-2.5">Pelaku</th>
                <th className="px-4 py-2.5">Aksi</th>
                <th className="px-4 py-2.5">Target</th>
                <th className="px-4 py-2.5">IP</th>
                <th className="px-4 py-2.5 text-right">Detail</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {loading && logs.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-4 py-10 text-center text-muted-foreground">
                    Memuat audit log...
                  </td>
                </tr>
              ) : filtered.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-4 py-10 text-center text-muted-foreground">
                    Belum ada catatan audit log yang sesuai.
                  </td>
                </tr>
              ) : (
                filtered.map((item) => (
                  <tr key={item.id} className="transition-colors hover:bg-muted/35">
                    <td className="whitespace-nowrap px-4 py-2.5 font-medium text-foreground tabular-nums">
                      {formatDateTime(item.createdAt)}
                    </td>
                    <td className="px-4 py-2.5 text-foreground">
                      {item.actorEmail ?? <span className="text-muted-foreground">system</span>}
                    </td>
                    <td className="px-4 py-2.5">
                      <span
                        className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[11px] font-semibold ${getActionBadgeClass(item.action)}`}
                      >
                        {item.action}
                      </span>
                    </td>
                    <td className="px-4 py-2.5 text-muted-foreground">
                      <span className="font-medium text-foreground">{item.targetType}</span>
                      {item.targetId ? (
                        <span className="ml-1.5 font-mono text-[11px] tabular-nums">
                          {item.targetId.slice(0, 8)}...
                        </span>
                      ) : null}
                    </td>
                    <td className="whitespace-nowrap px-4 py-2.5 font-mono text-[11px] text-muted-foreground tabular-nums">
                      {item.ipAddress ?? '-'}
                    </td>
                    <td className="px-4 py-2.5 text-right">
                      <button
                        type="button"
                        onClick={() => setSelected(item)}
                        className="rounded-md border border-border bg-background px-2.5 py-1 text-[11px] font-semibold text-foreground transition-colors hover:bg-muted"
                      >
                        Lihat
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {selected ? (
        <div
          className="crm-modal-backdrop fixed inset-0 z-50 flex items-center justify-center p-4"
          onClick={() => setSelected(null)}
        >
          <div
            className="crm-modal-panel w-full max-w-lg border border-border bg-card p-5 text-card-foreground"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <h4 className="text-sm font-semibold text-foreground">Detail Audit Log</h4>
                <p className="mt-0.5 text-xs text-muted-foreground tabular-nums">
                  {formatDateTime(selected.createdAt)} · {selected.action}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSelected(null)}
                aria-label="Tutup detail audit log"
                className="rounded-lg p-1 text-muted-foreground hover:bg-muted hover:text-foreground"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="mt-4 space-y-2 text-xs">
              <div className="grid grid-cols-3 gap-2 rounded-lg border border-border bg-muted/30 p-3">
                <span className="text-muted-foreground">Pelaku</span>
                <span className="col-span-2 font-medium text-foreground">{selected.actorEmail ?? 'system'}</span>
                <span className="text-muted-foreground">Target</span>
                <span className="col-span-2 break-all font-mono text-[11px] text-foreground">
                  {selected.targetType} ({selected.targetId ?? '-'})
                </span>
                <span className="text-muted-foreground">Tenant ID</span>
                <span className="col-span-2 break-all font-mono text-[11px] text-foreground">
                  {selected.targetTenantId ?? '-'}
                </span>
                <span className="text-muted-foreground">IP Address</span>
                <span className="col-span-2 font-mono text-[11px] text-foreground">
                  {selected.ipAddress ?? '-'}
                </span>
              </div>

              <div>
                <p className="mb-1 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                  Metadata
                </p>
                <pre className="max-h-56 overflow-auto rounded-lg border border-border bg-muted/40 p-3 font-mono text-[11px] text-foreground">
                  {JSON.stringify(selected.metadata ?? {}, null, 2)}
                </pre>
              </div>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}