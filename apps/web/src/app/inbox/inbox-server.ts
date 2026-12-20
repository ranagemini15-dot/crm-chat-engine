import { cookies } from 'next/headers';
import type { ActionResult } from './types';

export const SERVER_API_BASE_URL =
  process.env.INTERNAL_API_URL ||
  process.env.NEXT_PUBLIC_API_URL ||
  'http://localhost:3001/api/v1';

const TOKEN_COOKIE = 'crm_access_token';
const TENANT_COOKIE = 'crm_tenant_id';

export type MediaCategory = 'image' | 'audio' | 'document';

const IMAGE_MIMES = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/gif']);
const AUDIO_MIMES = new Set([
  'audio/ogg',
  'audio/mpeg',
  'audio/mp4',
  'audio/webm',
  'audio/wav',
  'audio/aac',
]);
const DOCUMENT_MIMES = new Set([
  'application/pdf',
  'application/msword',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.ms-excel',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'text/csv',
  'text/plain',
]);

export const MEDIA_SIZE_LIMITS: Record<MediaCategory, number> = {
  image: 5 * 1024 * 1024,
  audio: 10 * 1024 * 1024,
  document: 15 * 1024 * 1024,
};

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

export function normalizeMime(mime: string): string {
  return mime.split(';')[0].trim().toLowerCase();
}

export function classifyMediaMime(rawMime: string): MediaCategory | null {
  const mime = normalizeMime(rawMime);
  if (IMAGE_MIMES.has(mime)) return 'image';
  if (AUDIO_MIMES.has(mime)) return 'audio';
  if (DOCUMENT_MIMES.has(mime)) return 'document';
  return null;
}

function startsWithBytes(buf: Buffer, sig: number[]): boolean {
  if (buf.length < sig.length) return false;
  return sig.every((b, idx) => buf[idx] === b);
}

function validateMagicBytes(mime: string, buf: Buffer): boolean {
  if (buf.length === 0) return false;
  const m = normalizeMime(mime);
  if (m === 'image/jpeg') return startsWithBytes(buf, [0xff, 0xd8, 0xff]);
  if (m === 'image/png') return startsWithBytes(buf, [0x89, 0x50, 0x4e, 0x47]);
  if (m === 'image/gif') return startsWithBytes(buf, [0x47, 0x49, 0x46, 0x38]);
  if (m === 'image/webp') {
    return (
      buf.length >= 12 &&
      buf.subarray(0, 4).toString('ascii') === 'RIFF' &&
      buf.subarray(8, 12).toString('ascii') === 'WEBP'
    );
  }
  if (m === 'application/pdf') return buf.subarray(0, 4).toString('ascii') === '%PDF';
  if (m === 'audio/ogg') return buf.subarray(0, 4).toString('ascii') === 'OggS';
  if (m === 'audio/wav') {
    return (
      buf.length >= 12 &&
      buf.subarray(0, 4).toString('ascii') === 'RIFF' &&
      buf.subarray(8, 12).toString('ascii') === 'WAVE'
    );
  }
  if (m === 'audio/mpeg') {
    return (
      buf.subarray(0, 3).toString('ascii') === 'ID3' ||
      startsWithBytes(buf, [0xff, 0xfb]) ||
      startsWithBytes(buf, [0xff, 0xf3]) ||
      startsWithBytes(buf, [0xff, 0xf2])
    );
  }
  if (m === 'audio/mp4') {
    return buf.length >= 8 && buf.subarray(4, 8).toString('ascii') === 'ftyp';
  }
  if (m === 'audio/webm') {
    return startsWithBytes(buf, [0x1a, 0x45, 0xdf, 0xa3]);
  }
  if (m === 'audio/aac') {
    return startsWithBytes(buf, [0xff, 0xf1]) || startsWithBytes(buf, [0xff, 0xf9]);
  }
  if (
    m === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' ||
    m === 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
  ) {
    return startsWithBytes(buf, [0x50, 0x4b, 0x03, 0x04]);
  }
  if (m === 'application/msword' || m === 'application/vnd.ms-excel') {
    return startsWithBytes(buf, [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]);
  }
  if (m === 'text/plain' || m === 'text/csv') {
    return !buf.subarray(0, Math.min(buf.length, 512)).includes(0);
  }
  return false;
}

export function validateInboxMediaBuffer(
  file: { name: string; type: string; size: number },
  buffer: Buffer,
): { ok: true; category: MediaCategory; mime: string } | { ok: false; error: string } {
  const mime = normalizeMime(file.type || '');
  const category = classifyMediaMime(mime);
  if (!category) {
    return {
      ok: false,
      error:
        'Format file tidak didukung. Gunakan gambar (JPG/PNG/WEBP/GIF), suara (OGG/MP3/M4A/WEBM/WAV), atau dokumen (PDF/Word/Excel/CSV/TXT).',
    };
  }

  const maxSize = MEDIA_SIZE_LIMITS[category];
  if (file.size <= 0 || buffer.length === 0) {
    return { ok: false, error: 'File yang dipilih kosong.' };
  }
  if (file.size > maxSize) {
    const limitMb = Math.round(maxSize / (1024 * 1024));
    return {
      ok: false,
      error: `Ukuran file terlalu besar. Batas maksimal untuk kategori ${category === 'image' ? 'gambar' : category === 'audio' ? 'audio/voice note' : 'dokumen'} adalah ${limitMb} MB.`,
    };
  }

  if (!validateMagicBytes(mime, buffer)) {
    return {
      ok: false,
      error: 'Isi file tidak cocok dengan format yang dipilih. Pastikan file tidak rusak atau salah ekstensi.',
    };
  }

  return { ok: true, category, mime };
}
