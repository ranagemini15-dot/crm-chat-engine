'use client';

import { useEffect, useState } from 'react';
import {
  Activity,
  BarChart3,
  CheckCircle2,
  Clock,
  Moon,
  Search,
  Send,
  ShieldAlert,
  TrendingUp,
} from 'lucide-react';
import { DetailDrawer, EmptyState, SectionSkeleton } from '@/components/shared';
import { useUiFeedback } from '@/components/UiFeedback';
import { apiFetch } from '@/lib/api';
import {
  cancelWorkflowExecutionAction,
  getExecutionStepsAction,
  getWorkflowAnalyticsAction,
  listWorkflowExecutionsAction,
  listWorkflowLogsAction,
} from '../actions';
import type {
  AutomationWorkflow,
  WorkflowAnalytics,
  WorkflowExecutionItem,
  WorkflowExecutionStepItem,
  WorkflowLog,
} from '../types';
import { EXEC_STATUS_STYLE, WAIT_REASON_LABELS } from './constants';

interface WorkflowAuditDrawerProps {
  workflow: AutomationWorkflow | null;
  onClose: () => void;
  onChanged: () => Promise<void>;
}

export function WorkflowAuditDrawer({
  workflow,
  onClose,
  onChanged,
}: WorkflowAuditDrawerProps) {
  const { confirmDialog, toast } = useUiFeedback();
  const [auditTab, setAuditTab] = useState<'analytics' | 'executions' | 'logs'>('analytics');
  const [analytics, setAnalytics] = useState<WorkflowAnalytics | null>(null);
  const [analyticsLoading, setAnalyticsLoading] = useState(false);

  const [executions, setExecutions] = useState<WorkflowExecutionItem[]>([]);
  const [execStatusFilter, setExecStatusFilter] = useState('all');
  const [execSearch, setExecSearch] = useState('');
  const [execLoading, setExecLoading] = useState(false);
  const [expandedExecId, setExpandedExecId] = useState<string | null>(null);
  const [execStepsMap, setExecStepsMap] = useState<Record<string, WorkflowExecutionStepItem[]>>({});
  const [selectedLogs, setSelectedLogs] = useState<WorkflowLog[]>([]);

  useEffect(() => {
    if (!workflow) return;
    setAuditTab('analytics');
    setExecStatusFilter('all');
    setExecSearch('');
    setExpandedExecId(null);
    void Promise.all([
      loadAnalytics(workflow.id),
      loadExecutions(workflow.id, 'all', ''),
      loadLogs(workflow.id),
    ]);
  }, [workflow]);

  async function loadAnalytics(workflowId: string) {
    setAnalyticsLoading(true);
    try {
      const res = await getWorkflowAnalyticsAction(workflowId);
      if (res.ok) setAnalytics(res.data);
      else if (res.fallbackToClient) {
        const data = await apiFetch<WorkflowAnalytics>(`/workflows/${workflowId}/analytics`);
        setAnalytics(data);
      } else {
        setAnalytics(null);
      }
    } catch {
      setAnalytics(null);
    } finally {
      setAnalyticsLoading(false);
    }
  }

  async function loadExecutions(workflowId: string, status: string, search: string) {
    setExecLoading(true);
    try {
      const res = await listWorkflowExecutionsAction(workflowId, { status, search });
      if (res.ok) {
        setExecutions(Array.isArray(res.data) ? res.data : []);
      } else if (res.fallbackToClient) {
        const qs = new URLSearchParams();
        if (status && status !== 'all') qs.set('status', status);
        if (search.trim()) qs.set('search', search.trim());
        const suffix = qs.toString() ? `?${qs.toString()}` : '';
        const data = await apiFetch<WorkflowExecutionItem[]>(
          `/workflows/${workflowId}/executions${suffix}`,
        );
        setExecutions(Array.isArray(data) ? data : []);
      } else {
        setExecutions([]);
      }
    } catch {
      setExecutions([]);
    } finally {
      setExecLoading(false);
    }
  }

  async function loadLogs(workflowId: string) {
    try {
      const res = await listWorkflowLogsAction(workflowId);
      if (res.ok) {
        setSelectedLogs(Array.isArray(res.data) ? res.data : []);
      } else if (res.fallbackToClient) {
        const data = await apiFetch<WorkflowLog[]>(`/workflows/${workflowId}/logs`);
        setSelectedLogs(Array.isArray(data) ? data : []);
      }
    } catch {
      setSelectedLogs([]);
    }
  }

  async function toggleExpandExecution(workflowId: string, execId: string) {
    if (expandedExecId === execId) {
      setExpandedExecId(null);
      return;
    }
    setExpandedExecId(execId);
    try {
      const res = await getExecutionStepsAction(workflowId, execId);
      const steps = res.ok
        ? res.data
        : res.fallbackToClient
          ? await apiFetch<WorkflowExecutionStepItem[]>(
              `/workflows/${workflowId}/executions/${execId}/steps`,
            )
          : [];
      setExecStepsMap((prev) => ({ ...prev, [execId]: Array.isArray(steps) ? steps : [] }));
    } catch {
      setExecStepsMap((prev) => ({ ...prev, [execId]: [] }));
    }
  }

  async function handleCancelExecution(wf: AutomationWorkflow, exec: WorkflowExecutionItem) {
    const ok = await confirmDialog({
      title: 'Batalkan Jadwal Eksekusi',
      message: `Batalkan sisa follow-up untuk ${exec.contactName || exec.contactPhone || 'kontak ini'}?`,
      confirmLabel: 'Batalkan Jadwal',
    });
    if (!ok) return;
    try {
      const res = await cancelWorkflowExecutionAction(wf.id, exec.id);
      if (!res.ok) {
        if (res.fallbackToClient) {
          await apiFetch(`/workflows/${wf.id}/executions/${exec.id}/cancel`, {
            method: 'POST',
          });
        } else {
          throw new Error(res.error);
        }
      }
      toast('Jadwal eksekusi berhasil dibatalkan.', 'success');
      await Promise.all([
        loadAnalytics(wf.id),
        loadExecutions(wf.id, execStatusFilter, execSearch),
        onChanged(),
      ]);
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Gagal membatalkan eksekusi.', 'error');
    }
  }

  const maxFunnel = Math.max(1, ...(analytics?.stepFunnel.map((s) => s.totalReached) ?? [1]));

  return (
    <DetailDrawer
      open={Boolean(workflow)}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
      title={`Audit & Analitik: ${workflow?.name ?? ''}`}
      description="Pantau tingkat konversi, funnel per langkah, jadwal follow-up, dan alasan berhenti/gagal per kontak."
      className="sm:max-w-2xl"
    >
      <div className="space-y-4">
        <div className="flex flex-wrap items-center gap-2 border-b border-border pb-2">
          <button
            type="button"
            onClick={() => setAuditTab('analytics')}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold ${
              auditTab === 'analytics'
                ? 'bg-primary text-primary-foreground'
                : 'text-muted-foreground hover:bg-muted'
            }`}
          >
            <BarChart3 className="h-3.5 w-3.5" strokeWidth={1.75} />
            Analitik &amp; Funnel
          </button>
          <button
            type="button"
            onClick={() => setAuditTab('executions')}
            className={`rounded-lg px-3 py-1.5 text-xs font-semibold ${
              auditTab === 'executions'
                ? 'bg-primary text-primary-foreground'
                : 'text-muted-foreground hover:bg-muted'
            }`}
          >
            Eksekusi per Kontak ({executions.length})
          </button>
          <button
            type="button"
            onClick={() => setAuditTab('logs')}
            className={`rounded-lg px-3 py-1.5 text-xs font-semibold ${
              auditTab === 'logs'
                ? 'bg-primary text-primary-foreground'
                : 'text-muted-foreground hover:bg-muted'
            }`}
          >
            Ringkasan Log ({selectedLogs.length})
          </button>
        </div>

        {auditTab === 'analytics' && (
          <div className="space-y-4">
            {analyticsLoading ? (
              <SectionSkeleton variant="cards" rows={2} />
            ) : !analytics ? (
              <EmptyState
                icon={BarChart3}
                title="Analitik belum tersedia"
                description="Jalankan workflow ini terlebih dahulu untuk melihat performa konversi dan funnel."
              />
            ) : (
              <>
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                  <div className="rounded-xl border border-border bg-card p-3.5">
                    <div className="flex items-center gap-1.5 text-[11px] font-medium text-muted-foreground">
                      <Activity className="h-3.5 w-3.5 text-primary" strokeWidth={1.75} />
                      Masuk Sequence
                    </div>
                    <p className="mt-1 font-heading text-xl font-bold text-foreground tabular-nums">
                      {analytics.totalEnrolled}
                    </p>
                    <p className="text-[10px] text-muted-foreground tabular-nums">
                      {analytics.activeWaiting} sedang menunggu
                    </p>
                  </div>
                  <div className="rounded-xl border border-emerald-200/80 bg-emerald-50/40 p-3.5">
                    <div className="flex items-center gap-1.5 text-[11px] font-medium text-emerald-800">
                      <TrendingUp className="h-3.5 w-3.5" strokeWidth={1.75} />
                      Konversi / Goal
                    </div>
                    <p className="mt-1 font-heading text-xl font-bold text-emerald-700 tabular-nums">
                      {analytics.conversionRatePct}%
                    </p>
                    <p className="text-[10px] text-emerald-700/80 tabular-nums">
                      {analytics.goalExited} kontak tercapai
                    </p>
                  </div>
                  <div className="rounded-xl border border-border bg-card p-3.5">
                    <div className="flex items-center gap-1.5 text-[11px] font-medium text-muted-foreground">
                      <Send className="h-3.5 w-3.5 text-sky-600" strokeWidth={1.75} />
                      Pesan WA Terkirim
                    </div>
                    <p className="mt-1 font-heading text-xl font-bold text-foreground tabular-nums">
                      {analytics.messagesSent}
                    </p>
                    <p className="text-[10px] text-muted-foreground tabular-nums">
                      {analytics.messagesSkipped} dilewati
                    </p>
                  </div>
                  <div className="rounded-xl border border-border bg-card p-3.5">
                    <div className="flex items-center gap-1.5 text-[11px] font-medium text-muted-foreground">
                      <ShieldAlert className="h-3.5 w-3.5 text-rose-600" strokeWidth={1.75} />
                      Opt-Out / Gagal
                    </div>
                    <p className="mt-1 font-heading text-xl font-bold text-rose-700 tabular-nums">
                      {analytics.optOutExited + analytics.failed}
                    </p>
                    <p className="text-[10px] text-muted-foreground tabular-nums">
                      {analytics.optOutRatePct}% stop • {analytics.failureRatePct}% gagal
                    </p>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2 text-[11px]">
                  <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-1 font-semibold text-emerald-700 ring-1 ring-emerald-600/15 tabular-nums">
                    <CheckCircle2 className="h-3 w-3" strokeWidth={1.75} />
                    Selesai: {analytics.completed}
                  </span>
                  <span className="inline-flex items-center gap-1 rounded-full bg-indigo-50 px-2.5 py-1 font-semibold text-indigo-700 ring-1 ring-indigo-600/15 tabular-nums">
                    <Moon className="h-3 w-3" strokeWidth={1.75} />
                    Ditahan Quiet Hours: {analytics.messagesDeferredQuietHours}
                  </span>
                  <span className="inline-flex items-center gap-1 rounded-full bg-sky-50 px-2.5 py-1 font-semibold text-sky-700 ring-1 ring-sky-600/15 tabular-nums">
                    <Clock className="h-3 w-3" strokeWidth={1.75} />
                    Antre Rate-Limit Aman: {analytics.messagesDeferredThrottle}
                  </span>
                </div>

                <div className="rounded-xl border border-border bg-card p-4">
                  <h4 className="mb-3 text-xs font-bold uppercase tracking-wide text-foreground">
                    Funnel Per Langkah
                  </h4>
                  {analytics.stepFunnel.length === 0 ? (
                    <p className="text-xs text-muted-foreground">
                      Belum ada data langkah yang terekam.
                    </p>
                  ) : (
                    <div className="space-y-3">
                      {analytics.stepFunnel.map((s) => {
                        const pct = Math.round((s.totalReached / maxFunnel) * 100);
                        return (
                          <div key={`${s.stepId}_${s.stepType}`} className="space-y-1">
                            <div className="flex items-center justify-between gap-2 text-xs">
                              <span className="truncate font-semibold text-foreground">
                                {s.stepLabel}
                              </span>
                              <span className="shrink-0 text-[11px] font-semibold text-muted-foreground tabular-nums">
                                {s.totalReached} kontak
                              </span>
                            </div>
                            <div className="h-1.5 w-full overflow-hidden rounded-full bg-muted">
                              <div
                                className="h-full rounded-full bg-primary transition-all"
                                style={{ width: `${pct}%` }}
                              />
                            </div>
                            <div className="flex flex-wrap gap-x-3 text-[10px] text-muted-foreground tabular-nums">
                              <span className="text-emerald-700">Sukses: {s.executed}</span>
                              <span className="text-amber-700">Menunggu: {s.waiting}</span>
                              <span className="text-indigo-700">Goal/Exit: {s.exited}</span>
                              <span>Lewati: {s.skipped}</span>
                              <span className="text-rose-700">Gagal: {s.failed}</span>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              </>
            )}
          </div>
        )}

        {auditTab === 'executions' && (
          <div className="space-y-3">
            <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
              <div className="relative flex-1">
                <Search
                  className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground"
                  strokeWidth={1.75}
                />
                <input
                  value={execSearch}
                  onChange={(e) => setExecSearch(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && workflow) {
                      void loadExecutions(workflow.id, execStatusFilter, execSearch);
                    }
                  }}
                  placeholder="Cari nama/nomor kontak lalu tekan Enter..."
                  className="h-8 w-full rounded-lg border border-border bg-background pl-8 pr-3 text-xs text-foreground outline-none focus:border-primary"
                />
              </div>
              <button
                type="button"
                onClick={() => workflow && void loadExecutions(workflow.id, execStatusFilter, execSearch)}
                className="h-8 rounded-lg border border-border bg-background px-3 text-xs font-semibold text-foreground hover:bg-muted"
              >
                Cari
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              {['all', 'waiting', 'completed', 'exited', 'failed', 'cancelled'].map((st) => (
                <button
                  key={st}
                  type="button"
                  onClick={() => {
                    setExecStatusFilter(st);
                    if (workflow) void loadExecutions(workflow.id, st, execSearch);
                  }}
                  className={`rounded-full px-2.5 py-1 text-[11px] font-semibold ${
                    execStatusFilter === st
                      ? 'bg-primary text-primary-foreground'
                      : 'bg-muted text-muted-foreground hover:text-foreground'
                  }`}
                >
                  {st === 'all' ? 'Semua' : EXEC_STATUS_STYLE[st]?.label ?? st}
                </button>
              ))}
            </div>

            {execLoading ? (
              <SectionSkeleton variant="list" rows={4} />
            ) : executions.length === 0 ? (
              <EmptyState
                icon={Activity}
                title="Belum ada riwayat eksekusi"
                description="Setiap kontak yang memicu workflow ini akan dicatat lengkap dengan jadwal dan status per langkah."
              />
            ) : (
              executions.map((ex) => {
                const badge = EXEC_STATUS_STYLE[ex.status] ?? {
                  label: ex.status,
                  cls: 'bg-slate-100 text-slate-700',
                };
                const expanded = expandedExecId === ex.id;
                const stepsList = execStepsMap[ex.id] ?? [];
                return (
                  <div
                    key={ex.id}
                    className="rounded-xl border border-border bg-background p-3.5 text-xs"
                  >
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-bold text-foreground">
                            {ex.contactName || ex.contactPhone || 'Kontak'}
                          </span>
                          <span
                            className={`inline-flex rounded-full px-2 py-0.5 text-[10px] font-semibold ${badge.cls}`}
                          >
                            {badge.label}
                          </span>
                        </div>
                        <p className="mt-0.5 text-[11px] text-muted-foreground tabular-nums">
                          Mulai: {new Date(ex.startedAt).toLocaleString('id-ID')}
                          {ex.scheduledAt
                            ? ` • Jadwal berikut: ${new Date(ex.scheduledAt).toLocaleString('id-ID')}`
                            : ''}
                        </p>
                        {ex.exitReason && (
                          <p className="mt-1 text-[11px] font-medium text-indigo-700">
                            {ex.exitReason}
                          </p>
                        )}
                      </div>
                      <div className="flex items-center gap-1.5">
                        {(ex.status === 'waiting' || ex.status === 'queued') && workflow && (
                          <button
                            type="button"
                            onClick={() => void handleCancelExecution(workflow, ex)}
                            className="rounded-lg border border-rose-200 bg-rose-50 px-2 py-1 text-[11px] font-semibold text-rose-700 hover:bg-rose-100"
                          >
                            Batalkan
                          </button>
                        )}
                        {workflow && (
                          <button
                            type="button"
                            onClick={() => void toggleExpandExecution(workflow.id, ex.id)}
                            className="rounded-lg border border-border bg-card px-2 py-1 text-[11px] font-semibold text-foreground hover:bg-muted"
                          >
                            {expanded ? 'Tutup Detail' : 'Lihat Langkah'}
                          </button>
                        )}
                      </div>
                    </div>

                    {expanded && (
                      <div className="mt-3 space-y-1.5 border-t border-border pt-3">
                        {stepsList.length === 0 ? (
                          <p className="text-[11px] text-muted-foreground">
                            Belum ada detail langkah tercatat.
                          </p>
                        ) : (
                          stepsList.map((st) => {
                            const stBadge = EXEC_STATUS_STYLE[st.status] ?? {
                              label: st.status,
                              cls: 'bg-slate-100 text-slate-700',
                            };
                            const waitMeta = st.waitReason ? WAIT_REASON_LABELS[st.waitReason] : null;
                            return (
                              <div
                                key={st.id}
                                className="rounded-lg border border-border bg-card p-2.5"
                              >
                                <div className="flex flex-wrap items-center justify-between gap-2">
                                  <span className="font-semibold text-foreground">
                                    {st.stepLabel || st.stepType}
                                  </span>
                                  <div className="flex flex-wrap items-center gap-1">
                                    {waitMeta && st.status === 'waiting' && (
                                      <span
                                        className={`inline-flex rounded-full px-2 py-0.5 text-[10px] font-semibold ${waitMeta.cls}`}
                                      >
                                        {waitMeta.label}
                                      </span>
                                    )}
                                    <span
                                      className={`inline-flex rounded-full px-2 py-0.5 text-[10px] font-semibold ${stBadge.cls}`}
                                    >
                                      {stBadge.label}
                                    </span>
                                  </div>
                                </div>
                                <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[10px] text-muted-foreground tabular-nums">
                                  {st.scheduledAt && (
                                    <span>
                                      Jadwal: {new Date(st.scheduledAt).toLocaleString('id-ID')}
                                    </span>
                                  )}
                                  {st.executedAt && (
                                    <span>
                                      Eksekusi: {new Date(st.executedAt).toLocaleString('id-ID')}
                                    </span>
                                  )}
                                  {st.durationMs !== null && <span>{st.durationMs} ms</span>}
                                </div>
                                {st.errorMessage && (
                                  <p className="mt-1 text-[11px] text-rose-600">
                                    Error: {st.errorMessage}
                                  </p>
                                )}
                                {typeof st.outputSummary?.reason === 'string' && (
                                  <p className="mt-1 text-[11px] text-muted-foreground">
                                    Alasan: {st.outputSummary.reason}
                                  </p>
                                )}
                              </div>
                            );
                          })
                        )}
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </div>
        )}

        {auditTab === 'logs' &&
          (selectedLogs.length === 0 ? (
            <EmptyState
              icon={Activity}
              title="Belum ada ringkasan log"
              description="Ringkasan setiap eksekusi workflow akan muncul di sini."
            />
          ) : (
            <div className="space-y-2.5">
              {selectedLogs.map((log) => (
                <div
                  key={log.id}
                  className="rounded-xl border border-border bg-background p-3 text-xs"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-bold text-foreground">
                      {log.contactName || log.contactPhone || 'Kontak'}
                    </span>
                    <span className="text-[11px] text-muted-foreground tabular-nums">
                      {new Date(log.createdAt).toLocaleString('id-ID')}
                    </span>
                  </div>
                  <p className="mt-1 text-muted-foreground">{log.summary}</p>
                </div>
              ))}
            </div>
          ))}
      </div>
    </DetailDrawer>
  );
}
