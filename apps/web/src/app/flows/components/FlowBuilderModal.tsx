'use client';

import { useEffect, useState } from 'react';
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  CheckCircle2,
  Code2,
  Lock,
  Plus,
  Sparkles,
  X,
} from 'lucide-react';
import { PasswordInput } from '@/components/PasswordInput';
import { useUiFeedback } from '@/components/UiFeedback';
import { apiFetch } from '@/lib/api';
import { createFlowAction, updateFlowAction, validateFlowJsonAction } from '../actions';
import type {
  FlowStep,
  FlowStepFieldType,
  MetaFlowValidationResult,
  WaFlow,
} from '../types';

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

const META_CATEGORIES = [
  'OTHER',
  'LEAD_GENERATION',
  'APPOINTMENT_BOOKING',
  'CONTACT_US',
  'CUSTOMER_SUPPORT',
  'SURVEY',
  'SIGN_UP',
];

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

export function FlowBuilderModal({
  open,
  editingFlow,
  onClose,
  onSaved,
}: {
  open: boolean;
  editingFlow: WaFlow | null;
  onClose: () => void;
  onSaved: () => void;
}) {
  const { toast } = useUiFeedback();
  const [builderTab, setBuilderTab] = useState<'steps' | 'json'>('steps');

  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [keywordsText, setKeywordsText] = useState('pesan, order, daftar');
  const [mode, setMode] = useState<'conversational' | 'native_cloud_flow'>('conversational');
  const [metaFlowId, setMetaFlowId] = useState('');
  const [metaCategory, setMetaCategory] = useState('OTHER');
  const [createDeal, setCreateDeal] = useState(true);
  const [dealTitleTemplate, setDealTitleTemplate] = useState('Order dari {{name}}');
  const [autoTag, setAutoTag] = useState('Form-Selesai');
  const [isActive, setIsActive] = useState(true);
  const [completionMessage, setCompletionMessage] = useState(
    'Terima kasih Kak {{nama}}! Data pesanan Anda sudah kami terima dan tim kami akan segera memprosesnya.',
  );
  const [steps, setSteps] = useState<FlowStep[]>(DEFAULT_STEPS);
  const [flowJsonText, setFlowJsonText] = useState('');
  const [validation, setValidation] = useState<MetaFlowValidationResult | null>(null);
  const [validating, setValidating] = useState(false);

  const [authHeaderName, setAuthHeaderName] = useState('Authorization');
  const [authHeaderValue, setAuthHeaderValue] = useState('');
  const [clearWebhookSecrets, setClearWebhookSecrets] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!open) return;
    setBuilderTab('steps');
    setError('');
    setValidation(null);
    setAuthHeaderName('Authorization');
    setAuthHeaderValue('');
    setClearWebhookSecrets(false);

    if (editingFlow) {
      setName(editingFlow.name);
      setDescription(editingFlow.description ?? '');
      setKeywordsText((editingFlow.triggerKeywords ?? []).join(', '));
      setMode(editingFlow.mode);
      setMetaFlowId(editingFlow.metaFlowId ?? '');
      setMetaCategory(editingFlow.metaCategories?.[0] ?? 'OTHER');
      setCreateDeal(editingFlow.createDeal);
      setDealTitleTemplate(editingFlow.dealTitleTemplate ?? 'Order dari {{name}}');
      setAutoTag(editingFlow.autoTag ?? '');
      setIsActive(editingFlow.isActive);
      setCompletionMessage(editingFlow.completionMessage);
      setSteps(
        editingFlow.steps?.length
          ? editingFlow.steps.map((s) => ({ ...s, options: s.options ? [...s.options] : undefined }))
          : [{ key: 'field_1', label: 'Pertanyaan 1', prompt: '', fieldType: 'text', required: true }],
      );
      setFlowJsonText(
        editingFlow.flowJson ? JSON.stringify(editingFlow.flowJson, null, 2) : '',
      );
    } else {
      setName('');
      setDescription('');
      setKeywordsText('pesan, order, daftar');
      setMode('conversational');
      setMetaFlowId('');
      setMetaCategory('OTHER');
      setCreateDeal(true);
      setDealTitleTemplate('Order dari {{name}}');
      setAutoTag('Form-Selesai');
      setIsActive(true);
      setCompletionMessage(
        'Terima kasih Kak {{nama}}! Data pesanan Anda sudah kami terima dan tim kami akan segera memprosesnya.',
      );
      setSteps(DEFAULT_STEPS.map((s) => ({ ...s, options: s.options ? [...s.options] : undefined })));
      setFlowJsonText('');
    }
  }, [open, editingFlow]);

  if (!open) return null;

  const hasWebhookStep = steps.some((s) => s.fieldType === 'call_webhook');

  function cleanSteps(): FlowStep[] {
    return steps.map((s, idx) => {
      const needsOptions =
        s.fieldType === 'select' || s.fieldType === 'buttons' || s.fieldType === 'list';
      return {
        key: s.key.replace(/[^a-zA-Z0-9_]/g, '_') || `field_${idx + 1}`,
        label: s.label.trim(),
        prompt: s.prompt ?? '',
        fieldType: s.fieldType,
        required: Boolean(s.required),
        ...(needsOptions
          ? { options: (s.options ?? []).map((o) => o.trim()).filter(Boolean) }
          : {}),
        ...(s.validationHint?.trim() ? { validationHint: s.validationHint.trim() } : {}),
        ...(s.maxRetries ? { maxRetries: Number(s.maxRetries) } : {}),
        ...(s.fieldType === 'update_contact' ? { contactField: s.contactField ?? 'tag' } : {}),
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

  async function runValidateOrGenerate(generateFromSteps: boolean) {
    setValidating(true);
    setError('');
    try {
      let body: {
        flowJson?: unknown;
        generateFromSteps?: boolean;
        flowName?: string;
        steps?: FlowStep[];
      };

      if (generateFromSteps) {
        body = {
          generateFromSteps: true,
          flowName: name.trim() || 'Formulir Pelanggan',
          steps: cleanSteps(),
        };
      } else {
        if (!flowJsonText.trim()) {
          throw new Error('Skema JSON masih kosong. Klik "Generate dari Langkah" terlebih dahulu.');
        }
        try {
          body = { flowJson: JSON.parse(flowJsonText) };
        } catch {
          throw new Error('Format JSON tidak valid. Periksa tanda kurung dan koma.');
        }
      }

      const res = await validateFlowJsonAction(body);
      let out: { flowJson: Record<string, unknown>; validation: MetaFlowValidationResult };
      if (res.ok) {
        out = res.data;
      } else if (res.fallbackToClient) {
        out = await apiFetch<{
          flowJson: Record<string, unknown>;
          validation: MetaFlowValidationResult;
        }>('/flows/validate-json', { method: 'POST', body: JSON.stringify(body) });
      } else {
        throw new Error(res.error);
      }

      if (generateFromSteps) {
        setFlowJsonText(JSON.stringify(out.flowJson, null, 2));
      }
      setValidation(out.validation);
      toast(
        out.validation.valid
          ? 'Skema Flow JSON lolos validasi Meta!'
          : `Ditemukan ${out.validation.errors.length} error pada skema JSON.`,
        out.validation.valid ? 'success' : 'error',
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal memvalidasi JSON.');
    } finally {
      setValidating(false);
    }
  }

  async function handleSaveFlow(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setError('');
    try {
      let parsedFlowJson: Record<string, unknown> | null | undefined = undefined;
      if (flowJsonText.trim()) {
        try {
          parsedFlowJson = JSON.parse(flowJsonText) as Record<string, unknown>;
        } catch {
          setBuilderTab('json');
          throw new Error('Format JSON pada tab Skema Meta Flow tidak valid.');
        }
      }

      const triggerKeywords = keywordsText
        .split(',')
        .map((k) => k.trim())
        .filter(Boolean);

      const payload: Record<string, unknown> = {
        name: name.trim(),
        description: description.trim() || null,
        triggerKeywords,
        mode,
        metaFlowId: mode === 'native_cloud_flow' ? metaFlowId.trim() || null : null,
        metaCategories: [metaCategory],
        ...(parsedFlowJson !== undefined ? { flowJson: parsedFlowJson } : {}),
        steps: cleanSteps(),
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
            await apiFetch('/flows', { method: 'POST', body: JSON.stringify(payload) });
          } else {
            throw new Error(res.error);
          }
        }
        toast(`WhatsApp Flow "${name.trim()}" berhasil dibuat.`, 'success');
      }

      onSaved();
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal menyimpan WhatsApp Flow.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-[2px]">
      <div className="max-h-[92vh] w-full max-w-3xl overflow-y-auto rounded-2xl border border-border bg-card p-6 shadow-2xl">
        <div className="flex items-center justify-between border-b border-border pb-4">
          <div>
            <h3 className="font-heading text-lg font-bold text-foreground">
              {editingFlow ? 'Edit WhatsApp Flow' : 'Buat WhatsApp Flow Baru'}
            </h3>
            <p className="text-xs text-muted-foreground">
              Susun langkah chat otomatis atau skema layar resmi Meta Cloud API.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-muted-foreground hover:bg-muted hover:text-foreground"
            aria-label="Tutup builder"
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
              <>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-foreground">
                    Meta Flow ID (Opsional)
                  </label>
                  <input
                    value={metaFlowId}
                    onChange={(e) => setMetaFlowId(e.target.value)}
                    placeholder="Terisi otomatis saat Sync"
                    className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm text-foreground outline-none focus:border-primary"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-foreground">
                    Kategori Meta
                  </label>
                  <select
                    value={metaCategory}
                    onChange={(e) => setMetaCategory(e.target.value)}
                    className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm text-foreground outline-none focus:border-primary"
                  >
                    {META_CATEGORIES.map((cat) => (
                      <option key={cat} value={cat}>
                        {cat}
                      </option>
                    ))}
                  </select>
                </div>
              </>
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

          {/* Sub-tabs: Steps vs Meta Flow JSON */}
          <div className="flex items-center gap-1 border-b border-border">
            <button
              type="button"
              onClick={() => setBuilderTab('steps')}
              className={`border-b-2 px-3 py-2 text-xs font-semibold transition ${
                builderTab === 'steps'
                  ? 'border-primary text-primary'
                  : 'border-transparent text-muted-foreground hover:text-foreground'
              }`}
            >
              Langkah Formulir ({steps.length})
            </button>
            <button
              type="button"
              onClick={() => setBuilderTab('json')}
              className={`inline-flex items-center gap-1.5 border-b-2 px-3 py-2 text-xs font-semibold transition ${
                builderTab === 'json'
                  ? 'border-primary text-primary'
                  : 'border-transparent text-muted-foreground hover:text-foreground'
              }`}
            >
              <Code2 className="h-3.5 w-3.5" strokeWidth={1.75} />
              Skema JSON Meta Flow
            </button>
          </div>

          {builderTab === 'steps' ? (
            <div className="space-y-3 rounded-xl border border-border bg-muted/30 p-4">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold uppercase tracking-wide text-foreground">
                  Daftar Pertanyaan & Aksi ({steps.length})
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
                <div key={idx} className="space-y-2.5 rounded-xl border border-border bg-card p-3.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-bold text-primary">Langkah {idx + 1}</span>
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        disabled={idx === 0}
                        onClick={() => moveStep(idx, -1)}
                        className="rounded p-1 text-muted-foreground hover:bg-muted disabled:opacity-30"
                      >
                        <ArrowUp className="h-3.5 w-3.5" strokeWidth={1.75} />
                      </button>
                      <button
                        type="button"
                        disabled={idx === steps.length - 1}
                        onClick={() => moveStep(idx, 1)}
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
                        updateStep(idx, { fieldType: e.target.value as FlowStepFieldType })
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
                          updateStep(idx, { webhookMethod: e.target.value as 'GET' | 'POST' })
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
          ) : (
            <div className="space-y-3 rounded-xl border border-border bg-muted/30 p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-[11px] text-muted-foreground">
                  Skema resmi Meta Flow JSON (`version`, `data_api_version: &quot;3.0&quot;`,
                  `routing_model`, `screens`).
                </p>
                <div className="flex gap-2">
                  <button
                    type="button"
                    disabled={validating}
                    onClick={() => void runValidateOrGenerate(true)}
                    className="inline-flex h-8 items-center gap-1 rounded-lg border border-border bg-card px-2.5 text-xs font-semibold text-foreground hover:bg-muted"
                  >
                    <Sparkles className="h-3.5 w-3.5 text-primary" strokeWidth={1.75} />
                    Generate dari Langkah
                  </button>
                  <button
                    type="button"
                    disabled={validating}
                    onClick={() => void runValidateOrGenerate(false)}
                    className="inline-flex h-8 items-center gap-1 rounded-lg bg-primary px-2.5 text-xs font-semibold text-primary-foreground hover:bg-primary-hover"
                  >
                    <CheckCircle2 className="h-3.5 w-3.5" strokeWidth={1.75} />
                    Validasi Skema Meta
                  </button>
                </div>
              </div>

              <textarea
                rows={12}
                value={flowJsonText}
                onChange={(e) => setFlowJsonText(e.target.value)}
                placeholder='Klik "Generate dari Langkah" untuk membuat skema Flow JSON resmi Meta...'
                className="w-full rounded-lg border border-border bg-card p-3 font-mono text-[11px] text-foreground focus:border-primary focus:outline-none"
              />

              {validation && (
                <div
                  className={`space-y-1.5 rounded-lg border p-3 text-xs ${
                    validation.valid
                      ? 'border-emerald-200 bg-emerald-50/70 text-emerald-900'
                      : 'border-rose-200 bg-rose-50/70 text-rose-900'
                  }`}
                >
                  <div className="flex items-center gap-1.5 font-semibold">
                    {validation.valid ? (
                      <CheckCircle2 className="h-4 w-4 text-emerald-600" strokeWidth={1.75} />
                    ) : (
                      <AlertTriangle className="h-4 w-4 text-rose-600" strokeWidth={1.75} />
                    )}
                    {validation.valid
                      ? `Valid! ${validation.screenCount} layar (terminal: ${validation.terminalScreens.join(', ')})`
                      : `${validation.errors.length} error ditemukan — perbaiki sebelum publish ke Meta`}
                  </div>
                  {validation.errors.map((errItem, i) => (
                    <div key={i} className="text-[11px]">
                      • <strong>{errItem.path}:</strong> {errItem.message}
                    </div>
                  ))}
                  {validation.warnings.map((wItem, i) => (
                    <div key={`w-${i}`} className="text-[11px] text-amber-800">
                      • Peringatan ({wItem.path}): {wItem.message}
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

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
              onClick={onClose}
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
  );
}
