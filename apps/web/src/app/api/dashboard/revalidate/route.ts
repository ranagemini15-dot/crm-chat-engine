import { revalidatePath, revalidateTag } from 'next/cache';
import { cookies } from 'next/headers';
import { NextResponse } from 'next/server';

const TENANT_COOKIE = 'crm_tenant_id';

export async function POST() {
  const cookieStore = await cookies();
  const tenantId = cookieStore.get(TENANT_COOKIE)?.value?.trim();

  if (tenantId) {
    revalidateTag(`dashboard:${tenantId}`);
  } else {
    revalidateTag('dashboard');
  }
  revalidatePath('/');

  return NextResponse.json({
    ok: true,
    revalidated: true,
    scope: tenantId ? 'tenant' : 'global',
  });
}
