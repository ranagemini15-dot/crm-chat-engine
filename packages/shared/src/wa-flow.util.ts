export type MetaFlowStatus = 'DRAFT' | 'PUBLISHED' | 'DEPRECATED' | 'THROTTLED' | 'BLOCKED';

export interface MetaFlowValidationIssue {
  severity: 'error' | 'warning';
  path: string;
  message: string;
}

export interface MetaFlowValidationResult {
  valid: boolean;
  errors: MetaFlowValidationIssue[];
  warnings: MetaFlowValidationIssue[];
  screenCount: number;
  terminalScreens: string[];
}

export interface ParsedNfmReply {
  responseJson: Record<string, unknown>;
  flowToken?: string;
  sourceFormat: 'cloud_api' | 'evolution_baileys';
}

const VALID_FLOW_JSON_VERSIONS = new Set([
  '3.0',
  '3.1',
  '4.0',
  '5.0',
  '6.0',
  '6.1',
  '6.2',
  '7.0',
  '7.1',
]);

const SCREEN_ID_RE = /^[A-Z][A-Z0-9_]*$/;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const META_FLOW_CATEGORIES = [
  'SIGN_UP',
  'SIGN_IN',
  'APPOINTMENT_BOOKING',
  'LEAD_GENERATION',
  'CONTACT_US',
  'CUSTOMER_SUPPORT',
  'SURVEY',
  'OTHER',
] as const;

export type MetaFlowCategory = (typeof META_FLOW_CATEGORIES)[number];

/**
 * Validates a Meta WhatsApp Flows JSON schema before saving or publishing to Meta Graph API.
 */
