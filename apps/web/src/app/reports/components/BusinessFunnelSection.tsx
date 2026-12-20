'use client';

import {
  ArrowRight,
  Database,
  Megaphone,
  MousePointerClick,
  PhoneCall,
  ShoppingBag,
  TrendingUp,
} from 'lucide-react';
import { CardSectionHeader } from '@/components/AnalyticsCharts';
import { EmptyState, StatusBadge } from '@/components/shared';
import { formatMinutesHuman, formatRupiah } from '../actions';
import type { ReportOverview } from '../types';

export function BusinessFunnelSection({ data }: { data: ReportOverview }) {
  const { commerceFunnel: cf, broadcastPerformance: bp, funnel, channelDetails } = data;

  const funnelSteps = [
    {
      label: 'Klik Iklan CTWA',
      value: cf.ctwaClicks.toLocaleString('id-ID'),
      sub: 'Trafik masuk dari iklan',
      tone: 'sky' as const,
      icon: MousePointerClick,
    },
    {
      label: 'Lead & Chat Masuk',
      value: cf.ctwaLeads.toLocaleString('id-ID'),
      sub: `Konversi ${cf.clickToLeadRatePct}% • ${cf.ctwaConversations} chat`,
      tone: 'indigo' as const,
      icon: PhoneCall,
    },
    {
      label: 'Order Commerce',
      value: cf.commercePaidOrdersCount.toLocaleString('id-ID'),
      sub: `Dari ${cf.commerceOrdersCount} total • Konversi ${cf.leadToOrderRatePct}%`,
      tone: 'emerald' as const,
      icon: ShoppingBag,
    },
    {
      label: 'Omzet & SYSPRO ERP',
      value: formatRupiah(cf.commerceRevenue),
      sub: `${cf.sysproSyncedOrdersCount} order tersinkron SYSPRO`,
      tone: 'amber' as const,
      icon: Database,
    },
  ];

  return (
    <div className="space-y-6">
      {/* End-to-End Conversion Funnel */}
      <div className="overflow-hidden rounded-xl border border-slate-200/80 bg-white shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
        <CardSectionHeader
          title="Funnel Konversi End-to-End (Iklan CTWA → Percakapan → Order & SYSPRO)"
          subtitle="Pantau efektivitas iklan WhatsApp hingga menjadi pesanan lunas dan tersinkron ke ERP"
          right={<TrendingUp className="h-5 w-5 text-emerald-600" strokeWidth={1.75} />}
        />
        <div className="space-y-5 p-5">
          <div className="grid grid-cols-1 gap-3 md:grid-cols-4">
            {funnelSteps.map((step, idx) => {
              const Icon = step.icon;
              return (
                <div key={step.label} className="relative flex items-center gap-2">
                  <div className="flex-1 rounded-xl border border-slate-200/80 bg-slate-50/70 p-4">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-medium text-slate-600">{step.label}</span>
                      <Icon className="h-4 w-4 text-slate-500" strokeWidth={1.75} />
                    </div>
                    <div className="mt-2 font-heading text-xl font-bold text-slate-900 tabular-nums">
                      {step.value}
                    </div>
                    <div className="mt-1 text-[11px] text-slate-500 tabular-nums">{step.sub}</div>
                  </div>
                  {idx < funnelSteps.length - 1 && (
                    <ArrowRight
                      className="hidden h-4 w-4 shrink-0 text-slate-300 md:block"
                      strokeWidth={1.75}
                    />
                  )}
                </div>
              );
            })}
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <div className="rounded-lg border border-slate-100 bg-white px-4 py-3">
              <div className="text-[11px] font-medium text-slate-500">Rata-Rata Nilai Order (AOV)</div>
              <div className="mt-1 font-heading text-base font-bold text-slate-900 tabular-nums">
                {formatRupiah(cf.averageOrderValue)}
              </div>
            </div>
            <div className="rounded-lg border border-slate-100 bg-white px-4 py-3">
              <div className="text-[11px] font-medium text-slate-500">Omzet Tersinkron SYSPRO</div>
              <div className="mt-1 font-heading text-base font-bold text-emerald-700 tabular-nums">
                {formatRupiah(cf.sysproSyncedRevenue)}
              </div>
            </div>
            <div className="rounded-lg border border-slate-100 bg-white px-4 py-3">
              <div className="text-[11px] font-medium text-slate-500">Deal Menang (CRM Pipeline)</div>
              <div className="mt-1 font-heading text-base font-bold text-slate-900 tabular-nums">
                {funnel.wonDeals} / {funnel.totalDeals} • {formatRupiah(funnel.wonValue)}
              </div>
            </div>
            <div className="rounded-lg border border-slate-100 bg-white px-4 py-3">
              <div className="text-[11px] font-medium text-slate-500">Formulir WA Flows Terisi</div>
              <div className="mt-1 font-heading text-base font-bold text-indigo-700 tabular-nums">
                {funnel.flowSubmissions.toLocaleString('id-ID')}
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Broadcast Performance + Channel Breakdown */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <div className="overflow-hidden rounded-xl border border-slate-200/80 bg-white shadow-[0_1px_2px_rgba(15,23,42,0.04)] lg:col-span-7">
          <CardSectionHeader
            title="Performa Pengiriman Broadcast"
            subtitle="Tingkat keberhasilan kirim, klik tombol CTA, dan balasan pelanggan"
            right={<Megaphone className="h-5 w-5 text-sky-600" strokeWidth={1.75} />}
          />
          <div className="space-y-4 p-5">
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              <div className="rounded-lg border border-slate-100 bg-slate-50/70 p-3">
                <div className="text-[11px] text-slate-500">Delivery Rate</div>
                <div className="mt-1 font-heading text-lg font-bold text-emerald-700 tabular-nums">
                  {bp.deliveryRatePct}%
                </div>
                <div className="text-[11px] text-slate-500 tabular-nums">
                  {bp.totalSent} / {bp.totalSent + bp.totalFailed}
                </div>
              </div>
              <div className="rounded-lg border border-slate-100 bg-slate-50/70 p-3">
                <div className="text-[11px] text-slate-500">Klik CTA (CTR)</div>
                <div className="mt-1 font-heading text-lg font-bold text-sky-700 tabular-nums">
                  {bp.ctaCtrPct}%
                </div>
                <div className="text-[11px] text-slate-500 tabular-nums">{bp.ctaClicks} klik</div>
              </div>
              <div className="rounded-lg border border-slate-100 bg-slate-50/70 p-3">
                <div className="text-[11px] text-slate-500">Balasan (Reply Rate)</div>
                <div className="mt-1 font-heading text-lg font-bold text-indigo-700 tabular-nums">
                  {bp.replyRatePct}%
                </div>
                <div className="text-[11px] text-slate-500 tabular-nums">{bp.repliedCount} balasan</div>
              </div>
              <div className="rounded-lg border border-slate-100 bg-slate-50/70 p-3">
                <div className="text-[11px] text-slate-500">Gagal Terkirim</div>
                <div className="mt-1 font-heading text-lg font-bold text-rose-600 tabular-nums">
                  {bp.totalFailed}
                </div>
                <div className="text-[11px] text-slate-500 tabular-nums">
                  {bp.campaignsCount} kampanye
                </div>
              </div>
            </div>

            {bp.recentCampaigns.length === 0 ? (
              <EmptyState
                icon={Megaphone}
                title="Belum Ada Kampanye Broadcast"
                description="Belum ada pengiriman broadcast pada rentang tanggal yang dipilih."
              />
            ) : (
              <div className="overflow-x-auto rounded-lg border border-slate-200/80">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-slate-200/80 bg-slate-50/70 font-semibold uppercase text-slate-500">
                    <tr>
                      <th className="px-4 py-2.5">Kampanye</th>
                      <th className="px-3 py-2.5 text-center">Terkirim / Gagal</th>
                      <th className="px-3 py-2.5 text-center">Delivery</th>
                      <th className="px-3 py-2.5 text-center">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {bp.recentCampaigns.map((c) => (
                      <tr key={c.id} className="hover:bg-slate-50/80">
                        <td className="px-4 py-2.5 font-medium text-slate-900">{c.name}</td>
                        <td className="px-3 py-2.5 text-center tabular-nums">
                          <span className="font-semibold text-emerald-700">{c.sentCount}</span>
                          {' / '}
                          <span className="text-rose-600">{c.failedCount}</span>
                        </td>
                        <td className="px-3 py-2.5 text-center font-semibold tabular-nums">
                          {c.deliveryRatePct}%
                        </td>
                        <td className="px-3 py-2.5 text-center">
                          <StatusBadge
                            tone={
                              c.status === 'completed'
                                ? 'emerald'
                                : c.status === 'completed_with_errors'
                                  ? 'amber'
                                  : c.status === 'failed'
                                    ? 'rose'
                                    : 'slate'
                            }
                            dot={false}
                          >
                            {c.status === 'completed'
                              ? 'Selesai'
                              : c.status === 'completed_with_errors'
                                ? 'Sebagian Gagal'
                                : c.status === 'failed'
                                  ? 'Gagal'
                                  : c.status}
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

        {/* Channel Breakdown */}
        <div className="overflow-hidden rounded-xl border border-slate-200/80 bg-white shadow-[0_1px_2px_rgba(15,23,42,0.04)] lg:col-span-5">
          <CardSectionHeader
            title="Performa Per Nomor WhatsApp"
            subtitle="Volume percakapan, koneksi, dan SLA per channel"
          />
          <div className="p-5">
            {channelDetails.length === 0 ? (
              <EmptyState
                icon={PhoneCall}
                title="Belum Ada Nomor WA"
                description="Hubungkan nomor WhatsApp terlebih dahulu untuk melihat performa per channel."
              />
            ) : (
              <div className="space-y-3">
                {channelDetails.map((ch) => {
                  const isConnected = ch.status === 'open';
                  return (
                    <div
                      key={ch.id}
                      className="rounded-xl border border-slate-200/80 bg-slate-50/50 p-3.5"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="flex items-center gap-2">
                            <span className="truncate text-sm font-semibold text-slate-900">
                              {ch.name}
                            </span>
                            <StatusBadge
                              tone={ch.engineType === 'WHATSAPP_CLOUD' ? 'sky' : 'slate'}
                              dot={false}
                            >
                              {ch.engineType === 'WHATSAPP_CLOUD' ? 'Cloud API' : 'Baileys'}
                            </StatusBadge>
                          </div>
                          <div className="mt-0.5 text-xs text-slate-500 tabular-nums">
                            {ch.phoneNumber || 'Nomor belum terdeteksi'}
                          </div>
                        </div>
                        <StatusBadge tone={isConnected ? 'emerald' : 'rose'} dot>
                          {isConnected ? 'Terhubung' : 'Terputus'}
                        </StatusBadge>
                      </div>

                      <div className="mt-3 grid grid-cols-3 gap-2 border-t border-slate-200/70 pt-2.5 text-center text-[11px]">
                        <div>
                          <div className="text-slate-500">Masuk / Keluar</div>
                          <div className="font-semibold text-slate-900 tabular-nums">
                            {ch.inboundCount} / {ch.outboundCount}
                          </div>
                        </div>
                        <div>
                          <div className="text-slate-500">FRT Kerja</div>
                          <div className="font-semibold text-slate-900 tabular-nums">
                            {formatMinutesHuman(ch.avgFrtMinutes)}
                          </div>
                        </div>
                        <div>
                          <div className="text-slate-500">Kepatuhan SLA</div>
                          <div className="font-semibold text-emerald-700 tabular-nums">
                            {ch.slaCompliancePct}%
                          </div>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
