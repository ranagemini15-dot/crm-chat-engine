import { cookies } from 'next/headers';
import type {
  ActionResult,
  BroadcastMediaPayload,
  CreateAndLaunchPayload,
} from './types';

export const SERVER_API_BASE_URL =
  process.env.INTERNAL_API_URL ||
  process.env.NEXT_PUBLIC_API_URL ||
  'http://localhost:3001/api/v1';

const TOKEN_COOKIE = 'crm_access_token';
const TENANT_COOKIE = 'crm_tenant_id';

const ALLOWED_BROADCAST_MIMES = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
  'application/pdf',
]);

export const MAX_EXCEL_ROWS = 5000;

export interface ServerSession {
  token: string;
  tenantId: string;
}

export async function getServerSession(): Promise<ServerSession | null> {
  const cookieStore = await cookies();
  const token = cookieStore.get(TOKEN_COOKIE)?.value?.trim();
  const tenantId = cookieStore.get(TENANT_COOKIE)?.value?.trim();
  if (!token || !tenantId) return null;
  return { token, tenantId };
}

export async function serverApiFetch<T>(
  path: string,
  options: RequestInit & { idempotencyKey?: string } = {},
): Promise<ActionResult<T>> {
  const session = await getServerSession();
  if (!session) {
    return {
      ok: false,
      unauthorized: true,
      error: 'Sesi Anda belum tersinkron atau telah berakhir. Silakan masuk kembali.',
    };
  }

  const { idempotencyKey, headers: rawHeaders, ...rest } = options;
  const headers = new Headers(rawHeaders);

  if (!(rest.body instanceof FormData) && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  headers.set('Authorization', `Bearer ${session.token}`);
  headers.set('x-tenant-id', session.tenantId);
  if (idempotencyKey) {
    headers.set('Idempotency-Key', idempotencyKey);
  }

  try {
    const res = await fetch(`${SERVER_API_BASE_URL}${path}`, {
      ...rest,
      headers,
      cache: 'no-store',
    });

    if (res.status === 401) {
      return {
        ok: false,
        unauthorized: true,
        error: 'Sesi Anda telah berakhir. Silakan masuk kembali.',
      };
    }

    const text = await res.text();
    let parsed: unknown = {};
    if (text) {
      try {
        parsed = JSON.parse(text);
      } catch {
        parsed = {};
      }
    }

    if (!res.ok) {
      const errObj = parsed as { message?: string | string[]; error?: string };
      const msg = Array.isArray(errObj.message)
        ? errObj.message.join(', ')
        : errObj.message || errObj.error || 'Terjadi kendala saat memproses permintaan.';
      return { ok: false, error: msg };
    }

    return { ok: true, data: parsed as T };
  } catch {
    return {
      ok: false,
      error: 'Tidak dapat terhubung ke server. Periksa koneksi jaringan Anda lalu coba lagi.',
    };
  }
}

function startsWithBytes(buf: Buffer, sig: number[]): boolean {
  if (buf.length < sig.length) return false;
  return sig.every((b, idx) => buf[idx] === b);
}

export function validateBroadcastMediaBase64(
  media?: BroadcastMediaPayload,
): { ok: true } | { ok: false; error: string } {
  if (!media) return { ok: true };

  const mime = (media.mimeType || '').split(';')[0].trim().toLowerCase();
  if (!ALLOWED_BROADCAST_MIMES.has(mime)) {
    return {
      ok: false,
      error:
        'Format file media tidak didukung. Gunakan gambar (JPG, PNG, WEBP) atau dokumen PDF.',
    };
  }

  const cleanB64 = media.base64.includes(',') ? media.base64.split(',')[1] : media.base64;
  const buf = Buffer.from(cleanB64, 'base64');
  if (buf.length === 0) {
    return { ok: false, error: 'File media broadcast kosong atau rusak.' };
  }

  const maxBytes = mime === 'application/pdf' ? 10 * 1024 * 1024 : 5 * 1024 * 1024;
  if (buf.length > maxBytes) {
    return {
      ok: false,
      error:
        mime === 'application/pdf'
          ? 'Ukuran dokumen PDF maksimal 10 MB.'
          : 'Ukuran gambar broadcast maksimal 5 MB.',
    };
  }

  let validSig = false;
  if (mime === 'image/jpeg') validSig = startsWithBytes(buf, [0xff, 0xd8, 0xff]);
  else if (mime === 'image/png') validSig = startsWithBytes(buf, [0x89, 0x50, 0x4e, 0x47]);
  else if (mime === 'image/webp') {
    validSig =
      buf.length >= 12 &&
      buf.subarray(0, 4).toString('ascii') === 'RIFF' &&
      buf.subarray(8, 12).toString('ascii') === 'WEBP';
  } else if (mime === 'application/pdf') {
    validSig = buf.subarray(0, 4).toString('ascii') === '%PDF';
  }

  if (!validSig) {
    return {
      ok: false,
      error: 'Isi file media tidak sesuai dengan formatnya. Pastikan file tidak rusak.',
    };
  }

  return { ok: true };
}

export function validateCampaignPayload(
  payload: Partial<CreateAndLaunchPayload>,
): { ok: true; value: CreateAndLaunchPayload } | { ok: false; error: string } {
  const name = typeof payload.name === 'string' ? payload.name.trim() : '';
  if (!name) {
    return { ok: false, error: 'Nama kampanye wajib diisi.' };
  }
  if (name.length > 180) {
    return { ok: false, error: 'Nama kampanye maksimal 180 karakter.' };
  }

  const templateContent =
    typeof payload.templateContent === 'string' ? payload.templateContent.trim() : '';
  if (!templateContent) {
    return { ok: false, error: 'Isi pesan broadcast wajib diisi.' };
  }

  const targetFilter = payload.targetFilter ?? { mode: 'all' };
  if (
    targetFilter.mode === 'excel' &&
    Array.isArray(targetFilter.customTargets) &&
    targetFilter.customTargets.length > MAX_EXCEL_ROWS
  ) {
    return {
      ok: false,
      error: `Maksimal ${MAX_EXCEL_ROWS.toLocaleString('id-ID')} baris nomor per file Excel.`,
    };
  }

  if (payload.scheduledAt) {
    const dt = new Date(payload.scheduledAt);
    if (Number.isNaN(dt.getTime())) {
      return { ok: false, error: 'Format jadwal pengiriman tidak valid.' };
    }
    if (dt.getTime() < Date.now() - 60_000) {
      return { ok: false, error: 'Waktu jadwal harus berada di masa mendatang.' };
    }
  }

  const mediaCheck = validateBroadcastMediaBase64(payload.media);
  if (!mediaCheck.ok) {
    return mediaCheck;
  }

  const rawMin = Number(payload.throttleConfig?.minDelayMs ?? 15000);
  const rawMax = Number(payload.throttleConfig?.maxDelayMs ?? 45000);
  const minDelayMs = Math.max(0, Math.min(Number.isFinite(rawMin) ? Math.round(rawMin) : 15000, 600000));
  const maxDelayMs = Math.max(
    minDelayMs,
    Math.min(Number.isFinite(rawMax) ? Math.round(rawMax) : 45000, 600000),
  );
  const batchPauseEvery = Math.max(
    1,
    Math.min(Math.round(Number(payload.throttleConfig?.batchPauseEvery ?? 50)), 500),
  );
  const batchPauseMs = Math.max(
    0,
    Math.min(Math.round(Number(payload.throttleConfig?.batchPauseMs ?? 60000)), 600000),
  );

  return {
    ok: true,
    value: {
      name,
      channelId: payload.channelId || undefined,
      templateContent,
      ctas: Array.isArray(payload.ctas) ? payload.ctas : [],
      ctaFallbackMode: payload.ctaFallbackMode ?? 'NUMBERED_TEXT',
      targetFilter,
      media: payload.media,
      scheduledAt: payload.scheduledAt || undefined,
      timezone: payload.timezone || 'Asia/Jakarta',
      campaignTag:
        typeof payload.campaignTag === 'string' && payload.campaignTag.trim()
          ? payload.campaignTag.trim().slice(0, 80)
          : undefined,
      recipientTimezone:
        payload.recipientTimezone === 'Asia/Makassar' ||
        payload.recipientTimezone === 'Asia/Jayapura' ||
        payload.recipientTimezone === 'Asia/Jakarta'
          ? payload.recipientTimezone
          : payload.timezone || 'Asia/Jakarta',
      idempotencyKey: payload.idempotencyKey?.trim().slice(0, 128) || undefined,
      throttleConfig: {
        minDelayMs,
        maxDelayMs,
        batchPauseEvery,
        batchPauseMs,
      },
    },
  };
}
