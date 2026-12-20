import type {
  WorkflowActionStep,
  WorkflowExitCondition,
  WorkflowSettings,
} from '../../database/schema';

export interface WorkflowValidationIssue {
  severity: 'error' | 'warning';
  code: string;
  stepId?: string;
  message: string;
}

export interface WorkflowValidationResult {
  valid: boolean;
  errors: WorkflowValidationIssue[];
  warnings: WorkflowValidationIssue[];
}

export interface WorkflowGraphNodeRef {
  id: string;
  name: string;
  triggerType: string;
  triggerConfig: Record<string, unknown>;
  actions: WorkflowActionStep[];
}

const MAX_REGEX_LENGTH = 120;
const MAX_TOTAL_STEPS = 35;
const MAX_CONDITION_DEPTH = 3;

interface CollectedActionsMeta {
  totalSteps: number;
  hasDelay: boolean;
  hasSendWhatsapp: boolean;
  hasWebhook: boolean;
  addedTags: Set<string>;
  removedTags: Set<string>;
  addsLoyaltyPoints: boolean;
}

function collectActionsAndValidate(
  actions: WorkflowActionStep[] | undefined,
  errors: WorkflowValidationIssue[],
  warnings: WorkflowValidationIssue[],
  meta: CollectedActionsMeta,
  depth = 0,
  prefix = 'step',
): void {
  if (!Array.isArray(actions)) return;

  actions.forEach((act, idx) => {
    const stepId = act.id?.trim() || `${prefix}_${idx}`;
    meta.totalSteps += 1;

    if (meta.totalSteps > MAX_TOTAL_STEPS) {
      if (meta.totalSteps === MAX_TOTAL_STEPS + 1) {
        errors.push({
          severity: 'error',
          code: 'TOO_MANY_STEPS',
          stepId,
          message: `Jumlah total langkah melebihi batas aman (${MAX_TOTAL_STEPS} langkah).`,
        });
      }
      return;
    }

    const cfg = (act.config ?? {}) as Record<string, unknown>;

    if (act.type === 'delay') {
      meta.hasDelay = true;
      const val = Number(cfg.durationValue ?? cfg.value ?? cfg.duration ?? 0);
      if (!Number.isFinite(val) || val <= 0) {
        errors.push({
          severity: 'error',
          code: 'INVALID_DELAY',
          stepId,
          message: `Langkah jeda (${stepId}) harus memiliki durasi lebih dari 0.`,
        });
      }
      return;
    }

    if (act.type === 'condition') {
      if (depth >= MAX_CONDITION_DEPTH) {
        errors.push({
          severity: 'error',
          code: 'CONDITION_DEPTH_EXCEEDED',
          stepId,
          message: `Percabangan bersarang terlalu dalam (maksimal ${MAX_CONDITION_DEPTH} tingkat).`,
        });
        return;
      }
      const thenCount = Array.isArray(act.thenActions) ? act.thenActions.length : 0;
      const elseCount = Array.isArray(act.elseActions) ? act.elseActions.length : 0;
      if (thenCount === 0 && elseCount === 0) {
        errors.push({
          severity: 'error',
          code: 'EMPTY_CONDITION_BRANCHES',
          stepId,
          message: `Node percabangan (${act.label || stepId}) tidak memiliki aksi di cabang YA maupun TIDAK.`,
        });
      }
      const condType = String(cfg.conditionType ?? cfg.type ?? 'contact_has_tag').toLowerCase();
      if (
        (condType === 'contact_has_tag' || condType === 'contact_not_has_tag') &&
        !String(cfg.tag ?? cfg.value ?? '').trim()
      ) {
        errors.push({
          severity: 'error',
          code: 'CONDITION_MISSING_TAG',
          stepId,
          message: `Node percabangan tag (${act.label || stepId}) wajib mengisi nama tag.`,
        });
      }

      collectActionsAndValidate(act.thenActions, errors, warnings, meta, depth + 1, `${stepId}_then`);
      collectActionsAndValidate(act.elseActions, errors, warnings, meta, depth + 1, `${stepId}_else`);
      return;
    }

    if (act.type === 'send_whatsapp') {
      meta.hasSendWhatsapp = true;
      const mode = String(cfg.mode ?? 'text').toLowerCase();
      const message = String(cfg.message ?? '').trim();
      const templateName = String(cfg.templateName ?? '').trim();
      if (mode === 'template') {
        if (!templateName) {
          errors.push({
            severity: 'error',
            code: 'WA_MISSING_TEMPLATE',
            stepId,
            message: `Langkah Kirim Template WA (${act.label || stepId}) wajib mengisi nama template Meta.`,
          });
        }
      } else if (!message) {
        errors.push({
          severity: 'error',
          code: 'WA_MISSING_MESSAGE',
          stepId,
          message: `Langkah Kirim Pesan WA (${act.label || stepId}) tidak boleh kosong.`,
        });
      }
      return;
    }

    if (act.type === 'add_tag') {
      const tag = String(cfg.tag ?? '').trim();
      if (!tag) {
        errors.push({
          severity: 'error',
          code: 'MISSING_TAG',
          stepId,
          message: `Langkah Tambah Tag (${act.label || stepId}) wajib mengisi nama tag.`,
        });
      } else {
        meta.addedTags.add(tag.toLowerCase());
      }
      return;
    }

    if (act.type === 'remove_tag') {
      const tag = String(cfg.tag ?? '').trim();
      if (!tag) {
        errors.push({
          severity: 'error',
          code: 'MISSING_TAG',
          stepId,
          message: `Langkah Hapus Tag (${act.label || stepId}) wajib mengisi nama tag.`,
        });
      } else {
        meta.removedTags.add(tag.toLowerCase());
      }
      return;
    }

    if (act.type === 'update_contact_field') {
      const field = String(cfg.field ?? '').trim();
      const value = String(cfg.value ?? '').trim();
      if (!field || !value) {
        errors.push({
          severity: 'error',
          code: 'INVALID_CONTACT_FIELD',
          stepId,
          message: `Langkah Perbarui Field Kontak (${act.label || stepId}) wajib mengisi nama field dan nilainya.`,
        });
      }
      return;
    }

    if (act.type === 'call_webhook') {
      meta.hasWebhook = true;
      const rawUrl = String(cfg.url ?? '').trim();
      if (!rawUrl || !/^https?:\/\//i.test(rawUrl)) {
        errors.push({
          severity: 'error',
          code: 'INVALID_WEBHOOK_URL',
          stepId,
          message: `Langkah Webhook (${act.label || stepId}) wajib menggunakan URL http:// atau https:// yang valid.`,
        });
      }
      return;
    }

    if (act.type === 'add_loyalty_points' || act.type === 'redeem_loyalty_points') {
      const pts = Number(cfg.points ?? 0);
      if (!Number.isFinite(pts) || pts <= 0) {
        errors.push({
          severity: 'error',
          code: 'INVALID_POINTS',
          stepId,
          message: `Langkah Poin Loyalty (${act.label || stepId}) wajib bernilai lebih dari 0.`,
        });
      }
      if (act.type === 'add_loyalty_points') {
        meta.addsLoyaltyPoints = true;
      }
    }
  });
}

