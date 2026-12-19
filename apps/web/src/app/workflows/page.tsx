'use client';

import { useEffect, useState } from 'react';
import {
  Activity,
  GitBranch,
  Play,
  Plus,
  Power,
  Trash2,
  X,
} from 'lucide-react';
import { AppShell } from '@/components/AppShell';
import { useUiFeedback } from '@/components/UiFeedback';
import { apiFetch } from '@/lib/api';

interface WorkflowAction {
  type:
    | 'add_tag'
    | 'set_ticket_priority'
    | 'assign_agent'
    | 'create_deal'
    | 'send_whatsapp'
    | 'call_webhook';
  config: Record<string, string>;
}

interface AutomationWorkflow {
  id: string;
  name: string;
  description: string | null;
  triggerType:
    | 'message_received'
    | 'keyword_match'
    | 'ctwa_lead'
    | 'flow_completed'
    | 'ticket_escalated';
  triggerConfig: Record<string, unknown>;
  actions: WorkflowAction[];
  runsCount: number;
  lastRunAt: string | null;
  isActive: boolean;
}

interface WorkflowLog {
  id: string;
  status: string;
  summary: string | null;
  createdAt: string;
  contactName: string | null;
  contactPhone: string | null;
}

const TRIGGER_LABELS: Record<string, string> = {
  message_received: 'Saat Pesan Masuk (Semua Chat)',
  keyword_match: 'Saat Pesan Mengandung Kata Kunci',
  ctwa_lead: 'Saat Lead Masuk dari Iklan CTWA',
  flow_completed: 'Saat Pelanggan Selesai Mengisi Flow',
  ticket_escalated: 'Saat Tiket Dialihkan ke Admin',
};

const ACTION_LABELS: Record<string, string> = {
  add_tag: 'Tambah Tag Kontak',
  set_ticket_priority: 'Ubah Prioritas Tiket',
  create_deal: 'Buat Kartu Deal di Pipeline',
  send_whatsapp: 'Kirim Pesan WA Otomatis',
  call_webhook: 'Panggil Webhook ERP/Eksternal',
};

