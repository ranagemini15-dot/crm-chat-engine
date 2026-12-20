'use client';

import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import {
  ArrowDown,
  ArrowUp,
  CheckCircle2,
  ClipboardList,
  Copy,
  GitBranch,
  Lock,
  Pencil,
  Plus,
  Power,
  Search,
  ShieldCheck,
  Trash2,
  Workflow,
  X,
} from 'lucide-react';
import { AppShell } from '@/components/AppShell';
import { PasswordInput } from '@/components/PasswordInput';
import { useUiFeedback } from '@/components/UiFeedback';
import {
  DetailDrawer,
  EmptyState,
  PageHeader,
  SectionSkeleton,
  StatCard,
} from '@/components/shared';
import { apiFetch } from '@/lib/api';
import {
  createFlowAction,
  deleteFlowAction,
  duplicateFlowAction,
  listFlowsAction,
  listFlowSubmissionsAction,
  toggleFlowAction,
  updateFlowAction,
} from './actions';
import type { FlowStep, FlowStepFieldType, FlowSubmission, WaFlow } from './types';

const FIELD_TYPE_LABELS: Record<FlowStepFieldType, string> = {
  text: 'Teks',
  number: 'Angka',
  phone: 'No. HP',
  email: 'Email',
  date: 'Tanggal',
  select: 'Pilihan Ganda',
  buttons: 'Tombol Cepat (Buttons)',
  list: 'Daftar Pilihan (List)',
  update_contact: 'Otomatis: Perbarui Kontak',
  call_webhook: 'Otomatis: Panggil Webhook',
  assign_agent: 'Otomatis: Alihkan ke Agen/Tim',
};

const DEFAULT_STEPS: FlowStep[] = [
  {
    key: 'nama',
    label: 'Nama Lengkap',
    prompt: 'Boleh dibantu nama lengkap Kakak?',
    fieldType: 'text',
    required: true,
  },
  {
    key: 'produk',
    label: 'Pilihan Produk',
    prompt: 'Produk mana yang ingin Kakak pesan?',
    fieldType: 'select',
    options: ['Paket Reguler', 'Paket Hemat', 'Paket Reseller'],
    required: true,
  },
  {
    key: 'jumlah',
    label: 'Jumlah Pesanan',
    prompt: 'Berapa jumlah pcs yang ingin dipesan?',
    fieldType: 'number',
    required: true,
  },
];