export function validateMetaFlowJson(raw: unknown): MetaFlowValidationResult {
  const errors: MetaFlowValidationIssue[] = [];
  const warnings: MetaFlowValidationIssue[] = [];
  const terminalScreens: string[] = [];

  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return {
      valid: false,
      errors: [
        {
          severity: 'error',
          path: '$',
          message: 'Skema Flow JSON harus berupa objek JSON yang valid.',
        },
      ],
      warnings,
      screenCount: 0,
      terminalScreens,
    };
  }

  const doc = raw as Record<string, unknown>;

  const version = typeof doc.version === 'string' ? doc.version.trim() : '';
  if (!version) {
    errors.push({
      severity: 'error',
      path: 'version',
      message: 'Properti "version" wajib diisi (disarankan "6.0").',
    });
  } else if (!VALID_FLOW_JSON_VERSIONS.has(version)) {
    errors.push({
      severity: 'error',
      path: 'version',
      message: `Versi Flow JSON "${version}" tidak dikenali. Gunakan 5.0, 6.0, 6.1, 6.2, 7.0, atau 7.1.`,
    });
  }

  const routingModel =
    doc.routing_model && typeof doc.routing_model === 'object' && !Array.isArray(doc.routing_model)
      ? (doc.routing_model as Record<string, unknown>)
      : null;

  const dataApiVersion =
    typeof doc.data_api_version === 'string' ? doc.data_api_version.trim() : '';
  if ((routingModel || dataApiVersion) && dataApiVersion !== '3.0') {
    errors.push({
      severity: 'error',
      path: 'data_api_version',
      message: 'Untuk endpoint Data Exchange Meta Flows, "data_api_version" wajib bernilai "3.0".',
    });
  }

  const screens = Array.isArray(doc.screens) ? doc.screens : null;
  if (!screens || screens.length === 0) {
    errors.push({
      severity: 'error',
      path: 'screens',
      message: 'Skema harus memiliki minimal 1 layar di dalam array "screens".',
    });
    return {
      valid: false,
      errors,
      warnings,
      screenCount: 0,
      terminalScreens,
    };
  }

  if (screens.length > 50) {
    errors.push({
      severity: 'error',
      path: 'screens',
      message: 'Jumlah layar melebihi batas maksimal Meta (50 layar).',
    });
  }

  const seenIds = new Set<string>();
  const terminalSet = new Set<string>();

  screens.forEach((rawScreen, sIdx) => {
    const basePath = `screens[${sIdx}]`;
    if (!rawScreen || typeof rawScreen !== 'object' || Array.isArray(rawScreen)) {
      errors.push({
        severity: 'error',
        path: basePath,
        message: 'Setiap layar harus berupa objek JSON.',
      });
      return;
    }

    const screen = rawScreen as Record<string, unknown>;
    const id = typeof screen.id === 'string' ? screen.id.trim() : '';

    if (!id) {
      errors.push({
        severity: 'error',
        path: `${basePath}.id`,
        message: 'ID layar wajib diisi.',
      });
    } else if (!SCREEN_ID_RE.test(id)) {
      errors.push({
        severity: 'error',
        path: `${basePath}.id`,
        message: `ID layar "${id}" harus huruf kapital (A-Z), angka, dan underscore (contoh: FORM_SCREEN).`,
      });
    } else if (seenIds.has(id)) {
      errors.push({
        severity: 'error',
        path: `${basePath}.id`,
        message: `ID layar "${id}" duplikat. Setiap layar wajib memiliki ID unik.`,
      });
    } else {
      seenIds.add(id);
    }

    const title = typeof screen.title === 'string' ? screen.title : '';
    if (title.length > 80) {
      warnings.push({
        severity: 'warning',
        path: `${basePath}.title`,
        message: `Judul layar "${id || sIdx}" melebihi 80 karakter dan berisiko terpotong di aplikasi WhatsApp.`,
      });
    }

    const isTerminal = screen.terminal === true;
    if (isTerminal && id) {
      terminalScreens.push(id);
      terminalSet.add(id);
    }

    const layout =
      screen.layout && typeof screen.layout === 'object' && !Array.isArray(screen.layout)
        ? (screen.layout as Record<string, unknown>)
        : null;

    if (!layout) {
      errors.push({
        severity: 'error',
        path: `${basePath}.layout`,
        message: `Layar "${id || sIdx}" wajib memiliki objek "layout".`,
      });
      return;
    }

    if (layout.type !== 'SingleColumnLayout') {
      errors.push({
        severity: 'error',
        path: `${basePath}.layout.type`,
        message: `layout.type harus bernilai "SingleColumnLayout" (ditemukan: ${String(layout.type ?? 'kosong')}).`,
      });
    }

    const children = Array.isArray(layout.children) ? layout.children : null;
    if (!children || children.length === 0) {
      errors.push({
        severity: 'error',
        path: `${basePath}.layout.children`,
        message: `Layar "${id || sIdx}" wajib memiliki minimal 1 komponen pada "layout.children".`,
      });
      return;
    }

    let hasTerminalAction = false;
    const componentNames = new Set<string>();

    children.forEach((rawChild, cIdx) => {
      const cPath = `${basePath}.layout.children[${cIdx}]`;
      if (!rawChild || typeof rawChild !== 'object' || Array.isArray(rawChild)) {
        errors.push({
          severity: 'error',
          path: cPath,
          message: 'Setiap komponen di children harus berupa objek.',
        });
        return;
      }
      const child = rawChild as Record<string, unknown>;
      const cType = typeof child.type === 'string' ? child.type : '';
      if (!cType) {
        errors.push({
          severity: 'error',
          path: `${cPath}.type`,
          message: 'Tipe komponen wajib diisi.',
        });
      }

      if (typeof child.name === 'string' && child.name.trim()) {
        const nameKey = child.name.trim();
        if (componentNames.has(nameKey)) {
          errors.push({
            severity: 'error',
            path: `${cPath}.name`,
            message: `Nama input "${nameKey}" duplikat di layar "${id || sIdx}".`,
          });
        } else {
          componentNames.add(nameKey);
        }
      }

      if (cType === 'Footer') {
        const label = typeof child.label === 'string' ? child.label : '';
        if (label.length > 35) {
          warnings.push({
            severity: 'warning',
            path: `${cPath}.label`,
            message: `Label tombol Footer "${label.slice(0, 20)}..." melebihi 35 karakter.`,
          });
        }
        const action =
          child['on-click-action'] &&
          typeof child['on-click-action'] === 'object' &&
          !Array.isArray(child['on-click-action'])
            ? (child['on-click-action'] as Record<string, unknown>)
            : null;
        if (action && (action.name === 'complete' || action.name === 'data_exchange')) {
          hasTerminalAction = true;
        }
      }
    });

    if (isTerminal && !hasTerminalAction) {
      errors.push({
        severity: 'error',
        path: `${basePath}.layout.children`,
        message: `Layar terminal "${id || sIdx}" wajib memiliki komponen Footer dengan on-click-action "complete" atau "data_exchange".`,
      });
    }
  });

  if (terminalScreens.length === 0) {
    errors.push({
      severity: 'error',
      path: 'screens',
      message: 'Minimal 1 layar wajib ditandai "terminal": true agar formulir dapat diselesaikan.',
    });
  }

  if (routingModel) {
    for (const [fromScreen, targets] of Object.entries(routingModel)) {
      if (!seenIds.has(fromScreen)) {
        errors.push({
          severity: 'error',
          path: `routing_model.${fromScreen}`,
          message: `Screen "${fromScreen}" di routing_model tidak ditemukan pada daftar "screens".`,
        });
      }
      if (!Array.isArray(targets)) {
        errors.push({
          severity: 'error',
          path: `routing_model.${fromScreen}`,
          message: `Transisi routing_model.${fromScreen} harus berupa array string ID layar.`,
        });
        continue;
      }
      if (terminalSet.has(fromScreen) && targets.length > 0) {
        warnings.push({
          severity: 'warning',
          path: `routing_model.${fromScreen}`,
          message: `Layar terminal "${fromScreen}" sebaiknya memiliki daftar transisi kosong ([]).`,
        });
      }
      for (const t of targets) {
        if (typeof t !== 'string' || !seenIds.has(t)) {
          errors.push({
            severity: 'error',
            path: `routing_model.${fromScreen}`,
            message: `Tujuan transisi "${String(t)}" tidak ditemukan pada daftar "screens".`,
          });
        }
      }
    }
  }

  return {
    valid: errors.length === 0,
    errors,
    warnings,
    screenCount: screens.length,
    terminalScreens,
  };
}

