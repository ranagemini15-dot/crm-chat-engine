'use client';

import { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  ChevronDown,
  ChevronRight,
  Clock,
  GitBranch,
  Lock,
  Moon,
  ShieldCheck,
  StopCircle,
  X,
} from 'lucide-react';
import { PasswordInput } from '@/components/PasswordInput';
import { useUiFeedback } from '@/components/UiFeedback';
import { apiFetch } from '@/lib/api';
import {
  createWorkflowAction,
  listWaFlowsForWorkflowAction,
  updateWorkflowAction,
  validateWorkflowAction,
} from '../actions';
import type {
  AutomationWorkflow,
  KeywordMatchType,
  WaFlowOption,
  WorkflowAction,
  WorkflowActionType,
  WorkflowExitCondition,
  WorkflowTriggerType,
  WorkflowValidationResult,
} from '../types';
import { ActionFieldsEditor } from './ActionFieldsEditor';
import {
  ACTION_LABELS,
  DEFAULT_ACTIONS,
  defaultConfigForAction,
  hasWebhookRecursive,
  makeStepId,
  TRIGGER_GROUPS,
  TRIGGER_LABELS,
  validateWorkflowClient,
  WORKDAY_OPTIONS,
} from './constants';

interface WorkflowFormModalProps {
  open: boolean;
  editingWorkflow: AutomationWorkflow | null;
  onClose: () => void;
  onSaved: (saved: AutomationWorkflow | null, isEdit: boolean, name: string) => Promise<void>;
}