function summarizeActionGraph(actions: WorkflowActionStep[] | undefined): {
  addedTags: Set<string>;
  removedTags: Set<string>;
  addsLoyaltyPoints: boolean;
  hasDelay: boolean;
} {
  const meta: CollectedActionsMeta = {
    totalSteps: 0,
    hasDelay: false,
    hasSendWhatsapp: false,
    hasWebhook: false,
    addedTags: new Set<string>(),
    removedTags: new Set<string>(),
    addsLoyaltyPoints: false,
  };
  collectActionsAndValidate(actions, [], [], meta, 0);
  return meta;
}

function canWorkflowTriggerAnother(
  source: { triggerType: string; addedTags: Set<string>; removedTags: Set<string>; addsLoyaltyPoints: boolean },
  target: { triggerType: string; triggerConfig: Record<string, unknown> },
): boolean {
  if (target.triggerType === 'tag_added' && source.addedTags.size > 0) {
    const targetTag = String(target.triggerConfig?.tag ?? '').trim().toLowerCase();
    return !targetTag || source.addedTags.has(targetTag);
  }
  if (target.triggerType === 'tag_removed' && source.removedTags.size > 0) {
    const targetTag = String(target.triggerConfig?.tag ?? '').trim().toLowerCase();
    return !targetTag || source.removedTags.has(targetTag);
  }
  if (target.triggerType === 'loyalty_tier_upgraded' && source.addsLoyaltyPoints) {
    return true;
  }
  return false;
}

