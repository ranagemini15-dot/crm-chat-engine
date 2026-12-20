'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { Code2, MessageSquare, Plus } from 'lucide-react';
import { AppShell } from '@/components/AppShell';
import { PageHeader } from '@/components/shared';
import { getStoredUser } from '@/lib/api';
import { DashboardSessionSyncBridge } from './DashboardInteractiveParts';

export function DashboardShellClient({
  role,
  needsSync,
  children,
}: {
  role: string;
  needsSync: boolean;
  children: React.ReactNode;
}) {
  const [userName, setUserName] = useState('Admin');
  const [resolvedRole, setResolvedRole] = useState(role);

  useEffect(() => {
    const u = getStoredUser();
    if (u?.fullName) setUserName(u.fullName);
    if (u?.role) setResolvedRole(u.role.toLowerCase());
  }, []);

  const isAdminOrOwner =
    resolvedRole === 'owner' || resolvedRole === 'admin' || resolvedRole === 'super_admin';
  const canManageChannels = isAdminOrOwner || resolvedRole === 'supervisor';

  return (
    <AppShell title="Dashboard">
      <DashboardSessionSyncBridge needsSync={needsSync} />
      <div className="space-y-6">
        <PageHeader
          title={`Halo, ${userName}`}
          description={
            resolvedRole === 'agent'
              ? 'Pantau tiket aktif Anda, antrean chat belum ditugaskan, dan target waktu respons hari ini.'
              : 'Pantau antrean WhatsApp, kesehatan nomor, performa broadcast, ketersediaan tim, serta ringkasan penjualan secara cepat.'
          }
          actions={
            <>
              {isAdminOrOwner && (
                <Link
                  href="/integrations"
                  className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-slate-200/80 bg-white px-3 text-xs font-medium text-slate-700 shadow-[0_1px_2px_rgba(15,23,42,0.04)] transition hover:bg-slate-50"
                >
                  <Code2 className="h-4 w-4 text-slate-500" strokeWidth={1.75} />
                  API &amp; ERP
                </Link>
              )}
              {canManageChannels ? (
                <Link
                  href="/channels"
                  className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-primary px-3.5 text-xs font-semibold text-primary-foreground shadow-sm transition hover:bg-primary-hover"
                >
                  <Plus className="h-4 w-4" strokeWidth={1.75} />
                  Tambah Nomor
                </Link>
              ) : (
                <Link
                  href="/inbox"
                  className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-primary px-3.5 text-xs font-semibold text-primary-foreground shadow-sm transition hover:bg-primary-hover"
                >
                  <MessageSquare className="h-4 w-4" strokeWidth={1.75} />
                  Buka Live Chat
                </Link>
              )}
            </>
          }
        />
        {children}
      </div>
    </AppShell>
  );
}