const SKIP_STEP_TYPES = new Set(['update_contact', 'call_webhook', 'assign_agent']);

/**
 * Generates an official Meta Flow JSON v6.0 schema from visual CRM Flow steps.
 */
export function generateMetaFlowJsonFromSteps(params: {
  flowName: string;
  steps: Array<{
    key: string;
    label: string;
    prompt?: string;
    fieldType: string;
    options?: string[];
    required?: boolean;
  }>;
}): Record<string, unknown> {
  const inputSteps = params.steps.filter((s) => !SKIP_STEP_TYPES.has(s.fieldType));
  const children: Array<Record<string, unknown>> = [
    {
      type: 'TextSubheading',
      text: (params.flowName || 'Formulir Pelanggan').slice(0, 80),
    },
  ];
  const payloadMap: Record<string, string> = {};

  for (const step of inputSteps) {
    const cleanKey = step.key.replace(/[^a-zA-Z0-9_]/g, '_') || 'field';
    const label = (step.label || cleanKey).slice(0, 30);
    const required = step.required !== false;
    payloadMap[cleanKey] = `\${form.${cleanKey}}`;

    if (
      (step.fieldType === 'select' || step.fieldType === 'list' || step.fieldType === 'buttons') &&
      step.options?.length
    ) {
      const dataSource = step.options.slice(0, 20).map((opt, idx) => ({
        id: opt.trim().slice(0, 40) || `opsi_${idx + 1}`,
        title: opt.trim().slice(0, 30) || `Opsi ${idx + 1}`,
      }));

      children.push({
        type: step.fieldType === 'buttons' && dataSource.length <= 5 ? 'RadioButtonsGroup' : 'Dropdown',
        name: cleanKey,
        label,
        required,
        'data-source': dataSource,
      });
    } else if (step.fieldType === 'date') {
      children.push({
        type: 'DatePicker',
        name: cleanKey,
        label,
        required,
      });
    } else {
      const inputType =
        step.fieldType === 'number'
          ? 'number'
          : step.fieldType === 'email'
            ? 'email'
            : step.fieldType === 'phone'
              ? 'phone'
              : 'text';
      children.push({
        type: 'TextInput',
        name: cleanKey,
        label,
        'input-type': inputType,
        required,
      });
    }
  }

  children.push({
    type: 'Footer',
    label: 'Kirim Formulir',
    'on-click-action': {
      name: 'complete',
      payload: payloadMap,
    },
  });

  return {
    version: '6.0',
    data_api_version: '3.0',
    routing_model: {
      FORM_SCREEN: [],
    },
    screens: [
      {
        id: 'FORM_SCREEN',
        title: (params.flowName || 'Formulir').slice(0, 80),
        terminal: true,
        layout: {
          type: 'SingleColumnLayout',
          children,
        },
      },
    ],
  };
}

