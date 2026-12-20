'use server';

import { revalidatePath, revalidateTag } from 'next/cache';
import { getDashboardApiBaseUrl, getDashboardServerSession } from './dashboard-server';
import type { DashboardActionResult, DashboardFilterParams } from './dashboard-types';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function retryFailedBroadcastAction(
  campaignId: string,
): Promise<DashboardActionResult<{ ok: boolean }>> {
  const cleanId = (campaignId || '').trim();
  if (!cleanId || !UUID_RE.test(cleanId)) {
    return {
      ok: false,
      error: 'ID kampanye broadcast tidak valid.',
    };
  }

  const session = await getDashboardServerSession();
  if (!session) {
    return {
      ok: false,
      unauthorized: true,
      error: 'Sesi Anda telah berakhir. Silakan muat ulang halaman atau masuk kembali.',
    };
  }

  try {
    const res = await fetch(
      `${getDashboardApiBaseUrl()}/broadcasts/${encodeURIComponent(cleanId)}/retry-failed`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${session.token}`,
          'x-tenant-id': session.tenantId,
          'Content-Type': 'application/json',
        },
        cache: 'no-store',
      },
    );

    if (res.status === 401) {
      return {
        ok: false,
        unauthorized: true,
        error: 'Sesi Anda telah berakhir. Silakan masuk kembali.',
      };
    }

    if (res.status === 403) {
      return {
        ok: false,
        error: 'Anda tidak memiliki izin untuk mengirim ulang kampanye broadcast ini.',
      };
    }

    const text = await res.text();
    let parsed: { message?: string | string[] } = {};
    if (text) {
      try {
        parsed = JSON.parse(text) as { message?: string | string[] };
      } catch {
        parsed = {};
      }
    }

    if (!res.ok) {
      const msg = Array.isArray(parsed.message)
        ? parsed.message.join(', ')
        : parsed.message || 'Gagal menjadwalkan pengiriman ulang broadcast yang gagal.';
      return { ok: false, error: msg };
    }

    revalidateTag(`dashboard:${session.tenantId}`);
    revalidatePath('/');
    return { ok: true, data: { ok: true } };
  } catch {
    return {
      ok: false,
      error: 'Tidak dapat terhubung ke server saat mengirim ulang broadcast.',
    };
  }
}

export async function refreshDashboardAction(
  filter?: Partial<DashboardFilterParams>,
): Promise<DashboardActionResult<{ ok: boolean }>> {
  const session = await getDashboardServerSession();
  if (!session) {
    revalidateTag('dashboard');
    revalidatePath('/');
    return { ok: true, data: { ok: true } };
  }

  const sp = new URLSearchParams();
  sp.set('range', filter?.range || '7d');
  if (filter?.channelId) sp.set('channelId', filter.channelId);
  sp.set('refresh', '1');
  const qs = sp.toString();

  const headers = {
    Authorization: `Bearer ${session.token}`,
    'x-tenant-id': session.tenantId,
    'Content-Type': 'application/json',
  };
  const baseUrl = getDashboardApiBaseUrl();

  // Warm fresh Redis cache in backend in parallel before invalidating Next.js cache tags
  await Promise.allSettled([
    fetch(`${baseUrl}/dashboard/summary?${qs}`, { headers, cache: 'no-store' }),
    fetch(`${baseUrl}/dashboard/operations?${qs}`, { headers, cache: 'no-store' }),
    fetch(`${baseUrl}/dashboard/analytics?${qs}`, { headers, cache: 'no-store' }),
  ]);

  revalidateTag(`dashboard:${session.tenantId}`);
  revalidatePath('/');
  return { ok: true, data: { ok: true } };
}

export async function fetchDashboardClientFallbackAction(
  _filter: DashboardFilterParams,
): Promise<DashboardActionResult<{ ok: boolean }>> {
  const session = await getDashboardServerSession();
  if (session) {
    revalidateTag(`dashboard:${session.tenantId}`);
  } else {
    revalidateTag('dashboard');
  }
  revalidatePath('/');
  return { ok: true, data: { ok: true } };
}
