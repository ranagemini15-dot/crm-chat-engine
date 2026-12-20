'use client';

import { useEffect, useMemo, useState } from 'react';
import {
  Activity,
  ArrowDown,
  ArrowUp,
  ChevronDown,
  ChevronRight,
  Clock,
  Copy,
  GitBranch,
  KeyRound,
  Lock,
  Pencil,
  Play,
  Plus,
  Power,
  Search,
  ShieldCheck,
  StopCircle,
  Trash2,
  X,
} from 'lucide-react';
import { AppShell } from '@/components/AppShell';
import { PasswordInput } from '@/components/PasswordInput';
import { useUiFeedback } from '@/components/UiFeedback';
import {
  CopyableKeyChip,
  DetailDrawer,
  EmptyState,
  PageHeader,
  SectionSkeleton,
  StatCard,
} from '@/components/shared';
import { API_BASE_URL, apiFetch } from '@/lib/api';
import {
  cancelWorkflowExecutionAction,
  createWorkflowAction,
  deleteWorkflowAction,
  duplicateWorkflowAction,
  getExecutionStepsAction,
  listWorkflowExecutionsAction,
  listWorkflowLogsAction,
  listWorkflowsAction,
  rotateWorkflowWebhookTokenAction,
  toggleWorkflowAction,
  updateWorkflowAction,
} from './actions';
import type {
  AutomationWorkflow,
  KeywordMatchType,
  WorkflowAction,
  WorkflowActionType,
  WorkflowExecutionItem,
  WorkflowExecutionStepItem,
  WorkflowExitCondition,
  WorkflowLog,
  WorkflowTriggerType,
} from './types';

const TRIGGER_LABELS: Record<WorkflowTriggerType, string> = {
  message_received: 'Saat Pesan Masuk (Semua Chat)',
  keyword_match: 'Saat Pesan Cocok Kata Kunci / Regex',
  first_greeting: 'Saat Pesan Pertama Kontak Baru',
  out_of_office: 'Saat Chat di Luar Jam Kerja (OOO)',
  ctwa_lead: 'Saat Lead Masuk dari Iklan CTWA',
  flow_completed: 'Saat Pelanggan Selesai Mengisi Flow',
  ticket_escalated: 'Saat Tiket Dialihkan ke Admin',
  contact_created: 'Saat Kontak Baru Dibuat',
  tag_added: 'Saat Tag Ditambahkan ke Kontak',
  tag_removed: 'Saat Tag Dihapus dari Kontak',
  order_created: 'Saat Pesanan Baru Dibuat (Commerce)',
  order_paid: 'Saat Pesanan Sudah Dibayar Lunas',
  loyalty_tier_upgraded: 'Saat Level Member Loyalty Naik',
  scheduled: 'Terjadwal Harian / Mingguan',
  webhook_trigger: 'Dari Webhook Eksternal (API)',
};

const TRIGGER_GROUPS: Array<{ label: string; items: WorkflowTriggerType[] }> = [
  {
    label: 'Chat & Inbox',
    items: [
      'message_received',
      'keyword_match',
      'first_greeting',
      'out_of_office',
      'ctwa_lead',
      'flow_completed',
      'ticket_escalated',
    ],
  },
  {
    label: 'Kontak & Tag',
    items: ['contact_created', 'tag_added', 'tag_removed'],
  },
  {
    label: 'Pesanan & Loyalty',
    items: ['order_created', 'order_paid', 'loyalty_tier_upgraded'],
  },
  {
    label: 'Jadwal & Sistem Eksternal',
    items: ['scheduled', 'webhook_trigger'],
  },
];

const ACTION_LABELS: Record<WorkflowActionType, string> = {
  delay: 'Jeda Waktu (Delay / Tunggu)',
  condition: 'Percabangan (Jika / Maka)',
  send_whatsapp: 'Kirim Pesan / Template WA',
  add_tag: 'Tambah Tag Kontak',
  remove_tag: 'Hapus Tag Kontak',
  update_contact_field: 'Perbarui Field Kontak',
  set_ticket_priority: 'Ubah Prioritas Tiket',
  assign_agent: 'Alihkan ke Agen / Tim (Hentikan Bot)',
  create_deal: 'Buat Kartu Deal di Pipeline',
  add_loyalty_points: 'Tambah Poin Loyalty',
  redeem_loyalty_points: 'Potong / Tukar Poin Loyalty',
  call_webhook: 'Panggil Webhook ERP / Eksternal',
};

