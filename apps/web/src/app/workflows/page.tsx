'use client';

import { useEffect, useMemo, useState } from 'react';
import {
  Activity,
  Clock,
  Copy,
  GitBranch,
  KeyRound,
  Moon,
  Pencil,
  Play,
  Plus,
  Power,
  Search,
  ShieldCheck,
  StopCircle,
  Trash2,
  TrendingUp,
} from 'lucide-react';
import { AppShell } from '@/components/AppShell';
import { useUiFeedback } from '@/components/UiFeedback';
import {
  CopyableKeyChip,
  EmptyState,
  PageHeader,
  SectionSkeleton,
  StatCard,
} from '@/components/shared';
import { API_BASE_URL, apiFetch } from '@/lib/api';
import {
  deleteWorkflowAction,
  duplicateWorkflowAction,
  listWorkflowsAction,
  rotateWorkflowWebhookTokenAction,
  toggleWorkflowAction,
} from './actions';
import { WorkflowAuditDrawer } from './_components/WorkflowAuditDrawer';
import { WorkflowFormModal } from './_components/WorkflowFormModal';
import {
  ACTION_LABELS,
  formatActionSummary,
  TRIGGER_LABELS,
} from './_components/constants';
import type { AutomationWorkflow } from './types';

export default function WorkflowsPage() {
  const { confirmDialog, toast, alertDialog } = useUiFeedback();
  const [workflows, setWorkflows] = useState<AutomationWorkflow[]>([]);
  const [loading, setLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'active' | 'inactive'>('all');

  const [showModal, setShowModal] = useState(false);
  const [editingWorkflow, setEditingWorkflow] = useState<AutomationWorkflow | null>(null);
  const [auditWorkflow, setAuditWorkflow] = useState<AutomationWorkflow | null>(null);

  async function loadWorkflows() {
    setLoading(true);
    try {
      const res = await listWorkflowsAction();
      if (res.ok) {
        setWorkflows(Array.isArray(res.data) ? res.data : []);
      } else if (res.fallbackToClient) {
        const data = await apiFetch<AutomationWorkflow[]>('/workflows');
        setWorkflows(Array.isArray(data) ? data : []);
      } else {
        toast(res.error, 'error');
      }
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Gagal memuat daftar workflow.', 'error');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void loadWorkflows();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const filteredWorkflows = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return workflows.filter((wf) => {
      if (statusFilter === 'active' && !wf.isActive) return false;
      if (statusFilter === 'inactive' && wf.isActive) return false;
      if (!q) return true;
      return (
        wf.name.toLowerCase().includes(q) ||
        (wf.description ?? '').toLowerCase().includes(q) ||
        (TRIGGER_LABELS[wf.triggerType] ?? wf.triggerType).toLowerCase().includes(q)
      );
    });
  }, [workflows, searchQuery, statusFilter]);

  const totalRuns = useMemo(
    () => workflows.reduce((acc, w) => acc + (w.runsCount || 0), 0),
    [workflows],
  );
  const totalWaiting = useMemo(
    () => workflows.reduce((acc, w) => acc + (w.activeWaitingCount || 0), 0),
    [workflows],
  );
  const activeCount = useMemo(() => workflows.filter((w) => w.isActive).length, [workflows]);

  function openCreateModal() {
    setEditingWorkflow(null);
    setShowModal(true);
  }

  function openEditModal(wf: AutomationWorkflow) {
    setEditingWorkflow(wf);
    setShowModal(true);
  }

  async function handleModalSaved(
    saved: AutomationWorkflow | null,
    isEdit: boolean,
    wfName: string,
  ) {
    toast(
      `Workflow "${wfName}" berhasil ${isEdit ? 'diperbarui' : 'dibuat'}.`,
      'success',
    );
    setShowModal(false);
    setEditingWorkflow(null);
    await loadWorkflows();

    if (saved?.webhookTriggerToken) {
      await alertDialog({
        title: 'Token Webhook Trigger Siap Dipakai',
        message:
          'Simpan token ini sekarang karena hanya ditampilkan sekali. Kirimkan sebagai header X-Webhook-Token ke URL pemicu workflow.',
        detail: `${API_BASE_URL}/workflows/hooks/${saved.id}\nToken: ${saved.webhookTriggerToken}`,
        variant: 'info',
        confirmLabel: 'Sudah Saya Simpan',
      });
    }
  }

  async function toggleActive(wf: AutomationWorkflow) {
    try {
      const res = await toggleWorkflowAction(wf.id, !wf.isActive);
      if (!res.ok) {
        if (res.fallbackToClient) {
          await apiFetch(`/workflows/${wf.id}`, {
            method: 'PATCH',
            body: JSON.stringify({ isActive: !wf.isActive }),
          });
        } else {
          throw new Error(res.error);
        }
      }
      toast(
        `Workflow "${wf.name}" ${!wf.isActive ? 'diaktifkan' : 'dinonaktifkan'}.`,
        'success',
      );
      await loadWorkflows();
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Gagal mengubah status workflow.', 'error');
    }
  }

  async function handleDuplicate(wf: AutomationWorkflow) {
    try {
      const res = await duplicateWorkflowAction(wf.id);
      if (!res.ok) {
        if (res.fallbackToClient) {
          await apiFetch(`/workflows/${wf.id}/duplicate`, { method: 'POST' });
        } else {
          throw new Error(res.error);
        }
      }
      toast(`Workflow "${wf.name}" diduplikat (status nonaktif).`, 'success');
      await loadWorkflows();
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Gagal menduplikat workflow.', 'error');
    }
  }

  async function handleRotateToken(wf: AutomationWorkflow) {
    const ok = await confirmDialog({
      title: 'Reset Token Webhook',
      message: `Token lama untuk "${wf.name}" akan langsung tidak berlaku. Buat token baru sekarang?`,
      confirmLabel: 'Reset Token',
      danger: false,
    });
    if (!ok) return;
    try {
      let data: { webhookTriggerToken: string };
      const res = await rotateWorkflowWebhookTokenAction(wf.id);
      if (res.ok) {
        data = res.data;
      } else if (res.fallbackToClient) {
        data = await apiFetch(`/workflows/${wf.id}/rotate-webhook-token`, { method: 'POST' });
      } else {
        throw new Error(res.error);
      }
      await alertDialog({
        title: 'Token Baru Berhasil Dibuat',
        message: 'Salin dan perbarui token ini di aplikasi/ERP eksternal Anda.',
        detail: `${API_BASE_URL}/workflows/hooks/${wf.id}\nToken: ${data.webhookTriggerToken}`,
        variant: 'success',
        confirmLabel: 'Mengerti',
      });
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Gagal mereset token.', 'error');
    }
  }

  async function handleDelete(wf: AutomationWorkflow) {
    const ok = await confirmDialog({
      title: 'Hapus Automasi Workflow',
      message: `Hapus workflow "${wf.name}"? Semua jadwal follow-up yang sedang menunggu akan otomatis dibatalkan.`,
      confirmLabel: 'Hapus Workflow',
    });
    if (!ok) return;
    try {
      const res = await deleteWorkflowAction(wf.id);
      if (!res.ok) {
        if (res.fallbackToClient) {
          await apiFetch(`/workflows/${wf.id}`, { method: 'DELETE' });
        } else {
          throw new Error(res.error);
        }
      }
      toast('Workflow berhasil dihapus.', 'success');
      await loadWorkflows();
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Gagal menghapus workflow.', 'error');
    }
  }

  return (
    <AppShell title="Automasi Workflow">
      <div className="space-y-6">
        <PageHeader
          title="Automasi Workflow & Follow-Up Otomatis"
          description="Alur Trigger → Jeda Persisten → Quiet Hours → Aksi dengan auto-stop real-time (balas chat, bayar lunas, Opt-Out) dan antrean anti-ban terpusat."
          icon={GitBranch}
          actions={
            <button
              type="button"
              onClick={openCreateModal}
              className="inline-flex items-center gap-2 rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground shadow-sm hover:bg-primary-hover"
            >
              <Plus className="h-4 w-4" strokeWidth={1.75} />
              Buat Workflow Baru
            </button>
          }
        />

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <StatCard
            label="Total Workflow"
            value={workflows.length}
            subtext="Aturan otomasi tersimpan"
            icon={GitBranch}
            accent="emerald"
          />
          <StatCard
            label="Workflow Aktif"
            value={activeCount}
            subtext="Berjalan otomatis"
            icon={Power}
            accent="sky"
          />
          <StatCard
            label="Total Eksekusi"
            value={totalRuns}
            subtext="Seluruh riwayat run"
            icon={Activity}
            accent="indigo"
          />
          <StatCard
            label="Menunggu Jadwal"
            value={totalWaiting}
            subtext="Tersimpan persisten di DB"
            icon={Clock}
            accent="amber"
          />
        </div>

        {/* Search & Status Filter */}
        <div className="flex flex-col gap-3 rounded-xl border border-border bg-card p-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="relative flex-1 sm:max-w-sm">
            <Search
              className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground"
              strokeWidth={1.75}
            />
            <input
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Cari nama workflow atau trigger..."
              className="h-9 w-full rounded-lg border border-border bg-background pl-9 pr-3 text-sm text-foreground outline-none focus:border-primary focus:ring-2 focus:ring-primary/20"
            />
          </div>
          <div className="flex items-center gap-1.5">
            {(['all', 'active', 'inactive'] as const).map((tab) => (
              <button
                key={tab}
                type="button"
                onClick={() => setStatusFilter(tab)}
                className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                  statusFilter === tab
                    ? 'bg-primary text-primary-foreground'
                    : 'bg-muted text-muted-foreground hover:text-foreground'
                }`}
              >
                {tab === 'all' ? 'Semua' : tab === 'active' ? 'Aktif' : 'Nonaktif'}
              </button>
            ))}
          </div>
        </div>

        {loading ? (
          <SectionSkeleton variant="cards" rows={4} />
        ) : filteredWorkflows.length === 0 ? (
          <EmptyState
            icon={GitBranch}
            title={
              workflows.length === 0 ? 'Belum ada Automasi Workflow' : 'Workflow tidak ditemukan'
            }
            description={
              workflows.length === 0
                ? 'Buat aturan follow-up, keranjang ditinggalkan, respons WhatsApp Flow, atau reward poin loyalty otomatis.'
                : 'Coba ubah kata kunci pencarian atau filter status.'
            }
            actionLabel={workflows.length === 0 ? '+ Buat Workflow Pertama' : undefined}
            onAction={workflows.length === 0 ? openCreateModal : undefined}
          />
        ) : (
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            {filteredWorkflows.map((wf) => {
              const hasDelay = (wf.actions ?? []).some((a) => a.type === 'delay');
              const exitCount = (wf.exitConditions ?? []).filter((c) => c.type !== 'on_opt_out').length;
              const hasQuietHours = wf.settings?.quietHours?.enabled === true;
              const convRate = wf.stats?.conversionRatePct ?? 0;

              return (
                <div
                  key={wf.id}
                  className="flex flex-col justify-between rounded-xl border border-border bg-card p-5 shadow-[0_1px_2px_rgba(15,23,42,0.04)]"
                >
                  <div>
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <h3 className="truncate font-heading font-bold text-foreground">
                          {wf.name}
                        </h3>
                        <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                          <span className="inline-flex rounded-full bg-primary/10 px-2.5 py-0.5 text-[11px] font-semibold text-primary">
                            {TRIGGER_LABELS[wf.triggerType] ?? wf.triggerType}
                          </span>
                          {hasDelay && (
                            <span className="inline-flex items-center gap-1 rounded-full bg-amber-50 px-2 py-0.5 text-[10px] font-semibold text-amber-700 ring-1 ring-amber-600/15">
                              <Clock className="h-3 w-3" strokeWidth={1.75} />
                              Drip Persisten
                            </span>
                          )}
                          {hasQuietHours && (
                            <span className="inline-flex items-center gap-1 rounded-full bg-sky-50 px-2 py-0.5 text-[10px] font-semibold text-sky-700 ring-1 ring-sky-600/15">
                              <Moon className="h-3 w-3" strokeWidth={1.75} />
                              Quiet Hours
                            </span>
                          )}
                          {exitCount > 0 && (
                            <span className="inline-flex items-center gap-1 rounded-full bg-indigo-50 px-2 py-0.5 text-[10px] font-semibold text-indigo-700 ring-1 ring-indigo-600/15">
                              <StopCircle className="h-3 w-3" strokeWidth={1.75} />
                              {exitCount} Auto-Stop
                            </span>
                          )}
                          {wf.hasWebhookSecrets && (
                            <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-semibold text-emerald-700 ring-1 ring-emerald-600/15">
                              <ShieldCheck className="h-3 w-3" strokeWidth={1.75} />
                              Secret Aman
                            </span>
                          )}
                        </div>
                      </div>
                      <div className="flex shrink-0 items-center gap-0.5">
                        <button
                          type="button"
                          onClick={() => void toggleActive(wf)}
                          className={`inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-semibold ${
                            wf.isActive
                              ? 'bg-emerald-50 text-emerald-700 ring-1 ring-emerald-600/15'
                              : 'bg-muted text-muted-foreground'
                          }`}
                        >
                          <Power className="h-3 w-3" strokeWidth={1.75} />
                          {wf.isActive ? 'Aktif' : 'Off'}
                        </button>
                        <button
                          type="button"
                          onClick={() => openEditModal(wf)}
                          title="Edit workflow"
                          className="rounded-lg p-1.5 text-muted-foreground hover:bg-muted hover:text-foreground"
                        >
                          <Pencil className="h-3.5 w-3.5" strokeWidth={1.75} />
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleDuplicate(wf)}
                          title="Duplikat workflow"
                          className="rounded-lg p-1.5 text-muted-foreground hover:bg-muted hover:text-foreground"
                        >
                          <Copy className="h-3.5 w-3.5" strokeWidth={1.75} />
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleDelete(wf)}
                          title="Hapus workflow"
                          className="rounded-lg p-1.5 text-muted-foreground hover:bg-rose-50 hover:text-rose-600"
                        >
                          <Trash2 className="h-3.5 w-3.5" strokeWidth={1.75} />
                        </button>
                      </div>
                    </div>

                    {wf.description && (
                      <p className="mt-2 text-xs text-muted-foreground">{wf.description}</p>
                    )}

                    {wf.triggerType === 'webhook_trigger' && (
                      <div className="mt-3 flex flex-wrap items-center gap-2 rounded-lg border border-border bg-muted/40 p-2.5">
                        <CopyableKeyChip
                          value={`${API_BASE_URL}/workflows/hooks/${wf.id}`}
                          label="URL"
                          masked={false}
                          onCopied={() => toast('URL Webhook berhasil disalin!', 'success')}
                        />
                        <button
                          type="button"
                          onClick={() => void handleRotateToken(wf)}
                          className="inline-flex items-center gap-1 rounded-lg border border-border bg-card px-2 py-1 text-[11px] font-semibold text-foreground hover:bg-muted"
                        >
                          <KeyRound className="h-3 w-3 text-primary" strokeWidth={1.75} />
                          Reset Token
                        </button>
                      </div>
                    )}

                    <div className="mt-4 space-y-1.5">
                      <p className="text-[11px] font-bold uppercase tracking-wide text-muted-foreground">
                        Alur Langkah ({wf.actions.length})
                      </p>
                      {wf.actions.map((act, i) => (
                        <div
                          key={act.id ?? i}
                          className="flex items-center gap-2 rounded-lg bg-muted/50 px-3 py-1.5 text-xs text-foreground"
                        >
                          {act.type === 'delay' ? (
                            <Clock className="h-3 w-3 shrink-0 text-amber-600" strokeWidth={1.75} />
                          ) : act.type === 'condition' ? (
                            <GitBranch
                              className="h-3 w-3 shrink-0 text-indigo-600"
                              strokeWidth={1.75}
                            />
                          ) : (
                            <Play className="h-3 w-3 shrink-0 text-primary" strokeWidth={1.75} />
                          )}
                          <span className="shrink-0 font-semibold">
                            {ACTION_LABELS[act.type] ?? act.type}
                          </span>
                          <span className="truncate text-muted-foreground">
                            {formatActionSummary(act)}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>

                  <div className="mt-5 flex items-center justify-between border-t border-border pt-3">
                    <div className="flex flex-wrap items-center gap-3 text-xs font-semibold text-muted-foreground tabular-nums">
                      <span className="inline-flex items-center gap-1">
                        <Activity className="h-3.5 w-3.5 text-primary" strokeWidth={1.75} />
                        {wf.runsCount}x
                      </span>
                      {(wf.stats?.totalEnrolled ?? 0) > 0 && (
                        <span className="inline-flex items-center gap-1 text-emerald-700">
                          <TrendingUp className="h-3.5 w-3.5" strokeWidth={1.75} />
                          {convRate}% goal
                        </span>
                      )}
                      {(wf.activeWaitingCount ?? 0) > 0 && (
                        <span className="inline-flex items-center gap-1 text-amber-700">
                          <Clock className="h-3.5 w-3.5" strokeWidth={1.75} />
                          {wf.activeWaitingCount} antre
                        </span>
                      )}
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => openEditModal(wf)}
                        className="rounded-lg border border-border bg-background px-2.5 py-1.5 text-xs font-medium text-foreground hover:bg-muted"
                      >
                        Edit
                      </button>
                      <button
                        type="button"
                        onClick={() => setAuditWorkflow(wf)}
                        className="rounded-lg bg-primary/10 px-2.5 py-1.5 text-xs font-semibold text-primary hover:bg-primary/15"
                      >
                        Audit &amp; Analitik
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      <WorkflowFormModal
        open={showModal}
        editingWorkflow={editingWorkflow}
        onClose={() => setShowModal(false)}
        onSaved={handleModalSaved}
      />

      <WorkflowAuditDrawer
        workflow={auditWorkflow}
        onClose={() => setAuditWorkflow(null)}
        onChanged={loadWorkflows}
      />
    </AppShell>
  );
}
