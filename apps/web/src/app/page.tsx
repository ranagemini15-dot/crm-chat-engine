'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import {
  BookOpen,
  Megaphone,
  MessageSquare,
  Plus,
  RefreshCw,
  Smartphone,
  Users,
} from 'lucide-react';
import { AppShell } from '@/components/AppShell';
import {
  CampaignStatusBadge,
  ChannelStatusPill,
  EngineBadge,
} from '@/components/StatusPill';
import { apiFetch, getStoredUser } from '@/lib/api';

interface DashboardSummary {
  kpis: {
    totalChannels: number;
    connectedChannels: number;
    totalContacts: number;
    totalCampaigns: number;
    totalMessagesSent: number;
    ctaClickRate: number;
  };
  channels: Array<{
    id: string;
    name: string;
    phoneNumber: string | null;
    engineType: string;
    status: string;
    numberKey: string;
  }>;
  recentBroadcasts: Array<{
    id: string;
    name: string;
    status: string;
    totalTargets: number;
    sentCount: number;
    failedCount: number;
    createdAt: string;
  }>;
}

export default function DashboardPage() {
  const [data, setData] = useState<DashboardSummary | null>(null);
  const [userName, setUserName] = useState('Admin');
  const [retryingId, setRetryingId] = useState<string | null>(null);

  const loadSummary = async () => {
    try {
      const res = await apiFetch<DashboardSummary>('/dashboard/summary');
      setData(res);
    } catch {
      // Handled gracefully
    }
  };

  useEffect(() => {
    const u = getStoredUser();
    if (u?.fullName) setUserName(u.fullName);
    void loadSummary();
  }, []);

  const handleRetryFailed = async (campaignId: string) => {
    setRetryingId(campaignId);
    try {
      await apiFetch(`/broadcasts/${campaignId}/retry-failed`, { method: 'POST' });
      await loadSummary();
    } finally {
      setRetryingId(null);
    }
  };

  return (
    <AppShell
      title="Dashboard"
      action={
        <Link
          href="/channels"
          className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2 text-sm font-medium text-white hover:bg-emerald-700"
        >
          <Plus className="h-4 w-4" />
          Tambah Nomor
        </Link>
      }
    >
      {/* Hero Banner */}
      <div className="mb-6 rounded-2xl bg-gradient-to-r from-emerald-600 to-teal-700 p-6 text-white shadow-sm">
        <div className="flex flex-col justify-between gap-4 md:flex-row md:items-center">
          <div>
            <h2 className="text-2xl font-bold">Halo, {userName}!</h2>
            <p className="mt-1 text-sm text-emerald-50">
              Pantau nomor WhatsApp, kampanye broadcast, dan kinerja asisten AI Anda hari ini.
              Zona Waktu Aktif: <strong>GMT+07:00 WIB</strong>.
            </p>
          </div>
          <div className="flex flex-wrap gap-2.5">
            <Link
              href="/integrations"
              className="inline-flex items-center gap-2 rounded-xl bg-white/15 px-4 py-2 text-sm font-medium text-white backdrop-blur hover:bg-white/25"
            >
              <BookOpen className="h-4 w-4" />
              Panduan API
            </Link>
            <Link
              href="/channels"
              className="inline-flex items-center gap-2 rounded-xl bg-white px-4 py-2 text-sm font-semibold text-emerald-700 hover:bg-emerald-50"
            >
              <Plus className="h-4 w-4" />
              Tambah Nomor
            </Link>
          </div>
        </div>
      </div>

      {/* 4 KPI Cards */}
      <div className="mb-6 grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <div className="rounded-2xl border border-slate-200/80 bg-white p-5">
          <div className="flex items-center justify-between text-slate-500">
            <span className="text-sm font-medium">Total Nomor WA</span>
            <Smartphone className="h-5 w-5 text-emerald-600" />
          </div>
          <div className="mt-3 flex items-baseline gap-2.5">
            <span className="text-3xl font-bold text-slate-900">
              {data?.kpis.totalChannels ?? 0}
            </span>
            <span className="rounded-full bg-emerald-50 px-2.5 py-0.5 text-xs font-medium text-emerald-700">
              {data?.kpis.connectedChannels ?? 0} Terhubung
            </span>
          </div>
        </div>

        <div className="rounded-2xl border border-slate-200/80 bg-white p-5">
          <div className="flex items-center justify-between text-slate-500">
            <span className="text-sm font-medium">Total Kontak</span>
            <Users className="h-5 w-5 text-blue-600" />
          </div>
          <div className="mt-3 text-3xl font-bold text-slate-900">
            {data?.kpis.totalContacts ?? 0}
          </div>
        </div>

        <div className="rounded-2xl border border-slate-200/80 bg-white p-5">
          <div className="flex items-center justify-between text-slate-500">
            <span className="text-sm font-medium">Campaign Blast</span>
            <Megaphone className="h-5 w-5 text-amber-600" />
          </div>
          <div className="mt-3 text-3xl font-bold text-slate-900">
            {data?.kpis.totalCampaigns ?? 0}
          </div>
        </div>

        <div className="rounded-2xl border border-slate-200/80 bg-white p-5">
          <div className="flex items-center justify-between text-slate-500">
            <span className="text-sm font-medium">Pesan Terkirim & CTR CTA</span>
            <MessageSquare className="h-5 w-5 text-indigo-600" />
          </div>
          <div className="mt-3 flex items-baseline gap-2.5">
            <span className="text-3xl font-bold text-slate-900">
              {data?.kpis.totalMessagesSent ?? 0}
            </span>
            <span className="rounded-full bg-indigo-50 px-2.5 py-0.5 text-xs font-medium text-indigo-700">
              CTR {data?.kpis.ctaClickRate ?? 0}%
            </span>
          </div>
        </div>
      </div>

      {/* Bottom 2 Panels */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        {/* Status Nomor WA */}
        <div className="rounded-2xl border border-slate-200/80 bg-white p-5">
          <div className="mb-4 flex items-center justify-between">
            <h3 className="font-semibold text-slate-900">Status Nomor WA</h3>
            <Link href="/channels" className="text-xs font-medium text-emerald-600 hover:underline">
              Kelola Semua
            </Link>
          </div>
          <div className="space-y-3">
            {(!data || data.channels.length === 0) && (
              <p className="text-sm text-slate-500">Belum ada nomor WhatsApp terdaftar.</p>
            )}
            {data?.channels.map((ch) => (
              <div
                key={ch.id}
                className="flex items-center justify-between rounded-xl border border-slate-100 p-3"
              >
                <div>
                  <div className="text-sm font-medium text-slate-900">{ch.name}</div>
                  <div className="mt-1">
                    <EngineBadge engineType={ch.engineType} />
                  </div>
                </div>
                <ChannelStatusPill status={ch.status} />
              </div>
            ))}
          </div>
        </div>

        {/* Riwayat Broadcast Terbaru */}
        <div className="rounded-2xl border border-slate-200/80 bg-white p-5 lg:col-span-2">
          <div className="mb-4 flex items-center justify-between">
            <h3 className="font-semibold text-slate-900">Riwayat Broadcast Terbaru</h3>
            <Link href="/broadcasts" className="text-xs font-medium text-emerald-600 hover:underline">
              Buat Broadcast Baru
            </Link>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b border-slate-100 text-xs text-slate-500">
                  <th className="pb-3 font-medium">Nama Kampanye</th>
                  <th className="pb-3 font-medium">Progres Pengiriman</th>
                  <th className="pb-3 font-medium">Status</th>
                  <th className="pb-3 text-right font-medium">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {(!data || data.recentBroadcasts.length === 0) && (
                  <tr>
                    <td colSpan={4} className="py-6 text-center text-slate-500">
                      Belum ada riwayat kampanye broadcast.
                    </td>
                  </tr>
                )}
                {data?.recentBroadcasts.map((camp) => {
                  const pct =
                    camp.totalTargets > 0
                      ? Math.round((camp.sentCount / camp.totalTargets) * 100)
                      : 0;
                  return (
                    <tr key={camp.id}>
                      <td className="py-3 font-medium text-slate-900">{camp.name}</td>
                      <td className="py-3">
                        <div className="flex items-center gap-2">
                          <div className="h-2 w-28 overflow-hidden rounded-full bg-slate-100">
                            <div
                              className="h-full bg-emerald-500"
                              style={{ width: `${pct}%` }}
                            />
                          </div>
                          <span className="text-xs text-slate-600">
                            {camp.sentCount}/{camp.totalTargets} ({pct}%)
                          </span>
                        </div>
                      </td>
                      <td className="py-3">
                        <CampaignStatusBadge status={camp.status} />
                      </td>
                      <td className="py-3 text-right">
                        {camp.failedCount > 0 && (
                          <button
                            onClick={() => handleRetryFailed(camp.id)}
                            disabled={retryingId === camp.id}
                            className="inline-flex items-center gap-1 rounded-lg bg-amber-50 px-2.5 py-1 text-xs font-medium text-amber-700 hover:bg-amber-100"
                          >
                            <RefreshCw className="h-3 w-3" />
                            {retryingId === camp.id ? 'Mengulang...' : 'Kirim Ulang Gagal'}
                          </button>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </AppShell>
  );
}
