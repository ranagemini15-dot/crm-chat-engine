import type {
  WorkflowAction,
  WorkflowActionType,
  WorkflowExitCondition,
  WorkflowSettings,
  WorkflowTriggerType,
  WorkflowValidationIssue,
  WorkflowValidationResult,
} from '../types';

export const TRIGGER_LABELS: Record<WorkflowTriggerType, string> = {
  message_received: 'Saat Pesan Masuk (Semua Chat)',
  keyword_match: 'Saat Pesan Cocok Kata Kunci / Regex',
  first_greeting: 'Saat Pesan Pertama Kontak Baru',
  out_of_office: 'Saat Chat di Luar Jam Kerja (OOO)',
  ctwa_lead: 'Saat Lead Masuk dari Iklan CTWA',
  flow_completed: 'Saat WhatsApp Flow Dikirim (nfm_reply)',
  ticket_escalated: 'Saat Tiket Dialihkan ke Admin',
  contact_created: 'Saat Kontak Baru Dibuat',
  tag_added: 'Saat Tag Ditambahkan ke Kontak',
  tag_removed: 'Saat Tag Dihapus dari Kontak',
  order_created: 'Saat Pesanan Baru Dibuat (Commerce)',
  order_paid: 'Saat Pesanan Sudah Dibayar Lunas',
  abandoned_cart: 'Saat Keranjang / Order Ditinggalkan',
  no_reply_timeout: 'Saat Pelanggan Tidak Membalas (Timeout)',
  loyalty_tier_upgraded: 'Saat Level Member Loyalty Naik',
  scheduled: 'Terjadwal Harian / Mingguan',
  webhook_trigger: 'Dari Webhook Eksternal (API)',
};

export const TRIGGER_GROUPS: Array<{ label: string; items: WorkflowTriggerType[] }> = [
  {
    label: 'Chat, Flow & Follow-Up',
    items: [
      'no_reply_timeout',
      'flow_completed',
      'ctwa_lead',
      'message_received',
      'keyword_match',
      'first_greeting',
      'out_of_office',
      'ticket_escalated',
    ],
  },
  {
    label: 'Kontak & Tag',
    items: ['contact_created', 'tag_added', 'tag_removed'],
  },
  {
    label: 'Pesanan, Keranjang & Loyalty',
    items: ['abandoned_cart', 'order_created', 'order_paid', 'loyalty_tier_upgraded'],
  },
  {
    label: 'Jadwal & Sistem Eksternal',
    items: ['scheduled', 'webhook_trigger'],
  },
];

