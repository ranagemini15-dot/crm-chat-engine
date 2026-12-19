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

  const maxDaily = Math.max(
    1,
    ...(data?.dailySeries ?? []).map((d) => Math.max(d.inbound, d.outbound)),
  );

  return (
    <AppShell
      title="Laporan, SLA & Agent Scorecard"
      action={
        <div className="flex items-center gap-2">
          <select
            value={days}
            onChange={(e) => setDays(Number(e.target.value))}
            className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700"
          >
            <option value={7}>7 Hari Terakhir</option>
            <option value={30}>30 Hari Terakhir</option>
            <option value={90}>90 Hari Terakhir</option>
          </select>
          <button
            onClick={exportCsv}
            disabled={!data}
            className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
          >
            <Download className="h-4 w-4" />
            Export CSV
          </button>
        </div>
      }
    >
      {loading || !data ? (
        <div className="rounded-2xl border border-slate-200 bg-white p-10 text-center text-sm text-slate-500">
          Memuat analitik laporan & SLA...
        </div>
      ) : (
        <div className="space-y-6">
          {/* Top KPI Row */}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <div className="rounded-2xl border border-slate-200/80 bg-white p-5">
              <div className="flex items-center justify-between text-xs font-semibold text-slate-500">
                <span>RATA-RATA RESPON PERTAMA</span>
                <Clock className="h-4 w-4 text-blue-600" />
              </div>
              <p className="mt-2 text-2xl font-bold text-slate-900">
                {data.sla.avgFirstResponseMinutes} menit
              </p>
              <p className="mt-1 text-xs text-slate-500">
                Target SLA: &le; {data.sla.slaTargetMinutes} menit
              </p>
            </div>

            <div className="rounded-2xl border border-slate-200/80 bg-white p-5">
              <div className="flex items-center justify-between text-xs font-semibold text-slate-500">
                <span>KEPATUHAN SLA</span>
                <CheckCircle2 className="h-4 w-4 text-emerald-600" />
              </div>
              <p className="mt-2 text-2xl font-bold text-emerald-700">
                {data.sla.slaCompliancePct}%
              </p>
              <p className="mt-1 text-xs text-slate-500">
                Tiket Selesai: {data.sla.resolvedTickets} • Terbuka: {data.sla.openTickets}
              </p>
            </div>

            <div className="rounded-2xl border border-slate-200/80 bg-white p-5">
              <div className="flex items-center justify-between text-xs font-semibold text-slate-500">
                <span>VOLUME PESAN ({data.periodDays} HARI)</span>
                <MessageSquare className="h-4 w-4 text-indigo-600" />
              </div>
              <p className="mt-2 text-2xl font-bold text-slate-900">
                {data.messages.inbound + data.messages.outbound}
              </p>
              <p className="mt-1 text-xs text-slate-500">
                Masuk: {data.messages.inbound} • AI: {data.messages.aiReplies} • Admin:{' '}
                {data.messages.humanReplies}
              </p>
            </div>

            <div className="rounded-2xl border border-slate-200/80 bg-white p-5">
              <div className="flex items-center justify-between text-xs font-semibold text-slate-500">
                <span>DEAL MENANG (PIPELINE)</span>
                <TrendingUp className="h-4 w-4 text-amber-600" />
              </div>
              <p className="mt-2 text-2xl font-bold text-slate-900">
                Rp {data.funnel.wonValue.toLocaleString('id-ID')}
              </p>
              <p className="mt-1 text-xs text-slate-500">
                {data.funnel.wonDeals} menang dari {data.funnel.totalDeals} deal
              </p>
            </div>
          </div>

          {/* Daily Traffic Chart + Funnel */}
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
            <div className="rounded-2xl border border-slate-200/80 bg-white p-6 lg:col-span-7">
              <div className="flex items-center justify-between">
                <div>
                  <h3 className="text-base font-bold text-slate-900">
                    Grafik Volume Pesan Harian
                  </h3>
                  <p className="text-xs text-slate-500">
                    Perbandingan pesan masuk (biru) dan pesan keluar (hijau)
                  </p>
                </div>
                <BarChart3 className="h-5 w-5 text-slate-400" />
              </div>

              {data.dailySeries.length === 0 ? (
                <p className="py-12 text-center text-xs text-slate-400">
                  Belum ada data pesan pada periode ini.
                </p>
              ) : (
                <div className="mt-6 flex h-52 items-end gap-2 overflow-x-auto pb-2">
                  {data.dailySeries.map((d) => (
                    <div
                      key={d.day}
                      className="flex min-w-[28px] flex-1 flex-col items-center gap-1"
                    >
                      <div className="flex h-40 w-full items-end justify-center gap-1">
                        <div
                          title={`Masuk: ${d.inbound}`}
                          style={{ height: `${Math.max(4, (d.inbound / maxDaily) * 100)}%` }}
                          className="w-2.5 rounded-t bg-blue-500"
                        />
                        <div
                          title={`Keluar: ${d.outbound}`}
                          style={{ height: `${Math.max(4, (d.outbound / maxDaily) * 100)}%` }}
                          className="w-2.5 rounded-t bg-emerald-500"
                        />
                      </div>
                      <span className="text-[10px] text-slate-400">{d.day.slice(5)}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="rounded-2xl border border-slate-200/80 bg-white p-6 lg:col-span-5">
              <h3 className="text-base font-bold text-slate-900">
                Ringkasan Marketing & Saluran
              </h3>
              <div className="mt-4 space-y-3 text-sm">
                <div className="flex items-center justify-between rounded-xl bg-slate-50 px-3.5 py-2.5">
                  <span className="text-xs font-medium text-slate-600">
                    Broadcast Terkirim / Gagal
                  </span>
                  <span className="font-bold text-slate-900">
                    {data.funnel.broadcastSent} / {data.funnel.broadcastFailed}
                  </span>
                </div>
                <div className="flex items-center justify-between rounded-xl bg-slate-50 px-3.5 py-2.5">
                  <span className="text-xs font-medium text-slate-600">Klik Tombol CTA</span>
                  <span className="font-bold text-blue-700">{data.funnel.ctaClicks}</span>
                </div>
                <div className="flex items-center justify-between rounded-xl bg-slate-50 px-3.5 py-2.5">
                  <span className="text-xs font-medium text-slate-600">
                    Iklan CTWA (Klik → Lead)
                  </span>
                  <span className="font-bold text-emerald-700">
                    {data.funnel.ctwaClicks} → {data.funnel.ctwaLeads}
                  </span>
                </div>
                <div className="flex items-center justify-between rounded-xl bg-slate-50 px-3.5 py-2.5">
                  <span className="text-xs font-medium text-slate-600">
                    Formulir WhatsApp Flows Terisi
                  </span>
                  <span className="font-bold text-indigo-700">{data.funnel.flowSubmissions}</span>
                </div>
              </div>
            </div>
          </div>

          {/* Agent Scorecard */}
          <div className="rounded-2xl border border-slate-200/80 bg-white">
            <div className="flex items-center justify-between border-b border-slate-200 px-6 py-4">
              <div>
                <h3 className="text-base font-bold text-slate-900">Agent Scorecard</h3>
                <p className="text-xs text-slate-500">
                  Evaluasi kinerja Admin & Agen Customer Service dalam menyelesaikan tiket
                </p>
              </div>
              <Award className="h-5 w-5 text-amber-500" />
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-slate-200 bg-slate-50/70 text-xs font-semibold uppercase text-slate-500">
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
                    <tr key={agent.id} className="hover:bg-slate-50/60">
                      <td className="px-6 py-3.5 font-semibold text-slate-900">
                        {agent.fullName}
                      </td>
                      <td className="px-6 py-3.5 text-xs uppercase text-slate-500">
                        {agent.role}
                      </td>
                      <td className="px-6 py-3.5 text-center font-medium">
                        {agent.assignedCount}
                      </td>
                      <td className="px-6 py-3.5 text-center font-semibold text-emerald-700">
                        {agent.resolvedCount}
                      </td>
                      <td className="px-6 py-3.5 text-center">
                        <span className="rounded-full bg-blue-50 px-2.5 py-0.5 text-xs font-bold text-blue-700">
                          {agent.resolutionRate}%
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}
    </AppShell>
  );
}
