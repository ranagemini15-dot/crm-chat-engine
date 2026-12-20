'use client';

import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import {
  Archive,
  CheckCircle2,
  ClipboardList,
  CloudUpload,
  Copy,
  GitBranch,
  KeyRound,
  Pencil,
  Plus,
  Power,
  Rocket,
  Search,
  ShieldCheck,
  Trash2,
  Workflow,
} from 'lucide-react';
import { AppShell } from '@/components/AppShell';
import { useUiFeedback } from '@/components/UiFeedback';
import {
  EmptyState,
  PageHeader,
  SectionSkeleton,
  StatCard,
  StatusBadge,
} from '@/components/shared';
import { apiFetch } from '@/lib/api';
import {
  deleteFlowAction,
  deprecateMetaFlowAction,
  duplicateFlowAction,
  listFlowsAction,
  publishMetaFlowAction,
  syncFlowToMetaAction,
  toggleFlowAction,
} from './actions';
import { FlowBuilderModal } from './components/FlowBuilderModal';
import { FlowSubmissionsDrawer } from './components/FlowSubmissionsDrawer';
import { MetaFlowsSettingsDrawer } from './components/MetaFlowsSettingsDrawer';
import type { MetaFlowStatus, WaFlow } from './types';

function metaStatusBadgeTone(status?: MetaFlowStatus) {
  if (status === 'PUBLISHED') return 'emerald' as const;
  if (status === 'DEPRECATED') return 'slate' as const;
  if (status === 'BLOCKED' || status === 'THROTTLED') return 'rose' as const;
  return 'amber' as const;
}