/**
 * Generates a deterministic flow_token binding a Meta Flow send to the CRM flow & conversation.
 */
export function buildFlowToken(flowId: string, conversationId: string, nonce: string): string {
  const safeNonce = nonce.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 24) || 't0';
  return `wf:${flowId}:${conversationId}:${safeNonce}`.slice(0, 128);
}

/**
 * Parses our structured flow_token back into UUIDs if valid.
 */
export function parseFlowToken(
  token?: string | null,
): { flowId: string; conversationId: string } | null {
  if (!token || typeof token !== 'string') return null;
  const parts = token.trim().split(':');
  if (parts.length < 3 || parts[0] !== 'wf') return null;
  const flowId = parts[1];
  const conversationId = parts[2];
  if (!UUID_RE.test(flowId) || !UUID_RE.test(conversationId)) return null;
  return { flowId, conversationId };
}

function safeJsonParseObject(raw: unknown): Record<string, unknown> | undefined {
  if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
    return raw as Record<string, unknown>;
  }
  if (typeof raw === 'string' && raw.trim()) {
    try {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        return parsed as Record<string, unknown>;
      }
    } catch {
      return undefined;
    }
  }
  return undefined;
}

/**
 * Safely parses WhatsApp Flow form submissions (nfm_reply) from BOTH:
 * 1. Official Meta WhatsApp Cloud API webhook payload (`interactive.nfm_reply.response_json`)
 * 2. Evolution API / Baileys payload (`message.interactiveResponseMessage.nativeFlowResponseMessage.paramsJson`)
 */
export function extractNfmReplyFromWebhook(
  data: Record<string, unknown>,
): ParsedNfmReply | undefined {
  if (!data || typeof data !== 'object') return undefined;

  // 1. Official Meta Cloud API format candidates
  const message = data.message as Record<string, unknown> | undefined;
  const messagesArr = Array.isArray(data.messages)
    ? (data.messages as Array<Record<string, unknown>>)
    : undefined;
  const cloudCandidates = [
    data.interactive,
    message?.interactive,
    messagesArr?.[0]?.interactive,
  ];

  for (const cand of cloudCandidates) {
    if (!cand || typeof cand !== 'object') continue;
    const inter = cand as Record<string, unknown>;
    const nfm = inter.nfm_reply as Record<string, unknown> | undefined;
    if (nfm && (inter.type === 'nfm_reply' || nfm.response_json !== undefined)) {
      const parsed = safeJsonParseObject(nfm.response_json);
      if (parsed) {
        const flowToken =
          typeof parsed.flow_token === 'string'
            ? parsed.flow_token
            : typeof nfm.flow_token === 'string'
              ? nfm.flow_token
              : undefined;
        return {
          responseJson: parsed,
          flowToken,
          sourceFormat: 'cloud_api',
        };
      }
    }
  }

  // 2. Evolution API / Baileys interactiveResponseMessage format
  const interactiveResp = message?.interactiveResponseMessage as Record<string, unknown> | undefined;
  const nativeFlowResp = interactiveResp?.nativeFlowResponseMessage as
    | Record<string, unknown>
    | undefined;
  if (nativeFlowResp && nativeFlowResp.paramsJson !== undefined) {
    const parsed = safeJsonParseObject(nativeFlowResp.paramsJson);
    if (parsed) {
      const flowToken =
        typeof parsed.flow_token === 'string'
          ? parsed.flow_token
          : undefined;
      return {
        responseJson: parsed,
        flowToken,
        sourceFormat: 'evolution_baileys',
      };
    }
  }

  return undefined;
}
