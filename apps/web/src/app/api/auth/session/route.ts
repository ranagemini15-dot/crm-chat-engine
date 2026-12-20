import { NextResponse } from 'next/server';

const TOKEN_COOKIE = 'crm_access_token';
const TENANT_COOKIE = 'crm_tenant_id';
const MAX_AGE_SECONDS = 60 * 60 * 24 * 7; // 7 hari

export async function POST(request: Request) {
  try {
    const body = (await request.json()) as { token?: unknown; tenantId?: unknown };
    const token = typeof body.token === 'string' ? body.token.trim() : '';
    const tenantId = typeof body.tenantId === 'string' ? body.tenantId.trim() : '';

    if (!token || !tenantId) {
      return NextResponse.json(
        { ok: false, error: 'Token dan tenantId wajib diisi.' },
        { status: 400 },
      );
    }

    const secure = process.env.NODE_ENV === 'production';
    const response = NextResponse.json({ ok: true });

    response.cookies.set(TOKEN_COOKIE, token, {
      httpOnly: true,
      sameSite: 'lax',
      path: '/',
      secure,
      maxAge: MAX_AGE_SECONDS,
    });
    response.cookies.set(TENANT_COOKIE, tenantId, {
      httpOnly: true,
      sameSite: 'lax',
      path: '/',
      secure,
      maxAge: MAX_AGE_SECONDS,
    });

    return response;
  } catch {
    return NextResponse.json(
      { ok: false, error: 'Payload sesi tidak valid.' },
      { status: 400 },
    );
  }
}

export async function DELETE() {
  const response = NextResponse.json({ ok: true });
  response.cookies.set(TOKEN_COOKIE, '', { httpOnly: true, path: '/', maxAge: 0 });
  response.cookies.set(TENANT_COOKIE, '', { httpOnly: true, path: '/', maxAge: 0 });
  return response;
}
