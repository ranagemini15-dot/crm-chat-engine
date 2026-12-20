'use client';

import * as React from 'react';
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  Pause,
  Play,
  RefreshCw,
  RotateCcw,
  Server,
  Smartphone,
  Trash2,
  X,
} from 'lucide-react';

export interface QueueCounts {
  waiting: number;
  active: number;
  delayed: number;
  failed: number;
  completed: number;
}

export interface QueueHealthSummary {
  name: string;
  label: string;
  group: 'realtime' | 'outbound' | 'ai' | 'sync';
  paused: boolean;
  counts: QueueCounts;
}

export interface FailedJobItem {
  id: string;
  queueName: string;
  name: string;
  tenantId: string | null;
  attemptsMade: number;
  failedReason: string;
  timestamp: number;
  finishedOn: number | null;
  dataPreview: Record<string, unknown>;
}

export interface ChannelHealthItem {
  id: string;
  tenantId: string;
  tenantName: string;
  tenantShortId: string;
  name: string;
  phoneNumber: string | null;
  engineType: string;
  status: string;
  instanceName: string;
  numberKey: string;
}

export interface QueueHealthPayload {
  checkedAt: string;
  infrastructure: {
    postgres: string;
    redis: string;
    evolution: string;
    minio?: string;
  };
  queues: QueueHealthSummary[];
  failedJobs: FailedJobItem[];
}

interface QueueHealthTabProps {
  channels: ChannelHealthItem[];
  loadHealth: () => Promise<QueueHealthPayload>;
  onTogglePause: (queueName: string, pause: boolean) => Promise<void>;
  onRetryJob: (queueName: string, jobId: string) => Promise<void>;
  onRemoveJob: (queueName: string, jobId: string) => Promise<void>;
  onSyncChannel?: (channelId: string) => Promise<void>;
  onSyncAllChannels?: () => Promise<void>;
}

function formatTimeMs(ms: number | null | undefined): string {
  if (!ms) return '-';
  const d = new Date(ms);
  if (Number.isNaN(d.getTime())) return '-';
  return new Intl.DateTimeFormat('id-ID', {
    dateStyle: 'short',
    timeStyle: 'medium',
  }).format(d);
}

function getGroupLabel(group: QueueHealthSummary['group']): string {
  switch (group) {
    case 'realtime':
      return 'Real-time';
    case 'outbound':
      return 'Outbound';
    case 'ai':
      return 'AI Advisor';
    case 'sync':
      return 'Sync';
  }
}

