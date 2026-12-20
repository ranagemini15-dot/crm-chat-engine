import Link from 'next/link';
import {
  AlertTriangle,
  Bot,
  MessageSquare,
  Plug,
  ShoppingBag,
  Sparkles,
} from 'lucide-react';
import {
  CardSectionHeader,
  DotMatrixBarChart,
  SegmentedDonutChart,
} from '@/components/AnalyticsCharts';
import {
  CampaignStatusBadge,
  ChannelStatusPill,
  EngineBadge,
} from '@/components/StatusPill';
import { fetchDashboardAnalyticsServer } from '../dashboard-server';
import { formatRupiahFull, type DashboardFilterParams } from '../dashboard-types';
import {
  AdvisorActionButton,
  DashboardEmptyState,
  RetryBroadcastButton,
} from './DashboardInteractiveParts';
import { DashboardAnalyticsSkeleton } from './DashboardSkeletons';

export async function DashboardAnalyticsSection({ filter }: { filter: DashboardFilterParams }) {
  const res = await fetchDashboardAnalyticsServer(filter);

  if (!res.ok) {
    if (res.unauthorized) {
      return <DashboardAnalyticsSkeleton />;
    }
    return (
      <div className="flex items-start gap-3 rounded-xl border border-amber-200/80 bg-amber-50/70 p-4 text-sm text-amber-800">
        <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" strokeWidth={1.75} />
        <div>
          <p className="font-semibold">Analitik &amp; riwayat broadcast belum dapat dimuat</p>
          <p className="mt-0.5 text-xs text-amber-700">{res.error}</p>
        </div>
      </div>
    );
  }

  const data = res.data;
  const isAgent = data.accessScope.scope === 'self';
  const canManageBroadcast = Boolean(data.accessScope.canManageBroadcast);
  const canViewFinance = Boolean(data.accessScope.canViewCompanyFinance);

  return (
    <div className="space-y-6">
      {/* Bento Analytics Row (12 Cols) */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Aktivitas Broadcast & Pesan (6 Cols) */}
        <div className="flex flex-col rounded-xl border border-slate-200/80 bg-white shadow-[0_1px_2px_rgba(15,23,42,0.04)] lg:col-span-6">
          <CardSectionHeader
            title="Aktivitas Pengiriman Broadcast"
            subtitle="Volume pesan terkirim per kampanye terbaru"
            right={
              <Link
                href="/reports"
                className="text-xs font-semibold text-primary transition hover:underline"
              >
                Analisa Lengkap →
              </Link>
            }
          />
          <div className="p-5">
            {data.broadcastChart.length > 0 ? (
              <DotMatrixBarChart
                items={data.broadcastChart.map((c, idx, arr) => ({
                  label: c.name,
                  fullLabel: c.name,
                  value: c.sentCount,
                  highlight: idx === arr.length - 1,
                }))}
              />
            ) : (
              <DashboardEmptyState
                iconName="megaphone"
                title="Belum Ada Grafik Broadcast"
                description="Buat kampanye broadcast pertama Anda untuk melihat statistik pengiriman di sini."
                actionLabel={canManageBroadcast ? '+ Buat Broadcast' : undefined}
                actionHref={canManageBroadcast ? '/broadcasts' : undefined}
              />
            )}
          </div>
        </div>

        {/* Ringkasan Penanganan Chat (3 Cols) */}
        <div className="flex flex-col overflow-hidden rounded-xl border border-slate-200/80 bg-white shadow-[0_1px_2px_rgba(15,23,42,0.04)] lg:col-span-3">
          <CardSectionHeader title="Ringkasan Penanganan" subtitle="Porsi AI vs Admin" />
          <div className="flex flex-1 items-center justify-center p-5">
            <SegmentedDonutChart
              totalLabel="AI Resolution"
              totalValue={`${data.aiBreakdown.aiResolutionRate}%`}
              segments={[
                {
                  label: 'AI Bot',
                  value: data.aiBreakdown.aiHandledCount,
                  color: '#059669',
                  dotClass: 'bg-emerald-600',
                },
                {
                  label: 'Butuh Admin',
                  value: data.aiBreakdown.handoverCount,
                  color: '#F59E0B',
                  dotClass: 'bg-amber-500',
                },
                {
                  label: 'Resolved',
                  value: data.aiBreakdown.resolvedTickets,
                  color: '#0EA5E9',
                  dotClass: 'bg-sky-500',
                },
              ]}
            />
          </div>
        </div>

        {/* Commerce, SYSPRO & Pipeline (3 Cols) */}
        <div className="flex flex-col overflow-hidden rounded-xl border border-slate-200/80 bg-white shadow-[0_1px_2px_rgba(15,23,42,0.04)] lg:col-span-3">
          <CardSectionHeader
            title={isAgent ? 'Tugas & Aksi Cepat' : 'Commerce & Pipeline'}
            subtitle={isAgent ? 'Pintasan kerja harian' : 'Ringkasan order & SYSPRO'}
            right={
              <Link
                href={isAgent ? '/inbox' : '/commerce'}
                className="text-xs font-semibold text-primary transition hover:underline"
              >
                {isAgent ? 'Inbox →' : 'Order →'}
              </Link>
            }
          />
          <div className="flex flex-1 flex-col justify-between gap-4 p-5">
            {canViewFinance ? (
              <div className="space-y-2.5">
                <div className="rounded-xl border border-emerald-200/70 bg-emerald-50/50 p-3.5">
                  <div className="text-[11px] font-semibold uppercase tracking-wider text-emerald-700">
                    Nilai Pipeline Sales
                  </div>
                  <div className="mt-1 font-heading text-lg font-bold text-slate-900 tabular-nums">
                    {formatRupiahFull(data.commerceAndPipeline.pipelineTotalValue)}
                  </div>
                  <div className="mt-0.5 text-[11px] text-slate-600 tabular-nums">
                    {data.commerceAndPipeline.wonDealsCount} transaksi closing (Won)
                  </div>
                </div>

                <div className="rounded-xl border border-slate-200/80 bg-slate-50/70 p-3">
                  <div className="flex items-center justify-between text-[11px]">
                    <span className="font-semibold text-slate-600">Commerce / SYSPRO</span>
                    <span className="font-semibold text-slate-900 tabular-nums">
                      {data.commerceAndPipeline.paidOrders}/{data.commerceAndPipeline.totalOrders}{' '}
                      Lunas
                    </span>
                  </div>
                  <div className="mt-1 font-heading text-sm font-bold text-slate-900 tabular-nums">
                    {formatRupiahFull(data.commerceAndPipeline.commerceRevenue)}
                  </div>
                  <div className="mt-0.5 text-[11px] text-slate-500 tabular-nums">
                    {data.commerceAndPipeline.sysproSyncedOrders} order tersinkron SYSPRO (
                    {formatRupiahFull(data.commerceAndPipeline.sysproSyncedRevenue)})
                  </div>
                </div>
              </div>
            ) : (
              <div className="rounded-xl border border-sky-200/70 bg-sky-50/50 p-3.5">
                <div className="text-[11px] font-semibold uppercase tracking-wider text-sky-700">
                  Fokus Tiket Saya
                </div>
                <div className="mt-1 font-heading text-2xl font-bold text-slate-900 tabular-nums">
                  {data.aiBreakdown.openTickets} aktif
                </div>
                <div className="mt-0.5 text-[11px] text-slate-600 tabular-nums">
                  {data.aiBreakdown.resolvedTickets} selesai pada periode ini
                </div>
              </div>
            )}

            <div className="space-y-2">
              {[
                {
                  href: '/inbox',
                  title: 'Live Chat & Handover',
                  sub: `${data.aiBreakdown.openTickets} tiket aktif`,
                  icon: MessageSquare,
                  show: true,
                },
                {
                  href: '/commerce',
                  title: 'Commerce & Order',
                  sub: `${data.commerceAndPipeline.totalOrders} order`,
                  icon: ShoppingBag,
                  show: canViewFinance,
                },
                {
                  href: '/bots',
                  title: 'Otak AI (3 Bot)',
                  sub: `${data.aiBreakdown.aiResolutionRate}% resolved`,
                  icon: Bot,
                  show: !isAgent,
                },
                {
                  href: '/integrations',
                  title: 'Integrasi POS / ERP',
                  sub: 'Nota & SYSPRO',
                  icon: Plug,
                  show: canViewFinance,
                },
              ]
                .filter((i) => i.show)
                .slice(0, 3)
                .map((item) => {
                  const Icon = item.icon;
                  return (
                    <Link
                      key={item.href}
                      href={item.href}
                      className="flex items-center justify-between rounded-lg border border-slate-100 px-3 py-2 text-xs transition hover:border-primary/40 hover:bg-slate-50/80"
                    >
                      <span className="flex items-center gap-2.5 font-medium text-slate-800">
                        <Icon className="h-4 w-4 text-primary" strokeWidth={1.75} />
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

      {/* Bottom 2 Cards: Channel Health + Recent Broadcast Table */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Status Nomor WA */}
        <div className="flex flex-col overflow-hidden rounded-xl border border-slate-200/80 bg-white shadow-[0_1px_2px_rgba(15,23,42,0.04)] lg:col-span-4">
          <div className="flex items-center justify-between border-b border-slate-100 px-5 py-4">
            <div>
              <h3 className="font-heading text-sm font-semibold text-slate-900">
                Status Nomor WA
              </h3>
              <p className="text-xs text-slate-500">Koneksi perangkat aktif</p>
            </div>
            {!isAgent && (
              <Link
                href="/channels"
                className="text-xs font-semibold text-primary transition hover:underline"
              >
                Kelola
              </Link>
            )}
          </div>
          <div className="p-3">
            {data.channels.length === 0 ? (
              <DashboardEmptyState
                iconName="smartphone"
                title="Belum Ada Nomor WhatsApp"
                description="Hubungkan nomor WhatsApp pertama Anda untuk mulai mengirim pesan & menggunakan AI Bot."
                actionLabel={!isAgent ? '+ Tambah Nomor' : undefined}
                actionHref={!isAgent ? '/channels' : undefined}
              />
            ) : (
              <div className="divide-y divide-slate-100">
                {data.channels.map((ch) => (
                  <div
                    key={ch.id}
                    className="flex items-center justify-between rounded-lg p-3 transition hover:bg-slate-50/80"
                  >
                    <div className="min-w-0">
                      <div className="truncate text-sm font-medium text-slate-900">{ch.name}</div>
                      <div className="mt-1 flex items-center gap-2">
                        <EngineBadge engineType={ch.engineType} />
                        {ch.phoneNumber && (
                          <span className="truncate text-[11px] text-slate-500 tabular-nums">
                            {ch.phoneNumber}
                          </span>
                        )}
                      </div>
                    </div>
                    <ChannelStatusPill status={ch.status} />
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Tabel Riwayat Broadcast Terbaru */}
        <div className="flex flex-col overflow-hidden rounded-xl border border-slate-200/80 bg-white shadow-[0_1px_2px_rgba(15,23,42,0.04)] lg:col-span-8">
          <div className="flex items-center justify-between border-b border-slate-100 px-6 py-4">
            <div>
              <h3 className="font-heading text-sm font-semibold text-slate-900">
                Riwayat Broadcast Terbaru
              </h3>
              <p className="text-xs text-slate-500">Progres pengiriman dan rasio sukses</p>
            </div>
            {canManageBroadcast && (
              <Link
                href="/broadcasts"
                className="inline-flex items-center gap-1 rounded-lg border border-slate-200/80 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 transition hover:bg-slate-50"
              >
                Lihat Semua
              </Link>
            )}
          </div>

          {data.recentBroadcasts.length === 0 ? (
            <div className="p-5">
              <DashboardEmptyState
                iconName="megaphone"
                title="Belum Ada Kampanye Broadcast"
                description="Buat kampanye broadcast pertama Anda dengan Spintax, tombol CTA, dan jeda pengiriman aman."
                actionLabel={canManageBroadcast ? '+ Buat Broadcast' : undefined}
                actionHref={canManageBroadcast ? '/broadcasts' : undefined}
              />
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="min-w-full divide-y divide-slate-200/80">
                <thead className="bg-slate-50/70">
                  <tr>
                    <th className="px-6 py-3 text-start text-xs font-semibold uppercase tracking-wider text-slate-500">
                      Kampanye
                    </th>
                    <th className="px-6 py-3 text-start text-xs font-semibold uppercase tracking-wider text-slate-500">
                      Progres
                    </th>
                    <th className="px-6 py-3 text-start text-xs font-semibold uppercase tracking-wider text-slate-500">
                      Status
                    </th>
                    <th className="px-6 py-3 text-end text-xs font-semibold uppercase tracking-wider text-slate-500">
                      Aksi
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 bg-white">
                  {data.recentBroadcasts.map((camp) => {
                    const pct =
                      camp.totalTargets > 0
                        ? Math.round((camp.sentCount / camp.totalTargets) * 100)
                        : 0;
                    return (
                      <tr key={camp.id} className="transition hover:bg-slate-50/80">
                        <td className="whitespace-nowrap px-6 py-3.5 text-sm font-medium text-slate-900">
                          {camp.name}
                        </td>
                        <td className="whitespace-nowrap px-6 py-3.5">
                          <div className="flex items-center gap-2.5">
                            <div className="h-1.5 w-28 overflow-hidden rounded-full bg-slate-100">
                              <div
                                className="h-full rounded-full bg-primary transition-all"
                                style={{ width: `${pct}%` }}
                              />
                            </div>
                            <span className="text-xs font-medium text-slate-600 tabular-nums">
                              {camp.sentCount}/{camp.totalTargets} ({pct}%)
                            </span>
                          </div>
                        </td>
                        <td className="whitespace-nowrap px-6 py-3.5">
                          <CampaignStatusBadge status={camp.status} />
                        </td>
                        <td className="whitespace-nowrap px-6 py-3.5 text-end">
                          {canManageBroadcast && (
                            <RetryBroadcastButton
                              campaignId={camp.id}
                              failedCount={camp.failedCount}
                            />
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
      {data.advisorRecs.length > 0 && (
        <div className="overflow-hidden rounded-xl border border-slate-200/80 bg-white shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
          <CardSectionHeader
            title="Rekomendasi Strategis AI"
            subtitle="Saran proaktif berbasis data pelanggan & pipeline terbaru"
            right={
              !isAgent ? (
                <Link
                  href="/settings"
                  className="inline-flex items-center gap-1 text-xs font-semibold text-primary transition hover:underline"
                >
                  <Sparkles className="h-3.5 w-3.5" strokeWidth={1.75} />
                  Kelola Strategist
                </Link>
              ) : undefined
            }
          />
          <div className="grid grid-cols-1 gap-4 p-5 md:grid-cols-2">
            {data.advisorRecs.map((rec) => (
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
                          : 'bg-sky-50 text-sky-700 ring-1 ring-sky-600/15'
                      }`}
                    >
                      <span
                        className={`h-1.5 w-1.5 rounded-full ${
                          rec.priority === 'high' ? 'bg-rose-500' : 'bg-sky-500'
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
                <div className="mt-3 flex items-center justify-between gap-2 border-t border-slate-200/70 pt-3">
                  <span className="truncate text-[11px] font-medium text-slate-500">
                    {rec.targetSummary}
                  </span>
                  <AdvisorActionButton rec={rec} />
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
