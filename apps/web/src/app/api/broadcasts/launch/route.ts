import { NextResponse } from 'next/server';
import {
  SERVER_API_BASE_URL,
  getServerSession,
  validateCampaignPayload,
} from '@/app/broadcasts/broadcasts-server';
import type { CreateAndLaunchPayload } from '@/app/broadcasts/types';

export async function POST(request: Request) {
  const session = await getServerSession();
  if (!session) {
    return NextResponse.json(
      { ok: false, unauthorized: true, error: 'Sesi Anda telah berakhir. Silakan masuk kembali.' },
      { status: 401 },
    );
  }

  try {
    const raw = (await request.json()) as Partial<CreateAndLaunchPayload>;
    const validation = validateCampaignPayload(raw);
    if (!validation.ok) {
      return NextResponse.json({ ok: false, error: validation.error }, { status: 400 });
    }

    const dto = validation.value;
    const idempotencyKey =
      request.headers.get('idempotency-key')?.trim() || dto.idempotencyKey;

    const commonHeaders = new Headers({
      'Content-Type': 'application/json',
      Authorization: `Bearer ${session.token}`,
      'x-tenant-id': session.tenantId,
    });
    if (idempotencyKey) {
      commonHeaders.set('Idempotency-Key', idempotencyKey);
    }

    // Step 1: Create draft campaign
    const createRes = await fetch(`${SERVER_API_BASE_URL}/broadcasts`, {
      method: 'POST',
      headers: commonHeaders,
      body: JSON.stringify({
        name: dto.name,
        channelId: dto.channelId,
        templateContent: dto.templateContent,
        ctas: dto.ctas,
        ctaFallbackMode: dto.ctaFallbackMode,
        targetFilter: dto.targetFilter,
        media: dto.media,
        scheduledAt: dto.scheduledAt,
        timezone: dto.timezone,
        campaignTag: dto.campaignTag,
        recipientTimezone: dto.recipientTimezone,
        throttleConfig: dto.throttleConfig,
      }),
      cache: 'no-store',
    });

    const createText = await createRes.text();
    const createData = createText ? (JSON.parse(createText) as Record<string, unknown>) : {};

    if (createRes.status === 401) {
      return NextResponse.json(
        { ok: false, unauthorized: true, error: 'Sesi Anda telah berakhir.' },
        { status: 401 },
      );
    }

    if (!createRes.ok) {
      const msg = Array.isArray(createData.message)
        ? createData.message.join(', ')
        : String(createData.message || 'Gagal membuat kampanye broadcast.');
      return NextResponse.json({ ok: false, error: msg }, { status: createRes.status });
    }

    const campaignId = String(createData.id ?? '');
    if (!campaignId) {
      return NextResponse.json(
        { ok: false, error: 'ID kampanye tidak diterima dari server.' },
        { status: 500 },
      );
    }

    // Step 2: Launch campaign idempotently
    const launchRes = await fetch(
      `${SERVER_API_BASE_URL}/broadcasts/${encodeURIComponent(campaignId)}/launch`,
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
        : String(launchData.message || 'Kampanye tersimpan namun gagal dimasukkan ke antrean.');
      return NextResponse.json({ ok: false, error: msg }, { status: launchRes.status });
    }

    return NextResponse.json({ ok: true, data: launchData });
  } catch {
    return NextResponse.json(
      { ok: false, error: 'Terjadi kendala saat memproses permintaan broadcast.' },
      { status: 500 },
    );
  }
}
