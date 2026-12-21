import { NextResponse } from 'next/server';
import { SERVER_API_BASE_URL, getServerSession } from '@/app/broadcasts/broadcasts-server';

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const session = await getServerSession();
  if (!session) {
    return NextResponse.json(
      { ok: false, unauthorized: true, error: 'Sesi Anda telah berakhir. Silakan masuk kembali.' },
      { status: 401 },
    );
  }

  try {
    const { id } = await context.params;
    const raw = (await request.json()) as Record<string, unknown>;
    const launchAfterSave = raw.launchAfterSave === true;
    const idempotencyKey =
      request.headers.get('idempotency-key')?.trim() ||
      (typeof raw.idempotencyKey === 'string' ? raw.idempotencyKey.trim() : undefined);

    const payload: Record<string, unknown> = {};
    if (typeof raw.name === 'string') payload.name = raw.name.trim();
    if (typeof raw.channelId === 'string' && raw.channelId.trim()) {
      payload.channelId = raw.channelId.trim();
    }
    if (typeof raw.templateContent === 'string') payload.templateContent = raw.templateContent;
    if (Array.isArray(raw.ctas)) payload.ctas = raw.ctas;
    if (typeof raw.ctaFallbackMode === 'string') payload.ctaFallbackMode = raw.ctaFallbackMode;
    if (raw.media && typeof raw.media === 'object') payload.media = raw.media;
    if (raw.clearMedia === true) payload.clearMedia = true;
    if (raw.targetFilter && typeof raw.targetFilter === 'object') {
      payload.targetFilter = raw.targetFilter;
    }
    if (raw.scheduledAt !== undefined) {
      payload.scheduledAt = typeof raw.scheduledAt === 'string' ? raw.scheduledAt : '';
    }
    if (typeof raw.timezone === 'string') payload.timezone = raw.timezone;
    if (typeof raw.campaignTag === 'string') payload.campaignTag = raw.campaignTag;
    if (typeof raw.recipientTimezone === 'string') {
      payload.recipientTimezone = raw.recipientTimezone;
    }
    if (raw.throttleConfig && typeof raw.throttleConfig === 'object') {
      payload.throttleConfig = raw.throttleConfig;
    }

    const commonHeaders = new Headers({
      'Content-Type': 'application/json',
      Authorization: `Bearer ${session.token}`,
      'x-tenant-id': session.tenantId,
    });
    if (idempotencyKey) {
      commonHeaders.set('Idempotency-Key', idempotencyKey);
    }

    const patchRes = await fetch(
      `${SERVER_API_BASE_URL}/broadcasts/${encodeURIComponent(id)}`,
      {
        method: 'PATCH',
        headers: commonHeaders,
        body: JSON.stringify(payload),
        cache: 'no-store',
      },
    );

    const patchText = await patchRes.text();
    const patchData = patchText ? (JSON.parse(patchText) as Record<string, unknown>) : {};

    if (patchRes.status === 401) {
      return NextResponse.json(
        { ok: false, unauthorized: true, error: 'Sesi Anda telah berakhir.' },
        { status: 401 },
      );
    }

    if (!patchRes.ok) {
      const msg = Array.isArray(patchData.message)
        ? patchData.message.join(', ')
        : String(patchData.message || 'Gagal menyimpan perubahan kampanye broadcast.');
      return NextResponse.json({ ok: false, error: msg }, { status: patchRes.status });
    }

    if (launchAfterSave) {
      const launchRes = await fetch(
        `${SERVER_API_BASE_URL}/broadcasts/${encodeURIComponent(id)}/launch`,
        {
          method: 'POST',
          headers: commonHeaders,
          cache: 'no-store',
        },
      );
      const launchText = await launchRes.text();
      const launchData = launchText ? (JSON.parse(launchText) as Record<string, unknown>) : {};

      if (!launchRes.ok) {
        const msg = Array.isArray(launchData.message)
          ? launchData.message.join(', ')
          : String(launchData.message || 'Perubahan tersimpan namun gagal dijalankan.');
        return NextResponse.json({ ok: false, error: msg }, { status: launchRes.status });
      }

      return NextResponse.json({ ok: true, data: { campaign: patchData, launch: launchData } });
    }

    return NextResponse.json({ ok: true, data: { campaign: patchData, launch: null } });
  } catch (err) {
    return NextResponse.json(
      {
        ok: false,
        error: err instanceof Error ? err.message : 'Gagal memproses pembaruan broadcast.',
      },
      { status: 500 },
    );
  }
}