export function WorkflowFormModal({
  open,
  editingWorkflow,
  onClose,
  onSaved,
}: WorkflowFormModalProps) {
  const { toast } = useUiFeedback();
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [triggerType, setTriggerType] = useState<WorkflowTriggerType>('keyword_match');
  const [matchType, setMatchType] = useState<KeywordMatchType>('contains');
  const [keywords, setKeywords] = useState('komplain, rusak, refund');
  const [triggerTag, setTriggerTag] = useState('');
  const [triggerTier, setTriggerTier] = useState('');
  const [triggerFlowId, setTriggerFlowId] = useState('');
  const [minOrderAmount, setMinOrderAmount] = useState(0);
  const [timeoutHours, setTimeoutHours] = useState(4);
  const [scheduleHour, setScheduleHour] = useState(9);
  const [scheduleTargetTag, setScheduleTargetTag] = useState('');
  const [actions, setActions] = useState<WorkflowAction[]>(DEFAULT_ACTIONS);

  // Exit Conditions
  const [exitOnReply, setExitOnReply] = useState(true);
  const [exitOnPaid, setExitOnPaid] = useState(false);
  const [exitOnHandover, setExitOnHandover] = useState(false);
  const [exitTag, setExitTag] = useState('');

  // Quiet Hours / Business Hours Window
  const [quietHoursEnabled, setQuietHoursEnabled] = useState(true);
  const [useTenantHours, setUseTenantHours] = useState(true);
  const [qhStartHour, setQhStartHour] = useState(8);
  const [qhEndHour, setQhEndHour] = useState(20);
  const [qhWorkDays, setQhWorkDays] = useState<number[]>([1, 2, 3, 4, 5, 6]);

  // Advanced Settings
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [allowReEntry, setAllowReEntry] = useState(false);
  const [reEntryCooldownMinutes, setReEntryCooldownMinutes] = useState(0);
  const [maxExecutionsPerContact, setMaxExecutionsPerContact] = useState<string>('');

  // Webhook Secrets
  const [authHeaderName, setAuthHeaderName] = useState('Authorization');
  const [authHeaderValue, setAuthHeaderValue] = useState('');
  const [clearWebhookSecrets, setClearWebhookSecrets] = useState(false);
  const [saving, setSaving] = useState(false);

  // Flows list for flow_completed filter
  const [flowOptions, setFlowOptions] = useState<WaFlowOption[]>([]);
  const [serverValidation, setServerValidation] = useState<WorkflowValidationResult | null>(null);
  const [validatingServer, setValidatingServer] = useState(false);

  const hasWebhookAction = hasWebhookRecursive(actions);

  useEffect(() => {
    if (!open) return;
    setServerValidation(null);

    if (editingWorkflow) {
      setName(editingWorkflow.name);
      setDescription(editingWorkflow.description ?? '');
      setTriggerType(editingWorkflow.triggerType);
      const tc = (editingWorkflow.triggerConfig ?? {}) as Record<string, unknown>;
      const mt = String(tc.matchType ?? 'contains').toLowerCase();
      setMatchType(mt === 'exact' || mt === 'regex' ? mt : 'contains');
      const kwList = Array.isArray(tc.keywords)
        ? (tc.keywords as unknown[]).map((k) => String(k ?? '').trim()).filter(Boolean)
        : String(tc.keywords ?? '')
            .split(',')
            .map((k) => k.trim())
            .filter(Boolean);
      setKeywords(kwList.join(mt === 'regex' ? '\n' : ', '));
      setTriggerTag(String(tc.tag ?? ''));
      setTriggerTier(String(tc.targetTier ?? ''));
      setTriggerFlowId(String(tc.flowId ?? ''));
      setMinOrderAmount(Number(tc.minOrderAmount ?? 0));
      setTimeoutHours(
        tc.timeoutMinutes !== undefined
          ? Math.max(0.25, Math.round((Number(tc.timeoutMinutes) / 60) * 100) / 100)
          : Number(tc.timeoutHours ?? 4),
      );
      setScheduleHour(Number(tc.scheduleHour ?? 9));
      setScheduleTargetTag(String(tc.targetTag ?? ''));

      setActions(
        editingWorkflow.actions?.length
          ? editingWorkflow.actions.map((a) => ({
              ...a,
              id: a.id || makeStepId(),
              config: { ...(a.config ?? {}) },
              thenActions: a.thenActions?.map((x) => ({
                ...x,
                id: x.id || makeStepId(),
                config: { ...(x.config ?? {}) },
              })),
              elseActions: a.elseActions?.map((x) => ({
                ...x,
                id: x.id || makeStepId(),
                config: { ...(x.config ?? {}) },
              })),
            }))
          : [{ id: makeStepId(), type: 'add_tag', config: { tag: '' } }],
      );

      const exits = editingWorkflow.exitConditions ?? [];
      setExitOnReply(exits.some((c) => c.type === 'on_contact_reply'));
      setExitOnPaid(exits.some((c) => c.type === 'on_order_paid'));
      setExitOnHandover(exits.some((c) => c.type === 'on_handover'));
      setExitTag(exits.find((c) => c.type === 'on_tag_added')?.tag ?? '');

      const qh = editingWorkflow.settings?.quietHours;
      setQuietHoursEnabled(qh?.enabled !== false);
      setUseTenantHours(qh?.useTenantHours !== false);
      setQhStartHour(typeof qh?.startHour === 'number' ? qh.startHour : 8);
      setQhEndHour(typeof qh?.endHour === 'number' ? qh.endHour : 20);
      setQhWorkDays(
        Array.isArray(qh?.workDays) && qh.workDays.length > 0 ? qh.workDays : [1, 2, 3, 4, 5, 6],
      );

      setAllowReEntry(Boolean(editingWorkflow.settings?.allowReEntry));
      setReEntryCooldownMinutes(Number(editingWorkflow.settings?.reEntryCooldownMinutes ?? 0));
      setMaxExecutionsPerContact(
        editingWorkflow.settings?.maxExecutionsPerContact
          ? String(editingWorkflow.settings.maxExecutionsPerContact)
          : '',
      );
      setShowAdvanced(
        Boolean(
          editingWorkflow.settings?.allowReEntry ||
            editingWorkflow.settings?.reEntryCooldownMinutes ||
            editingWorkflow.settings?.maxExecutionsPerContact,
        ),
      );
    } else {
      setName('');
      setDescription('');
      setTriggerType('no_reply_timeout');
      setMatchType('contains');
      setKeywords('komplain, rusak, refund');
      setTriggerTag('');
      setTriggerTier('');
      setTriggerFlowId('');
      setMinOrderAmount(0);
      setTimeoutHours(4);
      setScheduleHour(9);
      setScheduleTargetTag('');
      setActions(
        DEFAULT_ACTIONS.map((a) => ({ id: makeStepId(), type: a.type, config: { ...a.config } })),
      );
      setExitOnReply(true);
      setExitOnPaid(false);
      setExitOnHandover(false);
      setExitTag('');
      setQuietHoursEnabled(true);
      setUseTenantHours(true);
      setQhStartHour(8);
      setQhEndHour(20);
      setQhWorkDays([1, 2, 3, 4, 5, 6]);
      setAllowReEntry(false);
      setReEntryCooldownMinutes(0);
      setMaxExecutionsPerContact('');
      setShowAdvanced(false);
    }

    setAuthHeaderName('Authorization');
    setAuthHeaderValue('');
    setClearWebhookSecrets(false);

    void listWaFlowsForWorkflowAction().then((res) => {
      if (res.ok) setFlowOptions(res.data);
    });
  }, [open, editingWorkflow]);

  function buildTriggerConfig(): Record<string, unknown> {
    if (triggerType === 'keyword_match') {
      const parsedKeywords = (matchType === 'regex' ? keywords.split(/\r?\n/) : keywords.split(','))
        .map((k) => k.trim())
        .filter(Boolean);
      return { matchType, keywords: parsedKeywords };
    }
    if (triggerType === 'tag_added' || triggerType === 'tag_removed') {
      return triggerTag.trim() ? { tag: triggerTag.trim() } : {};
    }
    if (triggerType === 'loyalty_tier_upgraded') {
      return triggerTier.trim() ? { targetTier: triggerTier.trim() } : {};
    }
    if (triggerType === 'flow_completed') {
      return triggerFlowId.trim() ? { flowId: triggerFlowId.trim() } : {};
    }
    if (triggerType === 'abandoned_cart') {
      return minOrderAmount > 0 ? { minOrderAmount } : {};
    }
    if (triggerType === 'no_reply_timeout') {
      const mins = Math.round(Math.max(0.25, timeoutHours) * 60);
      return { timeoutMinutes: mins, timeoutHours };
    }
    if (triggerType === 'scheduled') {
      return {
        scheduleHour: Math.min(Math.max(Number(scheduleHour) || 9, 0), 23),
        ...(scheduleTargetTag.trim() ? { targetTag: scheduleTargetTag.trim() } : {}),
      };
    }
    return {};
  }

  function buildExitConditions(): WorkflowExitCondition[] {
    const exits: WorkflowExitCondition[] = [];
    if (exitOnReply) exits.push({ type: 'on_contact_reply' });
    if (exitOnPaid) exits.push({ type: 'on_order_paid' });
    if (exitOnHandover) exits.push({ type: 'on_handover' });
    if (exitTag.trim()) exits.push({ type: 'on_tag_added', tag: exitTag.trim() });
    exits.push({ type: 'on_opt_out' });
    return exits;
  }

  function buildSettings() {
    const parsedMax = Number(maxExecutionsPerContact);
    return {
      allowReEntry,
      reEntryCooldownMinutes: Math.max(0, Number(reEntryCooldownMinutes) || 0),
      ...(Number.isFinite(parsedMax) && parsedMax > 0
        ? { maxExecutionsPerContact: Math.floor(parsedMax) }
        : {}),
      quietHours: {
        enabled: quietHoursEnabled,
        useTenantHours,
        startHour: Math.min(Math.max(qhStartHour, 0), 23),
        endHour: Math.min(Math.max(qhEndHour, 0), 23),
        workDays: qhWorkDays,
      },
    };
  }

  const liveValidation = useMemo(
    () =>
      validateWorkflowClient({
        triggerType,
        triggerConfig: buildTriggerConfig(),
        actions,
        exitConditions: buildExitConditions(),
        settings: buildSettings(),
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [
      triggerType,
      matchType,
      keywords,
      triggerTag,
      triggerTier,
      triggerFlowId,
      minOrderAmount,
      timeoutHours,
      scheduleHour,
      scheduleTargetTag,
      actions,
      exitOnReply,
      exitOnPaid,
      exitOnHandover,
      exitTag,
      quietHoursEnabled,
      useTenantHours,
      qhStartHour,
      qhEndHour,
      qhWorkDays,
      allowReEntry,
      reEntryCooldownMinutes,
      maxExecutionsPerContact,
    ],
  );

  function addAction(type: WorkflowActionType = 'add_tag') {
    if (actions.length >= 25) return;
    setActions((prev) => [
      ...prev,
      { id: makeStepId(), type, config: defaultConfigForAction(type) },
    ]);
  }

  function updateAction(index: number, next: WorkflowAction) {
    setActions((prev) => prev.map((a, i) => (i === index ? next : a)));
  }

  function moveAction(index: number, direction: -1 | 1) {
    const target = index + direction;
    if (target < 0 || target >= actions.length) return;
    setActions((prev) => {
      const next = [...prev];
      const temp = next[index];
      next[index] = next[target];
      next[target] = temp;
      return next;
    });
  }

  function removeAction(index: number) {
    if (actions.length <= 1) return;
    setActions((prev) => prev.filter((_, i) => i !== index));
  }

  function toggleWorkDay(day: number) {
    setQhWorkDays((prev) => {
      if (prev.includes(day)) {
        return prev.length > 1 ? prev.filter((d) => d !== day) : prev;
      }
      return [...prev, day];
    });
  }

  async function handleRunServerValidation() {
    setValidatingServer(true);
    try {
      const payload = {
        id: editingWorkflow?.id,
        name: name.trim() || 'Workflow Baru',
        triggerType,
        triggerConfig: buildTriggerConfig(),
        actions,
        exitConditions: buildExitConditions(),
        settings: buildSettings(),
      };
      const res = await validateWorkflowAction(payload);
      if (res.ok) {
        setServerValidation(res.data);
        if (res.data.valid && res.data.warnings.length === 0) {
          toast('Validasi graf lolos: tidak ada loop atau node kosong.', 'success');
        }
      } else if (res.fallbackToClient) {
        const data = await apiFetch<WorkflowValidationResult>('/workflows/validate', {
          method: 'POST',
          body: JSON.stringify(payload),
        });
        setServerValidation(data);
      } else {
        toast(res.error, 'error');
      }
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Gagal menjalankan validasi graf.', 'error');
    } finally {
      setValidatingServer(false);
    }
  }

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();

    const triggerConfig = buildTriggerConfig();
    if (triggerType === 'keyword_match') {
      const kw = (triggerConfig.keywords as string[]) ?? [];
      if (kw.length === 0) {
        toast('Isi minimal satu kata kunci atau pola pemicu.', 'info');
        return;
      }
      if (matchType === 'regex') {
        for (const pattern of kw) {
          if (pattern.length > 120) {
            toast('Pola regex maksimal 120 karakter.', 'info');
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
    }

    if (!liveValidation.valid) {
      toast(liveValidation.errors[0]?.message || 'Perbaiki error validasi sebelum menyimpan.', 'error');
      return;
    }

    const payload: Record<string, unknown> = {
      name: name.trim(),
      description: description.trim() || null,
      triggerType,
      triggerConfig,
      actions,
      exitConditions: buildExitConditions(),
      settings: buildSettings(),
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
      let saved: AutomationWorkflow | null = null;
      if (editingWorkflow) {
        const res = await updateWorkflowAction(editingWorkflow.id, payload);
        if (res.ok) saved = res.data;
        else if (res.fallbackToClient) {
          saved = await apiFetch<AutomationWorkflow>(`/workflows/${editingWorkflow.id}`, {
            method: 'PATCH',
            body: JSON.stringify(payload),
          });
        } else throw new Error(res.error);
      } else {
        const res = await createWorkflowAction(payload);
        if (res.ok) saved = res.data;
        else if (res.fallbackToClient) {
          saved = await apiFetch<AutomationWorkflow>('/workflows', {
            method: 'POST',
            body: JSON.stringify(payload),
          });
        } else throw new Error(res.error);
      }

      await onSaved(saved, Boolean(editingWorkflow), name.trim());
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Gagal menyimpan workflow.', 'error');
    } finally {
      setSaving(false);
    }
  }

  if (!open) return null;

  const displayedErrors = [
    ...liveValidation.errors,
    ...(serverValidation?.errors ?? []).filter(
      (se) => !liveValidation.errors.some((le) => le.code === se.code && le.message === se.message),
    ),
  ];
  const displayedWarnings = [
    ...liveValidation.warnings,
    ...(serverValidation?.warnings ?? []).filter(
      (sw) =>
        !liveValidation.warnings.some((lw) => lw.code === sw.code && lw.message === sw.message),
    ),
  ];

  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-[2px]">
      <div className="max-h-[92vh] w-full max-w-3xl overflow-y-auto rounded-2xl border border-border bg-card p-6 shadow-2xl">
        <div className="flex items-center justify-between border-b border-border pb-4">
          <div>
            <h3 className="font-heading text-lg font-bold text-foreground">
              {editingWorkflow ? 'Edit Automasi Workflow' : 'Buat Automasi Workflow'}
            </h3>
            <p className="text-xs text-muted-foreground">
              Jeda persisten di DB, jam operasional (Quiet Hours), proteksi anti-loop, dan auto-stop
              real-time.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-muted-foreground hover:bg-muted"
          >
            <X className="h-5 w-5" strokeWidth={1.75} />
          </button>
        </div>

        <form onSubmit={handleSave} className="mt-4 space-y-4">
          {/* Validation Banner */}
          {(displayedErrors.length > 0 || displayedWarnings.length > 0) && (
            <div className="space-y-2">
              {displayedErrors.length > 0 && (
                <div className="rounded-xl border border-rose-200 bg-rose-50/80 p-3 text-xs text-rose-800">
                  <div className="flex items-center gap-1.5 font-bold">
                    <AlertTriangle className="h-4 w-4 text-rose-600" strokeWidth={1.75} />
                    Ditemukan {displayedErrors.length} Masalah Sebelum Publish
                  </div>
                  <ul className="mt-1 list-disc space-y-0.5 pl-5">
                    {displayedErrors.map((err, i) => (
                      <li key={i}>{err.message}</li>
                    ))}
                  </ul>
                </div>
              )}
              {displayedWarnings.length > 0 && (
                <div className="rounded-xl border border-amber-200 bg-amber-50/80 p-3 text-xs text-amber-800">
                  <div className="font-bold">Saran Optimasi</div>
                  <ul className="mt-1 list-disc space-y-0.5 pl-5">
                    {displayedWarnings.map((w, i) => (
                      <li key={i}>{w.message}</li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          )}

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-semibold text-foreground">
                Nama Workflow
              </label>
              <input
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Contoh: Follow-Up Keranjang Ditinggalkan"
                className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm text-foreground outline-none focus:border-primary focus:ring-2 focus:ring-primary/20"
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
                className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm text-foreground outline-none focus:border-primary focus:ring-2 focus:ring-primary/20"
              />
            </div>
          </div>

          <div>
            <label className="mb-1 block text-xs font-semibold text-foreground">
              1. Pemicu (Trigger)
            </label>
            <select
              value={triggerType}
              onChange={(e) => setTriggerType(e.target.value as WorkflowTriggerType)}
              className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm text-foreground outline-none focus:border-primary"
            >
              {TRIGGER_GROUPS.map((grp) => (
                <optgroup key={grp.label} label={grp.label}>
                  {grp.items.map((t) => (
                    <option key={t} value={t}>
                      {TRIGGER_LABELS[t]}
                    </option>
                  ))}
                </optgroup>
              ))}
            </select>
          </div>

          {/* Conditional Trigger Configs */}
          {triggerType === 'keyword_match' && (
            <div className="space-y-1.5 rounded-xl border border-border bg-muted/30 p-3.5">
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-4">
                <select
                  value={matchType}
                  onChange={(e) => setMatchType(e.target.value as KeywordMatchType)}
                  className="h-9 rounded-lg border border-border bg-background px-2.5 text-xs font-medium text-foreground"
                >
                  <option value="contains">Mengandung</option>
                  <option value="exact">Persis</option>
                  <option value="regex">Regex (Aman)</option>
                </select>
                {matchType === 'regex' ? (
                  <textarea
                    required
                    rows={2}
                    value={keywords}
                    onChange={(e) => setKeywords(e.target.value)}
                    placeholder="Satu pola regex per baris"
                    className="rounded-lg border border-border bg-background px-3 py-2 font-mono text-xs text-foreground sm:col-span-3"
                  />
                ) : (
                  <input
                    required
                    value={keywords}
                    onChange={(e) => setKeywords(e.target.value)}
                    placeholder="Pisahkan dengan koma (misal: komplain, rusak, refund)"
                    className="h-9 rounded-lg border border-border bg-background px-3 text-xs text-foreground sm:col-span-3"
                  />
                )}
              </div>
            </div>
          )}

          {triggerType === 'flow_completed' && (
            <div className="rounded-xl border border-border bg-muted/30 p-3.5">
              <label className="mb-1 block text-xs font-semibold text-foreground">
                Pilih WhatsApp Flow Spesifik (opsional)
              </label>
              <select
                value={triggerFlowId}
                onChange={(e) => setTriggerFlowId(e.target.value)}
                className="w-full rounded-lg border border-border bg-background px-3 py-1.5 text-xs text-foreground"
              >
                <option value="">Semua WhatsApp Flow</option>
                {flowOptions.map((f) => (
                  <option key={f.id} value={f.id}>
                    {f.name}
                    {f.isActive === false ? ' (Nonaktif)' : ''}
                  </option>
                ))}
              </select>
              <p className="mt-1 text-[11px] text-muted-foreground">
                Mendukung variabel jawaban formulir di pesan WA: {'{{flow_name}}'} dan{' '}
                {'{{answer.nama_field}}'}.
              </p>
            </div>
          )}

          {triggerType === 'no_reply_timeout' && (
            <div className="rounded-xl border border-border bg-muted/30 p-3.5">
              <label className="mb-1 block text-xs font-semibold text-foreground">
                Kirim Follow-Up Jika Pelanggan Tidak Membalas Selama (Jam)
              </label>
              <input
                type="number"
                min={0.5}
                max={168}
                step={0.5}
                value={timeoutHours}
                onChange={(e) => setTimeoutHours(Math.max(0.25, Number(e.target.value) || 4))}
                className="w-full max-w-[200px] rounded-lg border border-border bg-background px-3 py-1.5 text-xs text-foreground tabular-nums"
              />
              <p className="mt-1 text-[11px] text-muted-foreground">
                Rentang 0,5 hingga 168 jam (7 hari). Otomatis berhenti jika pelanggan membalas.
              </p>
            </div>
          )}

          {triggerType === 'abandoned_cart' && (
            <div className="rounded-xl border border-border bg-muted/30 p-3.5">
              <label className="mb-1 block text-xs font-semibold text-foreground">
                Minimal Nilai Pesanan (Rp, 0 = semua pesanan belum dibayar)
              </label>
              <input
                type="number"
                min={0}
                step={1000}
                value={minOrderAmount}
                onChange={(e) => setMinOrderAmount(Math.max(0, Number(e.target.value) || 0))}
                className="w-full max-w-[240px] rounded-lg border border-border bg-background px-3 py-1.5 text-xs text-foreground tabular-nums"
              />
              <p className="mt-1 text-[11px] text-muted-foreground">
                Saat aktif, workflow ini menggantikan pengingat keranjang bawaan agar pesan tidak
                terkirim ganda.
              </p>
            </div>
          )}

          {(triggerType === 'tag_added' || triggerType === 'tag_removed') && (
            <div className="rounded-xl border border-border bg-muted/30 p-3.5">
              <label className="mb-1 block text-xs font-semibold text-foreground">
                Filter Nama Tag (kosongkan untuk semua tag)
              </label>
              <input
                value={triggerTag}
                onChange={(e) => setTriggerTag(e.target.value)}
                placeholder="Contoh: Prospek-Panas"
                className="w-full rounded-lg border border-border bg-background px-3 py-1.5 text-xs text-foreground"
              />
            </div>
          )}

          {triggerType === 'loyalty_tier_upgraded' && (
            <div className="rounded-xl border border-border bg-muted/30 p-3.5">
              <label className="mb-1 block text-xs font-semibold text-foreground">
                Filter Level Member Target (opsional)
              </label>
              <input
                value={triggerTier}
                onChange={(e) => setTriggerTier(e.target.value)}
                placeholder="Contoh: Gold atau Platinum"
                className="w-full rounded-lg border border-border bg-background px-3 py-1.5 text-xs text-foreground"
              />
            </div>
          )}

          {triggerType === 'scheduled' && (
            <div className="grid grid-cols-1 gap-3 rounded-xl border border-border bg-muted/30 p-3.5 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-xs font-semibold text-foreground">
                  Jam Eksekusi (WIB, 0–23)
                </label>
                <input
                  type="number"
                  min={0}
                  max={23}
                  value={scheduleHour}
                  onChange={(e) => setScheduleHour(Number(e.target.value))}
                  className="w-full rounded-lg border border-border bg-background px-3 py-1.5 text-xs text-foreground tabular-nums"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-foreground">
                  Filter Tag Kontak Target (opsional)
                </label>
                <input
                  value={scheduleTargetTag}
                  onChange={(e) => setScheduleTargetTag(e.target.value)}
                  placeholder="Contoh: Member-Aktif"
                  className="w-full rounded-lg border border-border bg-background px-3 py-1.5 text-xs text-foreground"
                />
              </div>
            </div>
          )}

          {/* Exit Conditions */}
          <div className="space-y-2.5 rounded-xl border border-indigo-200/80 bg-indigo-50/40 p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <StopCircle className="h-4 w-4 text-indigo-600" strokeWidth={1.75} />
                <span className="text-xs font-bold uppercase tracking-wide text-indigo-900">
                  2. Aturan Berhenti Otomatis (Goal / Exit Conditions)
                </span>
              </div>
              <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-semibold text-emerald-700 ring-1 ring-emerald-600/15">
                <ShieldCheck className="h-3 w-3" strokeWidth={1.75} />
                Opt-Out / STOP Otomatis Wajib Aktif
              </span>
            </div>
            <p className="text-[11px] text-indigo-800/80">
              Menghentikan sisa follow-up seketika saat tujuan tercapai atau pelanggan meminta
              berhenti (STOP/UNSUB).
            </p>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              <label className="flex cursor-pointer items-center gap-2 text-xs text-foreground">
                <input
                  type="checkbox"
                  checked={exitOnReply}
                  onChange={(e) => setExitOnReply(e.target.checked)}
                  className="h-4 w-4 accent-primary"
                />
                Berhenti jika pelanggan membalas chat di Inbox
              </label>
              <label className="flex cursor-pointer items-center gap-2 text-xs text-foreground">
                <input
                  type="checkbox"
                  checked={exitOnPaid}
                  onChange={(e) => setExitOnPaid(e.target.checked)}
                  className="h-4 w-4 accent-primary"
                />
                Berhenti jika pesanan sudah dibayar lunas
              </label>
              <label className="flex cursor-pointer items-center gap-2 text-xs text-foreground">
                <input
                  type="checkbox"
                  checked={exitOnHandover}
                  onChange={(e) => setExitOnHandover(e.target.checked)}
                  className="h-4 w-4 accent-primary"
                />
                Berhenti jika diambil alih Admin/CS
              </label>
              <input
                value={exitTag}
                onChange={(e) => setExitTag(e.target.value)}
                placeholder="Berhenti jika dapat tag (opsional)"
                className="rounded-lg border border-border bg-card px-2.5 py-1 text-xs text-foreground"
              />
            </div>
          </div>

          {/* Actions Builder */}
          <div className="space-y-2.5 rounded-xl border border-border bg-muted/30 p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-bold uppercase tracking-wide text-foreground">
                3. Langkah Alur Kerja ({actions.length}/25)
              </span>
              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => addAction('delay')}
                  className="inline-flex items-center gap-1 rounded-lg border border-amber-300 bg-amber-50 px-2.5 py-1 text-[11px] font-semibold text-amber-800 hover:bg-amber-100"
                >
                  <Clock className="h-3 w-3" strokeWidth={1.75} />+ Jeda
                </button>
                <button
                  type="button"
                  onClick={() => addAction('condition')}
                  className="inline-flex items-center gap-1 rounded-lg border border-indigo-300 bg-indigo-50 px-2.5 py-1 text-[11px] font-semibold text-indigo-800 hover:bg-indigo-100"
                >
                  <GitBranch className="h-3 w-3" strokeWidth={1.75} />+ Jika/Maka
                </button>
                <button
                  type="button"
                  onClick={() => addAction('send_whatsapp')}
                  className="rounded-lg bg-primary px-2.5 py-1 text-[11px] font-semibold text-primary-foreground hover:bg-primary-hover"
                >
                  + Tambah Aksi
                </button>
              </div>
            </div>

            {actions.map((act, idx) => (
              <div
                key={act.id ?? idx}
                className="space-y-2.5 rounded-xl border border-border bg-card p-3.5"
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className="flex h-5 w-5 items-center justify-center rounded-full bg-primary/10 text-[11px] font-bold text-primary tabular-nums">
                      {idx + 1}
                    </span>
                    <select
                      value={act.type}
                      onChange={(e) => {
                        const nextType = e.target.value as WorkflowActionType;
                        updateAction(idx, {
                          id: act.id || makeStepId(),
                          type: nextType,
                          config: defaultConfigForAction(nextType),
                          thenActions: nextType === 'condition' ? [] : undefined,
                          elseActions: nextType === 'condition' ? [] : undefined,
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
                  </div>
                  <div className="flex items-center gap-0.5">
                    <button
                      type="button"
                      disabled={idx === 0}
                      onClick={() => moveAction(idx, -1)}
                      className="rounded p-1 text-muted-foreground hover:bg-muted disabled:opacity-30"
                    >
                      <ArrowUp className="h-3.5 w-3.5" strokeWidth={1.75} />
                    </button>
                    <button
                      type="button"
                      disabled={idx === actions.length - 1}
                      onClick={() => moveAction(idx, 1)}
                      className="rounded p-1 text-muted-foreground hover:bg-muted disabled:opacity-30"
                    >
                      <ArrowDown className="h-3.5 w-3.5" strokeWidth={1.75} />
                    </button>
                    {actions.length > 1 && (
                      <button
                        type="button"
                        onClick={() => removeAction(idx)}
                        className="ml-1 text-xs font-medium text-rose-600 hover:underline"
                      >
                        Hapus
                      </button>
                    )}
                  </div>
                </div>

                <ActionFieldsEditor action={act} onChange={(updated) => updateAction(idx, updated)} />
              </div>
            ))}
          </div>

          {/* Quiet Hours / Business Hours Window */}
          <div className="space-y-2.5 rounded-xl border border-border bg-card p-4">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Moon className="h-4 w-4 text-primary" strokeWidth={1.75} />
                <span className="text-xs font-bold uppercase tracking-wide text-foreground">
                  4. Jam Pengiriman Aman (Quiet Hours)
                </span>
              </div>
              <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-medium text-foreground">
                <input
                  type="checkbox"
                  checked={quietHoursEnabled}
                  onChange={(e) => setQuietHoursEnabled(e.target.checked)}
                  className="h-4 w-4 accent-primary"
                />
                Aktif
              </label>
            </div>
            {quietHoursEnabled && (
              <div className="space-y-2.5 pt-1">
                <label className="inline-flex cursor-pointer items-center gap-2 text-xs text-muted-foreground">
                  <input
                    type="checkbox"
                    checked={useTenantHours}
                    onChange={(e) => setUseTenantHours(e.target.checked)}
                    className="h-3.5 w-3.5 accent-primary"
                  />
                  Gunakan jam operasional utama toko (dari menu Pengaturan)
                </label>
                {!useTenantHours && (
                  <div className="space-y-2 rounded-lg border border-border bg-muted/30 p-3">
                    <div className="grid grid-cols-2 gap-3">
                      <div>
                        <label className="mb-1 block text-[11px] font-semibold text-muted-foreground">
                          Jam Buka (0–23)
                        </label>
                        <input
                          type="number"
                          min={0}
                          max={23}
                          value={qhStartHour}
                          onChange={(e) => setQhStartHour(Number(e.target.value) || 0)}
                          className="w-full rounded-lg border border-border bg-background px-2.5 py-1.5 text-xs tabular-nums"
                        />
                      </div>
                      <div>
                        <label className="mb-1 block text-[11px] font-semibold text-muted-foreground">
                          Jam Tutup (0–23)
                        </label>
                        <input
                          type="number"
                          min={0}
                          max={23}
                          value={qhEndHour}
                          onChange={(e) => setQhEndHour(Number(e.target.value) || 0)}
                          className="w-full rounded-lg border border-border bg-background px-2.5 py-1.5 text-xs tabular-nums"
                        />
                      </div>
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5">
                      {WORKDAY_OPTIONS.map((d) => {
                        const active = qhWorkDays.includes(d.value);
                        return (
                          <button
                            key={d.value}
                            type="button"
                            onClick={() => toggleWorkDay(d.value)}
                            className={`rounded-md px-2.5 py-1 text-[11px] font-semibold ${
                              active
                                ? 'bg-primary text-primary-foreground'
                                : 'bg-muted text-muted-foreground hover:text-foreground'
                            }`}
                          >
                            {d.short}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>
            )}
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
                      editingWorkflow?.hasWebhookSecrets
                        ? 'Isi hanya jika ingin mengganti token tersimpan...'
                        : 'Bearer token_rahasia_erp_anda'
                    }
                    disabled={clearWebhookSecrets}
                    className="w-full rounded-lg border border-border bg-background px-3 py-2 text-xs text-foreground disabled:opacity-50"
                  />
                </div>
              </div>
              {editingWorkflow?.hasWebhookSecrets && (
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

          {/* Progressive Disclosure Advanced Settings */}
          <div className="rounded-xl border border-border bg-muted/20">
            <button
              type="button"
              onClick={() => setShowAdvanced((p) => !p)}
              className="flex w-full items-center justify-between px-4 py-2.5 text-xs font-semibold text-foreground"
            >
              <span>Pengaturan Lanjutan (Anti-Duplikat, Batas Eksekusi &amp; Masuk Ulang)</span>
              {showAdvanced ? (
                <ChevronDown className="h-4 w-4 text-muted-foreground" strokeWidth={1.75} />
              ) : (
                <ChevronRight className="h-4 w-4 text-muted-foreground" strokeWidth={1.75} />
              )}
            </button>
            {showAdvanced && (
              <div className="grid grid-cols-1 gap-3 border-t border-border p-4 sm:grid-cols-3">
                <label className="flex cursor-pointer items-center gap-2 text-xs text-foreground sm:col-span-3">
                  <input
                    type="checkbox"
                    checked={allowReEntry}
                    onChange={(e) => setAllowReEntry(e.target.checked)}
                    className="h-4 w-4 accent-primary"
                  />
                  Izinkan kontak masuk paralel saat jadwal lama masih aktif
                </label>
                <div>
                  <label className="mb-1 block text-[11px] font-semibold text-muted-foreground">
                    Jeda minimal masuk ulang (menit)
                  </label>
                  <input
                    type="number"
                    min={0}
                    max={43200}
                    value={reEntryCooldownMinutes}
                    onChange={(e) =>
                      setReEntryCooldownMinutes(Math.max(0, Number(e.target.value) || 0))
                    }
                    className="w-full rounded-lg border border-border bg-background px-3 py-1.5 text-xs text-foreground tabular-nums"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[11px] font-semibold text-muted-foreground">
                    Maks eksekusi per kontak (kosong = bebas)
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={1000}
                    value={maxExecutionsPerContact}
                    onChange={(e) => setMaxExecutionsPerContact(e.target.value)}
                    placeholder="Contoh: 3"
                    className="w-full rounded-lg border border-border bg-background px-3 py-1.5 text-xs text-foreground tabular-nums"
                  />
                </div>
              </div>
            )}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border pt-4">
            <button
              type="button"
              disabled={validatingServer}
              onClick={() => void handleRunServerValidation()}
              className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-background px-3 py-2 text-xs font-semibold text-foreground hover:bg-muted disabled:opacity-50"
            >
              <ShieldCheck className="h-3.5 w-3.5 text-primary" strokeWidth={1.75} />
              {validatingServer ? 'Memeriksa...' : 'Cek Loop & Validasi Graf'}
            </button>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onClose}
                className="rounded-lg border border-border bg-background px-4 py-2 text-sm font-medium text-foreground hover:bg-muted"
              >
                Batal
              </button>
              <button
                type="submit"
                disabled={saving || !liveValidation.valid}
                className="rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground hover:bg-primary-hover disabled:opacity-50"
              >
                {saving
                  ? 'Menyimpan...'
                  : editingWorkflow
                    ? 'Simpan Perubahan'
                    : 'Simpan Workflow'}
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}
