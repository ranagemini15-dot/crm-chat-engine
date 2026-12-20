'use client';

import { useEffect, useState } from 'react';
import {
  Activity,
  GitBranch,
  Lock,
  Pencil,
  Play,
  Plus,
  Power,
  ShieldCheck,
  Trash2,
  X,
} from 'lucide-react';
import { AppShell } from '@/components/AppShell';
import { PasswordInput } from '@/components/PasswordInput';
import { useUiFeedback } from '@/components/UiFeedback';
import { apiFetch } from '@/lib/api';

type WorkflowTriggerType =
  | 'message_received'
  | 'keyword_match'
  | 'first_greeting'
  | 'out_of_office'
  | 'ctwa_lead'
  | 'flow_completed'
  | 'ticket_escalated';

type WorkflowActionType =
  | 'add_tag'
  | 'update_contact_field'
  | 'set_ticket_priority'
  | 'assign_agent'
  | 'create_deal'
  | 'send_whatsapp'
  | 'call_webhook';

type KeywordMatchType = 'contains' | 'exact' | 'regex';

interface WorkflowAction {
  type: WorkflowActionType;
  config: Record<string, unknown>;
}

interface AutomationWorkflow {
  id: string;
  name: string;
  description: string | null;
  triggerType: WorkflowTriggerType;
  triggerConfig: Record<string, unknown>;
  actions: WorkflowAction[];
  runsCount: number;
  lastRunAt: string | null;
  isActive: boolean;
  hasWebhookSecrets?: boolean;
}

interface WorkflowLog {
  id: string;
  status: string;
  summary: string | null;
  createdAt: string;
  contactName: string | null;
  contactPhone: string | null;
}

const TRIGGER_LABELS: Record<WorkflowTriggerType, string> = {
  message_received: 'Saat Pesan Masuk (Semua Chat)',
  keyword_match: 'Saat Pesan Cocok Kata Kunci / Regex',
  first_greeting: 'Saat Pesan Pertama Kontak Baru (First Greeting)',
  out_of_office: 'Saat Chat Masuk di Luar Jam Kerja (OOO)',
  ctwa_lead: 'Saat Lead Masuk dari Iklan CTWA',
  flow_completed: 'Saat Pelanggan Selesai Mengisi Flow',
  ticket_escalated: 'Saat Tiket Dialihkan ke Admin',
};

const ACTION_LABELS: Record<WorkflowActionType, string> = {
  add_tag: 'Tambah Tag Kontak',
  update_contact_field: 'Perbarui Field Kontak',
  set_ticket_priority: 'Ubah Prioritas Tiket',
  assign_agent: 'Alihkan ke Agen / Tim (Hentikan Bot)',
  create_deal: 'Buat Kartu Deal di Pipeline',
  send_whatsapp: 'Kirim Pesan WA Otomatis',
  call_webhook: 'Panggil Webhook ERP/Eksternal',
};

const DEFAULT_ACTIONS: WorkflowAction[] = [
  { type: 'add_tag', config: { tag: 'Prioritas-Komplain' } },
  { type: 'set_ticket_priority', config: { priority: 'urgent' } },
];

function formatActionSummary(act: WorkflowAction): string {
  const cfg = act.config ?? {};
  if (act.type === 'add_tag') return String(cfg.tag ?? '');
  if (act.type === 'update_contact_field') {
    const field = String(cfg.field ?? '').trim();
    const val = String(cfg.value ?? '').trim();
    return field ? `${field} = ${val}` : val;
  }
  if (act.type === 'set_ticket_priority') return String(cfg.priority ?? 'high');
  if (act.type === 'assign_agent') {
    const team = String(cfg.team ?? '').trim();
    const agentId = String(cfg.agentId ?? '').trim();
    if (team) return `Tim: ${team}`;
    if (agentId) return `Agen: ${agentId.slice(0, 8)}`;
    return 'Antrean Open / Unassigned';
  }
  if (act.type === 'create_deal') {
    const title = String(cfg.title ?? '').trim();
    const stage = String(cfg.stage ?? '').trim();
    return stage ? `${title} (${stage})` : title;
  }
  if (act.type === 'send_whatsapp') return String(cfg.message ?? '').slice(0, 60);
  if (act.type === 'call_webhook') return String(cfg.url ?? '');
  return '';
}

