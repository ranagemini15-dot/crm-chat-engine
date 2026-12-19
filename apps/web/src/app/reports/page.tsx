'use client';

import { useEffect, useState } from 'react';
import {
  Award,
  BarChart3,
  CheckCircle2,
  Clock,
  Download,
  MessageSquare,
  TrendingUp,
} from 'lucide-react';
import { AppShell } from '@/components/AppShell';
import {
  CardSectionHeader,
  CompletionProgressPill,
  DotMatrixBarChart,
  SegmentedDonutChart,
} from '@/components/AnalyticsCharts';
import { EmptyState } from '@/components/EmptyState';
import { PageHeader } from '@/components/PageHeader';
import { StatCard } from '@/components/StatCard';
import { StatusBadge } from '@/components/StatusBadge';
import { CardGridSkeleton, TableSkeleton } from '@/components/TableSkeleton';
import { apiFetch } from '@/lib/api';

interface ReportOverview {
  periodDays: number;
  messages: {
    inbound: number;
    outbound: number;
    aiReplies: number;
    humanReplies: number;
  };
  sla: {
    avgFirstResponseMinutes: number;
    slaTargetMinutes: number;
    slaCompliancePct: number;
    totalMeasured: number;
    openTickets: number;
    resolvedTickets: number;
    escalatedHandover: number;
  };
  dailySeries: Array<{ day: string; inbound: number; outbound: number }>;
  agentScorecard: Array<{
    id: string;
    fullName: string;
    role: string;
    assignedCount: number;
    resolvedCount: number;
    resolutionRate: number;
  }>;
  channelBreakdown: Array<{
    engine_type: string;
    channels_count: number;
    messages_count: number;
  }>;
  funnel: {
    broadcastCampaigns: number;
    broadcastSent: number;
    broadcastFailed: number;
    ctaClicks: number;
    ctwaClicks: number;
    ctwaLeads: number;
    flowSubmissions: number;
    totalDeals: number;
    wonDeals: number;
    wonValue: number;
  };
}

