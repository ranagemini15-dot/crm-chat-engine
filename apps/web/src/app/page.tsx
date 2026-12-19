'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import {
  ArrowRight,
  Bot,
  Check,
  Code2,
  Copy,
  Megaphone,
  MessageSquare,
  Plug,
  Plus,
  RefreshCw,
  Smartphone,
  Sparkles,
  Users,
} from 'lucide-react';
import type { AiRecommendationItem } from '@/components/AiAdvisorModal';
import { AppShell } from '@/components/AppShell';
import {
  CardSectionHeader,
  DotMatrixBarChart,
  SegmentedDonutChart,
} from '@/components/AnalyticsCharts';
import { EmptyState } from '@/components/EmptyState';
import { PageHeader } from '@/components/PageHeader';
import { StatCard } from '@/components/StatCard';
import { CardGridSkeleton } from '@/components/TableSkeleton';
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
  const [advisorRecs, setAdvisorRecs] = useState<AiRecommendationItem[]>([]);

  const loadSummary = async () => {
    try {
      const [res, botsRes, meRes, recRes] = await Promise.all([
        apiFetch<DashboardSummary>('/dashboard/summary'),
        apiFetch<Array<{ botRole: string; displayName?: string | null; isActive: boolean }>>(
          '/bots',
        ).catch(() => []),
        apiFetch<{ tenant?: { apiKeyPrefix?: string; timezone?: string } | null }>('/auth/me').catch(
          () => null,
        ),
        apiFetch<{ items: AiRecommendationItem[] }>('/ai-advisor/recommendations?status=unread').catch(
          () => null,
        ),
      ]);
      setData(res);
      setBots(botsRes);
      if (meRes?.tenant?.apiKeyPrefix) setApiKeyPrefix(meRes.tenant.apiKeyPrefix);
      if (meRes?.tenant?.timezone) setTimezone(meRes.tenant.timezone);
      if (recRes?.items) setAdvisorRecs(recRes.items.slice(0, 2));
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
          className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-primary px-3.5 text-xs font-semibold text-white shadow-sm hover:bg-primary-hover"
        >
          <Plus className="h-4 w-4" />
          Tambah Nomor
        </Link>
      }
    >
      <div className="space-y-6">
        {/* Ringkas Operational Hero Header */}
        <PageHeader
          title={`Halo, ${userName}`}
          description="Pantau status nomor WhatsApp, progres broadcast, dan performa AI Bot secara real-time."
          actions={
            <>
              {apiKeyPrefix && (
                <button
                  type="button"
                  onClick={handleCopyApiKey}
                  title="Salin Prefix API Key"
                  className="inline-flex h-9 items-center gap-2 rounded-lg border border-slate-200/80 bg-white px-3 text-xs font-medium text-slate-700 shadow-[0_1px_2px_rgba(15,23,42,0.04)] transition hover:bg-slate-50"
                >
                  <span className="text-slate-400">API:</span>
                  <code className="font-mono font-semibold text-slate-900">{apiKeyPrefix}...</code>
                  {copiedKey ? (
                    <Check className="h-3.5 w-3.5 text-emerald-600" strokeWidth={1.75} />
                  ) : (
                    <Copy className="h-3.5 w-3.5 text-slate-400" strokeWidth={1.75} />
                  )}
                </button>
              )}
              <Link
                href="/integrations"
                className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-slate-200/80 bg-white px-3 text-xs font-medium text-slate-700 shadow-[0_1px_2px_rgba(15,23,42,0.04)] transition hover:bg-slate-50"
              >
                <Code2 className="h-4 w-4 text-slate-500" strokeWidth={1.75} />
                API &amp; ERP
              </Link>
              <Link
                href="/channels"
                className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-primary px-3.5 text-xs font-semibold text-white transition hover:bg-primary-hover"
              >
                <Plus className="h-4 w-4" strokeWidth={1.75} />
                Tambah Nomor
              </Link>
            </>
          }
        />

        {/* Bento KPI Row */}
        {!data ? (
          <CardGridSkeleton count={4} />
        ) : (
          <div className="grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-4">
            <StatCard
              label="Total Nomor WA"
              value={data.kpis.totalChannels}
              subtext={`${data.kpis.connectedChannels} perangkat aktif terhubung`}
              icon={Smartphone}
              accent="emerald"
              trend={{
                value: `${data.kpis.connectedChannels}/${data.kpis.totalChannels} Online`,
                positive: data.kpis.connectedChannels > 0,
              }}
            />
            <StatCard
              label="Total Kontak"
              value={data.kpis.totalContacts.toLocaleString('id-ID')}
              subtext="Database pelanggan & prospek"
              icon={Users}
              accent="sky"
            />
            <StatCard
              label="Kampanye Broadcast"
              value={data.kpis.totalCampaigns}
              subtext="Terjadwal & selesai dikirim"
              icon={Megaphone}
              accent="amber"
            />
            <StatCard
              label="Pesan Terkirim"
              value={data.kpis.totalMessagesSent.toLocaleString('id-ID')}
              subtext={`Zona aktif: ${timezone === 'Asia/Makassar' ? 'WITA' : timezone === 'Asia/Jayapura' ? 'WIT' : 'WIB'}`}
              icon={MessageSquare}
              accent="indigo"
              trend={{ value: `CTR ${data.kpis.ctaClickRate}%`, positive: true }}
            />
          </div>
        )}

        {/* Live AI Bots Status Strip */}
        {bots.length > 0 && (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-gray-200/80 bg-white px-5 py-3.5 shadow-sm dark:border-neutral-800 dark:bg-neutral-800">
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

        {/* Planix-Inspired Bento Analytics Row (12 Cols) */}
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          {/* Aktivitas Broadcast & Pesan (6 Cols) */}
          <div className="flex flex-col overflow-hidden rounded-xl border border-slate-200/80 bg-white shadow-[0_1px_2px_rgba(15,23,42,0.04)] lg:col-span-6">
            <CardSectionHeader
              title="Aktivitas Pengiriman Broadcast"
              subtitle="Volume pesan terkirim per kampanye terbaru"
              right={
                <Link
                  href="/reports"
                  className="text-xs font-semibold text-emerald-600 hover:text-emerald-700"
                >
                  Analisa Lengkap →
                </Link>
              }
            />
            <div className="p-5">
              {data && data.recentBroadcasts.length > 0 ? (
                <DotMatrixBarChart
                  items={data.recentBroadcasts
                    .slice(0, 8)
                    .reverse()
                    .map((c, idx, arr) => ({
                      label: c.name.slice(0, 10),
                      value: c.sentCount,
                      highlight: idx === arr.length - 1,
                    }))}
                />
              ) : (
                <EmptyState
                  icon={Megaphone}
                  title="Belum Ada Grafik Broadcast"
                  description="Buat kampanye broadcast pertama Anda untuk melihat statistik pengiriman di sini."
                  actionLabel="+ Buat Broadcast"
                  actionHref="/broadcasts"
                />
              )}
            </div>
          </div>

          {/* Ringkasan Penanganan Chat (3 Cols) */}
          <div className="flex flex-col overflow-hidden rounded-xl border border-slate-200/80 bg-white shadow-[0_1px_2px_rgba(15,23,42,0.04)] lg:col-span-3">
            <CardSectionHeader
              title="Ringkasan Penanganan"
              subtitle="Porsi AI vs Admin"
            />
            <div className="flex flex-1 items-center justify-center p-5">
              <SegmentedDonutChart
                totalLabel="AI Resolution"
                totalValue={`${data?.aiAnalytics?.aiResolutionRate ?? 0}%`}
                segments={[
                  {
                    label: 'AI Bot',
                    value: data?.aiAnalytics?.aiHandledCount ?? 0,
                    color: '#059669',
                    dotClass: 'bg-emerald-600',
                  },
                  {
                    label: 'Butuh Admin',
                    value: data?.aiAnalytics?.handoverCount ?? 0,
                    color: '#F59E0B',
                    dotClass: 'bg-amber-500',
                  },
                  {
                    label: 'Resolved',
                    value: data?.aiAnalytics?.resolvedTickets ?? 0,
                    color: '#0EA5E9',
                    dotClass: 'bg-sky-500',
                  },
                ]}
              />
            </div>
          </div>

          {/* Ringkasan Pipeline & Tugas (3 Cols) */}
          <div className="flex flex-col overflow-hidden rounded-xl border border-slate-200/80 bg-white shadow-[0_1px_2px_rgba(15,23,42,0.04)] lg:col-span-3">
            <CardSectionHeader
              title="Pipeline & Tugas"
              subtitle="Aksi cepat operasional"
              right={
                <Link
                  href="/contacts"
                  className="text-xs font-semibold text-emerald-600 hover:text-emerald-700"
                >
                  Pipeline →
                </Link>
              }
            />
            <div className="flex flex-1 flex-col justify-between gap-4 p-5">
              <div className="rounded-xl border border-emerald-100 bg-emerald-50/50 p-3.5">
                <div className="text-[11px] font-semibold uppercase tracking-wider text-emerald-700">
                  Nilai Pipeline Sales
                </div>
                <div className="mt-1 font-heading text-xl font-bold text-slate-900 tabular-nums">
                  Rp {(data?.aiAnalytics?.pipelineTotalValue ?? 0).toLocaleString('id-ID')}
                </div>
                <div className="mt-0.5 text-[11px] text-slate-600 tabular-nums">
                  {data?.aiAnalytics?.wonDealsCount ?? 0} transaksi closing (Won)
                </div>
              </div>

              <div className="space-y-2">
                {[
                  {
                    href: '/inbox',
                    title: 'Live Chat & Handover',
                    sub: `${data?.aiAnalytics?.openTickets ?? 0} tiket aktif`,
                    icon: MessageSquare,
                  },
                  {
                    href: '/bots',
                    title: 'Otak AI (3 Bot)',
                    sub: `${bots.filter((b) => b.isActive).length} bot aktif`,
                    icon: Bot,
                  },
                  {
                    href: '/integrations',
                    title: 'Integrasi POS / ERP',
                    sub: 'Nota & Webhook otomatis',
                    icon: Plug,
                  },
                ].map((item) => {
                  const Icon = item.icon;
                  return (
                    <Link
                      key={item.href}
                      href={item.href}
                      className="flex items-center justify-between rounded-lg border border-slate-100 px-3 py-2 text-xs transition hover:border-emerald-200 hover:bg-slate-50/80"
                    >
                      <span className="flex items-center gap-2.5 font-medium text-slate-800">
                        <Icon className="h-4 w-4 text-emerald-600" strokeWidth={1.75} />
                        {item.title}
                      </span>
                      <span className="text-[11px] text-slate-500 tabular-nums">{item.sub}</span>
                    </Link>
                  );
                })}
              </div>
            </div>
          </div>
        </div>

        {/* Bottom 2 Preline Cards / Tables */}
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          {/* Status Nomor WA */}
          <div className="flex flex-col rounded-xl border border-gray-200 bg-white shadow-sm dark:border-neutral-800 dark:bg-neutral-800 lg:col-span-4">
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
          <div className="flex flex-col overflow-hidden rounded-xl border border-slate-200/80 bg-white shadow-[0_1px_2px_rgba(15,23,42,0.04)] dark:border-neutral-800 dark:bg-neutral-800 lg:col-span-8">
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

        {/* Kartu Ringkas Rekomendasi Strategis AI */}
        {advisorRecs.length > 0 && (
          <div className="overflow-hidden rounded-xl border border-blue-200/80 bg-white shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
            <CardSectionHeader
              title="Rekomendasi Strategis AI"
              subtitle="Saran proaktif berbasis data pelanggan & pipeline terbaru"
              right={
                <Link
                  href="/settings"
                  className="inline-flex items-center gap-1 text-xs font-semibold text-blue-600 hover:text-blue-700"
                >
                  <Sparkles className="h-3.5 w-3.5" strokeWidth={1.75} />
                  Kelola Strategist
                </Link>
              }
            />
            <div className="grid grid-cols-1 gap-4 p-5 md:grid-cols-2">
              {advisorRecs.map((rec) => (
                <div
                  key={rec.id}
                  className="flex flex-col justify-between rounded-xl border border-slate-200/80 bg-slate-50/50 p-4"
                >
                  <div>
                    <div className="flex items-center gap-2">
                      <span
                        className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                          rec.priority === 'high'
                            ? 'bg-rose-50 text-rose-700 ring-1 ring-rose-600/15'
                            : 'bg-blue-50 text-blue-700 ring-1 ring-blue-600/15'
                        }`}
                      >
                        <span
                          className={`h-1.5 w-1.5 rounded-full ${
                            rec.priority === 'high' ? 'bg-rose-500' : 'bg-blue-500'
                          }`}
                        />
                        {rec.priority === 'high' ? 'Prioritas Tinggi' : 'Disarankan'}
                      </span>
                      <span className="text-[11px] font-medium text-slate-500">
                        {rec.recommendedTiming}
                      </span>
                    </div>
                    <h4 className="mt-2 text-sm font-semibold text-slate-900">{rec.title}</h4>
                    <p className="mt-1 line-clamp-2 text-xs text-slate-600">{rec.reasoning}</p>
                  </div>
                  <div className="mt-3 flex items-center justify-between border-t border-slate-200/70 pt-3">
                    <span className="text-[11px] font-medium text-slate-500">
                      {rec.targetSummary}
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        if (rec.suggestedActionType === 'create_broadcast') {
                          sessionStorage.setItem(
                            'crm_advisor_broadcast_draft',
                            JSON.stringify({
                              name: rec.title.slice(0, 60),
                              segmentMode: rec.suggestedActionPayload?.segmentMode,
                              segmentTags: rec.suggestedActionPayload?.segmentTags,
                              temperature: rec.suggestedActionPayload?.temperature,
                              draftMessage: rec.suggestedActionPayload?.draftMessage,
                            }),
                          );
                          window.location.href = '/broadcasts?fromAdvisor=1';
                        } else if (rec.suggestedActionType === 'open_live_chat') {
                          sessionStorage.setItem(
                            'crm_advisor_inbox_draft',
                            JSON.stringify({
                              contactId: rec.suggestedActionPayload?.contactId,
                              draftMessage: rec.suggestedActionPayload?.draftMessage,
                            }),
                          );
                          const cid = rec.suggestedActionPayload?.contactId;
                          window.location.href = cid ? `/inbox?contactId=${cid}` : '/inbox';
                        }
                      }}
                      className="inline-flex items-center gap-1 rounded-lg bg-primary px-3 py-1.5 text-xs font-semibold text-primary-foreground hover:bg-primary-hover"
                    >
                      {rec.suggestedActionType === 'create_broadcast'
                        ? 'Buat Draft Broadcast'
                        : 'Follow-up Chat'}
                      <ArrowRight className="h-3.5 w-3.5" strokeWidth={1.75} />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </AppShell>
  );
}