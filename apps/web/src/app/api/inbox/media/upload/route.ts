import { NextResponse } from 'next/server';
import {
  SERVER_API_BASE_URL,
  getServerSession,
  validateInboxMediaBuffer,
} from '@/app/inbox/inbox-server';

export async function POST(request: Request) {
  const session = await getServerSession();
  if (!session) {
    return NextResponse.json(
      { ok: false, unauthorized: true, error: 'Sesi Anda telah berakhir. Silakan masuk kembali.' },
      { status: 401 },
    );
  }

  try {
    const incoming = await request.formData();
    const conversationId = String(incoming.get('conversationId') ?? '').trim();
    const caption = String(incoming.get('caption') ?? '').trim();
    const clientMessageId = String(incoming.get('clientMessageId') ?? '').trim();
    const file = incoming.get('file');

    if (!conversationId || !/^[0-9a-f-]{36}$/i.test(conversationId)) {
      return NextResponse.json(
        { ok: false, error: 'ID percakapan tidak valid.' },
        { status: 400 },
      );
    }

    if (!(file instanceof File)) {
      return NextResponse.json(
        { ok: false, error: 'File lampiran wajib dipilih.' },
        { status: 400 },
      );
    }

    const arrayBuffer = await file.arrayBuffer();
    const buffer = Buffer.from(arrayBuffer);
    const validation = validateInboxMediaBuffer(
      { name: file.name, type: file.type, size: file.size },
      buffer,
    );

    if (!validation.ok) {
      return NextResponse.json({ ok: false, error: validation.error }, { status: 400 });
    }

    const outgoing = new FormData();
    const normalizedFile = new Blob([buffer], { type: validation.mime });
    outgoing.append('file', normalizedFile, file.name || 'lampiran');
    if (caption) outgoing.append('caption', caption);
    if (clientMessageId) outgoing.append('clientMessageId', clientMessageId);

    const headers = new Headers();
    headers.set('Authorization', `Bearer ${session.token}`);
    headers.set('x-tenant-id', session.tenantId);
    if (clientMessageId) {
      headers.set('Idempotency-Key', clientMessageId);
    }

    const apiRes = await fetch(
      `${SERVER_API_BASE_URL}/inbox/conversations/${encodeURIComponent(conversationId)}/messages-media`,
      {
        method: 'POST',
        headers,
        body: outgoing,
        cache: 'no-store',
      },
    );

    const text = await apiRes.text();
    let parsed: unknown = {};
    if (text) {
      try {
        parsed = JSON.parse(text);
      } catch {
        parsed = {};
      }
    }

    if (apiRes.status === 401) {
      return NextResponse.json(
        { ok: false, unauthorized: true, error: 'Sesi Anda telah berakhir. Silakan masuk kembali.' },
        { status: 401 },
      );
    }

    if (!apiRes.ok) {
      const errObj = parsed as { message?: string | string[] };
      const msg = Array.isArray(errObj.message)
        ? errObj.message.join(', ')
        : errObj.message || 'Gagal mengunggah dan mengirim lampiran.';
      return NextResponse.json({ ok: false, error: msg }, { status: apiRes.status });
    }

    return NextResponse.json({ ok: true, data: parsed });
  } catch {
    return NextResponse.json(
      { ok: false, error: 'Terjadi kendala saat memproses file lampiran.' },
      { status: 500 },
    );
  }
}
