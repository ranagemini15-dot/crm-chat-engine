import { and, eq, or, sql, type SQL } from 'drizzle-orm';
import { contacts, type SegmentRuleDef } from '../../database/schema';

export type SegmentRule = SegmentRuleDef;

export const EXCLUDED_OPT_OUT_TAGS = [
  'blacklist',
  'unsubscribed',
  'opt-out',
  'opt_out',
  'dnd',
] as const;

export interface ContactCursorPayload {
  ts: string;
  id: string;
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SAFE_FIELD_KEY_RE = /^[a-zA-Z0-9_]{1,64}$/;

export function encodeContactCursor(updatedAt: Date | string | null | undefined, id: string): string | null {
  if (!updatedAt || !UUID_RE.test(id)) return null;
  const dateObj = updatedAt instanceof Date ? updatedAt : new Date(updatedAt);
  if (Number.isNaN(dateObj.getTime())) return null;
  return Buffer.from(JSON.stringify({ ts: dateObj.toISOString(), id }), 'utf8').toString('base64url');
}

export function decodeContactCursor(raw?: string | null): ContactCursorPayload | null {
  if (!raw || typeof raw !== 'string') return null;
  try {
    const decoded = JSON.parse(Buffer.from(raw, 'base64url').toString('utf8')) as Partial<ContactCursorPayload>;
    if (!decoded.ts || !decoded.id) return null;
    if (Number.isNaN(Date.parse(decoded.ts))) return null;
    if (!UUID_RE.test(decoded.id)) return null;
    return { ts: new Date(decoded.ts).toISOString(), id: decoded.id };
  } catch {
    return null;
  }
}

export function buildBlacklistTagExistsSql(): SQL {
  return sql`EXISTS (
    SELECT 1 FROM unnest(${contacts.tags}) AS _t
    WHERE lower(trim(_t)) = ANY(ARRAY['blacklist','unsubscribed','opt-out','opt_out','dnd']::text[])
  )`;
}

export function buildNoUserGroupSql(): SQL {
  return sql`NOT EXISTS (
    SELECT 1 FROM unnest(${contacts.tags}) AS _t
    WHERE trim(_t) <> '' AND trim(_t) NOT LIKE 'offer:%'
  )`;
}

export function buildOptInFilterSql(optIn?: string): SQL | undefined {
  if (!optIn || optIn === 'all') return undefined;
  if (optIn === 'opt_in') {
    return and(eq(contacts.optInBroadcast, true), sql`NOT ${buildBlacklistTagExistsSql()}`);
  }
  if (optIn === 'opt_out') {
    return eq(contacts.optInBroadcast, false);
  }
  if (optIn === 'blacklisted') {
    return or(eq(contacts.optInBroadcast, false), buildBlacklistTagExistsSql());
  }
  return undefined;
}

export function buildSingleSegmentRuleSql(rule: SegmentRule): SQL | undefined {
  if (!rule || !rule.field || !rule.operator) return undefined;
  const field = rule.field.trim();
  const op = rule.operator;
  const rawVal = rule.value;

  if (field === 'tag') {
    const val = String(rawVal ?? '').trim();
    if (op === 'is_empty') return buildNoUserGroupSql();
    if (op === 'not_empty') return sql`NOT ${buildNoUserGroupSql()}`;
    if (!val) return undefined;
    if (op === 'eq' || op === 'contains') {
      return sql`EXISTS (
        SELECT 1 FROM unnest(${contacts.tags}) AS _t
        WHERE lower(_t) ${op === 'eq' ? sql`= ${val.toLowerCase()}` : sql`LIKE ${`%${val.toLowerCase()}%`}`}
      )`;
    }
    if (op === 'neq' || op === 'not_contains') {
      return sql`NOT EXISTS (
        SELECT 1 FROM unnest(${contacts.tags}) AS _t
        WHERE lower(_t) ${op === 'neq' ? sql`= ${val.toLowerCase()}` : sql`LIKE ${`%${val.toLowerCase()}%`}`}
      )`;
    }
    return undefined;
  }

  if (field === 'optInBroadcast') {
    const boolVal = rawVal === true || rawVal === 'true' || rawVal === 1;
    return op === 'neq' ? eq(contacts.optInBroadcast, !boolVal) : eq(contacts.optInBroadcast, boolVal);
  }

  if (field === 'isActive') {
    const boolVal = rawVal === true || rawVal === 'true' || rawVal === 1;
    return op === 'neq' ? eq(contacts.isActive, !boolVal) : eq(contacts.isActive, boolVal);
  }

  if (field === 'leadScore') {
    const num = Number(rawVal);
    if (!Number.isFinite(num)) return undefined;
    if (op === 'gte') return sql`${contacts.leadScore} >= ${num}`;
    if (op === 'lte') return sql`${contacts.leadScore} <= ${num}`;
    if (op === 'neq') return sql`${contacts.leadScore} <> ${num}`;
    return sql`${contacts.leadScore} = ${num}`;
  }

  if (field === 'lastActivityDays') {
    const days = Math.max(0, Math.min(Math.floor(Number(rawVal) || 0), 3650));
    if (days <= 0 && op !== 'gte') return undefined;
    // lte: aktif dalam N hari terakhir; gte: tidak aktif >= N hari terakhir
    if (op === 'lte' || op === 'eq') {
      return sql`COALESCE(${contacts.lastActivityAt}, ${contacts.updatedAt}) >= NOW() - make_interval(days => ${days})`;
    }
    return sql`COALESCE(${contacts.lastActivityAt}, ${contacts.updatedAt}) < NOW() - make_interval(days => ${days})`;
  }

  if (field === 'createdDaysAgo') {
    const days = Math.max(0, Math.min(Math.floor(Number(rawVal) || 0), 3650));
    if (op === 'lte' || op === 'eq') {
      return sql`${contacts.createdAt} >= NOW() - make_interval(days => ${days})`;
    }
    return sql`${contacts.createdAt} < NOW() - make_interval(days => ${days})`;
  }

  if (field === 'customerType' || field === 'region' || field === 'address') {
    const jsonKey = field;
    const expr = sql`COALESCE(${contacts.metadata}->>${jsonKey}, '')`;
    if (op === 'is_empty') return sql`trim(${expr}) = ''`;
    if (op === 'not_empty') return sql`trim(${expr}) <> ''`;
    const val = String(rawVal ?? '').trim();
    if (!val) return undefined;
    if (op === 'eq') return sql`lower(${expr}) = ${val.toLowerCase()}`;
    if (op === 'neq') return sql`lower(${expr}) <> ${val.toLowerCase()}`;
    if (op === 'contains') return sql`${expr} ILIKE ${`%${val}%`}`;
    if (op === 'not_contains') return sql`${expr} NOT ILIKE ${`%${val}%`}`;
    return undefined;
  }

  if (field.startsWith('customField:')) {
    const key = field.slice('customField:'.length).trim();
    if (!SAFE_FIELD_KEY_RE.test(key)) return undefined;
    const expr = sql`COALESCE(${contacts.metadata}->'customFields'->>${key}, '')`;
    if (op === 'is_empty') return sql`trim(${expr}) = ''`;
    if (op === 'not_empty') return sql`trim(${expr}) <> ''`;
    const val = String(rawVal ?? '').trim();
    if (!val) return undefined;
    if (op === 'eq') return sql`lower(${expr}) = ${val.toLowerCase()}`;
    if (op === 'neq') return sql`lower(${expr}) <> ${val.toLowerCase()}`;
    if (op === 'contains') return sql`${expr} ILIKE ${`%${val}%`}`;
    if (op === 'not_contains') return sql`${expr} NOT ILIKE ${`%${val}%`}`;
    if (op === 'gte' || op === 'lte') {
      const asNum = Number(val);
      if (Number.isFinite(asNum) && /^-?\d+(\.\d+)?$/.test(val)) {
        return op === 'gte'
          ? sql`CASE WHEN (${expr}) ~ '^-?[0-9]+(\\.[0-9]+)?$' THEN (${expr})::numeric >= ${asNum} ELSE FALSE END`
          : sql`CASE WHEN (${expr}) ~ '^-?[0-9]+(\\.[0-9]+)?$' THEN (${expr})::numeric <= ${asNum} ELSE FALSE END`;
      }
      return op === 'gte' ? sql`${expr} >= ${val}` : sql`${expr} <= ${val}`;
    }
  }

  return undefined;
}

export function buildSegmentWhereSql(
  rules: SegmentRule[] | null | undefined,
  matchMode: 'all' | 'any' = 'all',
): SQL | undefined {
  if (!Array.isArray(rules) || rules.length === 0) return undefined;
  const clauses = rules
    .map((r) => buildSingleSegmentRuleSql(r))
    .filter((c): c is SQL => c !== undefined);

  if (clauses.length === 0) return undefined;
  if (clauses.length === 1) return clauses[0];
  return matchMode === 'any' ? or(...clauses) : and(...clauses);
}

export function validateSafeWebhookUrl(rawUrl: string): { ok: boolean; reason?: string } {
  const trimmed = rawUrl.trim();
  if (!trimmed) return { ok: true };

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { ok: false, reason: 'Format URL webhook tidak valid.' };
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return { ok: false, reason: 'URL webhook hanya boleh menggunakan protokol http:// atau https://.' };
  }