export default function FlowsPage() {
  const { confirmDialog, toast } = useUiFeedback();
  const [flows, setFlows] = useState<WaFlow[]>([]);
  const [loading, setLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'active' | 'inactive'>('all');

  const [showBuilder, setShowBuilder] = useState(false);
  const [editingFlow, setEditingFlow] = useState<WaFlow | null>(null);

  const [selectedFlowForLogs, setSelectedFlowForLogs] = useState<WaFlow | null>(null);
  const [submissions, setSubmissions] = useState<FlowSubmission[]>([]);
  const [loadingSubs, setLoadingSubs] = useState(false);
  const [subSearch, setSubSearch] = useState('');

  // Form state
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [keywordsText, setKeywordsText] = useState('pesan, order, daftar');
  const [mode, setMode] = useState<'conversational' | 'native_cloud_flow'>('conversational');
  const [metaFlowId, setMetaFlowId] = useState('');
  const [createDeal, setCreateDeal] = useState(true);
  const [dealTitleTemplate, setDealTitleTemplate] = useState('Order dari {{name}}');
  const [autoTag, setAutoTag] = useState('Form-Selesai');
  const [isActive, setIsActive] = useState(true);
  const [completionMessage, setCompletionMessage] = useState(
    'Terima kasih Kak {{nama}}! Data pesanan Anda sudah kami terima dan tim kami akan segera memprosesnya.',
  );
  const [steps, setSteps] = useState<FlowStep[]>(DEFAULT_STEPS);
  const [authHeaderName, setAuthHeaderName] = useState('Authorization');
  const [authHeaderValue, setAuthHeaderValue] = useState('');
  const [clearWebhookSecrets, setClearWebhookSecrets] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const hasWebhookStep = steps.some((s) => s.fieldType === 'call_webhook');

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

  const filteredSubmissions = useMemo(() => {
    const q = subSearch.trim().toLowerCase();
    if (!q) return submissions;
    return submissions.filter(
      (s) =>
        (s.contactName ?? '').toLowerCase().includes(q) ||
        (s.contactPhone ?? '').toLowerCase().includes(q) ||
        JSON.stringify(s.answers).toLowerCase().includes(q),
    );
  }, [submissions, subSearch]);

  function openCreateBuilder() {
    setEditingFlow(null);
    setName('');
    setDescription('');
    setKeywordsText('pesan, order, daftar');
    setMode('conversational');
    setMetaFlowId('');
    setCreateDeal(true);
    setDealTitleTemplate('Order dari {{name}}');
    setAutoTag('Form-Selesai');
    setIsActive(true);
    setCompletionMessage(
      'Terima kasih Kak {{nama}}! Data pesanan Anda sudah kami terima dan tim kami akan segera memprosesnya.',
    );
    setSteps(DEFAULT_STEPS.map((s) => ({ ...s, options: s.options ? [...s.options] : undefined })));
    setAuthHeaderName('Authorization');
    setAuthHeaderValue('');
    setClearWebhookSecrets(false);
    setError('');
    setShowBuilder(true);
  }

  function openEditBuilder(flow: WaFlow) {
    setEditingFlow(flow);
    setName(flow.name);
    setDescription(flow.description ?? '');
    setKeywordsText((flow.triggerKeywords ?? []).join(', '));
    setMode(flow.mode);
    setMetaFlowId(flow.metaFlowId ?? '');
    setCreateDeal(flow.createDeal);
    setDealTitleTemplate(flow.dealTitleTemplate ?? 'Order dari {{name}}');
    setAutoTag(flow.autoTag ?? '');
    setIsActive(flow.isActive);
    setCompletionMessage(flow.completionMessage);
    setSteps(
      flow.steps?.length
        ? flow.steps.map((s) => ({ ...s, options: s.options ? [...s.options] : undefined }))
        : [{ key: 'field_1', label: 'Pertanyaan 1', prompt: '', fieldType: 'text', required: true }],
    );
    setAuthHeaderName('Authorization');
    setAuthHeaderValue('');
    setClearWebhookSecrets(false);
    setError('');
    setShowBuilder(true);
  }

  function addStep() {
    const num = steps.length + 1;
    setSteps([
      ...steps,
      {
        key: `field_${num}`,
        label: `Pertanyaan ${num}`,
        prompt: '',
        fieldType: 'text',
        required: true,
      },
    ]);
  }

  function updateStep(index: number, patch: Partial<FlowStep>) {
    setSteps((prev) => prev.map((s, idx) => (idx === index ? { ...s, ...patch } : s)));
  }

  function moveStep(index: number, direction: -1 | 1) {
    const target = index + direction;
    if (target < 0 || target >= steps.length) return;
    setSteps((prev) => {
      const next = [...prev];
      const temp = next[index];
      next[index] = next[target];
      next[target] = temp;
      return next;
    });
  }

  function removeStep(index: number) {
    if (steps.length <= 1) return;
    setSteps((prev) => prev.filter((_, idx) => idx !== index));
  }

  async function handleSaveFlow(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setError('');
    try {
      const triggerKeywords = keywordsText
        .split(',')
        .map((k) => k.trim())
        .filter(Boolean);

      const cleanedSteps = steps.map((s, idx) => {
        const needsOptions =
          s.fieldType === 'select' || s.fieldType === 'buttons' || s.fieldType === 'list';
        return {
          key: s.key.replace(/[^a-zA-Z0-9_]/g, '_') || `field_${idx + 1}`,
          label: s.label.trim(),
          prompt: s.prompt ?? '',
          fieldType: s.fieldType,
          required: Boolean(s.required),
          ...(needsOptions
            ? {
                options: (s.options ?? []).map((o) => o.trim()).filter(Boolean),
              }
            : {}),
          ...(s.validationHint?.trim() ? { validationHint: s.validationHint.trim() } : {}),
          ...(s.maxRetries ? { maxRetries: Number(s.maxRetries) } : {}),
          ...(s.fieldType === 'update_contact'
            ? { contactField: s.contactField ?? 'tag' }
            : {}),
          ...(s.fieldType === 'call_webhook'
            ? {
                webhookUrl: s.webhookUrl?.trim() || undefined,
                webhookMethod: s.webhookMethod ?? 'POST',
              }
            : {}),
          ...(s.fieldType === 'assign_agent'
            ? {
                assignTeam: s.assignTeam?.trim() || undefined,
                assignAgentId: s.assignAgentId?.trim() || undefined,
              }
            : {}),
        };
      });

      const payload: Record<string, unknown> = {
        name: name.trim(),
        description: description.trim() || null,
        triggerKeywords,
        mode,
        metaFlowId: mode === 'native_cloud_flow' ? metaFlowId.trim() || null : null,
        steps: cleanedSteps,
        completionMessage: completionMessage.trim(),
        createDeal,
        dealTitleTemplate: dealTitleTemplate.trim() || 'Order dari {{name}}',
        autoTag: autoTag.trim() || null,
        isActive,
      };

      if (clearWebhookSecrets) {
        payload.clearWebhookSecrets = true;
      } else if (hasWebhookStep && authHeaderValue.trim()) {
        payload.webhookSecrets = {
          authHeaderName: authHeaderName.trim() || 'Authorization',
          authHeaderValue: authHeaderValue.trim(),
        };
      }

      if (editingFlow) {
        const res = await updateFlowAction(editingFlow.id, payload);
        if (!res.ok) {
          if (res.fallbackToClient) {
            await apiFetch(`/flows/${editingFlow.id}`, {
              method: 'PATCH',
              body: JSON.stringify(payload),
            });
          } else {
            throw new Error(res.error);
          }
        }
        toast(`WhatsApp Flow "${name.trim()}" berhasil diperbarui.`, 'success');
      } else {
        const res = await createFlowAction(payload);
        if (!res.ok) {
          if (res.fallbackToClient) {
            await apiFetch('/flows', {
              method: 'POST',
              body: JSON.stringify(payload),
            });
          } else {
            throw new Error(res.error);
          }
        }
        toast(`WhatsApp Flow "${name.trim()}" berhasil dibuat.`, 'success');
      }

      setShowBuilder(false);
      setEditingFlow(null);
      await loadFlows();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal menyimpan WhatsApp Flow.');
    } finally {
      setSaving(false);
    }
  }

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
      toast(
        `Flow "${flow.name}" ${nextActive ? 'diaktifkan' : 'dinonaktifkan'}.`,
        'success',
      );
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
      toast(`Flow "${flow.name}" berhasil diduplikat (status nonaktif).`, 'success');
      await loadFlows();
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Gagal menduplikat flow.', 'error');
    }
  }

  async function openSubmissions(flow: WaFlow) {
    setSelectedFlowForLogs(flow);
    setSubSearch('');
    setLoadingSubs(true);
    try {
      const res = await listFlowSubmissionsAction(flow.id);
      if (res.ok) {
        setSubmissions(Array.isArray(res.data) ? res.data : []);
      } else if (res.fallbackToClient) {
        const data = await apiFetch<FlowSubmission[]>(`/flows/${flow.id}/submissions`);
        setSubmissions(Array.isArray(data) ? data : []);
      } else {
        setSubmissions([]);
        toast(res.error, 'error');
      }
    } catch (err) {
      setSubmissions([]);
      toast(err instanceof Error ? err.message : 'Gagal memuat data masuk.', 'error');
    } finally {
      setLoadingSubs(false);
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

  return (
    <AppShell title="WhatsApp Flows">
      <div className="space-y-6">
        <PageHeader
          title="WhatsApp Flows (Formulir Otomatis)"
          description="Kumpulkan data order, pendaftaran, dan survei langsung di chat WhatsApp — kompatibel dengan semua nomor (Scan QR & Cloud API)."
          icon={Workflow}
          actions={
            <>
              <Link
                href="/workflows"
                className="inline-flex items-center gap-2 rounded-lg border border-border bg-card px-3.5 py-2 text-sm font-medium text-foreground hover:bg-muted"
              >
                <GitBranch className="h-4 w-4 text-primary" strokeWidth={1.75} />
                Atur Follow-Up Otomatis
              </Link>
              <button
                type="button"
                onClick={openCreateBuilder}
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
            subtext="Seluruh pengisian pelanggan"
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
            onAction={flows.length === 0 ? openCreateBuilder : undefined}
          />
        ) : (
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
            {filteredFlows.map((flow) => (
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
                          {flow.mode === 'native_cloud_flow'
                            ? 'Native Cloud Flow'
                            : 'Formulir Chat'}
                        </span>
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
                        onClick={() => openEditBuilder(flow)}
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
                </div>

                <div className="mt-5 flex items-center justify-between border-t border-border pt-3">
                  <span className="text-xs font-semibold text-foreground tabular-nums">
                    {flow.submissionsCount} Pengisian
                  </span>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => openEditBuilder(flow)}
                      className="rounded-lg border border-border bg-background px-2.5 py-1.5 text-xs font-medium text-foreground hover:bg-muted"
                    >
                      Edit
                    </button>
                    <button
                      type="button"
                      onClick={() => void openSubmissions(flow)}
                      className="rounded-lg bg-primary/10 px-2.5 py-1.5 text-xs font-semibold text-primary hover:bg-primary/15"
                    >
                      Data Masuk
                    </button>
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Flow Builder Create / Edit Modal */}
      {showBuilder && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-[2px]">
          <div className="max-h-[92vh] w-full max-w-3xl overflow-y-auto rounded-2xl border border-border bg-card p-6 shadow-2xl">
            <div className="flex items-center justify-between border-b border-border pb-4">
              <div>
                <h3 className="font-heading text-lg font-bold text-foreground">
                  {editingFlow ? `Edit WhatsApp Flow` : 'Buat WhatsApp Flow Baru'}
                </h3>
                <p className="text-xs text-muted-foreground">
                  Susun pertanyaan berurutan atau aksi otomatis saat pelanggan mengirim kata kunci.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowBuilder(false)}
                className="rounded-lg p-1.5 text-muted-foreground hover:bg-muted hover:text-foreground"
              >
                <X className="h-5 w-5" strokeWidth={1.75} />
              </button>
            </div>

            <form onSubmit={handleSaveFlow} className="mt-4 space-y-4">
              {error && (
                <div className="rounded-lg bg-rose-50 px-3.5 py-2.5 text-xs font-medium text-rose-700 ring-1 ring-rose-600/15">
                  {error}
                </div>
              )}

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs font-semibold text-foreground">
                    Nama Formulir / Flow
                  </label>
                  <input
                    required
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="Contoh: Formulir Order Cepat"
                    className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm text-foreground outline-none focus:border-primary focus:ring-2 focus:ring-primary/20"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-foreground">
                    Kata Kunci Pemicu (pisahkan koma)
                  </label>
                  <input
                    value={keywordsText}
                    onChange={(e) => setKeywordsText(e.target.value)}
                    placeholder="pesan, order, daftar"
                    className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm text-foreground outline-none focus:border-primary focus:ring-2 focus:ring-primary/20"
                  />
                </div>
              </div>

              <div>
                <label className="mb-1 block text-xs font-semibold text-foreground">
                  Deskripsi Singkat (Opsional)
                </label>
                <input
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="Jelaskan tujuan formulir ini untuk tim internal..."
                  className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm text-foreground outline-none focus:border-primary focus:ring-2 focus:ring-primary/20"
                />
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <div>
                  <label className="mb-1 block text-xs font-semibold text-foreground">
                    Mode Pengiriman
                  </label>
                  <select
                    value={mode}
                    onChange={(e) => setMode(e.target.value as WaFlow['mode'])}
                    className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm text-foreground outline-none focus:border-primary"
                  >
                    <option value="conversational">Formulir Chat (Semua Nomor WA)</option>
                    <option value="native_cloud_flow">Native Meta Flow (Cloud API)</option>
                  </select>
                </div>
                {mode === 'native_cloud_flow' ? (
                  <div className="sm:col-span-2">
                    <label className="mb-1 block text-xs font-semibold text-foreground">
                      Meta Flow ID
                    </label>
                    <input
                      value={metaFlowId}
                      onChange={(e) => setMetaFlowId(e.target.value)}
                      placeholder="123456789012345"
                      className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm text-foreground outline-none focus:border-primary"
                    />
                  </div>
                ) : (
                  <>
                    <div>
                      <label className="mb-1 block text-xs font-semibold text-foreground">
                        Tag Otomatis Selesai
                      </label>
                      <input
                        value={autoTag}
                        onChange={(e) => setAutoTag(e.target.value)}
                        placeholder="Form-Selesai"
                        className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm text-foreground outline-none focus:border-primary"
                      />
                    </div>
                    <div className="flex items-end pb-1">
                      <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-medium text-foreground">
                        <input
                          type="checkbox"
                          checked={isActive}
                          onChange={(e) => setIsActive(e.target.checked)}
                          className="h-4 w-4 rounded border-border accent-primary"
                        />
                        Aktifkan Flow ini
                      </label>
                    </div>
                  </>
                )}
              </div>

              <div className="space-y-3 rounded-xl border border-border bg-muted/30 p-4">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold uppercase tracking-wide text-foreground">
                    Langkah Formulir ({steps.length})
                  </span>
                  <button
                    type="button"
                    onClick={addStep}
                    className="inline-flex items-center gap-1 rounded-lg bg-primary px-2.5 py-1.5 text-xs font-semibold text-primary-foreground hover:bg-primary-hover"
                  >
                    <Plus className="h-3.5 w-3.5" strokeWidth={1.75} />
                    Tambah Langkah
                  </button>
                </div>

                {steps.map((step, idx) => (
                  <div
                    key={idx}
                    className="space-y-2.5 rounded-xl border border-border bg-card p-3.5"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-bold text-primary">Langkah {idx + 1}</span>
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          disabled={idx === 0}
                          onClick={() => moveStep(idx, -1)}
                          title="Geser ke atas"
                          className="rounded p-1 text-muted-foreground hover:bg-muted disabled:opacity-30"
                        >
                          <ArrowUp className="h-3.5 w-3.5" strokeWidth={1.75} />
                        </button>
                        <button
                          type="button"
                          disabled={idx === steps.length - 1}
                          onClick={() => moveStep(idx, 1)}
                          title="Geser ke bawah"
                          className="rounded p-1 text-muted-foreground hover:bg-muted disabled:opacity-30"
                        >
                          <ArrowDown className="h-3.5 w-3.5" strokeWidth={1.75} />
                        </button>
                        {steps.length > 1 && (
                          <button
                            type="button"
                            onClick={() => removeStep(idx)}
                            className="ml-1 text-xs font-medium text-rose-600 hover:underline"
                          >
                            Hapus
                          </button>
                        )}
                      </div>
                    </div>

                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                      <input
                        required
                        value={step.key}
                        onChange={(e) => updateStep(idx, { key: e.target.value })}
                        placeholder="key (misal: nama)"
                        className="rounded-lg border border-border bg-background px-2.5 py-1.5 text-xs text-foreground"
                      />
                      <input
                        required
                        value={step.label}
                        onChange={(e) => updateStep(idx, { label: e.target.value })}
                        placeholder="Label (misal: Nama Lengkap)"
                        className="rounded-lg border border-border bg-background px-2.5 py-1.5 text-xs text-foreground"
                      />
                      <select
                        value={step.fieldType}
                        onChange={(e) =>
                          updateStep(idx, {
                            fieldType: e.target.value as FlowStepFieldType,
                          })
                        }
                        className="rounded-lg border border-border bg-background px-2 py-1.5 text-xs text-foreground"
                      >
                        {Object.entries(FIELD_TYPE_LABELS).map(([val, label]) => (
                          <option key={val} value={val}>
                            {label}
                          </option>
                        ))}
                      </select>
                    </div>

                    <input
                      required={
                        step.fieldType !== 'update_contact' &&
                        step.fieldType !== 'call_webhook' &&
                        step.fieldType !== 'assign_agent'
                      }
                      value={step.prompt}
                      onChange={(e) => updateStep(idx, { prompt: e.target.value })}
                      placeholder={
                        step.fieldType === 'update_contact'
                          ? 'Nilai yang disimpan (boleh pakai {{nama}}, misal: Lead-WA)'
                          : step.fieldType === 'assign_agent'
                            ? 'Alasan alih tugas (opsional)...'
                            : 'Pertanyaan yang dikirim bot ke pelanggan...'
                      }
                      className="w-full rounded-lg border border-border bg-background px-2.5 py-1.5 text-xs text-foreground"
                    />

                    {(step.fieldType === 'select' ||
                      step.fieldType === 'buttons' ||
                      step.fieldType === 'list') && (
                      <input
                        value={(step.options ?? []).join(', ')}
                        onChange={(e) =>
                          updateStep(idx, {
                            options: e.target.value.split(',').map((o) => o.trim()),
                          })
                        }
                        placeholder="Pilihan dipisah koma (misal: Paket A, Paket B, Paket C)"
                        className="w-full rounded-lg border border-border bg-background px-2.5 py-1.5 text-xs text-foreground"
                      />
                    )}

                    {step.fieldType === 'update_contact' && (
                      <select
                        value={step.contactField ?? 'tag'}
                        onChange={(e) =>
                          updateStep(idx, {
                            contactField: e.target.value as FlowStep['contactField'],
                          })
                        }
                        className="w-full rounded-lg border border-border bg-background px-2.5 py-1.5 text-xs text-foreground sm:w-1/2"
                      >
                        <option value="tag">Tambahkan Tag</option>
                        <option value="name">Perbarui Nama Kontak</option>
                        <option value="email">Perbarui Email</option>
                        <option value="companyName">Perbarui Nama Perusahaan</option>
                      </select>
                    )}

                    {step.fieldType === 'call_webhook' && (
                      <div className="grid grid-cols-1 gap-2 sm:grid-cols-4">
                        <select
                          value={step.webhookMethod ?? 'POST'}
                          onChange={(e) =>
                            updateStep(idx, {
                              webhookMethod: e.target.value as 'GET' | 'POST',
                            })
                          }
                          className="rounded-lg border border-border bg-background px-2.5 py-1.5 text-xs text-foreground"
                        >
                          <option value="POST">POST</option>
                          <option value="GET">GET</option>
                        </select>
                        <input
                          required
                          type="url"
                          value={step.webhookUrl ?? ''}
                          onChange={(e) => updateStep(idx, { webhookUrl: e.target.value })}
                          placeholder="https://erp-anda.com/api/flow-hook"
                          className="rounded-lg border border-border bg-background px-2.5 py-1.5 text-xs text-foreground sm:col-span-3"
                        />
                      </div>
                    )}

                    {step.fieldType === 'assign_agent' && (
                      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                        <input
                          value={step.assignTeam ?? ''}
                          onChange={(e) => updateStep(idx, { assignTeam: e.target.value })}
                          placeholder="Nama Tim (misal: Tim Sales)"
                          className="rounded-lg border border-border bg-background px-2.5 py-1.5 text-xs text-foreground"
                        />
                        <input
                          value={step.assignAgentId ?? ''}
                          onChange={(e) => updateStep(idx, { assignAgentId: e.target.value })}
                          placeholder="UUID Agen (opsional)"
                          className="rounded-lg border border-border bg-background px-2.5 py-1.5 text-xs text-foreground"
                        />
                      </div>
                    )}
                  </div>
                ))}
              </div>

              {hasWebhookStep && (
                <div className="space-y-2.5 rounded-xl border border-border bg-card p-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <Lock className="h-4 w-4 text-primary" strokeWidth={1.75} />
                      <span className="text-xs font-semibold text-foreground">
                        Kredensial Header Webhook (Terenkripsi AES-256-GCM)
                      </span>
                    </div>
                    {editingFlow?.hasWebhookSecrets && !clearWebhookSecrets && (
                      <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-semibold text-emerald-700 ring-1 ring-emerald-600/15">
                        Secret Tersimpan
                      </span>
                    )}
                  </div>
                  <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
                    <input
                      value={authHeaderName}
                      onChange={(e) => setAuthHeaderName(e.target.value)}
                      placeholder="Authorization / X-API-Key"
                      disabled={clearWebhookSecrets}
                      className="rounded-lg border border-border bg-background px-3 py-2 text-xs text-foreground disabled:opacity-50"
                    />
                    <div className="sm:col-span-2">
                      <PasswordInput
                        value={authHeaderValue}
                        onChange={(e) => {
                          setAuthHeaderValue(e.target.value);
                          if (e.target.value.trim()) setClearWebhookSecrets(false);
                        }}
                        placeholder={
                          editingFlow?.hasWebhookSecrets
                            ? 'Isi hanya jika ingin mengganti token tersimpan...'
                            : 'Bearer token_rahasia_erp_anda'
                        }
                        disabled={clearWebhookSecrets}
                        className="w-full rounded-lg border border-border bg-background px-3 py-2 text-xs text-foreground disabled:opacity-50"
                      />
                    </div>
                  </div>
                  {editingFlow?.hasWebhookSecrets && (
                    <button
                      type="button"
                      onClick={() => {
                        setClearWebhookSecrets((p) => !p);
                        setAuthHeaderValue('');
                      }}
                      className="text-[11px] font-semibold text-rose-600 hover:underline"
                    >
                      {clearWebhookSecrets ? 'Batalkan Hapus Secret' : 'Hapus Secret Tersimpan'}
                    </button>
                  )}
                </div>
              )}

              <div>
                <label className="mb-1 block text-xs font-semibold text-foreground">
                  Pesan Penutup Setelah Formulir Selesai
                </label>
                <textarea
                  rows={2}
                  value={completionMessage}
                  onChange={(e) => setCompletionMessage(e.target.value)}
                  className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm text-foreground outline-none focus:border-primary focus:ring-2 focus:ring-primary/20"
                />
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <label className="flex cursor-pointer items-center gap-2 text-xs font-medium text-foreground">
                  <input
                    type="checkbox"
                    checked={createDeal}
                    onChange={(e) => setCreateDeal(e.target.checked)}
                    className="h-4 w-4 rounded border-border accent-primary"
                  />
                  Otomatis buat kartu Deal baru di Sales Pipeline
                </label>
                {createDeal && (
                  <input
                    value={dealTitleTemplate}
                    onChange={(e) => setDealTitleTemplate(e.target.value)}
                    placeholder="Order dari {{name}}"
                    className="rounded-lg border border-border bg-background px-3 py-1.5 text-xs text-foreground outline-none focus:border-primary"
                  />
                )}
              </div>

              <div className="flex justify-end gap-2 border-t border-border pt-4">
                <button
                  type="button"
                  onClick={() => setShowBuilder(false)}
                  className="rounded-lg border border-border bg-background px-4 py-2 text-sm font-medium text-foreground hover:bg-muted"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground hover:bg-primary-hover disabled:opacity-50"
                >
                  {saving ? 'Menyimpan...' : editingFlow ? 'Simpan Perubahan' : 'Simpan Flow'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Submissions Drawer */}
      <DetailDrawer
        open={Boolean(selectedFlowForLogs)}
        onOpenChange={(open) => {
          if (!open) setSelectedFlowForLogs(null);
        }}
        title={`Data Masuk: ${selectedFlowForLogs?.name ?? ''}`}
        description="Riwayat jawaban pelanggan yang telah menyelesaikan formulir ini."
        className="sm:max-w-xl"
      >
        <div className="space-y-4">
          <div className="relative">
            <Search
              className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground"
              strokeWidth={1.75}
            />
            <input
              value={subSearch}
              onChange={(e) => setSubSearch(e.target.value)}
              placeholder="Cari nama, nomor HP, atau isi jawaban..."
              className="h-9 w-full rounded-lg border border-border bg-background pl-9 pr-3 text-xs text-foreground outline-none focus:border-primary"
            />
          </div>

          {loadingSubs ? (
            <SectionSkeleton variant="list" rows={4} />
          ) : filteredSubmissions.length === 0 ? (
            <EmptyState
              icon={ClipboardList}
              title="Belum ada data masuk"
              description="Pelanggan yang menyelesaikan formulir ini akan otomatis muncul di sini."
            />
          ) : (
            <div className="space-y-3">
              {filteredSubmissions.map((sub) => (
                <div key={sub.id} className="rounded-xl border border-border bg-background p-4">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-sm font-semibold text-foreground">
                      {sub.contactName || sub.contactPhone || 'Pelanggan'}
                    </span>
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
            </div>
          )}
        </div>
      </DetailDrawer>
    </AppShell>
  );
}
