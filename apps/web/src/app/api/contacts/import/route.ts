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
 * Proxies multipart file uploads for contact bulk import directly to the NestJS API
 * without parsing large Excel/CSV files into Next.js container memory.
 */
export async function POST(request: Request) {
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
  const mode = url.searchParams.get('mode') === 'preview' ? 'preview' : 'enqueue';
  const targetPath =
    mode === 'preview' ? '/contacts/import-jobs/preview' : '/contacts/import-jobs';

  try {
    const formData = await request.formData();
    const backendRes = await fetch(`${getServerApiBaseUrl()}${targetPath}`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'x-tenant-id': tenantId,
      },
      body: formData,
      cache: 'no-store',
    });

    const text = await backendRes.text();
    return new NextResponse(text, {
      status: backendRes.status,
      headers: { 'Content-Type': 'application/json; charset=utf-8' },
    });
  } catch (err) {
    return NextResponse.json(
      {
        ok: false,
        message:
          err instanceof Error
            ? `Gagal mengunggah file import: ${err.message}`
            : 'Gagal mengunggah file import ke server.',
      },
      { status: 502 },
    );
  }
}
