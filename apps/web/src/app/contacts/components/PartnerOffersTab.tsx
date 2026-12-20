'use client';

import { useEffect, useState } from 'react';
import { Megaphone, MessageSquare, RefreshCw, Search, Sparkles, X } from 'lucide-react';
import { EmptyState } from '@/components/EmptyState';
import { TableSkeleton } from '@/components/TableSkeleton';
import { useUiFeedback } from '@/components/UiFeedback';
import { fetchPartnerOffersAction, recalculatePartnerOffersAction } from '../actions';
import type { PartnerOfferItem, PartnerOfferKpis } from '../types';

export function PartnerOffersTab() {
  const { alertDialog, toast } = useUiFeedback();
  const [offers, setOffers] = useState<PartnerOfferItem[]>([]);
  const [kpis, setKpis] = useState<PartnerOfferKpis>({
    restock: 0,
    crossSell: 0,
    winBack: 0,
    holdAging: 0,
  });
  const [offerType, setOfferType] = useState('');
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(false);
  const [recalculating, setRecalculating] = useState(false);
  const [selected, setSelected] = useState<PartnerOfferItem | null>(null);

  const load = async () => {
    setLoading(true);
    try {
      const res = await fetchPartnerOffersAction({ offerType, search });
      if (res.ok) {
        setOffers(res.data.items ?? []);
        setKpis(res.data.kpis ?? { restock: 0, crossSell: 0, winBack: 0, holdAging: 0 });
      } else {
        setOffers([]);
      }
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    const timer = setTimeout(() => {
      void load();
    }, 250);
    return () => clearTimeout(timer);
  }, [offerType, search]);

  const handleRecalculate = async () => {
    setRecalculating(true);
    try {
      const res = await recalculatePartnerOffersAction();
      if (!res.ok) {
        toast(res.error, 'error');
        return;
      }
      if (res.data.skipped) {
        await alertDialog({
          variant: 'info',
          title: 'Analisa Penawaran Dilewati',
          message:
            res.data.reason === 'syspro_not_configured'
              ? 'Konektor SYSPRO Web ERP belum aktif di Pengaturan.'
              : res.data.reason === 'cooldown_10m'
                ? 'Analisa baru saja dijalankan. Tunggu beberapa menit sebelum menjalankan ulang.'
                : 'Belum ada data partner SYSPRO yang dapat dianalisa.',
        });
      } else {
        toast(`${res.data.processed ?? 0} partner berhasil dianalisa.`, 'success');
      }
      await load();
    } finally {
      setRecalculating(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {[
          { label: 'Siap Restock', value: kpis.restock, tone: 'text-blue-600 bg-blue-50' },
          { label: 'Peluang Cross-Sell', value: kpis.crossSell, tone: 'text-emerald-700 bg-emerald-50' },
          { label: 'Perlu Win-Back', value: kpis.winBack, tone: 'text-amber-700 bg-amber-50' },
          { label: 'Tahan Kredit / Aging', value: kpis.holdAging, tone: 'text-rose-700 bg-rose-50' },
        ].map((k) => (
          <div
            key={k.label}
            className="rounded-xl border border-slate-200/80 bg-white p-5 shadow-[0_1px_2px_rgba(15,23,42,0.04)]"
          >
            <div className="text-xs font-medium text-slate-500">{k.label}</div>
            <div className="mt-2 flex items-center justify-between">
              <span className="font-heading text-2xl font-bold tabular-nums text-slate-900">
                {k.value.toLocaleString('id-ID')}
              </span>
              <span className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${k.tone}`}>
                Partner
              </span>
            </div>
          </div>
        ))}
      </div>

      <div className="rounded-xl border border-slate-200/80 bg-white shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
        <div className="flex flex-col gap-3 border-b border-slate-200/80 p-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex flex-wrap items-center gap-1.5">
            {[
              { id: '', label: 'Semua' },
              { id: 'RESTOCK', label: 'Waktunya Restock' },
              { id: 'CROSS_SELL', label: 'Cross-Sell' },
              { id: 'WIN_BACK', label: 'Win-Back' },
              { id: 'SUBSTITUTION', label: 'Substitusi' },
              { id: 'HOLD_AGING', label: 'Tahan Kredit' },
            ].map((f) => (
              <button
                key={f.id}
                type="button"
                onClick={() => setOfferType(f.id)}
                className={`rounded-full px-3 py-1 text-xs font-semibold transition ${
                  offerType === f.id
                    ? 'bg-primary text-primary-foreground'
                    : 'border border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                }`}
              >
                {f.label}
              </button>
            ))}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <Search
                className="absolute start-2.5 top-2 h-3.5 w-3.5 text-slate-400"
                strokeWidth={1.75}
              />
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Cari partner..."
                className="rounded-lg border border-slate-200 bg-slate-50 py-1.5 pe-3 ps-8 text-xs outline-none focus:border-primary focus:bg-white"
              />
            </div>
            <button
              type="button"
              disabled={recalculating}
              onClick={() => void handleRecalculate()}
              className="inline-flex items-center gap-1.5 rounded-lg bg-primary px-3.5 py-1.5 text-xs font-semibold text-primary-foreground hover:bg-primary-hover disabled:opacity-50"
            >
              <RefreshCw
                className={`h-3.5 w-3.5 ${recalculating ? 'animate-spin' : ''}`}
                strokeWidth={1.75}
              />
              {recalculating ? 'Menganalisa...' : 'Perbarui Analisa'}
            </button>
          </div>
        </div>

        {loading ? (
          <div className="p-5">
            <TableSkeleton rows={5} />
          </div>
        ) : offers.length === 0 ? (
          <div className="p-6">
            <EmptyState
              icon={Sparkles}
              title="Belum Ada Peluang Penawaran Partner"
              description="Hubungkan SYSPRO Web ERP di Pengaturan lalu klik Perbarui Analisa untuk menghasilkan rekomendasi produk berbasis histori transaksi & stok."
              actionLabel="Buka Pengaturan SYSPRO"
              actionHref="/settings"
            />
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-200 bg-slate-50/70 text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                <tr>
                  <th className="px-5 py-3">Partner</th>
                  <th className="px-4 py-3">Peluang</th>
                  <th className="px-4 py-3">Siklus Order</th>
                  <th className="px-4 py-3">Produk Disarankan</th>
                  <th className="px-4 py-3">Status Piutang</th>
                  <th className="px-5 py-3 text-right">Skor</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {offers.map((o) => (
                  <tr
                    key={o.id}
                    onClick={() => setSelected(o)}
                    className="cursor-pointer transition hover:bg-slate-50/80"
                  >
                    <td className="px-5 py-3.5">
                      <div className="font-semibold text-slate-900">
                        {o.contactName || o.erpPartnerCode}
                      </div>
                      <div className="text-[11px] text-slate-500">
                        {o.erpPartnerCode}
                        {o.erpSalesPersonCode ? ` • ${o.erpSalesPersonCode}` : ''}
                      </div>
                    </td>
                    <td className="px-4 py-3.5">
                      <span
                        className={`inline-flex rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                          o.offerType === 'HOLD_AGING'
                            ? 'bg-rose-50 text-rose-700 ring-1 ring-rose-600/15'
                            : o.offerType === 'RESTOCK'
                              ? 'bg-blue-50 text-blue-700 ring-1 ring-blue-600/15'
                              : o.offerType === 'WIN_BACK'
                                ? 'bg-amber-50 text-amber-700 ring-1 ring-amber-600/15'
                                : 'bg-emerald-50 text-emerald-700 ring-1 ring-emerald-600/15'
                        }`}
                      >
                        {o.offerType}
                      </span>
                    </td>
                    <td className="px-4 py-3.5 tabular-nums text-slate-600">
                      {o.daysSinceLastOrder ?? '-'}h / {o.avgReorderCycleDays ?? '-'}h
                    </td>
                    <td className="px-4 py-3.5 text-slate-700">
                      {o.recommendedSkus?.[0]
                        ? `${o.recommendedSkus[0].productName} (Stok: ${o.recommendedSkus[0].qtyAvailable})`
                        : 'Tahan Promo Kredit'}
                    </td>
                    <td className="px-4 py-3.5">
                      <span
                        className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                          o.agingStatus.startsWith('OVERDUE_61') ||
                          o.agingStatus.startsWith('OVERDUE_90')
                            ? 'bg-rose-50 text-rose-700'
                            : o.agingStatus === 'CLEAR'
                              ? 'bg-emerald-50 text-emerald-700'
                              : 'bg-amber-50 text-amber-700'
                        }`}
                      >
                        {o.agingStatus}
                      </span>
                    </td>
                    <td className="px-5 py-3.5 text-right font-semibold tabular-nums text-slate-900">
                      {o.priorityScore}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {selected && (
        <div
          onClick={() => setSelected(null)}
          className="fixed inset-0 z-[100] flex justify-end bg-slate-900/50 backdrop-blur-[2px]"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="flex h-full w-full max-w-md flex-col bg-white shadow-2xl"
          >
            <div className="flex items-center justify-between border-b border-slate-200 px-6 py-4">
              <div>
                <h3 className="font-heading text-base font-bold text-slate-900">
                  {selected.contactName || selected.erpPartnerCode}
                </h3>
                <p className="text-xs text-slate-500">
                  {selected.erpPartnerCode} &bull; Segmen: {selected.rfmSegment || '-'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSelected(null)}
                className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100"
              >
                <X className="h-5 w-5" strokeWidth={1.75} />
              </button>
            </div>
            <div className="flex-1 space-y-4 overflow-y-auto p-6 text-xs">
              <div className="grid grid-cols-2 gap-3">
                <div className="rounded-xl bg-slate-50 p-3">
                  <div className="text-slate-500">Siklus Rata-rata</div>
                  <div className="mt-1 text-sm font-bold tabular-nums text-slate-900">
                    {selected.avgReorderCycleDays ?? '-'} hari
                  </div>
                </div>
                <div className="rounded-xl bg-slate-50 p-3">
                  <div className="text-slate-500">Sejak Order Terakhir</div>
                  <div className="mt-1 text-sm font-bold tabular-nums text-slate-900">
                    {selected.daysSinceLastOrder ?? '-'} hari
                  </div>
                </div>
              </div>
              {selected.reasoningSummary && (
                <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 text-slate-700">
                  {selected.reasoningSummary}
                </div>
              )}
              {selected.recommendedSkus?.length > 0 && (
                <div className="space-y-2">
                  <div className="font-semibold text-slate-700">SKU Direkomendasikan</div>
                  {selected.recommendedSkus.map((s) => (
                    <div
                      key={s.productCode}
                      className="flex items-center justify-between rounded-xl border border-slate-200 p-3"
                    >
                      <div>
                        <div className="font-semibold text-slate-900">{s.productName}</div>
                        <div className="text-[11px] text-slate-500">
                          {s.reason || s.productCode}
                        </div>
                      </div>
                      <div className="text-right tabular-nums">
                        <div className="font-semibold text-slate-900">
                          Rp {s.basePrice.toLocaleString('id-ID')}
                        </div>
                        <div className="text-[11px] text-emerald-700">Stok: {s.qtyAvailable}</div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
              {selected.suggestedMessage && (
                <div className="rounded-xl border border-blue-100 bg-blue-50/50 p-3.5">
                  <div className="mb-1 font-semibold text-blue-900">Draf Pesan WhatsApp</div>
                  <p className="whitespace-pre-wrap text-slate-700">{selected.suggestedMessage}</p>
                </div>
              )}
            </div>
            <div className="flex flex-wrap gap-2 border-t border-slate-200 bg-slate-50/60 px-6 py-4">
              {selected.contactId && (
                <button
                  type="button"
                  onClick={() => {
                    sessionStorage.setItem(
                      'crm_advisor_inbox_draft',
                      JSON.stringify({
                        contactId: selected.contactId,
                        draftMessage: selected.suggestedMessage || '',
                      }),
                    );
                    window.location.href = `/inbox?contactId=${encodeURIComponent(selected.contactId || '')}`;
                  }}
                  className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg bg-primary px-3 py-2 text-xs font-semibold text-primary-foreground hover:bg-primary-hover"
                >
                  <MessageSquare className="h-3.5 w-3.5" strokeWidth={1.75} />
                  Follow-up di Live Chat
                </button>
              )}
              {selected.offerType !== 'HOLD_AGING' && (
                <button
                  type="button"
                  onClick={() => {
                    sessionStorage.setItem(
                      'crm_advisor_broadcast_draft',
                      JSON.stringify({
                        name: `Promo ${selected.offerType}`,
                        segmentMode: 'tags',
                        segmentTags: [`offer:${selected.offerType.toLowerCase()}`],
                        draftMessage: selected.suggestedMessage || '',
                      }),
                    );
                    window.location.href = '/broadcasts?fromAdvisor=1';
                  }}
                  className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                >
                  <Megaphone className="h-3.5 w-3.5" strokeWidth={1.75} />
                  Buat Draft Broadcast
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
