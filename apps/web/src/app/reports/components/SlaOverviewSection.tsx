'use client';

import { useState } from 'react';
import {
  AlertTriangle,
  BarChart3,
  Bot,
  CheckCircle2,
  Clock,
  MessageSquare,
  Star,
  Timer,
  TrendingUp,
} from 'lucide-react';
import {
  CardSectionHeader,
  CompletionProgressPill,
  DotMatrixBarChart,
  SegmentedDonutChart,
} from '@/components/AnalyticsCharts';
import { EmptyState, StatCard, StatusBadge } from '@/components/shared';
import { formatMinutesHuman, formatRupiah } from '../actions';
import type { ReportOverview } from '../types';

function formatTrend(deltaPct: number, invertGood = false): { value: string; positive: boolean } {
  const sign = deltaPct > 0 ? '+' : '';
  const positive = invertGood ? deltaPct <= 0 : deltaPct >= 0;
  return { value: `${sign}${deltaPct}%`, positive };
}

export function SlaOverviewSection({ data }: { data: ReportOverview }) {
  const [seriesMetric, setSeriesMetric] = useState<'total' | 'inbound' | 'outbound'>('total');

  const totalMessages = data.messages.inbound + data.messages.outbound;
  const totalRevenue = data.commerceFunnel.commerceRevenue + data.funnel.wonValue;

  const chartItems = data.dailySeries.slice(-14).map((d, idx, arr) => ({
    label: d.day.slice(5),
    value:
      seriesMetric === 'inbound'
        ? d.inbound
        : seriesMetric === 'outbound'
          ? d.outbound
          : d.inbound + d.outbound,
    highlight: idx === arr.length - 1,
  }));

  // Find peak hour
  const peakHour = data.hourlySeries.reduce(
    (best, curr) =>
      curr.inbound + curr.outbound > best.inbound + best.outbound ? curr : best,
    data.hourlySeries[0] ?? { hour: 0, label: '00:00', inbound: 0, outbound: 0 },
  );

  return (
    <div className="space-y-6">
      {/* Top 4 KPI Cards with Period-over-Period Trend */}
      <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard
          label="Respon Pertama Agen (FRT)"
          value={formatMinutesHuman(data.slaDetailed.avgHumanFrtMinutes)}
          subtext={`Target: ≤ ${data.businessHoursMeta.frtTargetMinutes} mnt • Bot: ${data.slaDetailed.avgBotFrtSeconds} dtk`}
          icon={Clock}
          accent="sky"
          trend={formatTrend(data.comparison.avgHumanFrtMinutes.deltaPct, true)}
        />
        <StatCard
          label="Kepatuhan SLA"
          value={`${data.slaDetailed.slaCompliancePct}%`}
          subtext={`Melanggar: ${data.slaDetailed.slaBreachCount} (${data.slaDetailed.slaBreachRatePct}%) • Selesai: ${data.sla.resolvedTickets}`}
          icon={CheckCircle2}
          accent="emerald"
          trend={formatTrend(data.comparison.slaCompliancePct.deltaPct)}
        />
        <StatCard
          label={`Volume Pesan (${data.dateRange.days}H)`}
          value={totalMessages.toLocaleString('id-ID')}
          subtext={`AI: ${data.messages.aiReplies.toLocaleString('id-ID')} • Admin: ${data.messages.humanReplies.toLocaleString('id-ID')}`}
          icon={MessageSquare}
          accent="indigo"
          trend={formatTrend(data.comparison.totalMessages.deltaPct)}
        />
        {data.accessScope.canViewBusiness ? (
          <StatCard
            label="Omzet & Deal Menang"
            value={formatRupiah(totalRevenue)}
            subtext={`Commerce: ${data.commerceFunnel.commercePaidOrdersCount} order • Deal: ${data.funnel.wonDeals} won`}
            icon={TrendingUp}
            accent="amber"
            trend={formatTrend(data.comparison.commerceRevenue.deltaPct)}
          />
        ) : (
          <StatCard
            label="Kepuasan Pelanggan (CSAT)"
            value={data.slaDetailed.csatCount > 0 ? `${data.slaDetailed.csatAvg} / 5` : '-'}
            subtext={
              data.slaDetailed.csatCount > 0
                ? `Dari ${data.slaDetailed.csatCount} penilaian pelanggan`
                : 'Belum ada penilaian CSAT pada periode ini'
            }
            icon={Star}
            accent="amber"
          />
        )}
      </div>

      {/* Detailed Enterprise SLA Row */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-xl border border-slate-200/80 bg-white p-4 shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-slate-500">Respon Lanjutan (ART)</span>
            <Timer className="h-4 w-4 text-sky-600" strokeWidth={1.75} />
          </div>
          <div className="mt-2 font-heading text-xl font-bold text-slate-900 tabular-nums">
            {formatMinutesHuman(data.slaDetailed.avgArtMinutes)}
          </div>
          <p className="mt-1 text-[11px] text-slate-500">
            Target ≤ {data.businessHoursMeta.artTargetMinutes} menit jam kerja
          </p>
        </div>

        <div className="rounded-xl border border-slate-200/80 bg-white p-4 shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-slate-500">Waktu Penyelesaian</span>
            <CheckCircle2 className="h-4 w-4 text-emerald-600" strokeWidth={1.75} />
          </div>
          <div className="mt-2 font-heading text-xl font-bold text-slate-900 tabular-nums">
            {formatMinutesHuman(data.slaDetailed.avgResolutionMinutes)}
          </div>
          <p className="mt-1 text-[11px] text-slate-500">
            Target ≤ {formatMinutesHuman(data.businessHoursMeta.resolutionTargetMinutes)} kerja
          </p>
        </div>

        <div className="rounded-xl border border-slate-200/80 bg-white p-4 shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-slate-500">Diselesaikan Penuh AI</span>
            <Bot className="h-4 w-4 text-indigo-600" strokeWidth={1.75} />
          </div>
          <div className="mt-2 font-heading text-xl font-bold text-slate-900 tabular-nums">
            {data.slaDetailed.aiDeflectionRatePct}%
          </div>
          <p className="mt-1 text-[11px] text-slate-500 tabular-nums">
            {data.slaDetailed.aiDeflectedCount} tiket selesai tanpa eskalasi admin
          </p>
        </div>

        <div className="rounded-xl border border-slate-200/80 bg-white p-4 shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-slate-500">Skor Kepuasan (CSAT)</span>
            <Star className="h-4 w-4 text-amber-500" strokeWidth={1.75} />
          </div>
          <div className="mt-2 flex items-baseline gap-2">
            <span className="font-heading text-xl font-bold text-slate-900 tabular-nums">
              {data.slaDetailed.csatCount > 0 ? `${data.slaDetailed.csatAvg}` : '-'}
            </span>
            {data.slaDetailed.csatCount > 0 && (
              <span className="text-xs text-slate-400">/ 5.0</span>
            )}
          </div>
          <p className="mt-1 text-[11px] text-slate-500 tabular-nums">
            {data.slaDetailed.csatCount} ulasan • Jam tersibuk {peakHour.label}
          </p>
        </div>
      </div>

      {/* Charts Row */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <div className="overflow-hidden rounded-xl border border-slate-200/80 bg-white shadow-[0_1px_2px_rgba(15,23,42,0.04)] lg:col-span-6">
          <CardSectionHeader
            title="Grafik Volume Pesan Harian"
            subtitle="Pergerakan trafik percakapan harian sesuai zona waktu workspace"
            right={
              <div className="inline-flex rounded-lg border border-slate-200/80 bg-white p-0.5 text-[11px]">
                {(
                  [
                    { id: 'total', label: 'Total' },
                    { id: 'inbound', label: 'Masuk' },
                    { id: 'outbound', label: 'Keluar' },
                  ] as const
                ).map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => setSeriesMetric(m.id)}
                    className={`rounded px-2 py-1 font-semibold transition ${
                      seriesMetric === m.id
                        ? 'bg-primary text-primary-foreground'
                        : 'text-slate-600 hover:bg-slate-50'
                    }`}
                  >
                    {m.label}
                  </button>
                ))}
              </div>
            }
          />
          <div className="p-5">
            {chartItems.length === 0 ? (
              <EmptyState
                icon={BarChart3}
                title="Belum Ada Data Pesan"
                description="Data trafik harian akan muncul setelah ada percakapan masuk atau broadcast terkirim."
              />
            ) : (
              <DotMatrixBarChart items={chartItems} />
            )}
          </div>
        </div>

        <div className="overflow-hidden rounded-xl border border-slate-200/80 bg-white shadow-[0_1px_2px_rgba(15,23,42,0.04)] lg:col-span-3">
          <CardSectionHeader
            title="Komposisi Balasan"
            subtitle="AI Bot vs Agen Manusia"
          />
          <div className="flex items-center justify-center p-5">
            <SegmentedDonutChart
              totalLabel="Total Balasan"
              totalValue={(
                data.messages.aiReplies + data.messages.humanReplies
              ).toLocaleString('id-ID')}
              segments={[
                {
                  label: 'AI Bot',
                  value: data.messages.aiReplies,
                  color: '#059669',
                  dotClass: 'bg-emerald-600',
                },
                {
                  label: 'Agen',
                  value: data.messages.humanReplies,
                  color: '#0EA5E9',
                  dotClass: 'bg-sky-500',
                },
              ]}
            />
          </div>
        </div>

        <div className="overflow-hidden rounded-xl border border-slate-200/80 bg-white shadow-[0_1px_2px_rgba(15,23,42,0.04)] lg:col-span-3">
          <CardSectionHeader
            title="Kepatuhan & Pelanggaran SLA"
            subtitle={`Target agen ≤ ${data.businessHoursMeta.frtTargetMinutes} menit`}
          />
          <div className="space-y-4 p-5">
            <CompletionProgressPill
              label="Sesuai Target"
              percentage={data.slaDetailed.slaCompliancePct}
              subtext={`Dari ${data.slaDetailed.totalHumanMeasured} percakapan manusia terukur (${data.sla.escalatedHandover} eskalasi handover).`}
            />
            <div className="flex items-center justify-between rounded-lg border border-slate-100 bg-slate-50/70 px-3 py-2 text-xs">
              <span className="inline-flex items-center gap-1.5 text-slate-600">
                <AlertTriangle className="h-3.5 w-3.5 text-rose-500" strokeWidth={1.75} />
                Pelanggaran SLA
              </span>
              <StatusBadge
                tone={data.slaDetailed.slaBreachCount > 0 ? 'rose' : 'emerald'}
                dot={false}
                className="tabular-nums"
              >
                {data.slaDetailed.slaBreachCount} ({data.slaDetailed.slaBreachRatePct}%)
              </StatusBadge>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