export function QueueHealthTab({
  channels,
  loadHealth,
  onTogglePause,
  onRetryJob,
  onRemoveJob,
  onSyncChannel,
  onSyncAllChannels,
}: QueueHealthTabProps) {
  const [health, setHealth] = React.useState<QueueHealthPayload | null>(null);
  const [loading, setLoading] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [busyKey, setBusyKey] = React.useState<string | null>(null);
  const [queueFilter, setQueueFilter] = React.useState<string>('all');
  const [confirmRemoveKey, setConfirmRemoveKey] = React.useState<string | null>(null);
  const [selectedJob, setSelectedJob] = React.useState<FailedJobItem | null>(null);

  const refresh = React.useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await loadHealth();
      setHealth(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal memuat status antrean.');
    } finally {
      setLoading(false);
    }
  }, [loadHealth]);

  React.useEffect(() => {
    void refresh();
  }, [refresh]);

  const totals = React.useMemo(() => {
    const queues = health?.queues ?? [];
    return queues.reduce(
      (acc, q) => ({
        waiting: acc.waiting + q.counts.waiting,
        active: acc.active + q.counts.active,
        delayed: acc.delayed + q.counts.delayed,
        failed: acc.failed + q.counts.failed,
        pausedCount: acc.pausedCount + (q.paused ? 1 : 0),
      }),
      { waiting: 0, active: 0, delayed: 0, failed: 0, pausedCount: 0 },
    );
  }, [health]);

  const filteredFailedJobs = React.useMemo(() => {
    const jobs = health?.failedJobs ?? [];
    if (queueFilter === 'all') return jobs;
    return jobs.filter((j) => j.queueName === queueFilter);
  }, [health, queueFilter]);

  const offlineChannels = React.useMemo(
    () => channels.filter((c) => c.status !== 'open'),
    [channels],
  );

  async function runAction(key: string, fn: () => Promise<void>) {
    setBusyKey(key);
    setError(null);
    try {
      await fn();
      await refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Aksi operasional gagal dijalankan.');
    } finally {
      setBusyKey(null);
    }
  }

  return (
    <div className="space-y-4">
      {/* Header Controls */}
      <div className="flex flex-col gap-3 rounded-xl border border-border bg-card p-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-start gap-2.5">
          <div className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-accent text-accent-foreground">
            <Activity className="h-4 w-4" strokeWidth={1.75} />
          </div>
          <div>
            <h3 className="text-sm font-semibold text-foreground">Queue & Channel Health</h3>
            <p className="text-xs text-muted-foreground">
              Pantau 7 antrean BullMQ, tangani job gagal, dan sinkronkan status koneksi WhatsApp lintas tenant.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {health?.checkedAt ? (
            <span className="text-[11px] text-muted-foreground tabular-nums">
              Diperbarui: {new Date(health.checkedAt).toLocaleTimeString('id-ID')}
            </span>
          ) : null}
          <button
            type="button"
            onClick={() => void refresh()}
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

      {/* Infrastructure + Queue KPI */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <div className="rounded-xl border border-border bg-card p-3.5">
          <div className="text-[11px] font-medium text-muted-foreground">Menunggu / Aktif</div>
          <div className="mt-1 text-xl font-bold text-foreground tabular-nums">
            {totals.waiting}{' '}
            <span className="text-xs font-medium text-muted-foreground">/ {totals.active}</span>
          </div>
        </div>
        <div className="rounded-xl border border-border bg-card p-3.5">
          <div className="text-[11px] font-medium text-muted-foreground">Job Tertunda (Delayed)</div>
          <div className="mt-1 text-xl font-bold text-foreground tabular-nums">{totals.delayed}</div>
        </div>
        <div className="rounded-xl border border-border bg-card p-3.5">
          <div className="text-[11px] font-medium text-muted-foreground">Job Gagal (Failed)</div>
          <div
            className={`mt-1 text-xl font-bold tabular-nums ${
              totals.failed > 0 ? 'text-rose-700 dark:text-rose-300' : 'text-foreground'
            }`}
          >
            {totals.failed}
          </div>
        </div>
        <div className="rounded-xl border border-border bg-card p-3.5">
          <div className="text-[11px] font-medium text-muted-foreground">Channel Offline</div>
          <div
            className={`mt-1 text-xl font-bold tabular-nums ${
              offlineChannels.length > 0 ? 'text-amber-700 dark:text-amber-300' : 'text-foreground'
            }`}
          >
            {offlineChannels.length}{' '}
            <span className="text-xs font-medium text-muted-foreground">/ {channels.length}</span>
          </div>
        </div>
      </div>

      {/* Infrastructure Status Pills */}
      {health ? (
        <div className="flex flex-wrap items-center gap-2 rounded-xl border border-border bg-card px-4 py-2.5 text-xs">
          <Server className="h-3.5 w-3.5 text-muted-foreground" strokeWidth={1.75} />
          <span className="font-semibold text-foreground">Infrastruktur:</span>
          {(['postgres', 'redis', 'evolution', 'minio'] as const).map((svc) => {
            const status = health.infrastructure[svc];
            if (svc === 'minio' && status === undefined) return null;
            const up = status === 'up';
            return (
              <span
                key={svc}
                className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold uppercase ${
                  up
                    ? 'border-emerald-500/25 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
                    : 'border-rose-500/25 bg-rose-500/10 text-rose-700 dark:text-rose-300'
                }`}
              >
                {up ? (
                  <CheckCircle2 className="h-3 w-3" strokeWidth={1.75} />
                ) : (
                  <AlertTriangle className="h-3 w-3" strokeWidth={1.75} />
                )}
                {svc}: {up ? 'UP' : 'DOWN'}
              </span>
            );
          })}
          {totals.pausedCount > 0 ? (
            <span className="ml-auto rounded-full border border-amber-500/25 bg-amber-500/10 px-2.5 py-0.5 text-[11px] font-semibold text-amber-700 dark:text-amber-300 tabular-nums">
              {totals.pausedCount} antrean dijeda
            </span>
          ) : null}
        </div>
      ) : null}

      {/* BullMQ Queues Table */}
      <div className="overflow-hidden rounded-xl border border-border bg-card">
        <div className="border-b border-border px-4 py-3">
          <h4 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
            Status Antrean BullMQ
          </h4>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[740px] text-left text-xs">
            <thead className="border-b border-border bg-muted/50 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
              <tr>
                <th className="px-4 py-2.5">Antrean</th>
                <th className="px-4 py-2.5">Kelompok</th>
                <th className="px-4 py-2.5 text-right">Waiting</th>
                <th className="px-4 py-2.5 text-right">Active</th>
                <th className="px-4 py-2.5 text-right">Delayed</th>
                <th className="px-4 py-2.5 text-right">Failed</th>
                <th className="px-4 py-2.5 text-right">Completed</th>
                <th className="px-4 py-2.5">Status</th>
                <th className="px-4 py-2.5 text-right">Kontrol</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {!health && loading ? (
                <tr>
                  <td colSpan={9} className="px-4 py-8 text-center text-muted-foreground">
                    Memuat status antrean...
                  </td>
                </tr>
              ) : (health?.queues ?? []).length === 0 ? (
                <tr>
                  <td colSpan={9} className="px-4 py-8 text-center text-muted-foreground">
                    Belum ada data antrean tersedia.
                  </td>
                </tr>
              ) : (
                (health?.queues ?? []).map((q) => {
                  const key = `pause:${q.name}`;
                  const isBusy = busyKey === key;
                  return (
                    <tr key={q.name} className="transition-colors hover:bg-muted/35">
                      <td className="px-4 py-2.5">
                        <div className="font-semibold text-foreground">{q.label}</div>
                        <div className="font-mono text-[10px] text-muted-foreground">{q.name}</div>
                      </td>
                      <td className="px-4 py-2.5">
                        <span className="rounded-md bg-muted px-2 py-0.5 text-[11px] font-medium text-muted-foreground">
                          {getGroupLabel(q.group)}
                        </span>
                      </td>
                      <td className="px-4 py-2.5 text-right font-medium text-foreground tabular-nums">
                        {q.counts.waiting}
                      </td>
                      <td className="px-4 py-2.5 text-right font-medium text-foreground tabular-nums">
                        {q.counts.active}
                      </td>
                      <td className="px-4 py-2.5 text-right text-muted-foreground tabular-nums">
                        {q.counts.delayed}
                      </td>
                      <td
                        className={`px-4 py-2.5 text-right font-semibold tabular-nums ${
                          q.counts.failed > 0
                            ? 'text-rose-700 dark:text-rose-300'
                            : 'text-muted-foreground'
                        }`}
                      >
                        {q.counts.failed}
                      </td>
                      <td className="px-4 py-2.5 text-right text-muted-foreground tabular-nums">
                        {q.counts.completed}
                      </td>
                      <td className="px-4 py-2.5">
                        <span
                          className={`inline-flex rounded-full border px-2 py-0.5 text-[11px] font-semibold ${
                            q.paused
                              ? 'border-amber-500/25 bg-amber-500/10 text-amber-700 dark:text-amber-300'
                              : 'border-emerald-500/25 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
                          }`}
                        >
                          {q.paused ? 'Dijeda' : 'Aktif'}
                        </span>
                      </td>
                      <td className="px-4 py-2.5 text-right">
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => void runAction(key, () => onTogglePause(q.name, !q.paused))}
                          className="inline-flex h-7 items-center gap-1 rounded-md border border-border bg-background px-2.5 text-[11px] font-semibold text-foreground transition-colors hover:bg-muted disabled:opacity-50"
                        >
                          {q.paused ? (
                            <>
                              <Play className="h-3 w-3" strokeWidth={1.75} />
                              Resume
                            </>
                          ) : (
                            <>
                              <Pause className="h-3 w-3" strokeWidth={1.75} />
                              Pause
                            </>
                          )}
                        </button>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Failed Jobs Table */}
      <div className="overflow-hidden rounded-xl border border-border bg-card">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border px-4 py-3">
          <h4 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
            Failed Jobs ({filteredFailedJobs.length})
          </h4>
          <select
            value={queueFilter}
            onChange={(e) => setQueueFilter(e.target.value)}
            aria-label="Filter antrean failed jobs"
            className="h-7 rounded-md border border-input bg-background px-2 text-[11px] text-foreground focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/20"
          >
            <option value="all">Semua antrean</option>
            {(health?.queues ?? []).map((q) => (
              <option key={q.name} value={q.name}>
                {q.label} ({q.counts.failed})
              </option>
            ))}
          </select>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full min-w-[780px] text-left text-xs">
            <thead className="border-b border-border bg-muted/50 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
              <tr>
                <th className="px-4 py-2.5">Job & Antrean</th>
                <th className="px-4 py-2.5">Tenant ID</th>
                <th className="px-4 py-2.5">Alasan Gagal</th>
                <th className="px-4 py-2.5 text-center">Percobaan</th>
                <th className="px-4 py-2.5">Waktu</th>
                <th className="px-4 py-2.5 text-right">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {filteredFailedJobs.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-4 py-8 text-center text-muted-foreground">
                    Tidak ada failed job pada filter ini.
                  </td>
                </tr>
              ) : (
                filteredFailedJobs.map((job) => {
                  const rowKey = `${job.queueName}:${job.id}`;
                  const retryKey = `retry:${rowKey}`;
                  const removeKey = `remove:${rowKey}`;
                  const awaitingConfirm = confirmRemoveKey === removeKey;

                  return (
                    <tr key={rowKey} className="transition-colors hover:bg-muted/35">
                      <td className="px-4 py-2.5">
                        <div className="font-semibold text-foreground">{job.name}</div>
                        <div className="font-mono text-[10px] text-muted-foreground">
                          {job.queueName} · #{job.id}
                        </div>
                      </td>
                      <td className="px-4 py-2.5 font-mono text-[11px] text-muted-foreground">
                        {job.tenantId ? `${job.tenantId.slice(0, 8)}...` : '-'}
                      </td>
                      <td className="max-w-xs px-4 py-2.5">
                        <button
                          type="button"
                          onClick={() => setSelectedJob(job)}
                          className="line-clamp-2 text-left text-rose-700 hover:underline dark:text-rose-300"
                        >
                          {job.failedReason || 'Unknown error'}
                        </button>
                      </td>
                      <td className="px-4 py-2.5 text-center font-medium text-foreground tabular-nums">
                        {job.attemptsMade}
                      </td>
                      <td className="whitespace-nowrap px-4 py-2.5 text-muted-foreground tabular-nums">
                        {formatTimeMs(job.finishedOn ?? job.timestamp)}
                      </td>
                      <td className="px-4 py-2.5 text-right">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            disabled={busyKey === retryKey}
                            onClick={() => void runAction(retryKey, () => onRetryJob(job.queueName, job.id))}
                            className="inline-flex h-7 items-center gap-1 rounded-md border border-border bg-background px-2 text-[11px] font-semibold text-foreground hover:bg-muted disabled:opacity-50"
                          >
                            <RotateCcw className="h-3 w-3" strokeWidth={1.75} />
                            Retry
                          </button>

                          {awaitingConfirm ? (
                            <button
                              type="button"
                              disabled={busyKey === removeKey}
                              onClick={() => {
                                setConfirmRemoveKey(null);
                                void runAction(removeKey, () => onRemoveJob(job.queueName, job.id));
                              }}
                              onBlur={() => setConfirmRemoveKey(null)}
                              className="inline-flex h-7 items-center gap-1 rounded-md border border-rose-500/40 bg-rose-500/15 px-2 text-[11px] font-semibold text-rose-700 hover:bg-rose-500/20 dark:text-rose-300 disabled:opacity-50"
                            >
                              Yakin Hapus?
                            </button>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setConfirmRemoveKey(removeKey)}
                              aria-label="Hapus failed job"
                              className="inline-flex h-7 items-center justify-center rounded-md border border-border bg-background px-2 text-muted-foreground hover:bg-rose-500/10 hover:text-rose-700 dark:hover:text-rose-300"
                            >
                              <Trash2 className="h-3 w-3" strokeWidth={1.75} />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Channel Health Monitor */}
      <div className="overflow-hidden rounded-xl border border-border bg-card">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border px-4 py-3">
          <div className="flex items-center gap-2">
            <Smartphone className="h-4 w-4 text-muted-foreground" strokeWidth={1.75} />
            <h4 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
              Kesehatan Channel WhatsApp ({channels.length})
            </h4>
          </div>
          {onSyncAllChannels ? (
            <button
              type="button"
              disabled={busyKey === 'sync:all'}
              onClick={() => void runAction('sync:all', onSyncAllChannels)}
              className="inline-flex h-7 items-center gap-1.5 rounded-md border border-border bg-background px-2.5 text-[11px] font-semibold text-foreground hover:bg-muted disabled:opacity-50"
            >
              <RefreshCw
                className={`h-3 w-3 ${busyKey === 'sync:all' ? 'animate-spin' : ''}`}
                strokeWidth={1.75}
              />
              Sinkronkan Semua
            </button>
          ) : null}
        </div>

        <div className="overflow-x-auto">
          <table className="w-full min-w-[740px] text-left text-xs">
            <thead className="border-b border-border bg-muted/50 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
              <tr>
                <th className="px-4 py-2.5">Channel</th>
                <th className="px-4 py-2.5">Tenant</th>
                <th className="px-4 py-2.5">Engine</th>
                <th className="px-4 py-2.5">Instance / Key</th>
                <th className="px-4 py-2.5">Status</th>
                {onSyncChannel ? <th className="px-4 py-2.5 text-right">Aksi</th> : null}
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {channels.length === 0 ? (
                <tr>
                  <td colSpan={onSyncChannel ? 6 : 5} className="px-4 py-8 text-center text-muted-foreground">
                    Belum ada channel terdaftar.
                  </td>
                </tr>
              ) : (
                channels.map((ch) => {
                  const isOpen = ch.status === 'open';
                  const syncKey = `sync:${ch.id}`;
                  return (
                    <tr key={ch.id} className="transition-colors hover:bg-muted/35">
                      <td className="px-4 py-2.5">
                        <div className="font-semibold text-foreground">{ch.name}</div>
                        <div className="font-mono text-[11px] text-muted-foreground tabular-nums">
                          {ch.phoneNumber ?? '-'}
                        </div>
                      </td>
                      <td className="px-4 py-2.5">
                        <div className="text-foreground">{ch.tenantName}</div>
                        <div className="font-mono text-[10px] text-muted-foreground">{ch.tenantShortId}</div>
                      </td>
                      <td className="px-4 py-2.5">
                        <span className="rounded-md bg-muted px-2 py-0.5 text-[10px] font-semibold uppercase text-muted-foreground">
                          {ch.engineType}
                        </span>
                      </td>
                      <td className="px-4 py-2.5 font-mono text-[11px] text-muted-foreground">
                        <div>{ch.instanceName}</div>
                        <div className="opacity-75">{ch.numberKey}</div>
                      </td>
                      <td className="px-4 py-2.5">
                        <span
                          className={`inline-flex rounded-full border px-2 py-0.5 text-[11px] font-semibold ${
                            isOpen
                              ? 'border-emerald-500/25 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
                              : 'border-rose-500/25 bg-rose-500/10 text-rose-700 dark:text-rose-300'
                          }`}
                        >
                          {isOpen ? 'Terhubung' : ch.status}
                        </span>
                      </td>
                      {onSyncChannel ? (
                        <td className="px-4 py-2.5 text-right">
                          <button
                            type="button"
                            disabled={busyKey === syncKey}
                            onClick={() => void runAction(syncKey, () => onSyncChannel(ch.id))}
                            className="inline-flex h-7 items-center gap-1 rounded-md border border-border bg-background px-2.5 text-[11px] font-semibold text-foreground hover:bg-muted disabled:opacity-50"
                          >
                            <RefreshCw
                              className={`h-3 w-3 ${busyKey === syncKey ? 'animate-spin' : ''}`}
                              strokeWidth={1.75}
                            />
                            Sync Status
                          </button>
                        </td>
                      ) : null}
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Modal Detail Failed Job */}
      {selectedJob ? (
        <div
          className="crm-modal-backdrop fixed inset-0 z-50 flex items-center justify-center p-4"
          onClick={() => setSelectedJob(null)}
        >
          <div
            className="crm-modal-panel w-full max-w-lg border border-border bg-card p-5 text-card-foreground"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <h4 className="text-sm font-semibold text-foreground">Detail Failed Job</h4>
                <p className="mt-0.5 font-mono text-[11px] text-muted-foreground">
                  {selectedJob.queueName} · #{selectedJob.id} ({selectedJob.name})
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSelectedJob(null)}
                aria-label="Tutup detail failed job"
                className="rounded-lg p-1 text-muted-foreground hover:bg-muted hover:text-foreground"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="mt-4 space-y-3 text-xs">
              <div className="rounded-lg border border-rose-500/25 bg-rose-500/10 p-3 text-rose-700 dark:text-rose-300">
                {selectedJob.failedReason || 'Unknown error'}
              </div>
              <div>
                <p className="mb-1 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                  Metadata Payload (Disanitasi)
                </p>
                <pre className="max-h-56 overflow-auto rounded-lg border border-border bg-muted/40 p-3 font-mono text-[11px] text-foreground">
                  {JSON.stringify(selectedJob.dataPreview ?? {}, null, 2)}
                </pre>
              </div>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}