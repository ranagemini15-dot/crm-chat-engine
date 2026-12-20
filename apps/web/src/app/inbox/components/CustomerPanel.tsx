'use client';

import React, { useEffect, useState } from 'react';
import { Award, Clock, Copy, Crown, Gift, Plus, Save, Smartphone, Star, X } from 'lucide-react';
import { ChannelStatusPill, EngineBadge } from '@/components/StatusPill';
import { useUiFeedback } from '@/components/UiFeedback';
import type { ConversationItem, PartnerOfferItem } from '../types';

interface CustomerPanelProps {
  conversation: ConversationItem | null;
  partnerOffer: PartnerOfferItem | null;
  onUseOfferDraft: (draft: string) => void;
  onUpdateContactInfo: (patch: { tags?: string[]; customerNote?: string }) => Promise<boolean>;
  onCancelSnooze: () => void;
}

export const CustomerPanel = React.memo(function CustomerPanel({
  conversation,
  partnerOffer,
  onUseOfferDraft,
  onUpdateContactInfo,
  onCancelSnooze,
}: CustomerPanelProps) {
  const { toast } = useUiFeedback();
  const [newTag, setNewTag] = useState('');
  const [customerNote, setCustomerNote] = useState('');
  const [savingNote, setSavingNote] = useState(false);

  useEffect(() => {
    setCustomerNote(
      typeof conversation?.contactMetadata?.customerNote === 'string'
        ? conversation.contactMetadata.customerNote
        : '',
    );
    setNewTag('');
  }, [conversation?.id, conversation?.contactMetadata?.customerNote]);

  const handleCopyPhone = async (phone: string) => {
    try {
      await navigator.clipboard.writeText(phone);
      toast('Nomor WhatsApp berhasil disalin!', 'success');
    } catch {
      toast('Gagal menyalin nomor WhatsApp.', 'error');
    }
  };

  const handleAddTag = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!conversation) return;
    const clean = newTag.trim();
    if (!clean) return;
    if (conversation.contactTags.includes(clean)) {
      setNewTag('');
      return;
    }
    const ok = await onUpdateContactInfo({
      tags: [...conversation.contactTags, clean],
    });
    if (ok) setNewTag('');
  };

  const handleRemoveTag = async (tag: string) => {
    if (!conversation) return;
    await onUpdateContactInfo({
      tags: conversation.contactTags.filter((t) => t !== tag),
    });
  };

  const handleSaveCustomerNote = async () => {
    if (!conversation) return;
    setSavingNote(true);
    try {
      await onUpdateContactInfo({ customerNote });
    } finally {
      setSavingNote(false);
    }
  };

  return (
    <div className="hidden min-h-0 flex-col overflow-y-auto bg-white p-5 lg:col-span-3 lg:flex">
      <h3 className="font-heading text-sm font-semibold text-slate-900">Customer 360°</h3>

      {!conversation ? (
        <p className="mt-4 text-xs text-slate-400">Belum ada pelanggan dipilih.</p>
      ) : (
        <div className="mt-4 space-y-4 text-sm">
          {/* Contact Identity */}
          <div className="rounded-xl border border-slate-200/80 bg-slate-50/70 p-3">
            <div className="text-[11px] font-medium text-slate-500">Nomor WhatsApp</div>
            <div className="mt-1 flex items-center justify-between gap-2">
              <span className="truncate font-semibold text-slate-900 tabular-nums">
                {conversation.contactPhone}
              </span>
              <button
                type="button"
                onClick={() => void handleCopyPhone(conversation.contactPhone)}
                title="Salin nomor WhatsApp"
                className="rounded-md p-1 text-slate-400 transition hover:bg-white hover:text-slate-700"
              >
                <Copy className="h-3.5 w-3.5" strokeWidth={1.75} />
              </button>
            </div>
          </div>

          {/* Channel Context */}
          <div className="rounded-xl border border-slate-200/80 bg-slate-50/70 p-3 space-y-2">
            <div className="flex items-center gap-1.5 text-[11px] font-semibold text-slate-600">
              <Smartphone className="h-3.5 w-3.5" strokeWidth={1.75} />
              Konteks Channel Asal
            </div>
            <div>
              <div className="text-xs font-semibold text-slate-900">
                {conversation.channelName}
              </div>
              {conversation.channelPhone && (
                <div className="text-[11px] text-slate-500 tabular-nums">
                  {conversation.channelPhone}
                </div>
              )}
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              {conversation.channelEngineType && (
                <EngineBadge engineType={conversation.channelEngineType} />
              )}
              {conversation.channelStatus && (
                <ChannelStatusPill status={conversation.channelStatus} />
              )}
            </div>
          </div>

          {/* Lead Score & Opt-In */}
          <div className="rounded-xl border border-slate-200/80 bg-slate-50/70 p-3">
            <div className="text-[11px] font-medium text-slate-500">Lead Score & Izin Promo</div>
            <div className="mt-1.5 flex items-center justify-between">
              <span className="font-semibold text-indigo-700 tabular-nums">
                Skor: {conversation.leadScore}
              </span>
              <span
                className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${
                  conversation.optInBroadcast
                    ? 'bg-emerald-50 text-emerald-700 ring-1 ring-emerald-600/15'
                    : 'bg-rose-50 text-rose-700 ring-1 ring-rose-600/15'
                }`}
              >
                {conversation.optInBroadcast ? 'Opt-In Aktif' : 'Opt-Out'}
              </span>
            </div>
          </div>

          {/* Loyalty Member Summary */}
          {(() => {
            const tier = conversation.loyaltyTier || 'Silver';
            const points = conversation.loyaltyPoints ?? 0;
            const lifetime = conversation.loyaltyLifetimePoints ?? points;
            const spend = conversation.loyaltyTotalSpend ?? 0;
            const isPlatinum = tier.toLowerCase() === 'platinum';
            const isGold = tier.toLowerCase() === 'gold';
            const tierBadgeCls = isPlatinum
              ? 'bg-indigo-50 text-indigo-700 ring-1 ring-indigo-600/20'
              : isGold
                ? 'bg-amber-50 text-amber-700 ring-1 ring-amber-600/20'
                : 'bg-slate-100 text-slate-700 ring-1 ring-slate-600/15';
            const TierIcon = isPlatinum ? Crown : isGold ? Award : Star;
            const draftMsg = `Halo Kak ${conversation.contactName || 'Pelanggan'}, status member Loyalty Anda saat ini *${tier}* dengan saldo *${points.toLocaleString('id-ID')} poin*. Kakak bisa langsung menukar poin dengan voucher diskon atau hadiah menarik. Mau saya bantu cek hadiah yang tersedia hari ini?`;

            return (
              <div className="rounded-xl border border-slate-200/80 bg-white p-3 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 text-[11px] font-semibold text-slate-700">
                    <Gift className="h-3.5 w-3.5 text-primary" strokeWidth={1.75} />
                    Member Loyalty
                  </div>
                  <span
                    className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-semibold ${tierBadgeCls}`}
                  >
                    <TierIcon className="h-3 w-3" strokeWidth={1.75} />
                    {tier}
                  </span>
                </div>
                <div className="grid grid-cols-2 gap-2 text-xs">
                  <div className="rounded-lg bg-slate-50 p-2">
                    <div className="text-[10px] text-slate-500">Sisa Poin</div>
                    <div className="mt-0.5 font-heading font-bold text-slate-900 tabular-nums">
                      {points.toLocaleString('id-ID')}
                    </div>
                  </div>
                  <div className="rounded-lg bg-slate-50 p-2">
                    <div className="text-[10px] text-slate-500">
                      {spend > 0 ? 'Total Belanja' : 'Akumulasi Poin'}
                    </div>
                    <div className="mt-0.5 truncate font-heading font-semibold text-slate-700 tabular-nums">
                      {spend > 0
                        ? `Rp ${spend.toLocaleString('id-ID')}`
                        : lifetime.toLocaleString('id-ID')}
                    </div>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => onUseOfferDraft(draftMsg)}
                  className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-[11px] font-semibold text-slate-700 transition hover:border-primary/40 hover:bg-accent hover:text-accent-foreground"
                >
                  <Gift className="h-3.5 w-3.5" strokeWidth={1.75} />
                  Tawarkan Info Poin / Promo
                </button>
              </div>
            );
          })()}

          {/* Interactive Labels / Tags */}
          <div>
            <div className="mb-1.5 text-[11px] font-semibold text-slate-600">Label / Tag Kontak</div>
            <div className="flex flex-wrap gap-1.5">
              {conversation.contactTags.length === 0 && (
                <span className="text-xs text-slate-400">Belum ada label</span>
              )}
              {conversation.contactTags.map((tag) => (
                <span
                  key={tag}
                  className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-medium text-slate-700"
                >
                  {tag}
                  <button
                    type="button"
                    onClick={() => void handleRemoveTag(tag)}
                    title={`Hapus label ${tag}`}
                    className="text-slate-400 hover:text-rose-600"
                  >
                    <X className="h-3 w-3" strokeWidth={1.75} />
                  </button>
                </span>
              ))}
            </div>
            <form onSubmit={handleAddTag} className="mt-2 flex gap-1.5">
              <input
                value={newTag}
                onChange={(e) => setNewTag(e.target.value)}
                placeholder="Tambah label baru..."
                className="flex-1 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs outline-none focus:border-primary"
              />
              <button
                type="submit"
                disabled={!newTag.trim()}
                className="inline-flex items-center gap-0.5 rounded-lg bg-primary px-2.5 py-1.5 text-xs font-semibold text-primary-foreground hover:bg-primary-hover disabled:opacity-50"
              >
                <Plus className="h-3.5 w-3.5" strokeWidth={1.75} />
              </button>
            </form>
          </div>

          {/* Permanent Customer Note */}
          <div className="rounded-xl border border-slate-200/80 bg-slate-50/70 p-3">
            <div className="mb-1.5 text-[11px] font-semibold text-slate-700">
              Catatan Pelanggan
            </div>
            <textarea
              rows={3}
              value={customerNote}
              onChange={(e) => setCustomerNote(e.target.value)}
              placeholder="Simpan informasi penting pelanggan (misal: jadwal kirim favorit, preferensi produk)..."
              className="w-full resize-none rounded-lg border border-slate-200 bg-white px-2.5 py-2 text-xs text-slate-700 outline-none focus:border-primary"
            />
            <button
              type="button"
              disabled={savingNote}
              onClick={() => void handleSaveCustomerNote()}
              className="mt-2 inline-flex w-full items-center justify-center gap-1 rounded-lg bg-primary px-3 py-1.5 text-xs font-semibold text-primary-foreground transition hover:bg-primary-hover disabled:opacity-60"
            >
              <Save className="h-3.5 w-3.5" strokeWidth={1.75} />
              {savingNote ? 'Menyimpan...' : 'Simpan Catatan Pelanggan'}
            </button>
          </div>

          {/* Snooze / Follow-Up Banner */}
          {conversation.ticketStatus === 'snoozed' && conversation.snoozedUntil && (
            <div className="rounded-xl border border-sky-200 bg-sky-50 p-3 text-xs text-sky-900">
              <div className="flex items-center gap-1 font-semibold">
                <Clock className="h-3.5 w-3.5" strokeWidth={1.75} />
                Percakapan Ditunda
              </div>
              <div className="mt-1 tabular-nums">
                Aktif kembali: {new Date(conversation.snoozedUntil).toLocaleString('id-ID')}
              </div>
              <button
                type="button"
                onClick={onCancelSnooze}
                className="mt-2 font-semibold text-sky-700 hover:underline"
              >
                Batalkan Snooze
              </button>
            </div>
          )}

          {conversation.followUpStatus === 'pending' && conversation.followUpDueAt && (
            <div className="rounded-xl bg-emerald-50 p-3 text-xs text-emerald-800">
              <strong>Follow-Up Otomatis Terjadwal:</strong>{' '}
              <span className="tabular-nums">
                {new Date(conversation.followUpDueAt).toLocaleString('id-ID')}
              </span>
            </div>
          )}

          {conversation.handoverReason && (
            <div className="rounded-xl bg-amber-50 p-3 text-xs text-amber-800">
              <strong>Alasan Handover:</strong> {conversation.handoverReason}
            </div>
          )}

          {/* AI Behavior Analysis */}
          {conversation.contactMetadata?.aiAnalysis && (
            <div className="rounded-xl border border-indigo-100 bg-indigo-50/50 p-3 text-xs">
              <div className="mb-1 flex items-center justify-between font-semibold text-indigo-900">
                <span>Analisa Perilaku AI</span>
                <span
                  className={`rounded-full px-2 py-0.5 text-[10px] uppercase ${
                    conversation.contactMetadata.aiAnalysis.interestLevel === 'high'
                      ? 'bg-emerald-100 text-emerald-800'
                      : conversation.contactMetadata.aiAnalysis.interestLevel === 'medium'
                        ? 'bg-amber-100 text-amber-800'
                        : 'bg-slate-200 text-slate-700'
                  }`}
                >
                  Minat: {conversation.contactMetadata.aiAnalysis.interestLevel}
                </span>
              </div>
              <p className="text-slate-700">
                {conversation.contactMetadata.aiAnalysis.behaviorSummary}
              </p>
              <div className="mt-1.5 text-[11px] text-indigo-700">
                Sentimen: <strong>{conversation.contactMetadata.aiAnalysis.sentiment}</strong>
              </div>
            </div>
          )}

          {/* SYSPRO Partner Offer Recommendation */}
          {partnerOffer && (
            <div
              className={`rounded-xl border p-3 text-xs ${
                partnerOffer.offerType === 'HOLD_AGING'
                  ? 'border-rose-200 bg-rose-50/70'
                  : 'border-sky-200 bg-sky-50/50'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="font-semibold text-slate-900">Rekomendasi Penawaran</span>
                <span
                  className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                    partnerOffer.offerType === 'HOLD_AGING'
                      ? 'bg-rose-100 text-rose-700'
                      : 'bg-sky-100 text-sky-700'
                  }`}
                >
                  {partnerOffer.offerType === 'RESTOCK'
                    ? 'Waktunya Restock'
                    : partnerOffer.offerType === 'CROSS_SELL'
                      ? 'Cross-Sell'
                      : partnerOffer.offerType === 'WIN_BACK'
                        ? 'Win-Back'
                        : partnerOffer.offerType === 'UP_SELL'
                          ? 'Up-Sell'
                          : partnerOffer.offerType === 'SUBSTITUTION'
                            ? 'Substitusi'
                            : partnerOffer.offerType === 'HOLD_AGING'
                              ? 'Tahan Kredit — Piutang Menunggak'
                              : 'Produk Baru'}
                </span>
              </div>
              {partnerOffer.reasoningSummary && (
                <p className="mt-1.5 text-[11px] leading-relaxed text-slate-700">
                  {partnerOffer.reasoningSummary}
                </p>
              )}
              {partnerOffer.recommendedSkus?.length > 0 && (
                <div className="mt-2 space-y-1">
                  {partnerOffer.recommendedSkus.slice(0, 3).map((sku) => (
                    <div
                      key={sku.productCode}
                      className="flex items-center justify-between rounded-lg bg-white/80 px-2 py-1 text-[11px]"
                    >
                      <span className="truncate font-medium text-slate-800">
                        {sku.productName}
                      </span>
                      <span className="shrink-0 font-semibold text-slate-600 tabular-nums">
                        Stok: {sku.qtyAvailable}
                      </span>
                    </div>
                  ))}
                </div>
              )}
              {partnerOffer.suggestedMessage && (
                <button
                  type="button"
                  onClick={() => onUseOfferDraft(partnerOffer.suggestedMessage || '')}
                  className="mt-2.5 w-full rounded-lg bg-primary px-3 py-1.5 text-[11px] font-semibold text-primary-foreground hover:bg-primary-hover"
                >
                  Gunakan Draf Pesan
                </button>
              )}
            </div>
          )}

          {/* Internal Notes History */}
          <div className="rounded-xl border border-slate-200/80 bg-slate-50/70 p-3">
            <div className="mb-2 text-[11px] font-semibold text-slate-700">
              Riwayat Catatan Internal ({(conversation.internalNotes ?? []).length})
            </div>
            <div className="max-h-40 space-y-1.5 overflow-y-auto">
              {(conversation.internalNotes ?? []).length === 0 ? (
                <p className="text-[11px] text-slate-400">
                  Belum ada catatan internal. Gunakan tab &quot;Catatan Internal&quot; di bawah untuk menulis.
                </p>
              ) : (
                (conversation.internalNotes ?? []).slice(-5).reverse().map((n) => (
                  <div
                    key={n.id}
                    className="rounded-lg border border-amber-200/70 bg-amber-50/80 p-2 text-[11px] text-slate-700"
                  >
                    <div className="font-semibold text-amber-900">{n.authorName}</div>
                    <div className="whitespace-pre-wrap">{n.text}</div>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
});
