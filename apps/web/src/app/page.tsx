'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import {
  ArrowUpRight,
  Bot,
  Check,
  Clock,
  Code2,
  Copy,
  Megaphone,
  MessageSquare,
  Plug,
  Plus,
  RefreshCw,
  Smartphone,
  Users,
} from 'lucide-react';
import { AppShell } from '@/components/AppShell';
import { EmptyState } from '@/components/EmptyState';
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
  aiAnalytics?: {
    totalConversations: number;
    aiHandledCount: number;
    handoverCount: number;
    aiResolutionRate: number;
    openTickets: number;
    resolvedTickets: number;
    pipelineTotalValue: number;
    wonDealsCount: number;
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
  const [bots, setBots] = useState<
    Array<{ botRole: string; displayName?: string | null; isActive: boolean }>
  >([]);
  const [apiKeyPrefix, setApiKeyPrefix] = useState<string>('');
  const [timezone, setTimezone] = useState<string>('Asia/Jakarta');
  const [copiedKey, setCopiedKey] = useState(false);
  const [userName, setUserName] = useState('Admin');
  const [retryingId, setRetryingId] = useState<string | null>(null);

  const loadSummary = async () => {
    try {
      const [res, botsRes, meRes] = await Promise.all([
        apiFetch<DashboardSummary>('/dashboard/summary'),
        apiFetch<Array<{ botRole: string; displayName?: string | null; isActive: boolean }>>(
          '/bots',
        ).catch(() => []),
        apiFetch<{ tenant?: { apiKeyPrefix?: string; timezone?: string } | null }>('/auth/me').catch(
          () => null,
        ),
      ]);
      setData(res);
      setBots(botsRes);
      if (meRes?.tenant?.apiKeyPrefix) setApiKeyPrefix(meRes.tenant.apiKeyPrefix);
      if (meRes?.tenant?.timezone) setTimezone(meRes.tenant.timezone);
    } catch {
      // Handled gracefully
    }
  };

  const handleCopyApiKey = async () => {
    if (!apiKeyPrefix) return;
    await navigator.clipboard.writeText(apiKeyPrefix);
    setCopiedKey(true);
    setTimeout(() => setCopiedKey(false), 2000);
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
          className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-blue-600 px-3.5 text-xs font-semibold text-white shadow-xs hover:bg-blue-700"
        >
          <Plus className="h-4 w-4" />
          Tambah Nomor
        </Link>
      }
    >
      <div className="space-y-6">
        {/* Mekari Qontak Hero Banner */}
        <div className="rounded-2xl bg-gradient-to-r from-blue-600 to-indigo-700 p-6 text-white shadow-sm">
          <div className="flex flex-col justify-between gap-4 md:flex-row md:items-center">
            <div>
              <h2 className="text-xl font-bold sm:text-2xl">Halo, {userName}! 👋</h2>
              <p className="mt-1 text-sm text-emerald-50">
                Kelola nomor WhatsApp, kirim broadcast massal, dan integrasikan aplikasi Anda via
                REST API &amp; AI Bot.
              </p>
              <div className="mt-4 flex flex-wrap items-center gap-2.5">
                {apiKeyPrefix && (
                  <div className="inline-flex items-center gap-2 rounded-lg bg-black/20 px-3 py-1.5 text-xs backdrop-blur-xs">
                    <span className="text-emerald-100">API Key:</span>
                    <code className="font-mono font-semibold text-white">{apiKeyPrefix}...</code>
                    <button
                      type="button"
                      onClick={handleCopyApiKey}
                      title="Salin Prefix API Key"
                      className="rounded p-0.5 text-emerald-100 transition hover:bg-white/15 hover:text-white"
                    >
                      {copiedKey ? (
                        <Check className="h-3.5 w-3.5 text-emerald-200" />
                      ) : (
                        <Copy className="h-3.5 w-3.5" />
                      )}
                    </button>
                  </div>
                )}
                <div className="inline-flex items-center gap-2 rounded-lg bg-black/20 px-3 py-1.5 text-xs backdrop-blur-xs">
                  <Clock className="h-3.5 w-3.5 text-emerald-200" />
                  <span className="text-emerald-50">
                    Zona:{' '}
                    {timezone === 'Asia/Makassar'
                      ? 'GMT+08:00'
                      : timezone === 'Asia/Jayapura'
                        ? 'GMT+09:00'
                        : 'GMT+07:00'}
                  </span>
                  <Link
                    href="/settings"
                    className="inline-flex items-center gap-0.5 rounded bg-white/15 px-1.5 py-0.5 text-[11px] font-semibold text-white hover:bg-white/25"
                  >
                    Ubah <ArrowUpRight className="h-3 w-3" />
                  </Link>
                </div>
              </div>
            </div>
            <div className="flex flex-wrap gap-2.5">
              <Link
                href="/integrations"
                className="inline-flex items-center gap-2 rounded-xl bg-white/15 px-4 py-2.5 text-xs font-semibold text-white backdrop-blur hover:bg-white/25"
              >
                <Code2 className="h-4 w-4" />
                API Docs
              </Link>
              <Link
                href="/channels"
                className="inline-flex items-center gap-2 rounded-xl bg-white px-4 py-2.5 text-xs font-semibold text-blue-700 shadow-xs hover:bg-blue-50"
              >
                <Plus className="h-4 w-4" />
                Tambah No
              </Link>
            </div>
          </div>
        </div>

        {/* Preline 4 KPI Metric Cards */}
        {!data ? (
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4 sm:gap-5">
            {[1, 2, 3, 4].map((i) => (
              <div
                key={i}
                className="h-28 animate-pulse rounded-2xl border border-gray-200 bg-white p-5 dark:border-neutral-800 dark:bg-neutral-800"
              />
            ))}
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4 sm:gap-5">
            <div className="flex flex-col rounded-2xl border border-gray-200/80 bg-white p-5 shadow-xs transition duration-200 hover:-translate-y-0.5 hover:border-emerald-300 hover:shadow-md dark:border-neutral-800 dark:bg-neutral-800">
              <div className="flex items-center justify-between">
                <p className="text-xs font-medium uppercase tracking-wider text-gray-500 dark:text-neutral-400">
                  Total Nomor WA
                </p>
                <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-emerald-50 text-emerald-600 dark:bg-emerald-500/10 dark:text-emerald-400">
                  <Smartphone className="h-4 w-4" />
                </div>
              </div>
              <div className="mt-3 flex items-center justify-between">
                <h3 className="text-2xl font-bold tabular-nums text-gray-900 dark:text-neutral-100">
                  {data.kpis.totalChannels}
                </h3>
                <span className="inline-flex items-center gap-1 rounded-full bg-teal-50 px-2.5 py-0.5 text-xs font-medium tabular-nums text-teal-800 dark:bg-teal-500/10 dark:text-teal-400">
                  {data.kpis.connectedChannels} Terhubung
                </span>
              </div>
            </div>

            <div className="flex flex-col rounded-2xl border border-gray-200/80 bg-white p-5 shadow-xs transition duration-200 hover:-translate-y-0.5 hover:border-blue-300 hover:shadow-md dark:border-neutral-800 dark:bg-neutral-800">
              <div className="flex items-center justify-between">
                <p className="text-xs font-medium uppercase tracking-wider text-gray-500 dark:text-neutral-400">
                  Total Kontak
                </p>
                <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-blue-50 text-blue-600 dark:bg-blue-500/10 dark:text-blue-400">
                  <Users className="h-4 w-4" />
                </div>
              </div>
              <div className="mt-3 flex items-center justify-between">
                <h3 className="text-2xl font-bold tabular-nums text-gray-900 dark:text-neutral-100">
                  {data.kpis.totalContacts}
                </h3>
                <Link
                  href="/contacts"
                  className="inline-flex items-center gap-0.5 text-xs font-medium text-blue-600 hover:underline dark:text-blue-400"
                >
                  Lihat <ArrowUpRight className="h-3 w-3" />
                </Link>
              </div>
            </div>

            <div className="flex flex-col rounded-2xl border border-gray-200/80 bg-white p-5 shadow-xs transition duration-200 hover:-translate-y-0.5 hover:border-amber-300 hover:shadow-md dark:border-neutral-800 dark:bg-neutral-800">
              <div className="flex items-center justify-between">
                <p className="text-xs font-medium uppercase tracking-wider text-gray-500 dark:text-neutral-400">
                  Campaign Blast
                </p>
                <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-amber-50 text-amber-600 dark:bg-amber-500/10 dark:text-amber-400">
                  <Megaphone className="h-4 w-4" />
                </div>
              </div>
              <div className="mt-3 flex items-center justify-between">
                <h3 className="text-2xl font-bold tabular-nums text-gray-900 dark:text-neutral-100">
                  {data.kpis.totalCampaigns}
                </h3>
                <Link
                  href="/broadcasts"
                  className="inline-flex items-center gap-0.5 text-xs font-medium text-amber-700 hover:underline dark:text-amber-400"
                >
                  Buat <ArrowUpRight className="h-3 w-3" />
                </Link>
              </div>
            </div>

            <div className="flex flex-col rounded-2xl border border-gray-200/80 bg-white p-5 shadow-xs transition duration-200 hover:-translate-y-0.5 hover:border-indigo-300 hover:shadow-md dark:border-neutral-800 dark:bg-neutral-800">
              <div className="flex items-center justify-between">
                <p className="text-xs font-medium uppercase tracking-wider text-gray-500 dark:text-neutral-400">
                  Pesan &amp; CTR CTA
                </p>
                <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-indigo-50 text-indigo-600 dark:bg-indigo-500/10 dark:text-indigo-400">
                  <MessageSquare className="h-4 w-4" />
                </div>
              </div>
              <div className="mt-3 flex items-center justify-between">
                <h3 className="text-2xl font-bold tabular-nums text-gray-900 dark:text-neutral-100">
                  {data.kpis.totalMessagesSent}
                </h3>
                <span className="inline-flex items-center rounded-full bg-indigo-50 px-2.5 py-0.5 text-xs font-medium tabular-nums text-indigo-700 dark:bg-indigo-500/10 dark:text-indigo-400">
                  CTR {data.kpis.ctaClickRate}%
                </span>
              </div>
            </div>
          </div>
        )}

        {/* Live AI Bots Status Strip */}
        {bots.length > 0 && (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-gray-200/80 bg-white px-5 py-3.5 shadow-xs dark:border-neutral-800 dark:bg-neutral-800">
            <div className="flex items-center gap-2.5 text-xs font-semibold text-gray-700 dark:text-neutral-200">
              <Bot className="h-4 w-4 text-emerald-600" />
              <span>Status Asisten AI:</span>
              <div className="flex flex-wrap gap-2">
                {bots.map((b) => (
                  <Link
                    key={b.botRole}
                    href="/bots"
                    className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[11px] font-medium transition ${
                      b.isActive
                        ? 'bg-emerald-50 text-emerald-700 hover:bg-emerald-100'
                        : 'bg-gray-100 text-gray-500 hover:bg-gray-200'
                    }`}
                  >
                    <span
                      className={`h-1.5 w-1.5 rounded-full ${
                        b.isActive ? 'animate-pulse bg-emerald-500' : 'bg-gray-400'
                      }`}
                    />
                    {b.displayName || b.botRole}
                  </Link>
                ))}
              </div>
            </div>
            <Link
              href="/bots"
              className="text-xs font-semibold text-emerald-700 hover:underline dark:text-emerald-400"
            >
              Kelola Otak AI →
            </Link>
          </div>
        )}

        {/* Qontak-Style AI Resolution & Sales Pipeline Analytics */}
        {data?.aiAnalytics && (
          <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
            <div className="rounded-2xl border border-gray-200/80 bg-white p-5 shadow-xs dark:border-neutral-800 dark:bg-neutral-800">
              <div className="flex items-center justify-between text-xs font-semibold text-gray-500">
                <span>AI RESOLUTION RATE</span>
                <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-emerald-700 tabular-nums">
                  {data.aiAnalytics.aiResolutionRate}%
                </span>
              </div>
              <div className="mt-2.5 text-xl font-bold tabular-nums text-gray-900 dark:text-white">
                {data.aiAnalytics.aiHandledCount} / {data.aiAnalytics.totalConversations} Chat
              </div>
              <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-gray-100">
                <div
                  className="h-full rounded-full bg-emerald-600 transition-all"
                  style={{ width: `${data.aiAnalytics.aiResolutionRate}%` }}
                />
              </div>
              <p className="mt-2 text-[11px] text-gray-500">
                {data.aiAnalytics.handoverCount} chat dialihkan ke Admin manusia.
              </p>
            </div>

            <div className="rounded-2xl border border-gray-200/80 bg-white p-5 shadow-xs dark:border-neutral-800 dark:bg-neutral-800">
              <div className="text-xs font-semibold text-gray-500">TIKET LIVE CHAT</div>
              <div className="mt-2.5 flex items-baseline gap-4">
                <div>
                  <span className="text-xl font-bold tabular-nums text-amber-600">
                    {data.aiAnalytics.openTickets}
                  </span>
                  <span className="ml-1.5 text-xs text-gray-500">Open / Pending</span>
                </div>
                <div>
                  <span className="text-xl font-bold tabular-nums text-emerald-600">
                    {data.aiAnalytics.resolvedTickets}
                  </span>
                  <span className="ml-1.5 text-xs text-gray-500">Resolved</span>
                </div>
              </div>
              <Link
                href="/inbox"
                className="mt-3 inline-block text-xs font-semibold text-emerald-700 hover:underline"
              >
                Buka Live Chat &amp; Tiket →
              </Link>
            </div>

            <div className="rounded-2xl border border-gray-200/80 bg-white p-5 shadow-xs dark:border-neutral-800 dark:bg-neutral-800">
              <div className="text-xs font-semibold text-gray-500">NILAI PIPELINE SALES</div>
              <div className="mt-2.5 text-xl font-bold tabular-nums text-gray-900 dark:text-white">
                Rp {data.aiAnalytics.pipelineTotalValue.toLocaleString('id-ID')}
              </div>
              <p className="mt-2 text-[11px] text-gray-500">
                {data.aiAnalytics.wonDealsCount} transaksi berhasil closing (Won).
              </p>
            </div>
          </div>
        )}

        {/* Quick Workflow Cards (Preline Action Strip) */}
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {[
            {
              href: '/inbox',
              title: 'Live Chat & Handover',
              desc: 'Balas chat pelanggan atau ambil alih dari AI',
              icon: MessageSquare,
            },
            {
              href: '/bots',
              title: 'Otak AI (Bot Studio)',
              desc: 'Buat bot baru, unggah PDF & hubungkan database',
              icon: Bot,
            },
            {
              href: '/broadcasts',
              title: 'Kirim Broadcast Aman',
              desc: 'Wizard bertahap dengan jeda anti-ban & CTA',
              icon: Megaphone,
            },
            {
              href: '/integrations',
              title: 'Integrasi POS / ERP',
              desc: 'Kirim nota PDF & invoice otomatis via API',
              icon: Plug,
            },
          ].map((card) => {
            const Icon = card.icon;
            return (
              <Link
                key={card.href}
                href={card.href}
                className="group flex items-start gap-3.5 rounded-xl border border-gray-200 bg-white p-4 shadow-xs transition hover:border-emerald-400 dark:border-neutral-800 dark:bg-neutral-800"
              >
                <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-gray-100 text-gray-700 group-hover:bg-emerald-50 group-hover:text-emerald-600 dark:bg-neutral-700 dark:text-neutral-200">
                  <Icon className="h-4 w-4" />
                </div>
                <div className="min-w-0">
                  <div className="text-sm font-semibold text-gray-900 dark:text-neutral-100">
                    {card.title}
                  </div>
                  <div className="mt-0.5 text-xs text-gray-500 dark:text-neutral-400">
                    {card.desc}
                  </div>
                </div>
              </Link>
            );
          })}
        </div>

        {/* Bottom 2 Preline Cards / Tables */}
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          {/* Status Nomor WA */}
          <div className="flex flex-col rounded-xl border border-gray-200 bg-white shadow-xs dark:border-neutral-800 dark:bg-neutral-800 lg:col-span-4">
            <div className="flex items-center justify-between border-b border-gray-200 px-5 py-4 dark:border-neutral-700">
              <div>
                <h3 className="text-sm font-semibold text-gray-900 dark:text-neutral-100">
                  Status Nomor WA
                </h3>
                <p className="text-xs text-gray-500 dark:text-neutral-400">
                  Koneksi perangkat aktif
                </p>
              </div>
              <Link
                href="/channels"
                className="text-xs font-semibold text-emerald-600 hover:text-emerald-700"
              >
                Kelola
              </Link>
            </div>
            <div className="p-3">
              {!data || data.channels.length === 0 ? (
                <EmptyState
                  icon={Smartphone}
                  title="Belum Ada Nomor WhatsApp"
                  description="Hubungkan nomor WhatsApp pertama Anda untuk mulai mengirim pesan & menggunakan AI Bot."
                  actionLabel="+ Tambah Nomor"
                  actionHref="/channels"
                />
              ) : (
                <div className="divide-y divide-gray-100 dark:divide-neutral-700">
                  {data.channels.map((ch) => (
                    <div
                      key={ch.id}
                      className="flex items-center justify-between rounded-lg p-3 hover:bg-gray-50 dark:hover:bg-neutral-700/50"
                    >
                      <div>
                        <div className="text-sm font-medium text-gray-900 dark:text-neutral-100">
                          {ch.name}
                        </div>
                        <div className="mt-1">
                          <EngineBadge engineType={ch.engineType} />
                        </div>
                      </div>
                      <ChannelStatusPill status={ch.status} />
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>

          {/* Preline Data Table: Riwayat Broadcast Terbaru */}
          <div className="flex flex-col overflow-hidden rounded-xl border border-gray-200 bg-white shadow-xs dark:border-neutral-800 dark:bg-neutral-800 lg:col-span-8">
            <div className="flex items-center justify-between border-b border-gray-200 px-6 py-4 dark:border-neutral-700">
              <div>
                <h3 className="text-sm font-semibold text-gray-900 dark:text-neutral-100">
                  Riwayat Broadcast Terbaru
                </h3>
                <p className="text-xs text-gray-500 dark:text-neutral-400">
                  Progres pengiriman dan rasio sukses
                </p>
              </div>
              <Link
                href="/broadcasts"
                className="inline-flex items-center gap-1 rounded-lg border border-gray-200 bg-white px-3 py-1.5 text-xs font-medium text-gray-700 hover:bg-gray-50 dark:border-neutral-700 dark:bg-neutral-800 dark:text-neutral-200"
              >
                Lihat Semua
              </Link>
            </div>

            {!data || data.recentBroadcasts.length === 0 ? (
              <div className="p-5">
                <EmptyState
                  icon={Megaphone}
                  title="Belum Ada Kampanye Broadcast"
                  description="Buat kampanye broadcast pertama Anda dengan Spintax, tombol CTA, dan jeda pengiriman aman."
                  actionLabel="+ Buat Broadcast"
                  actionHref="/broadcasts"
                />
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="min-w-full divide-y divide-gray-200 dark:divide-neutral-700">
                  <thead className="bg-gray-50 dark:bg-neutral-700/50">
                    <tr>
                      <th className="px-6 py-3 text-start text-xs font-semibold uppercase tracking-wider text-gray-500 dark:text-neutral-400">
                        Kampanye
                      </th>
                      <th className="px-6 py-3 text-start text-xs font-semibold uppercase tracking-wider text-gray-500 dark:text-neutral-400">
                        Progres
                      </th>
                      <th className="px-6 py-3 text-start text-xs font-semibold uppercase tracking-wider text-gray-500 dark:text-neutral-400">
                        Status
                      </th>
                      <th className="px-6 py-3 text-end text-xs font-semibold uppercase tracking-wider text-gray-500 dark:text-neutral-400">
                        Aksi
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-200 bg-white dark:divide-neutral-700 dark:bg-neutral-800">
                    {data.recentBroadcasts.map((camp) => {
                      const pct =
                        camp.totalTargets > 0
                          ? Math.round((camp.sentCount / camp.totalTargets) * 100)
                          : 0;
                      return (
                        <tr key={camp.id} className="hover:bg-gray-50/70 dark:hover:bg-neutral-700/40">
                          <td className="whitespace-nowrap px-6 py-4 text-sm font-medium text-gray-900 dark:text-neutral-100">
                            {camp.name}
                          </td>
                          <td className="whitespace-nowrap px-6 py-4">
                            <div className="flex items-center gap-2.5">
                              <div className="h-2 w-28 overflow-hidden rounded-full bg-gray-100 dark:bg-neutral-700">
                                <div
                                  className="h-full rounded-full bg-emerald-500"
                                  style={{ width: `${pct}%` }}
                                />
                              </div>
                              <span className="text-xs font-medium text-gray-600 dark:text-neutral-300">
                                {camp.sentCount}/{camp.totalTargets} ({pct}%)
                              </span>
                            </div>
                          </td>
                          <td className="whitespace-nowrap px-6 py-4">
                            <CampaignStatusBadge status={camp.status} />
                          </td>
                          <td className="whitespace-nowrap px-6 py-4 text-end">
                            {camp.failedCount > 0 && (
                              <button
                                onClick={() => handleRetryFailed(camp.id)}
                                disabled={retryingId === camp.id}
                                className="inline-flex items-center gap-1 rounded-lg bg-amber-50 px-2.5 py-1 text-xs font-medium text-amber-800 hover:bg-amber-100"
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
            )}
          </div>
        </div>
      </div>
    </AppShell>
  );
}