const EXEC_STATUS_STYLE: Record<string, { label: string; cls: string }> = {
  waiting: {
    label: 'Menunggu Jadwal',
    cls: 'bg-amber-50 text-amber-700 ring-1 ring-amber-600/15',
  },
  queued: {
    label: 'Antre',
    cls: 'bg-sky-50 text-sky-700 ring-1 ring-sky-600/15',
  },
  running: {
    label: 'Berjalan',
    cls: 'bg-sky-50 text-sky-700 ring-1 ring-sky-600/15',
  },
  completed: {
    label: 'Selesai',
    cls: 'bg-emerald-50 text-emerald-700 ring-1 ring-emerald-600/15',
  },
  executed: {
    label: 'Dieksekusi',
    cls: 'bg-emerald-50 text-emerald-700 ring-1 ring-emerald-600/15',
  },
  exited: {
    label: 'Berhenti Otomatis',
    cls: 'bg-indigo-50 text-indigo-700 ring-1 ring-indigo-600/15',
  },
  skipped: {
    label: 'Dilewati',
    cls: 'bg-slate-100 text-slate-700 ring-1 ring-slate-600/10',
  },
  failed: {
    label: 'Gagal',
    cls: 'bg-rose-50 text-rose-700 ring-1 ring-rose-600/15',
  },
  cancelled: {
    label: 'Dibatalkan',
    cls: 'bg-slate-100 text-slate-600 ring-1 ring-slate-600/10',
  },
};

const DEFAULT_ACTIONS: WorkflowAction[] = [
  { type: 'add_tag', config: { tag: 'Prioritas-Komplain' } },
  { type: 'set_ticket_priority', config: { priority: 'urgent' } },
];

function makeStepId(): string {
  return `st_${Math.random().toString(36).slice(2, 8)}`;
}

function defaultConfigForAction(type: WorkflowActionType): Record<string, unknown> {
  if (type === 'delay') {
    return { durationValue: 24, durationUnit: 'hours', respectBusinessHours: true };
  }
  if (type === 'condition') {
    return {
      conditionType: 'contact_has_tag',
      tag: '',
      field: 'loyaltyTier',
      operator: 'equals',
      value: 'Gold',
      expected: 'inside',
    };
  }
  if (type === 'add_tag' || type === 'remove_tag') return { tag: '' };
  if (type === 'update_contact_field') return { field: 'name', value: '' };
  if (type === 'set_ticket_priority') return { priority: 'high' };
  if (type === 'assign_agent') return { team: '', agentId: '', notifyCustomer: true };
  if (type === 'create_deal') return { title: 'Prospek {{name}}', stage: 'qualified' };
  if (type === 'send_whatsapp') {
    return { mode: 'text', message: '', templateName: '', templateLanguage: 'id' };
  }
  if (type === 'add_loyalty_points' || type === 'redeem_loyalty_points') {
    return { points: 50, note: '' };
  }
  if (type === 'call_webhook') return { url: '' };
  return {};
}

function formatActionSummary(act: WorkflowAction): string {
  const cfg = act.config ?? {};
  if (act.type === 'delay') {
    const u = String(cfg.durationUnit ?? 'hours');
    const uLabel = u === 'days' ? 'hari' : u === 'minutes' ? 'menit' : 'jam';
    return `${String(cfg.durationValue ?? 1)} ${uLabel}${cfg.respectBusinessHours ? ' (jam kerja)' : ''}`;
  }
  if (act.type === 'condition') {
    const ct = String(cfg.conditionType ?? 'contact_has_tag');
    if (ct === 'contact_has_tag') return `Punya tag "${String(cfg.tag ?? '')}"`;
    if (ct === 'contact_not_has_tag') return `Tidak punya tag "${String(cfg.tag ?? '')}"`;
    if (ct === 'business_hours') return `Jam kerja: ${String(cfg.expected ?? 'inside')}`;
    if (ct === 'has_replied') return 'Sudah membalas chat?';
    if (ct === 'order_paid') return 'Order sudah dibayar?';
    return `${String(cfg.field ?? '')} ${String(cfg.operator ?? 'equals')} ${String(cfg.value ?? '')}`;
  }
  if (act.type === 'add_tag' || act.type === 'remove_tag') return String(cfg.tag ?? '');
  if (act.type === 'update_contact_field') {
    return `${String(cfg.field ?? '')} = ${String(cfg.value ?? '')}`;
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
    return `${String(cfg.title ?? '')} (${String(cfg.stage ?? 'new')})`;
  }
  if (act.type === 'add_loyalty_points') return `+${String(cfg.points ?? 0)} poin`;
  if (act.type === 'redeem_loyalty_points') return `-${String(cfg.points ?? 0)} poin`;
  if (act.type === 'send_whatsapp') {
    if (cfg.mode === 'template' && cfg.templateName) {
      return `Template: ${String(cfg.templateName)}`;
    }
    return String(cfg.message ?? '').slice(0, 55);
  }
  if (act.type === 'call_webhook') return String(cfg.url ?? '');
  return '';
}

function hasWebhookRecursive(list: WorkflowAction[]): boolean {
  return list.some(
    (a) =>
      a.type === 'call_webhook' ||
      (a.thenActions ? hasWebhookRecursive(a.thenActions) : false) ||
      (a.elseActions ? hasWebhookRecursive(a.elseActions) : false),
  );
}