  const host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (
    host === 'localhost' ||
    host.endsWith('.localhost') ||
    host.endsWith('.local') ||
    host.endsWith('.internal') ||
    host === '0.0.0.0' ||
    host === '::1' ||
    host === '::' ||
    host.startsWith('fc') ||
    host.startsWith('fd') ||
    host.startsWith('fe80:')
  ) {
    return { ok: false, reason: 'URL webhook tidak boleh mengarah ke jaringan lokal atau internal.' };
  }

  const ipv4Match = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(host);
  if (ipv4Match) {
    const [a, b] = [Number(ipv4Match[1]), Number(ipv4Match[2])];
    if (
      a === 0 ||
      a === 10 ||
      a === 127 ||
      (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168)
    ) {
      return { ok: false, reason: 'URL webhook tidak boleh mengarah ke alamat IP privat atau metadata cloud.' };
    }
  }

  return { ok: true };
}

export function detectCsvDelimiter(headerLine: string): string {
  const candidates = [',', ';', '\t'];
  let best = ',';
  let bestCount = -1;
  for (const delim of candidates) {
    const count = parseCsvLine(headerLine, delim).length;
    if (count > bestCount) {
      bestCount = count;
      best = delim;
    }
  }
  return best;
}

/**
 * RFC-4180 aware CSV line parser handling quoted fields, escaped quotes (`""`), and embedded delimiters.
 */
export function parseCsvLine(line: string, delimiter = ','): string[] {
  const result: string[] = [];
  let current = '';
  let inQuotes = false;

  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (inQuotes) {
      if (ch === '"') {
        if (line[i + 1] === '"') {
          current += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        current += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === delimiter) {
      result.push(current.trim());
      current = '';
    } else {
      current += ch;
    }
  }
  result.push(current.trim());
  return result;
}

export function escapeCsvCell(val: unknown): string {
  if (val === null || val === undefined) return '';
  const str = String(val);
  if (/[",\r\n;]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}
