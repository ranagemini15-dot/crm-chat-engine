import { NextResponse } from 'next/server';
import { SERVER_API_BASE_URL, getServerSession } from '@/app/inbox/inbox-server';

export async function GET(
  _request: Request,
  context: { params: Promise<{ fileName: string }> },
) {
  const session = await getServerSession();
  if (!session) {
    return NextResponse.json(
      { ok: false, error: 'Sesi Anda telah berakhir.' },
      { status: 401 },
    );
  }

  const { fileName } = await context.params;
  const decoded = decodeURIComponent(fileName || '');
  if (
    !decoded ||
    decoded.includes('..') ||
    decoded.includes('/') ||
    decoded.includes('\\') ||
    decoded.includes('\0')
  ) {
    return NextResponse.json({ ok: false, error: 'Nama file tidak valid.' }, { status: 400 });
  }

  try {
    const apiRes = await fetch(
      `${SERVER_API_BASE_URL}/inbox/media/${encodeURIComponent(decoded)}`,
      {
        headers: {
          Authorization: `Bearer ${session.token}`,
          'x-tenant-id': session.tenantId,
        },
        cache: 'no-store',
      },
    );

    if (!apiRes.ok) {
      return NextResponse.json(
        { ok: false, error: 'File media tidak ditemukan.' },
        { status: apiRes.status },
      );
    }

    const contentType = apiRes.headers.get('content-type') || 'application/octet-stream';
    const body = await apiRes.arrayBuffer();

    return new NextResponse(body, {
      status: 200,
      headers: {
        'Content-Type': contentType,
        'X-Content-Type-Options': 'nosniff',
        'Cache-Control': 'private, max-age=300',
      },
    });
  } catch {
    return NextResponse.json(
      { ok: false, error: 'Gagal memuat file media.' },
      { status: 502 },
    );
  }
}