function ActionFieldsEditor({
  action,
  onChange,
  compact = false,
}: {
  action: WorkflowAction;
  onChange: (next: WorkflowAction) => void;
  compact?: boolean;
}) {
  const cfg = action.config ?? {};
  const setCfg = (patch: Record<string, unknown>) =>
    onChange({ ...action, config: { ...cfg, ...patch } });

  if (action.type === 'delay') {
    return (
      <div className="space-y-2">
        <div className="grid grid-cols-2 gap-2">
          <input
            type="number"
            min={1}
            max={90}
            value={Number(cfg.durationValue ?? 24)}
            onChange={(e) => setCfg({ durationValue: Math.max(1, Number(e.target.value) || 1) })}
            className="rounded-lg border border-border bg-background px-2.5 py-1.5 text-xs text-foreground tabular-nums"
          />
          <select
            value={String(cfg.durationUnit ?? 'hours')}
            onChange={(e) => setCfg({ durationUnit: e.target.value })}
            className="rounded-lg border border-border bg-background px-2.5 py-1.5 text-xs text-foreground"
          >
            <option value="minutes">Menit</option>
            <option value="hours">Jam</option>
            <option value="days">Hari</option>
          </select>
        </div>
        <label className="inline-flex cursor-pointer items-center gap-2 text-[11px] text-muted-foreground">
          <input
            type="checkbox"
            checked={Boolean(cfg.respectBusinessHours)}
            onChange={(e) => setCfg({ respectBusinessHours: e.target.checked })}
            className="h-3.5 w-3.5 accent-primary"
          />
          Tunda eksekusi sampai jam operasional toko buka (disimpan persisten di database)
        </label>
      </div>
    );
  }

  if (action.type === 'condition' && !compact) {
    const condType = String(cfg.conditionType ?? 'contact_has_tag');
    const thenList = action.thenActions ?? [];
    const elseList = action.elseActions ?? [];
    return (
      <div className="space-y-3">
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          <select
            value={condType}
            onChange={(e) => setCfg({ conditionType: e.target.value })}
            className="rounded-lg border border-border bg-background px-2.5 py-1.5 text-xs text-foreground"
          >
            <option value="contact_has_tag">Kontak Punya Tag</option>
            <option value="contact_not_has_tag">Kontak Tidak Punya Tag</option>
            <option value="contact_attribute">Atribut / Skor / Tier Kontak</option>
            <option value="business_hours">Jam Operasional Toko</option>
            <option value="has_replied">Kontak Sudah Membalas Chat</option>
            <option value="order_paid">Order Sudah Dibayar Lunas</option>
          </select>

          {(condType === 'contact_has_tag' || condType === 'contact_not_has_tag') && (
            <input
              value={String(cfg.tag ?? '')}
              onChange={(e) => setCfg({ tag: e.target.value })}
              placeholder="Nama Tag (misal: VIP)"
              className="rounded-lg border border-border bg-background px-2.5 py-1.5 text-xs text-foreground"
            />
          )}

          {condType === 'business_hours' && (
            <select
              value={String(cfg.expected ?? 'inside')}
              onChange={(e) => setCfg({ expected: e.target.value })}
              className="rounded-lg border border-border bg-background px-2.5 py-1.5 text-xs text-foreground"
            >
              <option value="inside">Di Dalam Jam Kerja</option>
              <option value="outside">Di Luar Jam Kerja</option>
            </select>
          )}
        </div>

        {condType === 'contact_attribute' && (
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
            <input
              value={String(cfg.field ?? 'loyaltyTier')}
              onChange={(e) => setCfg({ field: e.target.value })}
              placeholder="loyaltyTier / leadScore / metadata.kota"
              className="rounded-lg border border-border bg-background px-2.5 py-1.5 text-xs text-foreground"
            />
            <select
              value={String(cfg.operator ?? 'equals')}
              onChange={(e) => setCfg({ operator: e.target.value })}
              className="rounded-lg border border-border bg-background px-2.5 py-1.5 text-xs text-foreground"
            >
              <option value="equals">Sama dengan (=)</option>
              <option value="not_equals">Tidak sama (!=)</option>
              <option value="contains">Mengandung</option>
              <option value="gt">Lebih besar (&gt;)</option>
              <option value="lt">Lebih kecil (&lt;)</option>
              <option value="exists">Ada nilainya</option>
            </select>
            <input
              value={String(cfg.value ?? '')}
              onChange={(e) => setCfg({ value: e.target.value })}
              placeholder="Nilai target..."
              className="rounded-lg border border-border bg-background px-2.5 py-1.5 text-xs text-foreground"
            />
          </div>
        )}

        <div className="grid grid-cols-1 gap-2.5 md:grid-cols-2">
          <div className="space-y-2 rounded-lg border border-emerald-200/80 bg-emerald-50/40 p-2.5">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-bold text-emerald-800">Jika YA (Benar)</span>
              <button
                type="button"
                onClick={() =>
                  onChange({
                    ...action,
                    thenActions: [
                      ...thenList,
                      { id: makeStepId(), type: 'send_whatsapp', config: defaultConfigForAction('send_whatsapp') },
                    ],
                  })
                }
                className="text-[11px] font-semibold text-emerald-700 hover:underline"
              >
                + Aksi
              </button>
            </div>
            {thenList.length === 0 ? (
              <p className="text-[11px] text-muted-foreground">Belum ada aksi cabang YA.</p>
            ) : (
              thenList.map((sub, si) => (
                <div key={sub.id ?? si} className="space-y-1.5 rounded-lg border border-border bg-card p-2">
                  <div className="flex items-center justify-between gap-1">
                    <select
                      value={sub.type}
                      onChange={(e) => {
                        const nt = e.target.value as WorkflowActionType;
                        const next = thenList.map((x, idx) =>
                          idx === si ? { ...x, type: nt, config: defaultConfigForAction(nt) } : x,
                        );
                        onChange({ ...action, thenActions: next });
                      }}
                      className="rounded border border-border bg-background px-1.5 py-1 text-[11px] font-medium text-foreground"
                    >
                      {Object.entries(ACTION_LABELS)
                        .filter(([k]) => k !== 'condition')
                        .map(([k, l]) => (
                          <option key={k} value={k}>
                            {l}
                          </option>
                        ))}
                    </select>
                    <button
                      type="button"
                      onClick={() =>
                        onChange({ ...action, thenActions: thenList.filter((_, idx) => idx !== si) })
                      }
                      className="text-[10px] text-rose-600 hover:underline"
                    >
                      Hapus
                    </button>
                  </div>
                  <ActionFieldsEditor
                    compact
                    action={sub}
                    onChange={(updated) =>
                      onChange({
                        ...action,
                        thenActions: thenList.map((x, idx) => (idx === si ? updated : x)),
                      })
                    }
                  />
                </div>
              ))
            )}
          </div>

          <div className="space-y-2 rounded-lg border border-slate-200 bg-muted/40 p-2.5">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-bold text-foreground">Jika TIDAK (Salah)</span>
              <button
                type="button"
                onClick={() =>
                  onChange({
                    ...action,
                    elseActions: [
                      ...elseList,
                      { id: makeStepId(), type: 'add_tag', config: defaultConfigForAction('add_tag') },
                    ],
                  })
                }
                className="text-[11px] font-semibold text-primary hover:underline"
              >
                + Aksi
              </button>
            </div>
            {elseList.length === 0 ? (
              <p className="text-[11px] text-muted-foreground">Belum ada aksi cabang TIDAK.</p>
            ) : (
              elseList.map((sub, si) => (
                <div key={sub.id ?? si} className="space-y-1.5 rounded-lg border border-border bg-card p-2">
                  <div className="flex items-center justify-between gap-1">
                    <select
                      value={sub.type}
                      onChange={(e) => {
                        const nt = e.target.value as WorkflowActionType;
                        const next = elseList.map((x, idx) =>
                          idx === si ? { ...x, type: nt, config: defaultConfigForAction(nt) } : x,
                        );
                        onChange({ ...action, elseActions: next });
                      }}
                      className="rounded border border-border bg-background px-1.5 py-1 text-[11px] font-medium text-foreground"
                    >
                      {Object.entries(ACTION_LABELS)
                        .filter(([k]) => k !== 'condition')
                        .map(([k, l]) => (
                          <option key={k} value={k}>
                            {l}
                          </option>
                        ))}
                    </select>
                    <button
                      type="button"
                      onClick={() =>
                        onChange({ ...action, elseActions: elseList.filter((_, idx) => idx !== si) })
                      }
                      className="text-[10px] text-rose-600 hover:underline"
                    >
                      Hapus
                    </button>
                  </div>
                  <ActionFieldsEditor
                    compact
                    action={sub}
                    onChange={(updated) =>
                      onChange({
                        ...action,
                        elseActions: elseList.map((x, idx) => (idx === si ? updated : x)),
                      })
                    }
                  />
                </div>
              ))
            )}
          </div>
        </div>
      </div>
    );
  }

  if (action.type === 'add_tag' || action.type === 'remove_tag') {
    return (
      <input
        required
        value={String(cfg.tag ?? '')}
        onChange={(e) => setCfg({ tag: e.target.value })}
        placeholder="Nama Tag (misal: VIP-Lead)"
        className="w-full rounded-lg border border-border bg-background px-2.5 py-1.5 text-xs text-foreground"
      />
    );
  }

  if (action.type === 'update_contact_field') {
    return (
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
        <input
          required
          value={String(cfg.field ?? '')}
          onChange={(e) => setCfg({ field: e.target.value })}
          placeholder="name / email / tag / custom"
          className="rounded-lg border border-border bg-background px-2.5 py-1.5 text-xs text-foreground"
        />
        <input
          required
          value={String(cfg.value ?? '')}
          onChange={(e) => setCfg({ value: e.target.value })}
          placeholder="Nilai baru..."
          className="rounded-lg border border-border bg-background px-2.5 py-1.5 text-xs text-foreground sm:col-span-2"
        />
      </div>
    );
  }

  if (action.type === 'set_ticket_priority') {
    return (
      <select
        value={String(cfg.priority ?? 'high')}
        onChange={(e) => setCfg({ priority: e.target.value })}
        className="w-full rounded-lg border border-border bg-background px-2.5 py-1.5 text-xs text-foreground"
      >
        <option value="low">Rendah (Low)</option>
        <option value="normal">Normal</option>
        <option value="high">Tinggi (High)</option>
        <option value="urgent">Mendesak (Urgent)</option>
      </select>
    );
  }

  if (action.type === 'assign_agent') {
    return (
      <div className="space-y-2">
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          <input
            value={String(cfg.team ?? '')}
            onChange={(e) => setCfg({ team: e.target.value })}
            placeholder="Nama Tim (misal: Tim CS & Retur)"
            className="rounded-lg border border-border bg-background px-2.5 py-1.5 text-xs text-foreground"
          />
          <input
            value={String(cfg.agentId ?? '')}
            onChange={(e) => setCfg({ agentId: e.target.value })}
            placeholder="UUID Agen (opsional)"
            className="rounded-lg border border-border bg-background px-2.5 py-1.5 text-xs text-foreground"
          />
        </div>
        <label className="inline-flex cursor-pointer items-center gap-2 text-[11px] text-muted-foreground">
          <input
            type="checkbox"
            checked={Boolean(cfg.notifyCustomer)}
            onChange={(e) => setCfg({ notifyCustomer: e.target.checked })}
            className="h-3.5 w-3.5 accent-primary"
          />
          Kirim pesan &ldquo;sedang disambungkan ke Admin&rdquo; (bot langsung berhenti)
        </label>
      </div>
    );
  }

  if (action.type === 'create_deal') {
    return (
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
        <input
          required
          value={String(cfg.title ?? '')}
          onChange={(e) => setCfg({ title: e.target.value })}
          placeholder="Judul Deal (boleh pakai {{name}})"
          className="rounded-lg border border-border bg-background px-2.5 py-1.5 text-xs text-foreground sm:col-span-2"
        />
        <select
          value={String(cfg.stage ?? 'new')}
          onChange={(e) => setCfg({ stage: e.target.value })}
          className="rounded-lg border border-border bg-background px-2.5 py-1.5 text-xs text-foreground"
        >
          <option value="new">New</option>
          <option value="qualified">Qualified</option>
          <option value="proposal">Proposal</option>
          <option value="negotiation">Negotiation</option>
        </select>
      </div>
    );
  }

  if (action.type === 'add_loyalty_points' || action.type === 'redeem_loyalty_points') {
    return (
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
        <input
          type="number"
          min={1}
          required
          value={Number(cfg.points ?? 50)}
          onChange={(e) => setCfg({ points: Math.max(1, Number(e.target.value) || 1) })}
          placeholder="Jumlah poin"
          className="rounded-lg border border-border bg-background px-2.5 py-1.5 text-xs text-foreground tabular-nums"
        />
        <input
          value={String(cfg.note ?? '')}
          onChange={(e) => setCfg({ note: e.target.value })}
          placeholder="Catatan transaksi poin (opsional)"
          className="rounded-lg border border-border bg-background px-2.5 py-1.5 text-xs text-foreground sm:col-span-2"
        />
      </div>
    );
  }

  if (action.type === 'send_whatsapp') {
    const mode = String(cfg.mode ?? 'text');
    return (
      <div className="space-y-2">
        <div className="flex flex-wrap items-center gap-2">
          <select
            value={mode}
            onChange={(e) => setCfg({ mode: e.target.value })}
            className="rounded-lg border border-border bg-background px-2.5 py-1 text-[11px] font-medium text-foreground"
          >
            <option value="text">Pesan Teks Biasa</option>
            <option value="template">Template WhatsApp Resmi</option>
          </select>
          <span className="text-[10px] text-muted-foreground">
            Otomatis lewati kontak Opt-Out &amp; dilindungi rate-limit
          </span>
        </div>
        {mode === 'template' && (
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
            <input
              value={String(cfg.templateName ?? '')}
              onChange={(e) => setCfg({ templateName: e.target.value })}
              placeholder="Nama template Meta (misal: reminder_order)"
              className="rounded-lg border border-border bg-background px-2.5 py-1.5 text-xs text-foreground sm:col-span-2"
            />
            <input
              value={String(cfg.templateLanguage ?? 'id')}
              onChange={(e) => setCfg({ templateLanguage: e.target.value })}
              placeholder="id"
              className="rounded-lg border border-border bg-background px-2.5 py-1.5 text-xs text-foreground"
            />
          </div>
        )}
        <textarea
          required={mode !== 'template'}
          rows={2}
          value={String(cfg.message ?? '')}
          onChange={(e) => setCfg({ message: e.target.value })}
          placeholder="Isi pesan WA (mendukung {{name}}, {{order_code}}, {{total}}, {{tier}})..."
          className="w-full rounded-lg border border-border bg-background px-2.5 py-1.5 text-xs text-foreground"
        />
      </div>
    );
  }

  if (action.type === 'call_webhook') {
    return (
      <input
        required
        type="url"
        value={String(cfg.url ?? '')}
        onChange={(e) => setCfg({ url: e.target.value })}
        placeholder="https://erp-anda.com/webhook/crm"
        className="w-full rounded-lg border border-border bg-background px-2.5 py-1.5 text-xs text-foreground"
      />
    );
  }

  return null;
}