export default function ReportsPage() {
  const [days, setDays] = useState(30);
  const [data, setData] = useState<ReportOverview | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    setLoading(true);
    apiFetch<ReportOverview>(`/reports/overview?days=${days}`)
      .then((res) => setData(res))
      .catch(() => setData(null))
      .finally(() => setLoading(false));
  }, [days]);

  function exportCsv() {
    if (!data) return;
    const rows = [
      ['Metrik', 'Nilai'],
      ['Periode (Hari)', String(data.periodDays)],
      ['Pesan Masuk', String(data.messages.inbound)],
      ['Pesan Keluar', String(data.messages.outbound)],
      ['Balasan AI Bot', String(data.messages.aiReplies)],
      ['Balasan Admin', String(data.messages.humanReplies)],
      ['Rata-rata Respon Pertama (Menit)', String(data.sla.avgFirstResponseMinutes)],
      ['Kepatuhan SLA <= 15 Menit (%)', String(data.sla.slaCompliancePct)],
      ['Tiket Terbuka', String(data.sla.openTickets)],
      ['Tiket Selesai', String(data.sla.resolvedTickets)],
      ['Broadcast Terkirim', String(data.funnel.broadcastSent)],
      ['Klik CTA', String(data.funnel.ctaClicks)],
      ['Klik Iklan CTWA', String(data.funnel.ctwaClicks)],
      ['Lead CTWA', String(data.funnel.ctwaLeads)],
      ['Pengisian Flow', String(data.funnel.flowSubmissions)],
      ['Deal Menang', String(data.funnel.wonDeals)],
      ['Nilai Deal Menang (Rp)', String(data.funnel.wonValue)],
    ];
    const csv = rows.map((r) => r.map((v) => `"${v}"`).join(',')).join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `laporan-crm-${days}hari.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  return (
    <AppShell title="Analisa Bisnis & SLA">
      <div className="space-y-6">
        <PageHeader
          title="Analisa Bisnis, SLA & Agent Scorecard"
          description="Pantau tren percakapan harian, kepatuhan SLA, funnel konversi, dan kinerja tim."
          icon={BarChart3}
          actions={
            <>
              <select
                value={days}
                onChange={(e) => setDays(Number(e.target.value))}
                className="h-9 rounded-lg border border-slate-200/80 bg-white px-3 text-xs font-semibold text-slate-700 shadow-[0_1px_2px_rgba(15,23,42,0.04)]"
              >
                <option value={7}>7 Hari Terakhir</option>
                <option value={30}>30 Hari Terakhir</option>
                <option value={90}>90 Hari Terakhir</option>
              </select>
              <button
                onClick={exportCsv}
                disabled={!data}
                className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-emerald-600 px-3.5 text-xs font-semibold text-white transition hover:bg-emerald-700 disabled:opacity-50"
              >
                <Download className="h-4 w-4" strokeWidth={1.75} />
                Export CSV
              </button>
            </>
          }
        />

        {loading || !data ? (
          <div className="space-y-6">
            <CardGridSkeleton count={4} />
            <TableSkeleton rows={4} columns={5} />
          </div>
        ) : (
          <div className="space-y-6">
            {/* Top KPI Row */}
            <div className="grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-4">
              <StatCard
                label="Rata-Rata Respon"
                value={`${data.sla.avgFirstResponseMinutes} mnt`}
                subtext={`Target SLA: ≤ ${data.sla.slaTargetMinutes} menit`}
                icon={Clock}
                accent="sky"
              />
              <StatCard
                label="Kepatuhan SLA"
                value={`${data.sla.slaCompliancePct}%`}
                subtext={`Selesai: ${data.sla.resolvedTickets} • Terbuka: ${data.sla.openTickets}`}
                icon={CheckCircle2}
                accent="emerald"
              />
              <StatCard
                label={`Volume Pesan (${data.periodDays}H)`}
                value={(data.messages.inbound + data.messages.outbound).toLocaleString('id-ID')}
                subtext={`AI: ${data.messages.aiReplies} • Admin: ${data.messages.humanReplies}`}
                icon={MessageSquare}
                accent="indigo"
              />
              <StatCard
                label="Deal Menang (Won)"
                value={`Rp ${data.funnel.wonValue.toLocaleString('id-ID')}`}
                subtext={`${data.funnel.wonDeals} menang dari ${data.funnel.totalDeals} deal`}
                icon={TrendingUp}
                accent="amber"
              />
            </div>

            {/* Planix Analytics Row: DotMatrix + Segmented Donut + Completion Rate */}
            <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
              <div className="overflow-hidden rounded-xl border border-slate-200/80 bg-white shadow-[0_1px_2px_rgba(15,23,42,0.04)] lg:col-span-6">
                <CardSectionHeader
                  title="Grafik Volume Pesan Harian"
                  subtitle="Total pesan masuk & keluar per hari"
                />
                <div className="p-5">
                  {data.dailySeries.length === 0 ? (
                    <EmptyState
                      icon={BarChart3}
                      title="Belum Ada Data Pesan"
                      description="Data trafik harian akan muncul setelah ada percakapan masuk atau broadcast terkirim."
                    />
                  ) : (
                    <DotMatrixBarChart
                      items={data.dailySeries.slice(-12).map((d, idx, arr) => ({
                        label: d.day.slice(5),
                        value: d.inbound + d.outbound,
                        highlight: idx === arr.length - 1,
                      }))}
                    />
                  )}
                </div>
              </div>

              <div className="overflow-hidden rounded-xl border border-slate-200/80 bg-white shadow-[0_1px_2px_rgba(15,23,42,0.04)] lg:col-span-3">
                <CardSectionHeader
                  title="Komposisi Balasan"
                  subtitle="AI Bot vs Admin Manusia"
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
                        label: 'Admin',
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
                  title="Tingkat Kepatuhan SLA"
                  subtitle="Target respons ≤ 15 menit"
                />
                <div className="p-5">
                  <CompletionProgressPill
                    label="Sesuai Target"
                    percentage={data.sla.slaCompliancePct}
                    subtext={`Dari ${data.sla.totalMeasured} percakapan terukur (${data.sla.escalatedHandover} eskalasi handover).`}
                  />
                </div>
              </div>
            </div>

            {/* Marketing Funnel */}
            <div className="overflow-hidden rounded-xl border border-slate-200/80 bg-white shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
              <CardSectionHeader
                title="Ringkasan Marketing & Funnel Konversi"
                subtitle="Broadcast, klik CTA, Iklan CTWA, dan WhatsApp Flows"
              />
              <div className="grid grid-cols-1 gap-4 p-5 sm:grid-cols-2 lg:grid-cols-4">
                <div className="rounded-xl border border-slate-100 bg-slate-50/70 p-4">
                  <div className="text-xs font-medium text-slate-500">Broadcast Terkirim / Gagal</div>
                  <div className="mt-1.5 font-heading text-lg font-bold text-slate-900 tabular-nums">
                    {data.funnel.broadcastSent} / {data.funnel.broadcastFailed}
                  </div>
                </div>
                <div className="rounded-xl border border-slate-100 bg-slate-50/70 p-4">
                  <div className="text-xs font-medium text-slate-500">Klik Tombol CTA</div>
                  <div className="mt-1.5 font-heading text-lg font-bold text-emerald-700 tabular-nums">
                    {data.funnel.ctaClicks}
                  </div>
                </div>
                <div className="rounded-xl border border-slate-100 bg-slate-50/70 p-4">
                  <div className="text-xs font-medium text-slate-500">Iklan CTWA (Klik → Lead)</div>
                  <div className="mt-1.5 font-heading text-lg font-bold text-sky-700 tabular-nums">
                    {data.funnel.ctwaClicks} → {data.funnel.ctwaLeads}
                  </div>
                </div>
                <div className="rounded-xl border border-slate-100 bg-slate-50/70 p-4">
                  <div className="text-xs font-medium text-slate-500">Formulir WA Flows Terisi</div>
                  <div className="mt-1.5 font-heading text-lg font-bold text-indigo-700 tabular-nums">
                    {data.funnel.flowSubmissions}
                  </div>
                </div>
              </div>
            </div>

            {/* Agent Scorecard */}
            <div className="overflow-hidden rounded-xl border border-slate-200/80 bg-white shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
              <CardSectionHeader
                title="Agent Scorecard"
                subtitle="Evaluasi kinerja Admin & Agen Customer Service dalam menyelesaikan tiket"
                right={<Award className="h-5 w-5 text-amber-500" strokeWidth={1.75} />}
              />
              {data.agentScorecard.length === 0 ? (
                <div className="p-5">
                  <EmptyState
                    icon={Award}
                    title="Belum Ada Data Agen"
                    description="Scorecard akan terisi setelah ada tiket yang ditangani oleh admin atau agen."
                  />
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-sm">
                    <thead className="border-b border-slate-200/80 bg-slate-50/70 text-xs font-semibold uppercase text-slate-500">
                      <tr>
                        <th className="px-6 py-3">Nama Agen / Admin</th>
                        <th className="px-6 py-3">Peran</th>
                        <th className="px-6 py-3 text-center">Tiket Ditangani</th>
                        <th className="px-6 py-3 text-center">Tiket Selesai</th>
                        <th className="px-6 py-3 text-center">Rasio Resolusi</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {data.agentScorecard.map((agent) => (
                        <tr key={agent.id} className="hover:bg-slate-50/80">
                          <td className="px-6 py-3.5 font-semibold text-slate-900">
                            {agent.fullName}
                          </td>
                          <td className="px-6 py-3.5 text-xs uppercase text-slate-500">
                            {agent.role}
                          </td>
                          <td className="px-6 py-3.5 text-center font-medium tabular-nums">
                            {agent.assignedCount}
                          </td>
                          <td className="px-6 py-3.5 text-center font-semibold text-emerald-700 tabular-nums">
                            {agent.resolvedCount}
                          </td>
                          <td className="px-6 py-3.5 text-center">
                            <StatusBadge tone="emerald" dot={false} className="tabular-nums">
                              {agent.resolutionRate}%
                            </StatusBadge>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    </AppShell>
  );
}