export default function WorkflowsPage() {
  const { confirmDialog, toast } = useUiFeedback();
  const [workflows, setWorkflows] = useState<AutomationWorkflow[]>([]);
  const [loading, setLoading] = useState(true);
  const [showModal, setShowModal] = useState(false);
  const [selectedLogs, setSelectedLogs] = useState<WorkflowLog[]>([]);
  const [logsTitle, setLogsTitle] = useState<string | null>(null);

  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [triggerType, setTriggerType] =
    useState<AutomationWorkflow['triggerType']>('keyword_match');
  const [keywords, setKeywords] = useState('komplain, rusak, refund');
  const [actions, setActions] = useState<WorkflowAction[]>([
    { type: 'add_tag', config: { tag: 'Prioritas-Komplain' } },
    { type: 'set_ticket_priority', config: { priority: 'urgent' } },
  ]);
  const [saving, setSaving] = useState(false);

  async function loadWorkflows() {
    setLoading(true);
    try {
      const data = await apiFetch<AutomationWorkflow[]>('/workflows');
      setWorkflows(data ?? []);
    } catch {
      // handled
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void loadWorkflows();
  }, []);

  function addAction() {
    setActions([...actions, { type: 'add_tag', config: { tag: '' } }]);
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
    setSaving(true);
    try {
      const triggerConfig =
        triggerType === 'keyword_match'
          ? {
              keywords: keywords
                .split(',')
                .map((k) => k.trim())
                .filter(Boolean),
            }
          : {};

      await apiFetch('/workflows', {
        method: 'POST',
        body: JSON.stringify({
          name,
          description: description || null,
          triggerType,
          triggerConfig,
          actions,
          isActive: true,
        }),
      });
      setShowModal(false);
      setName('');
      setDescription('');
      await loadWorkflows();
    } finally {
      setSaving(false);
    }
  }

  async function toggleActive(wf: AutomationWorkflow) {
    await apiFetch(`/workflows/${wf.id}`, {
      method: 'PATCH',
      body: JSON.stringify({ isActive: !wf.isActive }),
    });
    await loadWorkflows();
  }

  async function handleDelete(id: string) {
    const ok = await confirmDialog({
      title: 'Hapus Automasi Workflow',
      message: 'Hapus aturan workflow ini?',
      confirmLabel: 'Hapus Workflow',
    });
    if (!ok) return;
    await apiFetch(`/workflows/${id}`, { method: 'DELETE' });
    toast('Workflow berhasil dihapus.', 'success');
    await loadWorkflows();
  }

  async function openLogs(wf: AutomationWorkflow) {
    setLogsTitle(wf.name);
    const data = await apiFetch<WorkflowLog[]>(`/workflows/${wf.id}/logs`);
    setSelectedLogs(data ?? []);
  }

  return (
    <AppShell
      title="Automasi Operasional & Workflow"
      action={
        <button
          onClick={() => setShowModal(true)}
          className="inline-flex items-center gap-2 rounded-xl bg-emerald-600 px-4 py-2.5 text-sm font-semibold text-white shadow-sm hover:bg-emerald-700"
        >
          <Plus className="h-4 w-4" />
          Buat Workflow Baru
        </button>
      }
    >
      <div className="space-y-6">
        <div className="rounded-2xl border border-blue-200/80 bg-blue-50/70 p-4 text-sm text-blue-900">
          <div className="flex items-start gap-3">
            <GitBranch className="mt-0.5 h-5 w-5 shrink-0 text-blue-600" />
            <div>
              <p className="font-semibold">
                Otomatisasi Alur Kerja Lintas Tim & Sistem (Trigger → Action)
              </p>
              <p className="mt-0.5 text-xs text-blue-800">
                Contoh: Jika pelanggan mengetik &ldquo;komplain&rdquo; atau &ldquo;rusak&rdquo;,
                otomatis beri tag <strong>Prioritas-Komplain</strong>, ubah prioritas tiket ke{' '}
                <strong>Urgent</strong>, dan kirim notifikasi ke Webhook tim Anda.
              </p>
            </div>
          </div>
        </div>

        {loading ? (
          <div className="rounded-2xl border border-slate-200 bg-white p-10 text-center text-sm text-slate-500">
            Memuat aturan workflow...
          </div>
        ) : workflows.length === 0 ? (
          <div className="rounded-2xl border border-slate-200 bg-white p-12 text-center">
            <GitBranch className="mx-auto h-10 w-10 text-slate-300" />
            <p className="mt-3 text-sm font-medium text-slate-700">
              Belum ada Automasi Workflow
            </p>
            <p className="mt-1 text-xs text-slate-500">
              Buat aturan otomatis pertama Anda untuk menghemat waktu tim Sales & CS.
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            {workflows.map((wf) => (
              <div
                key={wf.id}
                className="flex flex-col justify-between rounded-2xl border border-slate-200/80 bg-white p-5 shadow-sm"
              >
                <div>
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <h3 className="font-bold text-slate-900">{wf.name}</h3>
                      <span className="mt-1 inline-flex rounded-full bg-blue-50 px-2.5 py-0.5 text-[11px] font-semibold text-blue-700">
                        {TRIGGER_LABELS[wf.triggerType] ?? wf.triggerType}
                      </span>
                    </div>
                    <div className="flex items-center gap-1">
                      <button
                        onClick={() => toggleActive(wf)}
                        className={`rounded-lg px-2.5 py-1 text-xs font-semibold inline-flex items-center gap-1 ${
                          wf.isActive
                            ? 'bg-emerald-50 text-emerald-700'
                            : 'bg-slate-100 text-slate-500'
                        }`}
                      >
                        <Power className="h-3.5 w-3.5" />
                        {wf.isActive ? 'Aktif' : 'Nonaktif'}
                      </button>
                      <button
                        onClick={() => handleDelete(wf.id)}
                        className="rounded-lg p-1.5 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  </div>

                  {wf.description && (
                    <p className="mt-2 text-xs text-slate-500">{wf.description}</p>
                  )}

                  <div className="mt-4 space-y-1.5">
                    <p className="text-[11px] font-bold uppercase tracking-wide text-slate-400">
                      Aksi Otomatis ({wf.actions.length})
                    </p>
                    {wf.actions.map((act, i) => (
                      <div
                        key={i}
                        className="flex items-center gap-2 rounded-lg bg-slate-50 px-3 py-1.5 text-xs text-slate-700"
                      >
                        <Play className="h-3 w-3 text-blue-600" />
                        <span className="font-semibold">
                          {ACTION_LABELS[act.type] ?? act.type}
                        </span>
                        <span className="truncate text-slate-500">
                          {Object.values(act.config ?? {}).join(', ')}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>

                <div className="mt-5 flex items-center justify-between border-t border-slate-100 pt-3">
                  <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-600">
                    <Activity className="h-3.5 w-3.5 text-emerald-600" />
                    Dijalankan {wf.runsCount}x
                  </span>
                  <button
                    onClick={() => openLogs(wf)}
                    className="rounded-xl border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                  >
                    Lihat Log Eksekusi
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Create Workflow Modal */}
      {showModal && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-900/50 p-4">
          <div className="max-h-[90vh] w-full max-w-xl overflow-y-auto rounded-2xl bg-white p-6 shadow-xl">
            <div className="flex items-center justify-between border-b border-slate-200 pb-4">
              <h3 className="text-lg font-bold text-slate-900">Buat Automasi Workflow</h3>
              <button
                onClick={() => setShowModal(false)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <form onSubmit={handleSave} className="mt-4 space-y-4">
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  Nama Workflow
                </label>
                <input
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Contoh: Eskalasi Komplain Otomatis"
                  className="w-full rounded-xl border border-slate-200 px-3.5 py-2 text-sm outline-none focus:border-emerald-500"
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  Pemicu (Trigger)
                </label>
                <select
                  value={triggerType}
                  onChange={(e) =>
                    setTriggerType(e.target.value as AutomationWorkflow['triggerType'])
                  }
                  className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm outline-none focus:border-emerald-500"
                >
                  {Object.entries(TRIGGER_LABELS).map(([val, label]) => (
                    <option key={val} value={val}>
                      {label}
                    </option>
                  ))}
                </select>
              </div>

              {triggerType === 'keyword_match' && (
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-700">
                    Kata Kunci Pemicu (pisahkan koma)
                  </label>
                  <input
                    value={keywords}
                    onChange={(e) => setKeywords(e.target.value)}
                    className="w-full rounded-xl border border-slate-200 px-3.5 py-2 text-sm outline-none focus:border-emerald-500"
                  />
                </div>
              )}

              <div className="space-y-2.5 rounded-xl border border-slate-200 bg-slate-50/70 p-4">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold uppercase text-slate-700">
                    Aksi yang Dijalankan
                  </span>
                  <button
                    type="button"
                    onClick={addAction}
                    className="rounded-lg bg-emerald-600 px-2.5 py-1 text-xs font-semibold text-white hover:bg-emerald-700"
                  >
                    + Tambah Aksi
                  </button>
                </div>

                {actions.map((act, idx) => (
                  <div key={idx} className="rounded-xl border border-slate-200 bg-white p-3 space-y-2">
                    <div className="flex items-center justify-between">
                      <select
                        value={act.type}
                        onChange={(e) =>
                          updateAction(idx, {
                            type: e.target.value as WorkflowAction['type'],
                            config: {},
                          })
                        }
                        className="rounded-lg border border-slate-200 px-2.5 py-1 text-xs font-semibold"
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
                          className="text-xs text-rose-600 hover:underline"
                        >
                          Hapus
                        </button>
                      )}
                    </div>

                    {act.type === 'add_tag' && (
                      <input
                        required
                        value={act.config.tag || ''}
                        onChange={(e) => updateAction(idx, { config: { tag: e.target.value } })}
                        placeholder="Nama Tag (misal: VIP-Lead)"
                        className="w-full rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs"
                      />
                    )}
                    {act.type === 'set_ticket_priority' && (
                      <select
                        value={act.config.priority || 'high'}
                        onChange={(e) =>
                          updateAction(idx, { config: { priority: e.target.value } })
                        }
                        className="w-full rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs"
                      >
                        <option value="low">Rendah (Low)</option>
                        <option value="normal">Normal</option>
                        <option value="high">Tinggi (High)</option>
                        <option value="urgent">Mendesak (Urgent)</option>
                      </select>
                    )}
                    {act.type === 'create_deal' && (
                      <input
                        required
                        value={act.config.title || ''}
                        onChange={(e) => updateAction(idx, { config: { title: e.target.value } })}
                        placeholder="Judul Deal (misal: Prospek {{name}})"
                        className="w-full rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs"
                      />
                    )}
                    {act.type === 'send_whatsapp' && (
                      <textarea
                        required
                        rows={2}
                        value={act.config.message || ''}
                        onChange={(e) =>
                          updateAction(idx, { config: { message: e.target.value } })
                        }
                        placeholder="Pesan otomatis yang dikirim ke pelanggan..."
                        className="w-full rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs"
                      />
                    )}
                    {act.type === 'call_webhook' && (
                      <input
                        required
                        value={act.config.url || ''}
                        onChange={(e) => updateAction(idx, { config: { url: e.target.value } })}
                        placeholder="https://erp-anda.com/webhook/crm"
                        className="w-full rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs"
                      />
                    )}
                  </div>
                ))}
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowModal(false)}
                  className="rounded-xl border border-slate-200 px-4 py-2 text-sm font-medium text-slate-700"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="rounded-xl bg-emerald-600 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
                >
                  {saving ? 'Menyimpan...' : 'Simpan Workflow'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Logs Modal */}
      {logsTitle && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-900/50 p-4">
          <div className="max-h-[80vh] w-full max-w-xl overflow-y-auto rounded-2xl bg-white p-6 shadow-xl">
            <div className="flex items-center justify-between border-b border-slate-200 pb-4">
              <h3 className="text-lg font-bold text-slate-900">Log: {logsTitle}</h3>
              <button
                onClick={() => setLogsTitle(null)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            {selectedLogs.length === 0 ? (
              <p className="py-8 text-center text-sm text-slate-500">
                Belum ada riwayat eksekusi untuk workflow ini.
              </p>
            ) : (
              <div className="mt-4 space-y-2.5">
                {selectedLogs.map((log) => (
                  <div key={log.id} className="rounded-xl border border-slate-200 p-3 text-xs">
                    <div className="flex items-center justify-between">
                      <span className="font-bold text-slate-900">
                        {log.contactName || log.contactPhone || 'Kontak'}
                      </span>
                      <span className="text-slate-400">
                        {new Date(log.createdAt).toLocaleString('id-ID')}
                      </span>
                    </div>
                    <p className="mt-1 text-slate-600">{log.summary}</p>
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