export default function WorkflowsPage() {
  const { confirmDialog, toast, alertDialog } = useUiFeedback();
  const [workflows, setWorkflows] = useState<AutomationWorkflow[]>([]);
  const [loading, setLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'active' | 'inactive'>('all');

  const [showModal, setShowModal] = useState(false);
  const [editingWorkflow, setEditingWorkflow] = useState<AutomationWorkflow | null>(null);
  const [showAdvanced, setShowAdvanced] = useState(false);

  // Audit Drawer state
  const [auditWorkflow, setAuditWorkflow] = useState<AutomationWorkflow | null>(null);
  const [auditTab, setAuditTab] = useState<'executions' | 'logs'>('executions');
  const [executions, setExecutions] = useState<WorkflowExecutionItem[]>([]);
  const [execStatusFilter, setExecStatusFilter] = useState('all');
  const [execLoading, setExecLoading] = useState(false);
  const [expandedExecId, setExpandedExecId] = useState<string | null>(null);
  const [execStepsMap, setExecStepsMap] = useState<Record<string, WorkflowExecutionStepItem[]>>({});
  const [selectedLogs, setSelectedLogs] = useState<WorkflowLog[]>([]);

  // Form state
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [triggerType, setTriggerType] = useState<WorkflowTriggerType>('keyword_match');
  const [matchType, setMatchType] = useState<KeywordMatchType>('contains');
  const [keywords, setKeywords] = useState('komplain, rusak, refund');
  const [triggerTag, setTriggerTag] = useState('');
  const [triggerTier, setTriggerTier] = useState('');
  const [scheduleHour, setScheduleHour] = useState(9);
  const [scheduleTargetTag, setScheduleTargetTag] = useState('');
  const [actions, setActions] = useState<WorkflowAction[]>(DEFAULT_ACTIONS);

  // Exit Conditions
  const [exitOnReply, setExitOnReply] = useState(false);
  const [exitOnPaid, setExitOnPaid] = useState(false);
  const [exitOnHandover, setExitOnHandover] = useState(false);
  const [exitTag, setExitTag] = useState('');

  // Advanced Settings
  const [allowReEntry, setAllowReEntry] = useState(false);
  const [reEntryCooldownMinutes, setReEntryCooldownMinutes] = useState(0);

  // Webhook Secrets
  const [authHeaderName, setAuthHeaderName] = useState('Authorization');
  const [authHeaderValue, setAuthHeaderValue] = useState('');
  const [clearWebhookSecrets, setClearWebhookSecrets] = useState(false);
  const [saving, setSaving] = useState(false);

  const hasWebhookAction = hasWebhookRecursive(actions);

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
    setName('');
    setDescription('');
    setTriggerType('keyword_match');
    setMatchType('contains');
    setKeywords('komplain, rusak, refund');
    setTriggerTag('');
    setTriggerTier('');
    setScheduleHour(9);
    setScheduleTargetTag('');
    setActions(
      DEFAULT_ACTIONS.map((a) => ({ id: makeStepId(), type: a.type, config: { ...a.config } })),
    );
    setExitOnReply(false);
    setExitOnPaid(false);
    setExitOnHandover(false);
    setExitTag('');
    setAllowReEntry(false);
    setReEntryCooldownMinutes(0);
    setShowAdvanced(false);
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
    setTriggerTag(String(tc.tag ?? ''));
    setTriggerTier(String(tc.targetTier ?? ''));
    setScheduleHour(Number(tc.scheduleHour ?? 9));
    setScheduleTargetTag(String(tc.targetTag ?? ''));

    setActions(
      wf.actions?.length
        ? wf.actions.map((a) => ({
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

    const exits = wf.exitConditions ?? [];
    setExitOnReply(exits.some((c) => c.type === 'on_contact_reply'));
    setExitOnPaid(exits.some((c) => c.type === 'on_order_paid'));
    setExitOnHandover(exits.some((c) => c.type === 'on_handover'));
    setExitTag(exits.find((c) => c.type === 'on_tag_added')?.tag ?? '');

    setAllowReEntry(Boolean(wf.settings?.allowReEntry));
    setReEntryCooldownMinutes(Number(wf.settings?.reEntryCooldownMinutes ?? 0));
    setShowAdvanced(Boolean(wf.settings?.allowReEntry || wf.settings?.reEntryCooldownMinutes));

    setAuthHeaderName('Authorization');
    setAuthHeaderValue('');
    setClearWebhookSecrets(false);
    setShowModal(true);
  }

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

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();

    let triggerConfig: Record<string, unknown> = {};
    if (triggerType === 'keyword_match') {
      const parsedKeywords = (matchType === 'regex' ? keywords.split(/\r?\n/) : keywords.split(','))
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
          try {
            new RegExp(pattern, 'i');
          } catch {
            toast(`Pola regex tidak valid: ${pattern}`, 'info');
            return;
          }
        }
      }
      triggerConfig = { matchType, keywords: parsedKeywords };
    } else if (triggerType === 'tag_added' || triggerType === 'tag_removed') {
      triggerConfig = triggerTag.trim() ? { tag: triggerTag.trim() } : {};
    } else if (triggerType === 'loyalty_tier_upgraded') {
      triggerConfig = triggerTier.trim() ? { targetTier: triggerTier.trim() } : {};
    } else if (triggerType === 'scheduled') {
      triggerConfig = {
        scheduleHour: Math.min(Math.max(Number(scheduleHour) || 9, 0), 23),
        ...(scheduleTargetTag.trim() ? { targetTag: scheduleTargetTag.trim() } : {}),
      };
    }

    const exitConditions: WorkflowExitCondition[] = [];
    if (exitOnReply) exitConditions.push({ type: 'on_contact_reply' });
    if (exitOnPaid) exitConditions.push({ type: 'on_order_paid' });
    if (exitOnHandover) exitConditions.push({ type: 'on_handover' });
    if (exitTag.trim()) exitConditions.push({ type: 'on_tag_added', tag: exitTag.trim() });

    const payload: Record<string, unknown> = {
      name: name.trim(),
      description: description.trim() || null,
      triggerType,
      triggerConfig,
      actions,
      exitConditions,
      settings: {
        allowReEntry,
        reEntryCooldownMinutes: Math.max(0, Number(reEntryCooldownMinutes) || 0),
      },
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
        if (res.ok) {
          saved = res.data;
        } else if (res.fallbackToClient) {
          saved = await apiFetch<AutomationWorkflow>(`/workflows/${editingWorkflow.id}`, {
            method: 'PATCH',
            body: JSON.stringify(payload),
          });
        } else {
          throw new Error(res.error);
        }
        toast(`Workflow "${name.trim()}" berhasil diperbarui.`, 'success');
      } else {
        const res = await createWorkflowAction(payload);
        if (res.ok) {
          saved = res.data;
        } else if (res.fallbackToClient) {
          saved = await apiFetch<AutomationWorkflow>('/workflows', {
            method: 'POST',
            body: JSON.stringify(payload),
          });
        } else {
          throw new Error(res.error);
        }
        toast(`Workflow "${name.trim()}" berhasil dibuat.`, 'success');
      }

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
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Gagal menyimpan workflow.', 'error');
    } finally {
      setSaving(false);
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

  async function openAuditDrawer(wf: AutomationWorkflow) {
    setAuditWorkflow(wf);
    setAuditTab('executions');
    setExpandedExecId(null);
    setExecStatusFilter('all');
    await Promise.all([loadExecutions(wf.id, 'all'), loadLogs(wf.id)]);
  }

  async function loadExecutions(workflowId: string, status: string) {
    setExecLoading(true);
    try {
      const res = await listWorkflowExecutionsAction(workflowId, { status });
      if (res.ok) {
        setExecutions(Array.isArray(res.data) ? res.data : []);
      } else if (res.fallbackToClient) {
        const qs = status && status !== 'all' ? `?status=${encodeURIComponent(status)}` : '';
        const data = await apiFetch<WorkflowExecutionItem[]>(
          `/workflows/${workflowId}/executions${qs}`,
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
      await Promise.all([loadExecutions(wf.id, execStatusFilter), loadWorkflows()]);
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Gagal membatalkan eksekusi.', 'error');
    }
  }

  return (
    <AppShell title="Automasi Workflow">
      <div className="space-y-6">
        <PageHeader
          title="Automasi Workflow & Follow-Up Otomatis"
          description="Bangun alur kerja Trigger → Jeda Waktu Persisten → Percabangan → Aksi dengan Exit Condition otomatis, aman saat container Docker restart."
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
                ? 'Buat aturan follow-up, penandaan tag, eskalasi komplain, atau reward poin loyalty otomatis.'
                : 'Coba ubah kata kunci pencarian atau filter status.'
            }
            actionLabel={workflows.length === 0 ? '+ Buat Workflow Pertama' : undefined}
            onAction={workflows.length === 0 ? openCreateModal : undefined}
          />
        ) : (
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            {filteredWorkflows.map((wf) => {
              const hasDelay = (wf.actions ?? []).some((a) => a.type === 'delay');
              const exitCount = (wf.exitConditions ?? []).length;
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
                    <div className="flex items-center gap-3 text-xs font-semibold text-muted-foreground tabular-nums">
                      <span className="inline-flex items-center gap-1">
                        <Activity className="h-3.5 w-3.5 text-primary" strokeWidth={1.75} />
                        {wf.runsCount}x
                      </span>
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
                        onClick={() => void openAuditDrawer(wf)}
                        className="rounded-lg bg-primary/10 px-2.5 py-1.5 text-xs font-semibold text-primary hover:bg-primary/15"
                      >
                        Audit &amp; Log
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Create / Edit Modal */}
      {showModal && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-[2px]">
          <div className="max-h-[92vh] w-full max-w-3xl overflow-y-auto rounded-2xl border border-border bg-card p-6 shadow-2xl">
            <div className="flex items-center justify-between border-b border-border pb-4">
              <div>
                <h3 className="font-heading text-lg font-bold text-foreground">
                  {editingWorkflow ? 'Edit Automasi Workflow' : 'Buat Automasi Workflow'}
                </h3>
                <p className="text-xs text-muted-foreground">
                  Gunakan jeda waktu persisten, percabangan Jika/Maka, dan aturan berhenti otomatis.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowModal(false)}
                className="rounded-lg p-1.5 text-muted-foreground hover:bg-muted"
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
                    placeholder="Contoh: Follow-Up Order Belum Dibayar (24 Jam)"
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

              {triggerType === 'keyword_match' && (
                <div className="space-y-1.5 rounded-xl border border-border bg-muted/30 p-3.5">
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-4">
                    <select
                      value={matchType}
                      onChange={(e) => setMatchType(e.target.value as KeywordMatchType)}
                      className="h-9 rounded-lg border border-border bg-background px-2.5 text-xs font-medium text-foreground"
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
                <div className="flex items-center gap-2">
                  <StopCircle className="h-4 w-4 text-indigo-600" strokeWidth={1.75} />
                  <span className="text-xs font-bold uppercase tracking-wide text-indigo-900">
                    2. Aturan Berhenti Otomatis (Exit Conditions)
                  </span>
                </div>
                <p className="text-[11px] text-indigo-800/80">
                  Mencegah pesan follow-up tetap terkirim jika tujuan sudah tercapai (misalnya pelanggan sudah membayar atau membalas).
                </p>
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  <label className="flex cursor-pointer items-center gap-2 text-xs text-foreground">
                    <input
                      type="checkbox"
                      checked={exitOnReply}
                      onChange={(e) => setExitOnReply(e.target.checked)}
                      className="h-4 w-4 accent-primary"
                    />
                    Berhenti jika pelanggan sudah membalas chat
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

                    <ActionFieldsEditor
                      action={act}
                      onChange={(updated) => updateAction(idx, updated)}
                    />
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
                  <span>Pengaturan Lanjutan (Anti-Duplikat &amp; Masuk Ulang)</span>
                  {showAdvanced ? (
                    <ChevronDown className="h-4 w-4 text-muted-foreground" strokeWidth={1.75} />
                  ) : (
                    <ChevronRight className="h-4 w-4 text-muted-foreground" strokeWidth={1.75} />
                  )}
                </button>
                {showAdvanced && (
                  <div className="grid grid-cols-1 gap-3 border-t border-border p-4 sm:grid-cols-2">
                    <label className="flex cursor-pointer items-center gap-2 text-xs text-foreground">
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
                        Jeda minimal masuk ulang (menit, 0 = tanpa jeda)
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
                  </div>
                )}
              </div>

              <div className="flex justify-end gap-2 border-t border-border pt-4">
                <button
                  type="button"
                  onClick={() => setShowModal(false)}
                  className="rounded-lg border border-border bg-background px-4 py-2 text-sm font-medium text-foreground hover:bg-muted"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground hover:bg-primary-hover disabled:opacity-50"
                >
                  {saving
                    ? 'Menyimpan...'
                    : editingWorkflow
                      ? 'Simpan Perubahan'
                      : 'Simpan Workflow'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Audit & Execution History Drawer */}
      <DetailDrawer
        open={Boolean(auditWorkflow)}
        onOpenChange={(open) => {
          if (!open) setAuditWorkflow(null);
        }}
        title={`Audit Eksekusi: ${auditWorkflow?.name ?? ''}`}
        description="Pantau status jadwal drip, riwayat tiap langkah, dan alasan error/stop per kontak."
        className="sm:max-w-2xl"
      >
        <div className="space-y-4">
          <div className="flex items-center gap-2 border-b border-border pb-2">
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

          {auditTab === 'executions' ? (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center gap-1.5">
                {['all', 'waiting', 'completed', 'exited', 'failed', 'cancelled'].map((st) => (
                  <button
                    key={st}
                    type="button"
                    onClick={() => {
                      setExecStatusFilter(st);
                      if (auditWorkflow) void loadExecutions(auditWorkflow.id, st);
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
                          <div className="flex items-center gap-2">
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
                          {(ex.status === 'waiting' || ex.status === 'queued') && auditWorkflow && (
                            <button
                              type="button"
                              onClick={() => void handleCancelExecution(auditWorkflow, ex)}
                              className="rounded-lg border border-rose-200 bg-rose-50 px-2 py-1 text-[11px] font-semibold text-rose-700 hover:bg-rose-100"
                            >
                              Batalkan
                            </button>
                          )}
                          {auditWorkflow && (
                            <button
                              type="button"
                              onClick={() => void toggleExpandExecution(auditWorkflow.id, ex.id)}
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
                              return (
                                <div
                                  key={st.id}
                                  className="rounded-lg border border-border bg-card p-2.5"
                                >
                                  <div className="flex items-center justify-between gap-2">
                                    <span className="font-semibold text-foreground">
                                      {st.stepLabel || st.stepType}
                                    </span>
                                    <span
                                      className={`inline-flex rounded-full px-2 py-0.5 text-[10px] font-semibold ${stBadge.cls}`}
                                    >
                                      {stBadge.label}
                                    </span>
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
          ) : selectedLogs.length === 0 ? (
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
          )}
        </div>
      </DetailDrawer>
    </AppShell>
  );
}
