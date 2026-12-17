'use client';

import { useEffect, useState } from 'react';
import { AppShell } from '@/components/AppShell';
import { apiFetch } from '@/lib/api';

interface MeResponse {
  user: { fullName: string; email: string; role: string } | null;
  tenant: {
    name: string;
    shortId: string;
    timezone: string;
    apiKeyPrefix: string;
    quotas: Record<string, number>;
  } | null;
}

export default function SettingsPage() {
  const [me, setMe] = useState<MeResponse | null>(null);

  useEffect(() => {
    void apiFetch<MeResponse>('/auth/me').then(setMe);
  }, []);

  return (
    <AppShell title="Pengaturan">
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <div className="rounded-2xl border border-slate-200/80 bg-white p-6">
          <h3 className="font-semibold text-slate-900">Profil Organisasi & Zona Waktu</h3>
          <div className="mt-4 space-y-3 text-sm">
            <div className="flex justify-between border-b border-slate-100 pb-2">
              <span className="text-slate-500">Nama Workspace</span>
              <span className="font-medium text-slate-900">{me?.tenant?.name ?? '-'}</span>
            </div>
            <div className="flex justify-between border-b border-slate-100 pb-2">
              <span className="text-slate-500">Kode Tenant</span>
              <span className="font-mono text-slate-900">{me?.tenant?.shortId ?? '-'}</span>
            </div>
            <div className="flex justify-between border-b border-slate-100 pb-2">
              <span className="text-slate-500">Zona Waktu</span>
              <span className="font-medium text-slate-900">
                {me?.tenant?.timezone ?? 'Asia/Jakarta'} (GMT+07:00)
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-500">Prefix Kunci API</span>
              <span className="font-mono text-slate-900">{me?.tenant?.apiKeyPrefix ?? '-'}</span>
            </div>
          </div>
        </div>

        <div className="rounded-2xl border border-slate-200/80 bg-white p-6">
          <h3 className="font-semibold text-slate-900">Kuota Paket Aktif</h3>
          <div className="mt-4 space-y-3 text-sm">
            {me?.tenant?.quotas &&
              Object.entries(me.tenant.quotas).map(([k, v]) => (
                <div key={k} className="flex justify-between border-b border-slate-100 pb-2">
                  <span className="text-slate-500">{k}</span>
                  <span className="font-semibold text-emerald-700">{v.toLocaleString('id-ID')}</span>
                </div>
              ))}
          </div>
        </div>
      </div>
    </AppShell>
  );
}
