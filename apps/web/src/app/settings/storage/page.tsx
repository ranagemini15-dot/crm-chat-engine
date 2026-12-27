'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { HardDrive, ShieldAlert } from 'lucide-react';
import { AppShell } from '@/components/AppShell';
import { EmptyState, PageHeader } from '@/components/shared';
import { MediaStorageSettings } from '@/components/settings/MediaStorageSettings';
import { getStoredUser } from '@/lib/api';

export default function MediaStorageSettingsPage() {
  const [role, setRole] = useState<string | null>(null);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    const user = getStoredUser();
    setRole(user?.role ?? null);
    setReady(true);
  }, []);

  return (
    <AppShell title="Penyimpanan Media">
      <div className="space-y-6">
        <PageHeader
          title="Penyimpanan Media"
          description="Atur lokasi penyimpanan foto, dokumen, dan galeri bot secara dinamis — pindah mudah antara MinIO, RustFS, Google Cloud Storage, Cloudflare R2, AWS S3, atau disk lokal server."
          icon={HardDrive}
          actions={
            <Link
              href="/settings"
              className="rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 transition hover:bg-slate-50 dark:border-neutral-700 dark:bg-neutral-900 dark:text-neutral-200 dark:hover:bg-neutral-800"
            >
              Kembali ke Pengaturan
            </Link>
          }
        />

        {ready && role !== 'super_admin' ? (
          <EmptyState
            icon={ShieldAlert}
            title="Akses Khusus Super Admin"
            description="Pengaturan server penyimpanan media berlaku untuk seluruh platform dan hanya dapat diubah oleh akun Super Admin."
          />
        ) : (
          <MediaStorageSettings />
        )}
      </div>
    </AppShell>
  );
}
