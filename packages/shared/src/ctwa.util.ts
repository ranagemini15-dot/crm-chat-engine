export interface CtwaReferralPayload {
  ctwaClid?: string;
  sourceId?: string;
  sourceUrl?: string;
  sourceType?: string;
  headline?: string;
  body?: string;
  mediaType?: string;
  mediaUrl?: string;
  thumbnailUrl?: string;
}

export interface CtwaAttributionRecord {
  campaignId?: string | null;
  campaignName?: string | null;
  adCode?: string | null;
  platform?: string | null;
  ctwaClid?: string | null;
  sourceId?: string | null;
  sourceUrl?: string | null;
  sourceType?: string | null;
  headline?: string | null;
  body?: string | null;
  mediaType?: string | null;
  attributedAt: string;
}

function asRecord(val: unknown): Record<string, unknown> | undefined {
  if (!val || typeof val !== 'object' || Array.isArray(val)) return undefined;
  return val as Record<string, unknown>;
}

function pickStr(obj: Record<string, unknown> | undefined, keys: string[]): string | undefined {
  if (!obj) return undefined;
  for (const key of keys) {
    const val = obj[key];
    if (typeof val === 'string') {
      const trimmed = val.trim();
      if (trimmed) return trimmed;
    } else if (typeof val === 'number' && Number.isFinite(val)) {
      return String(val);
    }
  }
  return undefined;
}

function mergeReferralFromSource(
  target: CtwaReferralPayload,
  source: Record<string, unknown> | undefined,
): void {
  if (!source) return;

  if (!target.ctwaClid) {
    target.ctwaClid = pickStr(source, ['ctwa_clid', 'ctwaClid']);
  }
  if (!target.sourceId) {
    target.sourceId = pickStr(source, ['source_id', 'sourceId', 'ad_id', 'adId']);
  }
  if (!target.sourceUrl) {
    target.sourceUrl = pickStr(source, ['source_url', 'sourceUrl']);
  }
  if (!target.sourceType) {
    target.sourceType = pickStr(source, ['source_type', 'sourceType']);
  }
  if (!target.headline) {
    target.headline = pickStr(source, ['headline', 'title']);
  }
  if (!target.body) {
    target.body = pickStr(source, ['body', 'description']);
  }
  if (!target.mediaType) {
    target.mediaType = pickStr(source, ['media_type', 'mediaType']);
  }
  if (!target.mediaUrl) {
    target.mediaUrl = pickStr(source, ['image_url', 'video_url', 'media_url', 'mediaUrl']);
  }
  if (!target.thumbnailUrl) {
    target.thumbnailUrl = pickStr(source, ['thumbnail_url', 'thumbnailUrl']);
  }
}

/**
 * Safely extracts CTWA referral attribution from both:
 * - Meta WhatsApp Cloud API (`snake_case`: `data.referral`, `data.messages[0].referral`)
 * - Evolution API / Baileys (`camelCase`: `extendedTextMessage`/`imageMessage`/`videoMessage`
 *   `contextInfo.externalAdReply`, plus `data.contextInfo.externalAdReply`)
 *
 * Tolerates null, undefined, partial, and numeric-ID payloads without throwing.
 */
export function extractCtwaReferralFromWebhook(
  data: unknown,
): CtwaReferralPayload | undefined {
  const root = asRecord(data);
  if (!root) return undefined;

  const message = asRecord(root.message);
  const messagesArr = Array.isArray(root.messages) ? root.messages : undefined;
  const firstMsg = asRecord(messagesArr?.[0]);
  const firstMsgMessage = asRecord(firstMsg?.message);

  const rootContext = asRecord(root.contextInfo);
  const msgContext = asRecord(message?.contextInfo);
  const extContext = asRecord(asRecord(message?.extendedTextMessage)?.contextInfo);
  const imgContext = asRecord(asRecord(message?.imageMessage)?.contextInfo);
  const vidContext = asRecord(asRecord(message?.videoMessage)?.contextInfo);
  const docContext = asRecord(asRecord(message?.documentMessage)?.contextInfo);
  const btnContext = asRecord(asRecord(message?.buttonsResponseMessage)?.contextInfo);
  const firstExtContext = asRecord(asRecord(firstMsgMessage?.extendedTextMessage)?.contextInfo);

  const candidates: Array<Record<string, unknown> | undefined> = [
    asRecord(root.referral),
    asRecord(firstMsg?.referral),
    asRecord(msgContext?.referral),
    asRecord(rootContext?.referral),
    asRecord(extContext?.externalAdReply),
    asRecord(imgContext?.externalAdReply),
    asRecord(vidContext?.externalAdReply),
    asRecord(docContext?.externalAdReply),
    asRecord(btnContext?.externalAdReply),
    asRecord(msgContext?.externalAdReply),
    asRecord(rootContext?.externalAdReply),
    asRecord(firstExtContext?.externalAdReply),
  ];

  const merged: CtwaReferralPayload = {};
  for (const candidate of candidates) {
    mergeReferralFromSource(merged, candidate);
  }

  const hasAny = Boolean(
    merged.ctwaClid ||
      merged.sourceId ||
      merged.sourceUrl ||
      merged.headline ||
      merged.body ||
      merged.mediaType ||
      merged.mediaUrl ||
      merged.thumbnailUrl,
  );

  return hasAny ? merged : undefined;
}

/**
 * Interpolates lightweight CTWA greeting variables:
 * `{{name|Kak}}`, `{{headline}}`, `{{campaign_name}}`.
 */
export function renderCtwaGreeting(
  template: string,
  vars: {
    name?: string | null;
    headline?: string | null;
    campaignName?: string | null;
  },
): string {
  return template.replace(
    /\{\{\s*([a-zA-Z0-9_]+)(?:\s*\|\s*([^}]+?))?\s*\}\}/g,
    (_match, key: string, fallback?: string) => {
      const k = key.toLowerCase();
      let value = '';
      if (k === 'name' || k === 'nama') {
        value = (vars.name ?? '').trim();
      } else if (k === 'headline' || k === 'judul_iklan') {
        value = (vars.headline ?? '').trim();
      } else if (k === 'campaign_name' || k === 'kampanye') {
        value = (vars.campaignName ?? '').trim();
      }
      if (value) return value;
      return fallback !== undefined ? fallback.trim() : '';
    },
  );
}
