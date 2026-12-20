'use client';

import { useEffect, useState } from 'react';
import { Loader2, MousePointerClick, Send, Users, X } from 'lucide-react';
import { EmptyState } from '@/components/EmptyState';
import { useUiFeedback } from '@/components/UiFeedback';
import { fetchCtwaCampaignEventsAction, sendManualCapiEventAction } from '../actions';
import type { CtwaCampaign, CtwaEventItem } from '../types';

interface CtwaEventsDrawerProps {
  campaign: CtwaCampaign | null;
  onClose: () => void;
  onEventQueued: () => void;
}

export function CtwaEventsDrawer({ campaign, onClose, onEventQueued }: CtwaEventsDrawerProps) {
  const { toast } = useUiFeedback();
  const [events, setEvents] = useState<CtwaEventItem[]>([]);
  const [loading, setLoading] = useState(false);

  const [eventName, setEventName] = useState('Purchase');
  const [valueAmount, setValueAmount] = useState('');
  const [ctwaClid, setCtwaClid] = useState('');
  const [contactId, setContactId] = useState('');
  const [sending, setSending] = useState(false);

  useEffect(() => {
    if (!campaign) return;
    setLoading(true);
    void fetchCtwaCampaignEventsAction(campaign.id)
      .then((res) => {
        if (res.ok) setEvents(res.data ?? []);
      })
      .finally(() => setLoading(false));
  }, [campaign?.id]);

  if (!campaign) return null;

  const handleManualSend = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!ctwaClid.trim() && !contactId.trim()) {
      toast('Pilih event yang memiliki ctwa_clid atau masukkan ctwa_clid manual.', 'error');
      return;
    }
    setSending(true);
    try {
      const res = await sendManualCapiEventAction({
        campaignId: campaign.id,
        contactId: contactId || null,
        ctwaClid: ctwaClid.trim() || undefined,
        eventName: eventName.trim() || 'Purchase',
        valueAmount: valueAmount ? Number(valueAmount) : null,
        currency: 'IDR',
      });
      if (!res.ok) {
        toast(res.error, 'error');
        return;
      }
      toast('Event konversi berhasil dimasukkan ke antrean Meta CAPI.', 'success');
      setValueAmount('');
      onEventQueued();
    } finally {
      setSending(false);
    }
  };

  return (
    <div
      onClick={onClose}
      className="fixed inset-0 z-[100] flex justify-end bg-slate-900/50 backdrop-blur-[2px]"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="flex h-full w-full max-w-lg flex-col bg-white shadow-2xl"
      >
        <div className="flex items-center justify-between border-b border-slate-200 px-6 py-4">
          <div>
            <h3 className="font-heading text-base font-bold text-slate-900">{campaign.name}</h3>
            <p className="text-xs text-slate-500">
              Kode: <span className="font-mono">{campaign.adCode}</span> &bull; Tag: {campaign.autoTag}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100"
          >
            <X className="h-5 w-5" strokeWidth={1.75} />
          </button>
        </div>

        <div className="flex-1 space-y-5 overflow-y-auto p-6 text-xs">
          {/* Manual CAPI Conversion Form */}
          <form
            onSubmit={handleManualSend}
            className="space-y-2.5 rounded-xl border border-blue-200/80 bg-blue-50/40 p-4"
          >
            <div className="font-semibold text-blue-900">
              Kirim Konversi Manual ke Meta CAPI
            </div>
            <p className="text-[11px] text-slate-600">
              Klik salah satu baris event di bawah yang memiliki <code>ctwa_clid</code> untuk mengisi otomatis.
            </p>
            <div className="grid grid-cols-2 gap-2">
              <select
                value={eventName}
                onChange={(e) => setEventName(e.target.value)}
                className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs"
              >
                <option value="Purchase">Purchase</option>
                <option value="LeadSubmitted">LeadSubmitted</option>
                <option value="InitiateCheckout">InitiateCheckout</option>
                <option value="CompleteRegistration">CompleteRegistration</option>
              </select>
              <input
                type="number"
                min={0}
                placeholder="Nilai Rp (opsional)"
                value={valueAmount}
                onChange={(e) => setValueAmount(e.target.value)}
                className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs tabular-nums"
              />
            </div>
            <input
              placeholder="ctwa_clid dari iklan Meta"
              value={ctwaClid}
              onChange={(e) => setCtwaClid(e.target.value)}
              className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 font-mono text-[11px]"
            />
            <div className="flex justify-end">
              <button
                type="submit"
                disabled={sending}
                className="inline-flex items-center gap-1.5 rounded-lg bg-primary px-3 py-1.5 text-xs font-semibold text-primary-foreground hover:bg-primary-hover disabled:opacity-50"
              >
                <Send className="h-3.5 w-3.5" strokeWidth={1.75} />
                {sending ? 'Mengirim...' : 'Kirim ke Meta CAPI'}
              </button>
            </div>
          </form>

          {/* Event List */}
          <div>
            <div className="mb-2 text-[11px] font-bold uppercase tracking-wider text-slate-500">
              Riwayat Klik, Lead &amp; Konversi ({events.length})
            </div>

            {loading ? (
              <div className="flex items-center justify-center py-8 text-slate-400">
                <Loader2 className="me-2 h-4 w-4 animate-spin" strokeWidth={1.75} />
                Memuat riwayat event...
              </div>
            ) : events.length === 0 ? (
              <EmptyState
                icon={MousePointerClick}
                title="Belum Ada Event"
                description="Klik tautan iklan atau pesan masuk dengan atribusi CTWA akan tercatat di sini."
              />
            ) : (
              <div className="space-y-2">
                {events.map((evt) => {
                  const headline =
                    typeof evt.referralData?.headline === 'string'
                      ? evt.referralData.headline
                      : null;
                  return (
                    <div
                      key={evt.id}
                      onClick={() => {
                        if (evt.ctwaClid) setCtwaClid(evt.ctwaClid);
                        if (evt.contactId) setContactId(evt.contactId);
                      }}
                      className={`cursor-pointer rounded-xl border p-3 transition ${
                        evt.ctwaClid
                          ? 'border-slate-200 bg-white hover:border-primary'
                          : 'border-slate-200/70 bg-slate-50/50'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span
                          className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                            evt.eventType === 'conversion'
                              ? 'bg-indigo-50 text-indigo-700'
                              : evt.eventType === 'lead'
                                ? 'bg-emerald-50 text-emerald-700'
                                : 'bg-blue-50 text-blue-700'
                          }`}
                        >
                          <Users className="h-2.5 w-2.5" strokeWidth={1.75} />
                          {evt.eventType.toUpperCase()}
                        </span>
                        <span className="text-[10px] tabular-nums text-slate-400">
                          {new Date(evt.createdAt).toLocaleString('id-ID', {
                            dateStyle: 'short',
                            timeStyle: 'short',
                          })}
                        </span>
                      </div>

                      <div className="mt-1.5 font-semibold text-slate-900">
                        {evt.contactName || evt.contactPhone || 'Pengunjung Klik Link'}
                        {evt.contactPhone && evt.contactName && (
                          <span className="ms-1.5 font-mono text-[11px] font-normal text-slate-500">
                            +{evt.contactPhone}
                          </span>
                        )}
                      </div>

                      {headline && (
                        <div className="mt-0.5 text-[11px] text-slate-600">Iklan: {headline}</div>
                      )}
                      {evt.valueAmount !== null && evt.valueAmount !== undefined && (
                        <div className="mt-0.5 text-[11px] font-semibold tabular-nums text-emerald-700">
                          Nilai: {evt.currency || 'IDR'} {Number(evt.valueAmount).toLocaleString('id-ID')}
                        </div>
                      )}
                      {evt.ctwaClid && (
                        <div className="mt-1 truncate font-mono text-[10px] text-blue-700">
                          ctwa_clid: {evt.ctwaClid}
                        </div>
                      )}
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