export const ACTION_LABELS: Record<WorkflowActionType, string> = {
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

export const EXEC_STATUS_STYLE: Record<string, { label: string; cls: string }> = {
  waiting: {
    label: 'Terjadwal / Menunggu',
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
    label: 'Terkirim / Dieksekusi',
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

export const WAIT_REASON_LABELS: Record<string, { label: string; cls: string }> = {
  delay: {
    label: 'Jeda Follow-Up',
    cls: 'bg-amber-50 text-amber-700 ring-1 ring-amber-600/15',
  },
  quiet_hours: {
    label: 'Ditahan Quiet Hours',
    cls: 'bg-indigo-50 text-indigo-700 ring-1 ring-indigo-600/15',
  },
  rate_limit: {
    label: 'Antre Jeda Aman',
    cls: 'bg-sky-50 text-sky-700 ring-1 ring-sky-600/15',
  },
  daily_quota: {
    label: 'Kuota Harian Penuh',
    cls: 'bg-rose-50 text-rose-700 ring-1 ring-rose-600/15',
  },
};

export const WORKDAY_OPTIONS: Array<{ value: number; short: string }> = [
  { value: 1, short: 'Sen' },
  { value: 2, short: 'Sel' },
  { value: 3, short: 'Rab' },
  { value: 4, short: 'Kam' },
  { value: 5, short: 'Jum' },
  { value: 6, short: 'Sab' },
  { value: 0, short: 'Min' },
];

export const DEFAULT_ACTIONS: WorkflowAction[] = [
  { type: 'add_tag', config: { tag: 'Prioritas-Komplain' } },
  { type: 'set_ticket_priority', config: { priority: 'urgent' } },
];

export function makeStepId(): string {
  return `st_${Math.random().toString(36).slice(2, 8)}`;
}

export function defaultConfigForAction(type: WorkflowActionType): Record<string, unknown> {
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
    return {
      mode: 'text',
      message: '',
      templateName: '',
      templateLanguage: 'id',
      respectBusinessHours: true,
    };
  }
  if (type === 'add_loyalty_points' || type === 'redeem_loyalty_points') {
    return { points: 50, note: '' };
  }
  if (type === 'call_webhook') return { url: '' };
  return {};
}

export function formatActionSummary(act: WorkflowAction): string {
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
    const qhSuffix = cfg.respectBusinessHours ? ' • jam kerja' : '';
    if (cfg.mode === 'template' && cfg.templateName) {
      return `Template: ${String(cfg.templateName)}${qhSuffix}`;
    }
    return `${String(cfg.message ?? '').slice(0, 50)}${qhSuffix}`;
  }
  if (act.type === 'call_webhook') return String(cfg.url ?? '');
  return '';
}

export function hasWebhookRecursive(list: WorkflowAction[]): boolean {
  return list.some(
    (a) =>
      a.type === 'call_webhook' ||
      (a.thenActions ? hasWebhookRecursive(a.thenActions) : false) ||
      (a.elseActions ? hasWebhookRecursive(a.elseActions) : false),
  );
}

export function validateWorkflowClient(input: {
  triggerType: WorkflowTriggerType;
  triggerConfig: Record<string, unknown>;
  actions: WorkflowAction[];
  exitConditions: WorkflowExitCondition[];
  settings: WorkflowSettings;
}): WorkflowValidationResult {
  const errors: WorkflowValidationIssue[] = [];
  const warnings: WorkflowValidationIssue[] = [];
  let hasDelay = false;
  let hasSendWa = false;
  const addedTags = new Set<string>();
  const removedTags = new Set<string>();

  const walk = (list: WorkflowAction[], depth = 0) => {
    for (const act of list) {
      const cfg = act.config ?? {};
      if (act.type === 'delay') {
        hasDelay = true;
        if (Number(cfg.durationValue ?? 0) <= 0) {
          errors.push({
            severity: 'error',
            code: 'INVALID_DELAY',
            stepId: act.id,
            message: 'Langkah Jeda Waktu harus memiliki durasi lebih dari 0.',
          });
        }
      } else if (act.type === 'condition') {
        if (depth >= 3) {
          errors.push({
            severity: 'error',
            code: 'CONDITION_DEPTH_EXCEEDED',
            stepId: act.id,
            message: 'Percabangan bersarang maksimal 3 tingkat.',
          });
        }
        const tLen = act.thenActions?.length ?? 0;
        const eLen = act.elseActions?.length ?? 0;
        if (tLen === 0 && eLen === 0) {
          errors.push({
            severity: 'error',
            code: 'EMPTY_CONDITION_BRANCHES',
            stepId: act.id,
            message: 'Node percabangan Jika/Maka tidak boleh kosong di kedua cabang.',
          });
        }
        if (act.thenActions?.length) walk(act.thenActions, depth + 1);
        if (act.elseActions?.length) walk(act.elseActions, depth + 1);
      } else if (act.type === 'send_whatsapp') {
        hasSendWa = true;
        const mode = String(cfg.mode ?? 'text');
        if (mode === 'template' && !String(cfg.templateName ?? '').trim()) {
          errors.push({
            severity: 'error',
            code: 'WA_MISSING_TEMPLATE',
            stepId: act.id,
            message: 'Langkah Kirim Template WA wajib mengisi nama template Meta.',
          });
        } else if (mode !== 'template' && !String(cfg.message ?? '').trim()) {
          errors.push({
            severity: 'error',
            code: 'WA_MISSING_MESSAGE',
            stepId: act.id,
            message: 'Isi pesan WhatsApp tidak boleh kosong.',
          });
        }
      } else if (act.type === 'add_tag') {
        const t = String(cfg.tag ?? '').trim().toLowerCase();
        if (t) addedTags.add(t);
      } else if (act.type === 'remove_tag') {
        const t = String(cfg.tag ?? '').trim().toLowerCase();
        if (t) removedTags.add(t);
      }
    }
  };

  walk(input.actions);

  if (input.triggerType === 'tag_added' && addedTags.size > 0) {
    const trig = String(input.triggerConfig.tag ?? '').trim().toLowerCase();
    if (!trig || addedTags.has(trig)) {
      errors.push({
        severity: 'error',
        code: 'SELF_LOOP_TAG',
        message: trig
          ? `Loop terdeteksi: pemicu tag "${trig}" memicu tambah tag yang sama.`
          : 'Pemicu Semua Tag Ditambahkan tidak boleh berisi aksi Tambah Tag tanpa filter.',
      });
    }
  }

  if (input.triggerType === 'tag_removed' && removedTags.size > 0) {
    const trig = String(input.triggerConfig.tag ?? '').trim().toLowerCase();
    if (!trig || removedTags.has(trig)) {
      errors.push({
        severity: 'error',
        code: 'SELF_LOOP_TAG',
        message: trig
          ? `Loop terdeteksi: pemicu hapus tag "${trig}" memicu hapus tag yang sama.`
          : 'Pemicu Semua Tag Dihapus tidak boleh berisi aksi Hapus Tag tanpa filter.',
      });
    }
  }

  if (input.triggerType === 'no_reply_timeout') {
    const mins = Number(input.triggerConfig.timeoutMinutes ?? 240);
    if (!Number.isFinite(mins) || mins < 15 || mins > 10080) {
      errors.push({
        severity: 'error',
        code: 'INVALID_TIMEOUT',
        message: 'Durasi No-Reply Timeout harus antara 15 menit hingga 7 hari.',
      });
    }
  }

  if (hasSendWa && hasDelay && input.exitConditions.length === 0) {
    warnings.push({
      severity: 'warning',
      code: 'NO_EXIT_CONDITIONS',
      message:
        'Disarankan mengaktifkan aturan Berhenti Otomatis (saat pelanggan membalas / bayar lunas) untuk sequence berjeda.',
    });
  }

  return { valid: errors.length === 0, errors, warnings };
}
