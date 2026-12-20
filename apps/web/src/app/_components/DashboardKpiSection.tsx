import Link from 'next/link';
import { AlertTriangle, Bot, CheckCircle2 } from 'lucide-react';
import { fetchDashboardSummaryServer } from '../dashboard-server';
import {
  formatRupiahCompact,
  formatTimezoneShort,
  formatTrendBadge,
  type DashboardFilterParams,
} from '../dashboard-types';
import { DashboardFilterBar, DashboardStatCard } from './DashboardInteractiveParts';
import { DashboardKpiSkeleton } from './DashboardSkeletons';

export async function DashboardKpiSection({ filter }: { filter: DashboardFilterParams }) {
  const res = await fetchDashboardSummaryServer(filter);

  if (!res.ok) {
    if (res.unauthorized) {
      return <DashboardKpiSkeleton />;
    }
    return (
      <div className="flex items-start gap-3 rounded-xl border border-rose-200/80 bg-rose-50/70 p-4 text-sm text-rose-800">
        <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-rose-600" strokeWidth={1.75} />
        <div>
          <p className="font-semibold">Ringkasan KPI belum dapat dimuat</p>
          <p className="mt-0.5 text-xs text-rose-700">{res.error}</p>
        </div>
      </div>
    );
  }

  const data = res.data;
  const isAgent = data.accessScope.scope === 'self';
  const canViewApiKey = Boolean(data.accessScope.canViewApiKey && data.tenantMeta.apiKeyPrefix);
  const tzShort = formatTimezoneShort(data.tenantMeta.timezone);
  const hasOffline = data.channelHealth.offline > 0;
  const allChannelsOnline = data.channelHealth.total > 0 && data.channelHealth.attentionCount === 0;

  return (
    <div className="space-y-4">
      <DashboardFilterBar
        range={filter.range}
        channelId={filter.channelId}
        channels={data.channels}
        generatedAt={data.cacheMeta?.generatedAt}
        cached={data.cacheMeta?.cached}
        scope={data.accessScope.scope}
        apiKeyPrefix={canViewApiKey ? data.tenantMeta.apiKeyPrefix : null}
      />

      {isAgent ? (
        <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-4">
          <DashboardStatCard
            label="Tiket Aktif Saya"
            value={data.inboxQueue.myActiveChats.toLocaleString('id-ID')}
            subtext="Percakapan yang sedang Anda tangani"
            iconName="message-square"
            accent="sky"
            trend={formatTrendBadge(data.trends.activeChats)}
          />
          <DashboardStatCard
            label="Antrean Belum Ditugaskan"
            value={data.inboxQueue.unassignedChats.toLocaleString('id-ID')}
            subtext={`${data.inboxQueue.handoverChats} eskalasi butuh admin`}
            iconName="inbox"
            accent={data.inboxQueue.unassignedChats > 0 ? 'amber' : 'emerald'}
          />
          <DashboardStatCard
            label="Kepatuhan SLA Saya"
            value={`${data.inboxQueue.slaCompliancePct}%`}
            subtext={`${data.inboxQueue.myResolvedInPeriod} tiket selesai (${data.period.label})`}
            iconName="shield-check"
            accent={data.inboxQueue.slaCompliancePct >= 85 ? 'emerald' : 'rose'}
            trend={formatTrendBadge(data.trends.resolvedTickets)}
          />
          <DashboardStatCard
            label="Kesehatan Nomor WA"
            value={`${data.channelHealth.connected}/${data.channelHealth.total}`}
            subtext={
              hasOffline
                ? `${data.channelHealth.offline} nomor terputus — lapor admin`
                : 'Semua perangkat aktif terhubung'
            }
            iconName="smartphone"
            accent={hasOffline ? 'rose' : 'indigo'}
            trend={{
              value: allChannelsOnline ? 'Online' : `${data.channelHealth.attentionCount} Perlu Cek`,
              positive: !hasOffline,
            }}
          />
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 xl:grid-cols-3">
          <DashboardStatCard
            label="Antrean Chat Aktif"
            value={data.inboxQueue.activeChats.toLocaleString('id-ID')}
            subtext={`${data.inboxQueue.unassignedChats.toLocaleString('id-ID')} belum ditugaskan • ${data.inboxQueue.handoverChats.toLocaleString('id-ID')} butuh admin`}
            iconName="inbox"
            accent="sky"
            trend={formatTrendBadge(data.trends.activeChats)}
          />
          <DashboardStatCard
            label="Kesehatan Nomor WA"
            value={`${data.channelHealth.connected}/${data.channelHealth.total} Online`}
            subtext={
              hasOffline
                ? `${data.channelHealth.offline} terputus • segera scan QR ulang`
                : data.channelHealth.connecting > 0
                  ? `${data.channelHealth.connecting} sedang menghubungkan`
                  : 'Semua perangkat aktif terhubung'
            }
            iconName="smartphone"
            accent={hasOffline ? 'rose' : data.channelHealth.connecting > 0 ? 'amber' : 'emerald'}
            trend={{
              value: hasOffline
                ? `${data.channelHealth.offline} Offline`
                : data.channelHealth.total > 0
                  ? 'Sehat'
                  : 'Kosong',
              positive: !hasOffline && data.channelHealth.total > 0,
            }}
          />
          <DashboardStatCard
            label="Broadcast Delivery Rate"
            value={`${data.broadcastToday.deliveryRatePct}%`}
            subtext={`Hari ini: ${data.broadcastToday.sentCount.toLocaleString('id-ID')}/${data.broadcastToday.totalTargets.toLocaleString('id-ID')} terkirim • CTR ${data.broadcastPeriod.ctaClickRatePct}%`}
            iconName="megaphone"
            accent="amber"
            trend={formatTrendBadge(data.trends.broadcastDeliveryRate)}
          />
          <DashboardStatCard
            label="CTWA Leads Masuk"
            value={data.ctwaPeriod.leadsCount.toLocaleString('id-ID')}
            subtext={`${data.ctwaPeriod.clicksCount.toLocaleString('id-ID')} klik iklan • ${data.ctwaPeriod.conversationsCount.toLocaleString('id-ID')} percakapan (${data.period.label})`}
            iconName="mouse-pointer"
            accent="indigo"
            trend={formatTrendBadge(data.trends.ctwaLeads)}
          />
          <DashboardStatCard
            label="Revenue & Order (Commerce/SYSPRO)"
            value={formatRupiahCompact(data.commerceSummary.revenueAmount)}
            subtext={`${data.commerceSummary.paidOrders}/${data.commerceSummary.totalOrders} order lunas • ${data.commerceSummary.sysproSyncedOrders} sinkron SYSPRO`}
            iconName="shopping-bag"
            accent="emerald"
            trend={formatTrendBadge(data.trends.commerceRevenue)}
          />
          <DashboardStatCard
            label="Volume Pesan & Kontak"
            value={data.kpis.totalMessagesSent.toLocaleString('id-ID')}
            subtext={`${data.kpis.totalContacts.toLocaleString('id-ID')} total kontak aktif • Zona ${tzShort}`}
            iconName="message-square"
            accent="sky"
            trend={formatTrendBadge(data.trends.messagesSent)}
          />
        </div>
      )}

      {/* Live AI Bots Status Strip */}
      {data.bots.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200/80 bg-white px-5 py-3 shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
          <div className="flex flex-wrap items-center gap-2.5 text-xs font-semibold text-slate-700">
            <Bot className="h-4 w-4 text-primary" strokeWidth={1.75} />
            <span>Status Asisten AI:</span>
            <div className="flex flex-wrap gap-2">
              {data.bots.map((b) => (
                <Link
                  key={b.botRole}
                  href={isAgent ? '/inbox' : '/bots'}
                  className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[11px] font-medium transition ${
                    b.isActive
                      ? 'bg-emerald-50 text-emerald-700 ring-1 ring-emerald-600/15 hover:bg-emerald-100'
                      : 'bg-slate-100 text-slate-500 ring-1 ring-slate-200/80 hover:bg-slate-200/80'
                  }`}
                >
                  <span
                    className={`h-1.5 w-1.5 rounded-full ${
                      b.isActive ? 'animate-pulse bg-emerald-500' : 'bg-slate-400'
                    }`}
                  />
                  {b.displayName || b.botRole}
                </Link>
              ))}
            </div>
          </div>

          <div className="flex items-center gap-3">
            {data.inboxQueue.slaCompliancePct >= 90 && (
              <span className="hidden items-center gap-1 text-[11px] font-medium text-emerald-700 sm:inline-flex">
                <CheckCircle2 className="h-3.5 w-3.5" strokeWidth={1.75} />
                SLA {data.inboxQueue.slaCompliancePct}%
              </span>
            )}
            {!isAgent && (
              <Link
                href="/bots"
                className="text-xs font-semibold text-primary transition hover:underline"
              >
                Kelola Otak AI →
              </Link>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