function defaultConfigForAction(type: WorkflowActionType): Record<string, unknown> {
  if (type === 'add_tag') return { tag: '' };
  if (type === 'update_contact_field') return { field: 'name', value: '' };
  if (type === 'set_ticket_priority') return { priority: 'high' };
  if (type === 'assign_agent') return { team: '', agentId: '', notifyCustomer: true };
  if (type === 'create_deal') return { title: 'Prospek {{name}}', stage: 'qualified' };
  if (type === 'send_whatsapp') return { message: '' };
  if (type === 'call_webhook') return { url: '' };
  return {};
}

export default function WorkflowsPage() {
  const { confirmDialog, toast } = useUiFeedback();
  const [workflows, setWorkflows] = useState<AutomationWorkflow[]>([]);
  const [loading, setLoading] = useState(true);
  const [showModal, setShowModal] = useState(false);
  const [editingWorkflow, setEditingWorkflow] = useState<AutomationWorkflow | null>(null);
  const [selectedLogs, setSelectedLogs] = useState<WorkflowLog[]>([]);
  const [logsTitle, setLogsTitle] = useState<string | null>(null);

  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [triggerType, setTriggerType] = useState<WorkflowTriggerType>('keyword_match');
  const [matchType, setMatchType] = useState<KeywordMatchType>('contains');
  const [keywords, setKeywords] = useState('komplain, rusak, refund');
  const [actions, setActions] = useState<WorkflowAction[]>(DEFAULT_ACTIONS);
  const [authHeaderName, setAuthHeaderName] = useState('Authorization');
  const [authHeaderValue, setAuthHeaderValue] = useState('');
  const [clearWebhookSecrets, setClearWebhookSecrets] = useState(false);
  const [saving, setSaving] = useState(false);

  const hasWebhookAction = actions.some((a) => a.type === 'call_webhook');

  async function loadWorkflows() {
    setLoading(true);
    try {
      const data = await apiFetch<AutomationWorkflow[]>('/workflows');
      setWorkflows(Array.isArray(data) ? data : []);
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Gagal memuat daftar workflow.', 'info');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void loadWorkflows();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function openCreateModal() {
    setEditingWorkflow(null);
    setName('');
    setDescription('');
    setTriggerType('keyword_match');
    setMatchType('contains');
    setKeywords('komplain, rusak, refund');
    setActions(DEFAULT_ACTIONS.map((a) => ({ type: a.type, config: { ...a.config } })));
    setAuthHeaderName('Authorization');
    setAuthHeaderValue('');
    setClearWebhookSecrets(false);
    setShowModal(true);
  }

  function openEditModal(wf: AutomationWorkflow) {
    setEditingWorkflow(wf);
    setName(wf.name);
    setDescription(wf.description ?? '');
    setTriggerType(wf.triggerType);
    const tc = (wf.triggerConfig ?? {}) as Record<string, unknown>;
    const mt = String(tc.matchType ?? 'contains').toLowerCase();
    setMatchType(mt === 'exact' || mt === 'regex' ? mt : 'contains');
    const kwList = Array.isArray(tc.keywords)
      ? (tc.keywords as unknown[]).map((k) => String(k ?? '').trim()).filter(Boolean)
      : String(tc.keywords ?? '')
          .split(',')
          .map((k) => k.trim())
          .filter(Boolean);
    setKeywords(kwList.join(mt === 'regex' ? '\n' : ', '));
    setActions(
      wf.actions.length > 0
        ? wf.actions.map((a) => ({ type: a.type, config: { ...(a.config ?? {}) } }))
        : [{ type: 'add_tag', config: { tag: '' } }],
    );
    setAuthHeaderName('Authorization');
    setAuthHeaderValue('');
    setClearWebhookSecrets(false);
    setShowModal(true);
  }

  function addAction() {
    setActions((prev) => [...prev, { type: 'add_tag', config: { tag: '' } }]);
  }

  function updateAction(index: number, patch: Partial<WorkflowAction>) {
    setActions((prev) => prev.map((a, i) => (i === index ? { ...a, ...patch } : a)));
  }

  function removeAction(index: number) {
    if (actions.length <= 1) return;
    setActions((prev) => prev.filter((_, i) => i !== index));
  }

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();

    let triggerConfig: Record<string, unknown> = {};
    if (triggerType === 'keyword_match') {
      const parsedKeywords = (
        matchType === 'regex' ? keywords.split(/\r?\n/) : keywords.split(',')
      )
        .map((k) => k.trim())
        .filter(Boolean);

      if (parsedKeywords.length === 0) {
        toast('Isi minimal satu kata kunci atau pola pemicu.', 'info');
        return;
      }

      if (matchType === 'regex') {
        for (const pattern of parsedKeywords) {
          if (pattern.length > 120) {
            toast('Pola regex maksimal 120 karakter.', 'info');
            return;
          }
          if (/(\([^)]*[+*][^)]*\))[+*]/.test(pattern) || /\.\*\.\*/.test(pattern)) {
            toast(`Pola regex berisiko lambat (ReDoS): ${pattern}`, 'info');
            return;
          }
          try {
            new RegExp(pattern, 'i');
          } catch {
            toast(`Pola regex tidak valid: ${pattern}`, 'info');
            return;
          }
        }
      }

      triggerConfig = {
        matchType,
        keywords: parsedKeywords,
      };
    }

    const sanitizedActions = actions.map((act) => {
      if (act.type === 'assign_agent') {
        const cfg = act.config ?? {};
        return {
          type: act.type,
          config: {
            ...(String(cfg.team ?? '').trim() ? { team: String(cfg.team).trim() } : {}),
            ...(String(cfg.agentId ?? '').trim() ? { agentId: String(cfg.agentId).trim() } : {}),
            notifyCustomer: Boolean(cfg.notifyCustomer),
          },
        };
      }
      return act;
    });

    const payload: Record<string, unknown> = {
      name: name.trim(),
      description: description.trim() || null,
      triggerType,
      triggerConfig,
      actions: sanitizedActions,
      isActive: editingWorkflow ? editingWorkflow.isActive : true,
    };

    if (clearWebhookSecrets) {
      payload.clearWebhookSecrets = true;
    } else if (hasWebhookAction && authHeaderValue.trim()) {
      payload.webhookSecrets = {
        authHeaderName: authHeaderName.trim() || 'Authorization',
        authHeaderValue: authHeaderValue.trim(),
      };
    }

    setSaving(true);
    try {
      if (editingWorkflow) {
        await apiFetch(`/workflows/${editingWorkflow.id}`, {
          method: 'PATCH',
          body: JSON.stringify(payload),
        });
        toast(`Workflow "${name.trim()}" berhasil diperbarui.`, 'success');
      } else {
        await apiFetch('/workflows', {
          method: 'POST',
          body: JSON.stringify(payload),
        });
        toast(`Workflow "${name.trim()}" berhasil dibuat.`, 'success');
      }
      setShowModal(false);
      setEditingWorkflow(null);
      setAuthHeaderValue('');
      setClearWebhookSecrets(false);
      await loadWorkflows();
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Gagal menyimpan workflow.', 'info');
    } finally {
      setSaving(false);
    }
  }

  async function toggleActive(wf: AutomationWorkflow) {
    try {
      await apiFetch(`/workflows/${wf.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ isActive: !wf.isActive }),
      });
      toast(
        `Workflow "${wf.name}" ${!wf.isActive ? 'diaktifkan' : 'dinonaktifkan'}.`,
        'success',
      );
      await loadWorkflows();
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Gagal mengubah status workflow.', 'info');
    }
  }

  async function handleDelete(id: string) {
    const ok = await confirmDialog({
      title: 'Hapus Automasi Workflow',
      message: 'Hapus aturan workflow ini?',
      confirmLabel: 'Hapus Workflow',
    });
    if (!ok) return;
    try {
      await apiFetch(`/workflows/${id}`, { method: 'DELETE' });
      toast('Workflow berhasil dihapus.', 'success');
      await loadWorkflows();
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Gagal menghapus workflow.', 'info');
    }
  }

  async function openLogs(wf: AutomationWorkflow) {
    setLogsTitle(wf.name);
    try {
      const data = await apiFetch<WorkflowLog[]>(`/workflows/${wf.id}/logs`);
      setSelectedLogs(Array.isArray(data) ? data : []);
    } catch (err) {
      setSelectedLogs([]);
      toast(err instanceof Error ? err.message : 'Gagal memuat log eksekusi.', 'info');
    }
  }

  return (
    <AppShell
      title="Automasi Operasional & Workflow"
      action={
        <button
          onClick={openCreateModal}
          className="inline-flex items-center gap-2 rounded-xl bg-primary px-4 py-2.5 text-sm font-semibold text-primary-foreground shadow-sm hover:bg-primary-hover"
        >
          <Plus className="h-4 w-4" strokeWidth={1.75} />
          Buat Workflow Baru
        </button>
      }
    >
      <div className="space-y-6">
        <div className="rounded-2xl border border-border bg-card p-4 text-sm text-foreground">
          <div className="flex items-start gap-3">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary">
              <GitBranch className="h-4 w-4" strokeWidth={1.75} />
            </div>
            <div>
              <p className="font-semibold text-foreground">
                Otomatisasi Alur Kerja Lintas Tim &amp; Sistem (Trigger  Action)
              </p>
              <p className="mt-0.5 text-xs text-muted-foreground">
                Mendukung trigger <strong>First Greeting</strong>, <strong>Luar Jam Kerja (OOO)</strong>, pencocokan kata kunci <strong>Contains / Exact / Regex</strong>, aksi <strong>Perbarui Field Kontak</strong>, <strong>Alihkan ke Agen/Tim</strong> (otomatis menghentikan bot), serta <strong>Webhook ERP</strong> ber-secret terenkripsi AES-256-GCM.
              </p>
            </div>
          </div>
        </div>

        {loading ? (
          <div className="rounded-2xl border border-border bg-card p-10 text-center text-sm text-muted-foreground">
            Memuat aturan workflow...
          </div>
        ) : workflows.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-border bg-card p-12 text-center">
            <GitBranch className="mx-auto h-10 w-10 text-muted-foreground/50" strokeWidth={1.5} />
            <p className="mt-3 text-sm font-medium text-foreground">
              Belum ada Automasi Workflow
            </p>
            <p className="mt-1 text-xs text-muted-foreground">
              Buat aturan otomatis pertama Anda untuk menghemat waktu tim Sales &amp; CS.
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            {workflows.map((wf) => {
              const tc = (wf.triggerConfig ?? {}) as Record<string, unknown>;
              const wfMatchType = String(tc.matchType ?? 'contains').toLowerCase();
              const wfKeywords = Array.isArray(tc.keywords)
                ? (tc.keywords as unknown[]).map((k) => String(k ?? '').trim()).filter(Boolean)
                : [];
              return (
                <div
                  key={wf.id}
                  className="flex flex-col justify-between rounded-2xl border border-border bg-card p-5 shadow-sm"
                >
                  <div>
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <h3 className="truncate font-bold text-foreground">{wf.name}</h3>
                        <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                          <span className="inline-flex rounded-full border border-primary/20 bg-primary/10 px-2.5 py-0.5 text-[11px] font-semibold text-primary">
                            {TRIGGER_LABELS[wf.triggerType] ?? wf.triggerType}
                          </span>
                          {wf.triggerType === 'keyword_match' && (
                            <span
                              className={`inline-flex rounded-full border px-2 py-0.5 text-[10px] font-semibold ${
                                wfMatchType === 'regex'
                                  ? 'border-amber-200 bg-amber-50 text-amber-700 dark:border-amber-900/60 dark:bg-amber-950/40 dark:text-amber-300'
                                  : wfMatchType === 'exact'
                                    ? 'border-sky-200 bg-sky-50 text-sky-700 dark:border-sky-900/60 dark:bg-sky-950/40 dark:text-sky-300'
                                    : 'border-border bg-muted text-muted-foreground'
                              }`}
                            >
                              {wfMatchType === 'regex'
                                ? 'Regex'
                                : wfMatchType === 'exact'
                                  ? 'Exact'
                                  : 'Contains'}
                            </span>
                          )}
                          {wf.hasWebhookSecrets && (
                            <span className="inline-flex items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[10px] font-semibold text-emerald-700 dark:border-emerald-900/60 dark:bg-emerald-950/40 dark:text-emerald-300">
                              <ShieldCheck className="h-3 w-3" strokeWidth={1.75} />
                              Secret Terenkripsi
                            </span>
                          )}
                        </div>
                      </div>
                      <div className="flex shrink-0 items-center gap-1">
                        <button
                          onClick={() => void toggleActive(wf)}
                          className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-semibold ${
                            wf.isActive
                              ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300'
                              : 'bg-muted text-muted-foreground'
                          }`}
                        >
                          <Power className="h-3.5 w-3.5" strokeWidth={1.75} />
                          {wf.isActive ? 'Aktif' : 'Nonaktif'}
                        </button>
                        <button
                          onClick={() => openEditModal(wf)}
                          title="Edit workflow"
                          className="rounded-lg p-1.5 text-muted-foreground hover:bg-muted hover:text-foreground"
                        >
                          <Pencil className="h-4 w-4" strokeWidth={1.75} />
                        </button>
                        <button
                          onClick={() => void handleDelete(wf.id)}
                          title="Hapus workflow"
                          className="rounded-lg p-1.5 text-muted-foreground hover:bg-rose-50 hover:text-rose-600 dark:hover:bg-rose-950/40"
                        >
                          <Trash2 className="h-4 w-4" strokeWidth={1.75} />
                        </button>
                      </div>
                    </div>

                    {wf.description && (
                      <p className="mt-2 text-xs text-muted-foreground">{wf.description}</p>
                    )}

                    {wf.triggerType === 'keyword_match' && wfKeywords.length > 0 && (
                      <p className="mt-2 text-[11px] text-muted-foreground">
                        {wfMatchType === 'regex' ? 'Pola: ' : 'Kata kunci: '}
                        <span className={wfMatchType === 'regex' ? 'font-mono text-foreground' : 'text-foreground'}>
                          {wfKeywords.join(wfMatchType === 'regex' ? ' | ' : ', ')}
                        </span>
                      </p>
                    )}

                    <div className="mt-4 space-y-1.5">
                      <p className="text-[11px] font-bold uppercase tracking-wide text-muted-foreground">
                        Aksi Otomatis ({wf.actions.length})
                      </p>
                      {wf.actions.map((act, i) => (
                        <div
                          key={i}
                          className="flex items-center gap-2 rounded-lg bg-muted/60 px-3 py-1.5 text-xs text-foreground"
                        >
                          <Play className="h-3 w-3 shrink-0 text-primary" strokeWidth={1.75} />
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
                    <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-muted-foreground tabular-nums">
                      <Activity className="h-3.5 w-3.5 text-primary" strokeWidth={1.75} />
                      Dijalankan {wf.runsCount}x
                    </span>
                    <button
                      onClick={() => void openLogs(wf)}
                      className="rounded-xl border border-border bg-background px-3 py-1.5 text-xs font-semibold text-foreground hover:bg-muted"
                    >
                      Lihat Log Eksekusi
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Create / Edit Workflow Modal */}
      {showModal && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/50 p-4 backdrop-blur-sm">
          <div className="crm-modal-panel max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-2xl border border-border bg-card p-6 shadow-xl">
            <div className="flex items-center justify-between border-b border-border pb-4">
              <h3 className="text-lg font-bold text-foreground">
                {editingWorkflow ? 'Edit Automasi Workflow' : 'Buat Automasi Workflow'}
              </h3>
              <button
                type="button"
                onClick={() => setShowModal(false)}
                className="rounded-lg p-1 text-muted-foreground hover:bg-muted"
              >
                <X className="h-5 w-5" strokeWidth={1.75} />
              </button>
            </div>

            <form onSubmit={handleSave} className="mt-4 space-y-4">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs font-semibold text-foreground">
                    Nama Workflow
                  </label>
                  <input
                    required
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="Contoh: Eskalasi Komplain Otomatis"
                    className="w-full rounded-xl border border-border bg-background px-3.5 py-2 text-sm text-foreground outline-none focus:border-primary"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-foreground">
                    Deskripsi Singkat (Opsional)
                  </label>
                  <input
                    value={description}
                    onChange={(e) => setDescription(e.target.value)}
                    placeholder="Catatan fungsi aturan ini..."
                    className="w-full rounded-xl border border-border bg-background px-3.5 py-2 text-sm text-foreground outline-none focus:border-primary"
                  />
                </div>
              </div>

              <div>
                <label className="mb-1 block text-xs font-semibold text-foreground">
                  Pemicu (Trigger)
                </label>
                <select
                  value={triggerType}
                  onChange={(e) => setTriggerType(e.target.value as WorkflowTriggerType)}
                  className="w-full rounded-xl border border-border bg-background px-3 py-2 text-sm text-foreground outline-none focus:border-primary"
                >
                  {Object.entries(TRIGGER_LABELS).map(([val, label]) => (
                    <option key={val} value={val}>
                      {label}
                    </option>
                  ))}
                </select>
              </div>

              {triggerType === 'keyword_match' && (
                <div className="space-y-1.5 rounded-xl border border-border bg-muted/30 p-3.5">
                  <label className="block text-xs font-semibold text-foreground">
                    Mode &amp; Kata Kunci Pemicu
                  </label>
                  <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-4">
                    <select
                      aria-label="Mode pencocokan kata kunci workflow"
                      value={matchType}
                      onChange={(e) => setMatchType(e.target.value as KeywordMatchType)}
                      className="h-9 rounded-lg border border-border bg-background px-2.5 text-xs font-medium text-foreground focus:border-primary focus:outline-none"
                    >
                      <option value="contains">Contains</option>
                      <option value="exact">Exact</option>
                      <option value="regex">Regex (Aman)</option>
                    </select>
                    {matchType === 'regex' ? (
                      <textarea
                        required
                        rows={2}
                        value={keywords}
                        onChange={(e) => setKeywords(e.target.value)}
                        placeholder="Satu pola regex per baris (misal: \b(grosir|tender)\b)"
                        className="rounded-lg border border-border bg-background px-3 py-2 font-mono text-xs text-foreground outline-none focus:border-primary sm:col-span-3"
                      />
                    ) : (
                      <input
                        required
                        value={keywords}
                        onChange={(e) => setKeywords(e.target.value)}
                        placeholder={
                          matchType === 'exact'
                            ? 'Persis sama, pisahkan koma (misal: halo, menu, promo)'
                            : 'Kata kunci, pisahkan koma (misal: komplain, rusak, refund)'
                        }
                        className="h-9 rounded-lg border border-border bg-background px-3 text-xs text-foreground outline-none focus:border-primary sm:col-span-3"
                      />
                    )}
                  </div>
                  <p className="text-[11px] text-muted-foreground">
                    {matchType === 'regex'
                      ? 'Case-insensitive, 1 pola per baris agar koma di quantifier {2,5} aman. Maks. 120 karakter dan tanpa nested quantifier.'
                      : matchType === 'exact'
                        ? 'Cocok hanya jika seluruh isi pesan pelanggan sama persis.'
                        : 'Cocok jika pesan mengandung salah satu kata kunci di posisi mana pun.'}
                  </p>
                </div>
              )}

              <div className="space-y-2.5 rounded-xl border border-border bg-muted/30 p-4">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold uppercase text-foreground">
                    Aksi yang Dijalankan (Maks. 10)
                  </span>
                  <button
                    type="button"
                    disabled={actions.length >= 10}
                    onClick={addAction}
                    className="rounded-lg bg-primary px-2.5 py-1 text-xs font-semibold text-primary-foreground hover:bg-primary-hover disabled:opacity-50"
                  >
                    + Tambah Aksi
                  </button>
                </div>

                {actions.map((act, idx) => (
                  <div
                    key={idx}
                    className="space-y-2 rounded-xl border border-border bg-card p-3"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <select
                        value={act.type}
                        onChange={(e) => {
                          const nextType = e.target.value as WorkflowActionType;
                          updateAction(idx, {
                            type: nextType,
                            config: defaultConfigForAction(nextType),
                          });
                        }}
                        className="rounded-lg border border-border bg-background px-2.5 py-1 text-xs font-semibold text-foreground"
                      >
                        {Object.entries(ACTION_LABELS).map(([val, label]) => (
                          <option key={val} value={val}>
                            {label}
                          </option>
                        ))}
                      </select>
                      {actions.length > 1 && (
                        <button
                          type="button"
                          onClick={() => removeAction(idx)}
                          className="text-xs font-medium text-rose-600 hover:underline dark:text-rose-400"
                        >
                          Hapus
                        </button>
                      )}
                    </div>

                    {act.type === 'add_tag' && (
                      <input
                        required
                        value={String(act.config.tag ?? '')}
                        onChange={(e) => updateAction(idx, { config: { tag: e.target.value } })}
                        placeholder="Nama Tag (misal: VIP-Lead)"
                        className="w-full rounded-lg border border-border bg-background px-2.5 py-1.5 text-xs text-foreground"
                      />
                    )}

                    {act.type === 'update_contact_field' && (
                      <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                        <input
                          required
                          value={String(act.config.field ?? '')}
                          onChange={(e) =>
                            updateAction(idx, {
                              config: { ...act.config, field: e.target.value },
                            })
                          }
                          placeholder="Field (name / email / tag / custom)"
                          className="rounded-lg border border-border bg-background px-2.5 py-1.5 text-xs text-foreground"
                        />
                        <input
                          required
                          value={String(act.config.value ?? '')}
                          onChange={(e) =>
                            updateAction(idx, {
                              config: { ...act.config, value: e.target.value },
                            })
                          }
                          placeholder="Nilai baru (misal: whatsapp_inbound)"
                          className="rounded-lg border border-border bg-background px-2.5 py-1.5 text-xs text-foreground sm:col-span-2"
                        />
                      </div>
                    )}

                    {act.type === 'set_ticket_priority' && (
                      <select
                        value={String(act.config.priority ?? 'high')}
                        onChange={(e) =>
                          updateAction(idx, { config: { priority: e.target.value } })
                        }
                        className="w-full rounded-lg border border-border bg-background px-2.5 py-1.5 text-xs text-foreground"
                      >
                        <option value="low">Rendah (Low)</option>
                        <option value="normal">Normal</option>
                        <option value="high">Tinggi (High)</option>
                        <option value="urgent">Mendesak (Urgent)</option>
                      </select>
                    )}

                    {act.type === 'assign_agent' && (
                      <div className="space-y-2">
                        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                          <input
                            value={String(act.config.team ?? '')}
                            onChange={(e) =>
                              updateAction(idx, {
                                config: { ...act.config, team: e.target.value },
                              })
                            }
                            placeholder="Nama Tim (misal: Tim CS & Retur)"
                            className="rounded-lg border border-border bg-background px-2.5 py-1.5 text-xs text-foreground"
                          />
                          <input
                            value={String(act.config.agentId ?? '')}
                            onChange={(e) =>
                              updateAction(idx, {
                                config: { ...act.config, agentId: e.target.value },
                              })
                            }
                            placeholder="UUID Agen (opsional)"
                            className="rounded-lg border border-border bg-background px-2.5 py-1.5 text-xs text-foreground"
                          />
                        </div>
                        <label className="inline-flex items-center gap-2 text-[11px] text-muted-foreground cursor-pointer">
                          <input
                            type="checkbox"
                            checked={Boolean(act.config.notifyCustomer)}
                            onChange={(e) =>
                              updateAction(idx, {
                                config: { ...act.config, notifyCustomer: e.target.checked },
                              })
                            }
                            className="h-3.5 w-3.5 accent-primary"
                          />
                          Kirim notifikasi &ldquo;sedang disambungkan ke Admin&rdquo; ke pelanggan (bot langsung berhenti membalas)
                        </label>
                      </div>
                    )}

                    {act.type === 'create_deal' && (
                      <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                        <input
                          required
                          value={String(act.config.title ?? '')}
                          onChange={(e) =>
                            updateAction(idx, {
                              config: { ...act.config, title: e.target.value },
                            })
                          }
                          placeholder="Judul Deal (misal: Prospek {{name}})"
                          className="rounded-lg border border-border bg-background px-2.5 py-1.5 text-xs text-foreground sm:col-span-2"
                        />
                        <select
                          value={String(act.config.stage ?? 'new')}
                          onChange={(e) =>
                            updateAction(idx, {
                              config: { ...act.config, stage: e.target.value },
                            })
                          }
                          className="rounded-lg border border-border bg-background px-2.5 py-1.5 text-xs text-foreground"
                        >
                          <option value="new">New</option>
                          <option value="qualified">Qualified</option>
                          <option value="proposal">Proposal</option>
                          <option value="negotiation">Negotiation</option>
                        </select>
                      </div>
                    )}

                    {act.type === 'send_whatsapp' && (
                      <textarea
                        required
                        rows={2}
                        value={String(act.config.message ?? '')}
                        onChange={(e) =>
                          updateAction(idx, { config: { message: e.target.value } })
                        }
                        placeholder="Pesan otomatis yang dikirim ke pelanggan (mendukung {{name}})..."
                        className="w-full rounded-lg border border-border bg-background px-2.5 py-1.5 text-xs text-foreground"
                      />
                    )}

                    {act.type === 'call_webhook' && (
                      <input
                        required
                        type="url"
                        value={String(act.config.url ?? '')}
                        onChange={(e) => updateAction(idx, { config: { url: e.target.value } })}
                        placeholder="https://erp-anda.com/webhook/crm"
                        className="w-full rounded-lg border border-border bg-background px-2.5 py-1.5 text-xs text-foreground"
                      />
                    )}
                  </div>
                ))}
              </div>

              {hasWebhookAction && (
                <div className="space-y-2.5 rounded-xl border border-border bg-card p-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <Lock className="h-4 w-4 text-primary" strokeWidth={1.75} />
                      <span className="text-xs font-semibold text-foreground">
                        Kredensial Header Webhook (Terenkripsi AES-256-GCM)
                      </span>
                    </div>
                    {editingWorkflow?.hasWebhookSecrets && !clearWebhookSecrets && (
                      <span className="rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[10px] font-semibold text-emerald-700 dark:border-emerald-900/60 dark:bg-emerald-950/40 dark:text-emerald-300">
                        Secret Tersimpan
                      </span>
                    )}
                    {clearWebhookSecrets && (
                      <span className="rounded-full border border-amber-200 bg-amber-50 px-2 py-0.5 text-[10px] font-semibold text-amber-700">
                        Akan dihapus saat disimpan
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
                          editingWorkflow?.hasWebhookSecrets
                            ? 'Isi hanya jika ingin mengganti token tersimpan...'
                            : 'Bearer token_rahasia_erp_anda'
                        }
                        disabled={clearWebhookSecrets}
                        className="w-full rounded-lg border border-border bg-background px-3 py-2 text-xs text-foreground disabled:opacity-50"
                      />
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="text-[11px] text-muted-foreground">
                      Nilai secret tidak pernah dikirim kembali ke browser dan hanya didekripsi server saat memanggil webhook (SSRF-safe).
                    </p>
                    {editingWorkflow?.hasWebhookSecrets && (
                      <button
                        type="button"
                        onClick={() => {
                          setClearWebhookSecrets((prev) => !prev);
                          setAuthHeaderValue('');
                        }}
                        className="text-[11px] font-semibold text-rose-600 hover:underline dark:text-rose-400"
                      >
                        {clearWebhookSecrets ? 'Batalkan Hapus Secret' : 'Hapus Secret Tersimpan'}
                      </button>
                    )}
                  </div>
                </div>
              )}

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowModal(false)}
                  className="rounded-xl border border-border bg-background px-4 py-2 text-sm font-medium text-foreground hover:bg-muted"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="rounded-xl bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground hover:bg-primary-hover disabled:opacity-50"
                >
                  {saving ? 'Menyimpan...' : editingWorkflow ? 'Simpan Perubahan' : 'Simpan Workflow'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Logs Modal */}
      {logsTitle && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/50 p-4 backdrop-blur-sm">
          <div className="crm-modal-panel max-h-[80vh] w-full max-w-xl overflow-y-auto rounded-2xl border border-border bg-card p-6 shadow-xl">
            <div className="flex items-center justify-between border-b border-border pb-4">
              <h3 className="text-lg font-bold text-foreground">Log: {logsTitle}</h3>
              <button
                type="button"
                onClick={() => setLogsTitle(null)}
                className="rounded-lg p-1 text-muted-foreground hover:bg-muted"
              >
                <X className="h-5 w-5" strokeWidth={1.75} />
              </button>
            </div>
            {selectedLogs.length === 0 ? (
              <p className="py-8 text-center text-sm text-muted-foreground">
                Belum ada riwayat eksekusi untuk workflow ini.
              </p>
            ) : (
              <div className="mt-4 space-y-2.5">
                {selectedLogs.map((log) => (
                  <div
                    key={log.id}
                    className="rounded-xl border border-border bg-background p-3 text-xs"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-bold text-foreground">
                        {log.contactName || log.contactPhone || 'Kontak'}
                      </span>
                      <span className="text-muted-foreground tabular-nums">
                        {new Date(log.createdAt).toLocaleString('id-ID')}
                      </span>
                    </div>
                    <p className="mt-1 text-muted-foreground">{log.summary}</p>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </AppShell>
  );
}