export default function FlowsPage() {
  const { confirmDialog, toast, alertDialog } = useUiFeedback();
  const [flows, setFlows] = useState<WaFlow[]>([]);
  const [loading, setLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'active' | 'inactive'>('all');

  const [showBuilder, setShowBuilder] = useState(false);
  const [editingFlow, setEditingFlow] = useState<WaFlow | null>(null);
  const [selectedFlowForLogs, setSelectedFlowForLogs] = useState<WaFlow | null>(null);
  const [showMetaSettings, setShowMetaSettings] = useState(false);
  const [metaBusyId, setMetaBusyId] = useState<string | null>(null);

  async function loadFlows() {
    setLoading(true);
    try {
      const res = await listFlowsAction();
      if (res.ok) {
        setFlows(Array.isArray(res.data) ? res.data : []);
      } else if (res.fallbackToClient) {
        const data = await apiFetch<WaFlow[]>('/flows');
        setFlows(Array.isArray(data) ? data : []);
      } else {
        toast(res.error, 'error');
      }
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Gagal memuat WhatsApp Flows.', 'error');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void loadFlows();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const filteredFlows = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return flows.filter((f) => {
      if (statusFilter === 'active' && !f.isActive) return false;
      if (statusFilter === 'inactive' && f.isActive) return false;
      if (!q) return true;
      return (
        f.name.toLowerCase().includes(q) ||
        (f.description ?? '').toLowerCase().includes(q) ||
        (f.triggerKeywords ?? []).some((k) => k.toLowerCase().includes(q))
      );
    });
  }, [flows, searchQuery, statusFilter]);

  const totalSubmissions = useMemo(
    () => flows.reduce((acc, f) => acc + (f.submissionsCount || 0), 0),
    [flows],
  );
  const activeCount = useMemo(() => flows.filter((f) => f.isActive).length, [flows]);

  async function handleToggle(flow: WaFlow) {
    try {
      const nextActive = !flow.isActive;
      const res = await toggleFlowAction(flow.id, nextActive);
      if (!res.ok) {
        if (res.fallbackToClient) {
          await apiFetch(`/flows/${flow.id}`, {
            method: 'PATCH',
            body: JSON.stringify({ isActive: nextActive }),
          });
        } else {
          throw new Error(res.error);
        }
      }
      toast(`Flow "${flow.name}" ${nextActive ? 'diaktifkan' : 'dinonaktifkan'}.`, 'success');
      await loadFlows();
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Gagal mengubah status flow.', 'error');
    }
  }

  async function handleDuplicate(flow: WaFlow) {
    try {
      const res = await duplicateFlowAction(flow.id);
      if (!res.ok) {
        if (res.fallbackToClient) {
          await apiFetch(`/flows/${flow.id}/duplicate`, { method: 'POST' });
        } else {
          throw new Error(res.error);
        }
      }
      toast(`Flow "${flow.name}" berhasil diduplikat (status Draft / nonaktif).`, 'success');
      await loadFlows();
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Gagal menduplikat flow.', 'error');
    }
  }

  async function handleDelete(flow: WaFlow) {
    const ok = await confirmDialog({
      title: 'Hapus WhatsApp Flow',
      message: `Hapus formulir "${flow.name}"? Data pengisian pelanggan yang sudah tersimpan tetap aman.`,
      confirmLabel: 'Hapus Flow',
    });
    if (!ok) return;
    try {
      const res = await deleteFlowAction(flow.id);
      if (!res.ok) {
        if (res.fallbackToClient) {
          await apiFetch(`/flows/${flow.id}`, { method: 'DELETE' });
        } else {
          throw new Error(res.error);
        }
      }
      toast('WhatsApp Flow berhasil dihapus.', 'success');
      await loadFlows();
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Gagal menghapus flow.', 'error');
    }
  }

  async function handleSyncToMeta(flow: WaFlow) {
    setMetaBusyId(flow.id);
    try {
      const baseUrl = typeof window !== 'undefined' ? window.location.origin : undefined;
      const res = await syncFlowToMetaAction(flow.id, baseUrl);
      if (!res.ok) {
        if (res.fallbackToClient) {
          await apiFetch(`/flows/${flow.id}/meta/sync`, {
            method: 'POST',
            body: JSON.stringify({ publicEndpointBaseUrl: baseUrl }),
          });
        } else {
          throw new Error(res.error);
        }
      }
      toast(`Flow "${flow.name}" berhasil disinkronkan ke Meta Graph API.`, 'success');
      await loadFlows();
    } catch (err) {
      void alertDialog({
        title: 'Gagal Sync ke Meta',
        message:
          err instanceof Error
            ? err.message
            : 'Periksa pengaturan WABA ID, Access Token, dan skema JSON flow.',
        variant: 'error',
      });
    } finally {
      setMetaBusyId(null);
    }
  }

  async function handlePublishMeta(flow: WaFlow) {
    const ok = await confirmDialog({
      title: 'Publish Flow ke Meta',
      message: `Setelah dipublish, skema JSON flow "${flow.name}" akan dikunci oleh Meta dan dapat langsung dikirim ke pelanggan WhatsApp Cloud API.`,
      confirmLabel: 'Ya, Publish',
      danger: false,
    });
    if (!ok) return;

    setMetaBusyId(flow.id);
    try {
      const res = await publishMetaFlowAction(flow.id);
      if (!res.ok) {
        if (res.fallbackToClient) {
          await apiFetch(`/flows/${flow.id}/meta/publish`, { method: 'POST' });
        } else {
          throw new Error(res.error);
        }
      }
      toast(`Flow "${flow.name}" berhasil dipublish di Meta!`, 'success');
      await loadFlows();
    } catch (err) {
      void alertDialog({
        title: 'Gagal Publish Flow',
        message: err instanceof Error ? err.message : 'Meta menolak proses publish.',
        variant: 'error',
      });
    } finally {
      setMetaBusyId(null);
    }
  }

  async function handleDeprecateMeta(flow: WaFlow) {
    const ok = await confirmDialog({
      title: 'Deprecate Flow di Meta',
      message: `Flow "${flow.name}" akan ditandai Deprecated di Meta dan dinonaktifkan dari pengiriman baru. Tindakan ini tidak dapat dibatalkan di Meta.`,
      confirmLabel: 'Ya, Deprecate',
      danger: true,
    });
    if (!ok) return;

    setMetaBusyId(flow.id);
    try {
      const res = await deprecateMetaFlowAction(flow.id);
      if (!res.ok) {
        if (res.fallbackToClient) {
          await apiFetch(`/flows/${flow.id}/meta/deprecate`, { method: 'POST' });
        } else {
          throw new Error(res.error);
        }
      }
      toast(`Flow "${flow.name}" telah di-deprecate.`, 'success');
      await loadFlows();
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Gagal men-deprecate flow.', 'error');
    } finally {
      setMetaBusyId(null);
    }
  }

  return (
    <AppShell title="WhatsApp Flows">
      <div className="space-y-6">
        <PageHeader
          title="WhatsApp Flows (Formulir Otomatis)"
          description="Kumpulkan data order, pendaftaran, dan survei langsung di chat WhatsApp — mendukung Formulir Chat (QR/Baileys) dan Native Meta Flows terenkripsi."
          icon={Workflow}
          actions={
            <>
              <button
                type="button"
                onClick={() => setShowMetaSettings(true)}
                className="inline-flex items-center gap-2 rounded-lg border border-border bg-card px-3.5 py-2 text-sm font-medium text-foreground hover:bg-muted"
              >
                <KeyRound className="h-4 w-4 text-primary" strokeWidth={1.75} />
                Enkripsi & Meta API
              </button>
              <Link
                href="/workflows"
                className="inline-flex items-center gap-2 rounded-lg border border-border bg-card px-3.5 py-2 text-sm font-medium text-foreground hover:bg-muted"
              >
                <GitBranch className="h-4 w-4 text-primary" strokeWidth={1.75} />
                Follow-Up Otomatis
              </Link>
              <button
                type="button"
                onClick={() => {
                  setEditingFlow(null);
                  setShowBuilder(true);
                }}
                className="inline-flex items-center gap-2 rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground shadow-sm hover:bg-primary-hover"
              >
                <Plus className="h-4 w-4" strokeWidth={1.75} />
                Buat Flow Baru
              </button>
            </>
          }
        />

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
          <StatCard
            label="Total Formulir Flow"
            value={flows.length}
            subtext="Formulir aktif & draft"
            icon={Workflow}
            accent="emerald"
          />
          <StatCard
            label="Flow Aktif"
            value={activeCount}
            subtext="Siap merespons kata kunci"
            icon={CheckCircle2}
            accent="sky"
          />
          <StatCard
            label="Total Data Masuk"
            value={totalSubmissions}
            subtext="Seluruh pengisian ter-deduplikasi"
            icon={ClipboardList}
            accent="indigo"
          />
        </div>

        {/* Search & Filter Bar */}
        <div className="flex flex-col gap-3 rounded-xl border border-border bg-card p-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="relative flex-1 sm:max-w-sm">
            <Search
              className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground"
              strokeWidth={1.75}
            />
            <input
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Cari nama flow atau kata kunci..."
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
          <SectionSkeleton variant="cards" rows={3} />
        ) : filteredFlows.length === 0 ? (
          <EmptyState
            icon={ClipboardList}
            title={flows.length === 0 ? 'Belum ada WhatsApp Flow' : 'Tidak ada Flow yang cocok'}
            description={
              flows.length === 0
                ? 'Buat formulir pemesanan, pendaftaran, atau survei pelanggan yang berjalan otomatis di chat WhatsApp.'
                : 'Coba ubah kata kunci pencarian atau filter status.'
            }
            actionLabel={flows.length === 0 ? '+ Buat Flow Pertama' : undefined}
            onAction={
              flows.length === 0
                ? () => {
                    setEditingFlow(null);
                    setShowBuilder(true);
                  }
                : undefined
            }
          />
        ) : (
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
            {filteredFlows.map((flow) => {
              const isNative = flow.mode === 'native_cloud_flow';
              const isBusy = metaBusyId === flow.id;
              return (
                <div
                  key={flow.id}
                  className="flex flex-col justify-between rounded-xl border border-border bg-card p-5 shadow-[0_1px_2px_rgba(15,23,42,0.04)]"
                >
                  <div>
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <h3 className="truncate font-heading font-bold text-foreground">
                          {flow.name}
                        </h3>
                        <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                          <span className="inline-flex rounded-full border border-border bg-muted px-2.5 py-0.5 text-[11px] font-medium text-muted-foreground">
                            {isNative ? 'Native Cloud Flow' : 'Formulir Chat'}
                          </span>
                          {isNative && (
                            <StatusBadge tone={metaStatusBadgeTone(flow.metaStatus)} dot>
                              {flow.metaStatus ?? 'DRAFT'}
                            </StatusBadge>
                          )}
                          {flow.hasWebhookSecrets && (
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
                          onClick={() => void handleToggle(flow)}
                          title={flow.isActive ? 'Nonaktifkan Flow' : 'Aktifkan Flow'}
                          className={`inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-semibold ${
                            flow.isActive
                              ? 'bg-emerald-50 text-emerald-700 ring-1 ring-emerald-600/15'
                              : 'bg-muted text-muted-foreground'
                          }`}
                        >
                          <Power className="h-3 w-3" strokeWidth={1.75} />
                          {flow.isActive ? 'Aktif' : 'Off'}
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setEditingFlow(flow);
                            setShowBuilder(true);
                          }}
                          title="Edit Flow"
                          className="rounded-lg p-1.5 text-muted-foreground hover:bg-muted hover:text-foreground"
                        >
                          <Pencil className="h-3.5 w-3.5" strokeWidth={1.75} />
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleDuplicate(flow)}
                          title="Duplikat Flow"
                          className="rounded-lg p-1.5 text-muted-foreground hover:bg-muted hover:text-foreground"
                        >
                          <Copy className="h-3.5 w-3.5" strokeWidth={1.75} />
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleDelete(flow)}
                          title="Hapus Flow"
                          className="rounded-lg p-1.5 text-muted-foreground hover:bg-rose-50 hover:text-rose-600"
                        >
                          <Trash2 className="h-3.5 w-3.5" strokeWidth={1.75} />
                        </button>
                      </div>
                    </div>

                    {flow.description && (
                      <p className="mt-2 line-clamp-2 text-xs text-muted-foreground">
                        {flow.description}
                      </p>
                    )}

                    <div className="mt-4 space-y-1.5 text-xs text-muted-foreground">
                      <div>
                        <span className="font-medium text-foreground">Kata Pemicu:</span>{' '}
                        {flow.triggerKeywords?.length > 0
                          ? flow.triggerKeywords.join(', ')
                          : 'Via Iklan CTWA'}
                      </div>
                      <div className="tabular-nums">
                        <span className="font-medium text-foreground">Jumlah Langkah:</span>{' '}
                        {flow.steps?.length ?? 0} langkah
                      </div>
                      <div className="flex items-center gap-1.5 text-emerald-700">
                        <CheckCircle2 className="h-3.5 w-3.5 shrink-0" strokeWidth={1.75} />
                        <span>
                          {flow.createDeal ? 'Otomatis buat Deal Pipeline' : 'Simpan ke Kontak'}
                          {flow.autoTag ? ` • Tag: ${flow.autoTag}` : ''}
                        </span>
                      </div>
                    </div>

                    {isNative && (
                      <div className="mt-3 flex flex-wrap gap-1.5 border-t border-border/70 pt-3">
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => void handleSyncToMeta(flow)}
                          className="inline-flex items-center gap-1 rounded-md border border-border bg-background px-2 py-1 text-[11px] font-semibold text-foreground hover:bg-muted disabled:opacity-50"
                        >
                          <CloudUpload className="h-3 w-3" strokeWidth={1.75} />
                          Sync Meta
                        </button>
                        {flow.metaFlowId && flow.metaStatus !== 'PUBLISHED' && flow.metaStatus !== 'DEPRECATED' && (
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => void handlePublishMeta(flow)}
                            className="inline-flex items-center gap-1 rounded-md bg-primary px-2 py-1 text-[11px] font-semibold text-primary-foreground hover:bg-primary-hover disabled:opacity-50"
                          >
                            <Rocket className="h-3 w-3" strokeWidth={1.75} />
                            Publish
                          </button>
                        )}
                        {flow.metaFlowId && flow.metaStatus === 'PUBLISHED' && (
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => void handleDeprecateMeta(flow)}
                            className="inline-flex items-center gap-1 rounded-md border border-rose-200 bg-rose-50 px-2 py-1 text-[11px] font-semibold text-rose-700 hover:bg-rose-100 disabled:opacity-50"
                          >
                            <Archive className="h-3 w-3" strokeWidth={1.75} />
                            Deprecate
                          </button>
                        )}
                      </div>
                    )}
                  </div>

                  <div className="mt-5 flex items-center justify-between border-t border-border pt-3">
                    <span className="text-xs font-semibold text-foreground tabular-nums">
                      {flow.submissionsCount} Pengisian
                    </span>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          setEditingFlow(flow);
                          setShowBuilder(true);
                        }}
                        className="rounded-lg border border-border bg-background px-2.5 py-1.5 text-xs font-medium text-foreground hover:bg-muted"
                      >
                        Edit
                      </button>
                      <button
                        type="button"
                        onClick={() => setSelectedFlowForLogs(flow)}
                        className="rounded-lg bg-primary/10 px-2.5 py-1.5 text-xs font-semibold text-primary hover:bg-primary/15"
                      >
                        Data Masuk
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      <FlowBuilderModal
        open={showBuilder}
        editingFlow={editingFlow}
        onClose={() => {
          setShowBuilder(false);
          setEditingFlow(null);
        }}
        onSaved={() => void loadFlows()}
      />

      <FlowSubmissionsDrawer
        flow={selectedFlowForLogs}
        onClose={() => setSelectedFlowForLogs(null)}
      />

      <MetaFlowsSettingsDrawer
        open={showMetaSettings}
        onOpenChange={setShowMetaSettings}
      />
    </AppShell>
  );
}
