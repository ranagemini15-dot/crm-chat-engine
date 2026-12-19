'use client';

import { useEffect, useState } from 'react';
import {
  CheckCircle2,
  ClipboardList,
  Plus,
  Trash2,
  Workflow,
  X,
} from 'lucide-react';
import { AppShell } from '@/components/AppShell';
import { useUiFeedback } from '@/components/UiFeedback';
import { apiFetch } from '@/lib/api';

interface FlowStep {
  key: string;
  label: string;
  prompt: string;
  fieldType: 'text' | 'number' | 'phone' | 'select' | 'email' | 'date';
  options?: string[];
  required: boolean;
}

interface WaFlow {
  id: string;
  name: string;
  description: string | null;
  triggerKeywords: string[];
  mode: 'conversational' | 'native_cloud_flow';
  metaFlowId: string | null;
  steps: FlowStep[];
  completionMessage: string;
  createDeal: boolean;
  autoTag: string | null;
  submissionsCount: number;
  isActive: boolean;
}

interface FlowSubmission {
  id: string;
  answers: Record<string, string>;
  dealId: string | null;
  createdAt: string;
  contactName: string | null;
  contactPhone: string | null;
}

export default function FlowsPage() {
  const { confirmDialog, toast } = useUiFeedback();
  const [flows, setFlows] = useState<WaFlow[]>([]);
  const [loading, setLoading] = useState(true);
  const [showBuilder, setShowBuilder] = useState(false);
  const [selectedFlowForLogs, setSelectedFlowForLogs] = useState<WaFlow | null>(null);
  const [submissions, setSubmissions] = useState<FlowSubmission[]>([]);

  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [keywordsText, setKeywordsText] = useState('pesan, order, daftar');
  const [mode, setMode] = useState<'conversational' | 'native_cloud_flow'>('conversational');
  const [metaFlowId, setMetaFlowId] = useState('');
  const [createDeal, setCreateDeal] = useState(true);
  const [autoTag, setAutoTag] = useState('Form-Selesai');
  const [completionMessage, setCompletionMessage] = useState(
    'Terima kasih Kak {{nama}}! Data pesanan Anda sudah kami terima dan tim kami akan segera memprosesnya.',
  );
  const [steps, setSteps] = useState<FlowStep[]>([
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
  ]);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  async function loadFlows() {
    setLoading(true);
    try {
      const data = await apiFetch<WaFlow[]>('/flows');
      setFlows(data ?? []);
    } catch {
      // handled
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void loadFlows();
  }, []);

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

      await apiFetch('/flows', {
        method: 'POST',
        body: JSON.stringify({
          name,
          description: description || null,
          triggerKeywords,
          mode,
          metaFlowId: mode === 'native_cloud_flow' ? metaFlowId : null,
          steps: steps.map((s) => ({
            ...s,
            key: s.key.replace(/[^a-zA-Z0-9_]/g, '_') || 'field',
            options:
              s.fieldType === 'select'
                ? (s.options ?? []).map((o) => o.trim()).filter(Boolean)
                : undefined,
          })),
          completionMessage,
          createDeal,
          autoTag: autoTag.trim() || null,
        }),
      });
      setShowBuilder(false);
      setName('');
      setDescription('');
      await loadFlows();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal menyimpan WhatsApp Flow');
    } finally {
      setSaving(false);
    }
  }

  async function openSubmissions(flow: WaFlow) {
    setSelectedFlowForLogs(flow);
    const data = await apiFetch<FlowSubmission[]>(`/flows/${flow.id}/submissions`);
    setSubmissions(data ?? []);
  }

  async function handleDelete(id: string) {
    const ok = await confirmDialog({
      title: 'Hapus WhatsApp Flow',
      message: 'Hapus WhatsApp Flow ini? Data pengisian yang sudah tersimpan tetap aman.',
      confirmLabel: 'Hapus Flow',
    });
    if (!ok) return;
    await apiFetch(`/flows/${id}`, { method: 'DELETE' });
    toast('WhatsApp Flow berhasil dihapus.', 'success');
    await loadFlows();
  }

  return (
    <AppShell
      title="WhatsApp Flows (Formulir Otomatis)"
      action={
        <button
          onClick={() => setShowBuilder(true)}
          className="inline-flex items-center gap-2 rounded-xl bg-emerald-600 px-4 py-2.5 text-sm font-semibold text-white shadow-sm hover:bg-emerald-700"
        >
          <Plus className="h-4 w-4" />
          Buat Flow Baru
        </button>
      }
    >
      <div className="space-y-6">
        <div className="rounded-2xl border border-blue-200/80 bg-blue-50/70 p-4 text-sm text-blue-900">
          <div className="flex items-start gap-3">
            <Workflow className="mt-0.5 h-5 w-5 shrink-0 text-blue-600" />
            <div>
              <p className="font-semibold">
                Kumpulkan Data Order & Pendaftaran Otomatis via WhatsApp
              </p>
              <p className="mt-0.5 text-xs text-blue-800">
                Mode <strong>Formulir Chat Bertahap</strong> bekerja di semua nomor WA (termasuk
                Scan QR & Cloud API) tanpa biaya tambahan. Data yang diisi pelanggan otomatis
                tersimpan dan bisa langsung membuat Deal di Pipeline Sales.
              </p>
            </div>
          </div>
        </div>

        {loading ? (
          <div className="rounded-2xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-500">
            Memuat WhatsApp Flows...
          </div>
        ) : flows.length === 0 ? (
          <div className="rounded-2xl border border-slate-200 bg-white p-12 text-center">
            <ClipboardList className="mx-auto h-10 w-10 text-slate-300" />
            <p className="mt-3 text-sm font-medium text-slate-700">
              Belum ada WhatsApp Flow
            </p>
            <p className="mt-1 text-xs text-slate-500">
              Buat formulir pemesanan, pendaftaran, atau survei pelanggan yang berjalan otomatis di
              chat WhatsApp.
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
            {flows.map((flow) => (
              <div
                key={flow.id}
                className="flex flex-col justify-between rounded-2xl border border-slate-200/80 bg-white p-5 shadow-sm"
              >
                <div>
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <h3 className="font-bold text-slate-900">{flow.name}</h3>
                      <span className="mt-1 inline-flex rounded-full bg-blue-50 px-2.5 py-0.5 text-[11px] font-medium text-blue-700">
                        {flow.mode === 'native_cloud_flow'
                          ? 'Native Cloud Flow'
                          : 'Formulir Chat (Semua Nomor)'}
                      </span>
                    </div>
                    <button
                      onClick={() => handleDelete(flow.id)}
                      className="rounded-lg p-1.5 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>

                  {flow.description && (
                    <p className="mt-2 text-xs text-slate-500">{flow.description}</p>
                  )}

                  <div className="mt-4 space-y-1.5 text-xs text-slate-600">
                    <div>
                      <span className="font-medium text-slate-700">Kata Pemicu:</span>{' '}
                      {flow.triggerKeywords.length > 0
                        ? flow.triggerKeywords.join(', ')
                        : 'Via Iklan CTWA'}
                    </div>
                    <div>
                      <span className="font-medium text-slate-700">Jumlah Pertanyaan:</span>{' '}
                      {flow.steps.length} langkah
                    </div>
                    <div className="flex items-center gap-1 text-emerald-700">
                      <CheckCircle2 className="h-3.5 w-3.5" />
                      <span>
                        {flow.createDeal ? 'Otomatis buat Deal Pipeline' : 'Simpan ke Kontak'}
                      </span>
                    </div>
                  </div>
                </div>

                <div className="mt-5 flex items-center justify-between border-t border-slate-100 pt-3">
                  <span className="text-xs font-semibold text-slate-700">
                    {flow.submissionsCount} Pengisian
                  </span>
                  <button
                    onClick={() => openSubmissions(flow)}
                    className="rounded-xl border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                  >
                    Lihat Data Masuk
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Flow Builder Modal */}
      {showBuilder && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-900/50 p-4">
          <div className="max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-2xl bg-white p-6 shadow-xl">
            <div className="flex items-center justify-between border-b border-slate-200 pb-4">
              <h3 className="text-lg font-bold text-slate-900">Buat WhatsApp Flow Baru</h3>
              <button
                onClick={() => setShowBuilder(false)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <form onSubmit={handleSaveFlow} className="mt-4 space-y-4">
              {error && (
                <div className="rounded-xl bg-rose-50 px-3 py-2 text-xs font-medium text-rose-700">
                  {error}
                </div>
              )}

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-700">
                    Nama Formulir / Flow
                  </label>
                  <input
                    required
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="Contoh: Formulir Order Cepat"
                    className="w-full rounded-xl border border-slate-200 px-3.5 py-2 text-sm outline-none focus:border-emerald-500"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-700">
                    Kata Kunci Pemicu (pisahkan koma)
                  </label>
                  <input
                    value={keywordsText}
                    onChange={(e) => setKeywordsText(e.target.value)}
                    placeholder="pesan, order, daftar"
                    className="w-full rounded-xl border border-slate-200 px-3.5 py-2 text-sm outline-none focus:border-emerald-500"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-700">
                    Mode Pengiriman
                  </label>
                  <select
                    value={mode}
                    onChange={(e) => setMode(e.target.value as WaFlow['mode'])}
                    className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm outline-none focus:border-emerald-500"
                  >
                    <option value="conversational">
                      Formulir Chat Bertahap (Semua Nomor WA)
                    </option>
                    <option value="native_cloud_flow">
                      Native Meta Flow (Khusus Cloud API Resmi)
                    </option>
                  </select>
                </div>
                {mode === 'native_cloud_flow' ? (
                  <div>
                    <label className="mb-1 block text-xs font-semibold text-slate-700">
                      Meta Flow ID
                    </label>
                    <input
                      value={metaFlowId}
                      onChange={(e) => setMetaFlowId(e.target.value)}
                      placeholder="123456789012345"
                      className="w-full rounded-xl border border-slate-200 px-3.5 py-2 text-sm outline-none focus:border-emerald-500"
                    />
                  </div>
                ) : (
                  <div>
                    <label className="mb-1 block text-xs font-semibold text-slate-700">
                      Tag Otomatis Setelah Selesai
                    </label>
                    <input
                      value={autoTag}
                      onChange={(e) => setAutoTag(e.target.value)}
                      placeholder="Form-Selesai"
                      className="w-full rounded-xl border border-slate-200 px-3.5 py-2 text-sm outline-none focus:border-emerald-500"
                    />
                  </div>
                )}
              </div>

              <div className="space-y-3 rounded-xl border border-slate-200 bg-slate-50/70 p-4">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold uppercase tracking-wide text-slate-700">
                    Pertanyaan Formulir ({steps.length} Langkah)
                  </span>
                  <button
                    type="button"
                    onClick={addStep}
                    className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-2.5 py-1 text-xs font-semibold text-white hover:bg-emerald-700"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    Tambah Pertanyaan
                  </button>
                </div>

                {steps.map((step, idx) => (
                  <div key={idx} className="rounded-xl border border-slate-200 bg-white p-3 space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-bold text-blue-700">Langkah {idx + 1}</span>
                      {steps.length > 1 && (
                        <button
                          type="button"
                          onClick={() => removeStep(idx)}
                          className="text-xs text-rose-600 hover:underline"
                        >
                          Hapus
                        </button>
                      )}
                    </div>

                    <div className="grid grid-cols-3 gap-2">
                      <input
                        required
                        value={step.key}
                        onChange={(e) => updateStep(idx, { key: e.target.value })}
                        placeholder="key (misal: nama)"
                        className="rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs"
                      />
                      <input
                        required
                        value={step.label}
                        onChange={(e) => updateStep(idx, { label: e.target.value })}
                        placeholder="Label (misal: Nama Lengkap)"
                        className="rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs"
                      />
                      <select
                        value={step.fieldType}
                        onChange={(e) =>
                          updateStep(idx, {
                            fieldType: e.target.value as FlowStep['fieldType'],
                          })
                        }
                        className="rounded-lg border border-slate-200 px-2 py-1.5 text-xs"
                      >
                        <option value="text">Teks</option>
                        <option value="number">Angka</option>
                        <option value="select">Pilihan Ganda</option>
                        <option value="email">Email</option>
                        <option value="phone">No. HP</option>
                        <option value="date">Tanggal</option>
                      </select>
                    </div>

                    <input
                      required
                      value={step.prompt}
                      onChange={(e) => updateStep(idx, { prompt: e.target.value })}
                      placeholder="Pertanyaan yang dikirim bot ke pelanggan..."
                      className="w-full rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs"
                    />

                    {step.fieldType === 'select' && (
                      <input
                        value={(step.options ?? []).join(', ')}
                        onChange={(e) =>
                          updateStep(idx, {
                            options: e.target.value.split(',').map((o) => o.trim()),
                          })
                        }
                        placeholder="Pilihan dipisah koma (misal: Paket A, Paket B, Paket C)"
                        className="w-full rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs"
                      />
                    )}
                  </div>
                ))}
              </div>

              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  Pesan Penutup Setelah Formulir Selesai
                </label>
                <textarea
                  rows={2}
                  value={completionMessage}
                  onChange={(e) => setCompletionMessage(e.target.value)}
                  className="w-full rounded-xl border border-slate-200 px-3.5 py-2 text-sm outline-none focus:border-emerald-500"
                />
              </div>

              <label className="flex items-center gap-2 text-sm text-slate-700">
                <input
                  type="checkbox"
                  checked={createDeal}
                  onChange={(e) => setCreateDeal(e.target.checked)}
                  className="h-4 w-4 rounded border-slate-300 text-blue-600"
                />
                Otomatis buat kartu Deal baru di Sales Pipeline setelah form diisi
              </label>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowBuilder(false)}
                  className="rounded-xl border border-slate-200 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="rounded-xl bg-emerald-600 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
                >
                  {saving ? 'Menyimpan...' : 'Simpan Flow'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Submissions Modal */}
      {selectedFlowForLogs && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-900/50 p-4">
          <div className="max-h-[85vh] w-full max-w-2xl overflow-y-auto rounded-2xl bg-white p-6 shadow-xl">
            <div className="flex items-center justify-between border-b border-slate-200 pb-4">
              <h3 className="text-lg font-bold text-slate-900">
                Data Masuk: {selectedFlowForLogs.name}
              </h3>
              <button
                onClick={() => setSelectedFlowForLogs(null)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {submissions.length === 0 ? (
              <p className="py-8 text-center text-sm text-slate-500">
                Belum ada pelanggan yang mengisi formulir ini.
              </p>
            ) : (
              <div className="mt-4 space-y-3">
                {submissions.map((sub) => (
                  <div key={sub.id} className="rounded-xl border border-slate-200 p-4 text-sm">
                    <div className="flex items-center justify-between">
                      <span className="font-semibold text-slate-900">
                        {sub.contactName || sub.contactPhone || 'Pelanggan'}
                      </span>
                      <span className="text-xs text-slate-500">
                        {new Date(sub.createdAt).toLocaleString('id-ID')}
                      </span>
                    </div>
                    <div className="mt-2 grid grid-cols-2 gap-2 text-xs">
                      {Object.entries(sub.answers).map(([k, v]) => (
                        <div key={k} className="rounded-lg bg-slate-50 px-2.5 py-1.5">
                          <span className="font-medium text-slate-500">{k}:</span>{' '}
                          <span className="font-semibold text-slate-800">{v}</span>
                        </div>
                      ))}
                    </div>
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
