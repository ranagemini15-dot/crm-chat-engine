import { cookies } from 'next/headers';
import { NextResponse } from 'next/server';

function getServerApiBaseUrl(): string {
  return (
    process.env.INTERNAL_API_URL ||
    process.env.NEXT_PUBLIC_API_URL ||
    'http://localhost:3001/api/v1'
  ).replace(/\/$/, '');
}

/**
 * Streams contact CSV export or async job result/error CSV directly from NestJS to browser
 * with httpOnly cookie authentication (constant memory inside Next.js container).
 */
export async function GET(request: Request) {
  const cookieStore = await cookies();
  const token = cookieStore.get('crm_access_token')?.value ?? '';
  const tenantId = cookieStore.get('crm_tenant_id')?.value ?? '';

  if (!token || !tenantId) {
    return NextResponse.json(
      { ok: false, message: 'Sesi login server belum tersinkronisasi.' },
      { status: 401 },
    );
  }

  const url = new URL(request.url);
  const jobId = url.searchParams.get('jobId');

  let targetUrl = '';
  if (jobId) {
    targetUrl = `${getServerApiBaseUrl()}/contacts/import-jobs/${encodeURIComponent(jobId)}/download`;
  } else {
    const qs = new URLSearchParams();
    for (const key of ['search', 'tag', 'active', 'optIn', 'segmentId']) {
      const val = url.searchParams.get(key);
      if (val && val !== 'all' && val !== 'ALL') qs.set(key, val);
    }
    const queryStr = qs.toString();
    targetUrl = `${getServerApiBaseUrl()}/contacts/export${queryStr ? `?${queryStr}` : ''}`;
  }

  try {
    const backendRes = await fetch(targetUrl, {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${token}`,
        'x-tenant-id': tenantId,
      },
      cache: 'no-store',
    });

    if (!backendRes.ok || !backendRes.body) {
      const errText = await backendRes.text();
      return new NextResponse(errText || 'Gagal mengunduh file.', {
        status: backendRes.status,
        headers: { 'Content-Type': 'application/json; charset=utf-8' },
      });
    }

    const headers = new Headers();
    const contentType = backendRes.headers.get('content-type');
    const contentDisposition = backendRes.headers.get('content-disposition');
    if (contentType) headers.set('Content-Type', contentType);
    if (contentDisposition) headers.set('Content-Disposition', contentDisposition);
    headers.set('X-Content-Type-Options', 'nosniff');

    return new NextResponse(backendRes.body, {
      status: 200,
      headers,
    });
  } catch (err) {
    return NextResponse.json(
      {
        ok: false,
        message:
          err instanceof Error
            ? `Gagal mengunduh data kontak: ${err.message}`
            : 'Gagal mengunduh data kontak dari server.',
      },
      { status: 502 },
    );
  }
}