export function validateWorkflowDefinition(
  input: {
    id?: string;
    name?: string;
    triggerType: string;
    triggerConfig?: Record<string, unknown>;
    actions: WorkflowActionStep[];
    exitConditions?: WorkflowExitCondition[];
    settings?: WorkflowSettings;
  },
  existingActiveWorkflows: WorkflowGraphNodeRef[] = [],
): WorkflowValidationResult {
  const errors: WorkflowValidationIssue[] = [];
  const warnings: WorkflowValidationIssue[] = [];
  const tc = (input.triggerConfig ?? {}) as Record<string, unknown>;

  // 1. Validate trigger config
  if (input.triggerType === 'keyword_match') {
    const keywords = Array.isArray(tc.keywords)
      ? tc.keywords.map((k) => String(k ?? '').trim()).filter(Boolean)
      : String(tc.keywords ?? '')
          .split(',')
          .map((k) => k.trim())
          .filter(Boolean);
    if (keywords.length === 0) {
      errors.push({
        severity: 'error',
        code: 'MISSING_KEYWORDS',
        message: 'Pemicu Kata Kunci wajib memiliki minimal 1 kata kunci atau pola regex.',
      });
    } else if (String(tc.matchType ?? '').toLowerCase() === 'regex') {
      for (const pattern of keywords) {
        if (pattern.length > MAX_REGEX_LENGTH) {
          errors.push({
            severity: 'error',
            code: 'REGEX_TOO_LONG',
            message: `Pola regex melebihi batas maksimal ${MAX_REGEX_LENGTH} karakter.`,
          });
          break;
        }
        if (/(\([^)]*[+*][^)]*\))[+*]/.test(pattern) || /\.\*\.\*/.test(pattern)) {
          errors.push({
            severity: 'error',
            code: 'UNSAFE_REGEX',
            message: `Pola regex "${pattern}" berisiko lambat (ReDoS). Sederhanakan pola.`,
          });
          break;
        }
        try {
          new RegExp(pattern, 'i');
        } catch {
          errors.push({
            severity: 'error',
            code: 'INVALID_REGEX',
            message: `Pola regex tidak valid: "${pattern}".`,
          });
          break;
        }
      }
    }
  } else if (input.triggerType === 'no_reply_timeout') {
    const mins =
      tc.timeoutMinutes !== undefined
        ? Number(tc.timeoutMinutes)
        : Number(tc.timeoutHours ?? 4) * 60;
    if (!Number.isFinite(mins) || mins < 15 || mins > 10_080) {
      errors.push({
        severity: 'error',
        code: 'INVALID_TIMEOUT',
        message: 'Durasi No-Reply Timeout harus antara 15 menit hingga 7 hari (168 jam).',
      });
    }
  }

  // 2. Validate action graph
  if (!Array.isArray(input.actions) || input.actions.length === 0) {
    errors.push({
      severity: 'error',
      code: 'NO_ACTIONS',
      message: 'Workflow wajib memiliki minimal 1 langkah aksi.',
    });
  }

  const meta: CollectedActionsMeta = {
    totalSteps: 0,
    hasDelay: false,
    hasSendWhatsapp: false,
    hasWebhook: false,
    addedTags: new Set<string>(),
    removedTags: new Set<string>(),
    addsLoyaltyPoints: false,
  };
  collectActionsAndValidate(input.actions, errors, warnings, meta, 0);

  // 3. Detect Self-Loops
  if (input.triggerType === 'tag_added' && meta.addedTags.size > 0) {
    const triggerTag = String(tc.tag ?? '').trim().toLowerCase();
    if (!triggerTag || meta.addedTags.has(triggerTag)) {
      errors.push({
        severity: 'error',
        code: 'SELF_LOOP_TAG',
        message: triggerTag
          ? `Loop tak terbatas terdeteksi: pemicu tag "${triggerTag}" memicu aksi tambah tag yang sama.`
          : 'Loop tak terbatas berisiko terjadi: pemicu "Semua Tag Ditambahkan" memiliki aksi Tambah Tag tanpa filter.',
      });
    }
  }

  if (input.triggerType === 'tag_removed' && meta.removedTags.size > 0) {
    const triggerTag = String(tc.tag ?? '').trim().toLowerCase();
    if (!triggerTag || meta.removedTags.has(triggerTag)) {
      errors.push({
        severity: 'error',
        code: 'SELF_LOOP_TAG',
        message: triggerTag
          ? `Loop tak terbatas terdeteksi: pemicu hapus tag "${triggerTag}" memicu aksi hapus tag yang sama.`
          : 'Loop tak terbatas berisiko terjadi: pemicu "Semua Tag Dihapus" memiliki aksi Hapus Tag tanpa filter.',
      });
    }
  }

  if (
    input.triggerType === 'message_received' &&
    input.settings?.allowReEntry === true &&
    Number(input.settings?.reEntryCooldownMinutes ?? 0) === 0 &&
    meta.hasSendWhatsapp &&
    !meta.hasDelay
  ) {
    warnings.push({
      severity: 'warning',
      code: 'RAPID_REENTRY_SPAM_RISK',
      message:
        'Pemicu Semua Pesan dengan Re-Entry aktif tanpa cooldown & tanpa jeda berisiko mengirim pesan berulang cepat.',
    });
  }

  if (
    (input.triggerType === 'scheduled' ||
      input.triggerType === 'abandoned_cart' ||
      input.triggerType === 'no_reply_timeout') &&
    !meta.hasSendWhatsapp &&
    !meta.hasWebhook
  ) {
    warnings.push({
      severity: 'warning',
      code: 'NO_OUTBOUND_ACTION',
      message:
        'Workflow follow-up/terjadwal ini belum memiliki aksi Kirim Pesan WA atau Webhook.',
    });
  }

  if (meta.hasSendWhatsapp && (input.exitConditions ?? []).length === 0 && meta.hasDelay) {
    warnings.push({
      severity: 'warning',
      code: 'NO_EXIT_CONDITIONS',
      message:
        'Disarankan mengaktifkan Exit Condition (misal berhenti saat pelanggan membalas atau sudah bayar) pada sequence berjeda.',
    });
  }

  // 4. Cross-workflow cycle detection (DFS)
  const candidateId = input.id || '__candidate__';
  const candidateNode = {
    id: candidateId,
    name: input.name?.trim() || 'Workflow Ini',
    triggerType: input.triggerType,
    triggerConfig: tc,
    addedTags: meta.addedTags,
    removedTags: meta.removedTags,
    addsLoyaltyPoints: meta.addsLoyaltyPoints,
    hasDelay: meta.hasDelay,
  };

  const graphNodes = [
    candidateNode,
    ...existingActiveWorkflows
      .filter((w) => w.id !== candidateId)
      .map((w) => {
        const s = summarizeActionGraph(w.actions);
        return {
          id: w.id,
          name: w.name,
          triggerType: w.triggerType,
          triggerConfig: (w.triggerConfig ?? {}) as Record<string, unknown>,
          ...s,
        };
      }),
  ];

  const adjacency = new Map<string, string[]>();
  for (const src of graphNodes) {
    const neighbors: string[] = [];
    for (const dst of graphNodes) {
      if (src.id === dst.id) continue;
      if (canWorkflowTriggerAnother(src, dst)) {
        neighbors.push(dst.id);
      }
    }
    adjacency.set(src.id, neighbors);
  }

  const nameMap = new Map(graphNodes.map((n) => [n.id, n.name]));
  const delayMap = new Map(graphNodes.map((n) => [n.id, n.hasDelay]));
  const visited = new Set<string>();
  const path: string[] = [];

  const dfs = (nodeId: string): string[] | null => {
    path.push(nodeId);
    visited.add(nodeId);
    for (const nextId of adjacency.get(nodeId) ?? []) {
      const idx = path.indexOf(nextId);
      if (idx !== -1) {
        return [...path.slice(idx), nextId];
      }
      if (!visited.has(nextId)) {
        const found = dfs(nextId);
        if (found) return found;
      }
    }
    path.pop();
    return null;
  };

  const cycle = dfs(candidateId);
  if (cycle && cycle.length >= 2) {
    const cycleWithoutLast = cycle.slice(0, -1);
    const hasDelayInCycle = cycleWithoutLast.some((id) => delayMap.get(id));
    const chainLabel = cycle.map((id) => nameMap.get(id) ?? id).join(' → ');
    if (!hasDelayInCycle) {
      errors.push({
        severity: 'error',
        code: 'CROSS_WORKFLOW_CYCLE',
        message: `Siklus antar-workflow tanpa jeda terdeteksi: ${chainLabel}. Ubah tag/pemicu agar tidak saling memanggil terus-menerus.`,
      });
    } else {
      warnings.push({
        severity: 'warning',
        code: 'CROSS_WORKFLOW_CYCLE_DELAYED',
        message: `Potensi siklus antar-workflow terdeteksi (${chainLabel}). Proteksi batas kedalaman eksekusi aktif.`,
      });
    }
  }

  return {
    valid: errors.length === 0,
    errors,
    warnings,
  };
}
