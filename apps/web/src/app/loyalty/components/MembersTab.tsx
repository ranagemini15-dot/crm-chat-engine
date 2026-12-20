'use client';

import { useCallback, useEffect, useState } from 'react';
import {
  Award,
  CheckCircle2,
  Crown,
  Eye,
  Gift,
  RefreshCw,
  Search,
  ShieldCheck,
  SlidersHorizontal,
  Star,
  X,
} from 'lucide-react';
import { DetailDrawer, EmptyState, SectionSkeleton } from '@/components/shared';
import { useUiFeedback } from '@/components/UiFeedback';
import {
  adjustPointsAction,
  fetchContactLoyaltyDetailAction,
  fetchMembersAction,
  reconcileContactAction,
  redeemRewardAction,
} from '../actions';
import type {
  ContactLoyaltyDetail,
  LoyaltyMember,
  LoyaltyReward,
  ReconcileResult,
} from '../types';

function TierBadge({ tier }: { tier: string }) {
  const lower = tier.toLowerCase();
  if (lower === 'platinum') {
    return (
      <span className="inline-flex items-center gap-1 rounded-full bg-indigo-50 px-2.5 py-0.5 text-[11px] font-semibold text-indigo-700 ring-1 ring-indigo-600/20">
        <Crown className="h-3 w-3" strokeWidth={1.75} />
        {tier}
      </span>
    );
  }
  if (lower === 'gold') {
    return (
      <span className="inline-flex items-center gap-1 rounded-full bg-amber-50 px-2.5 py-0.5 text-[11px] font-semibold text-amber-700 ring-1 ring-amber-600/20">
        <Award className="h-3 w-3" strokeWidth={1.75} />
        {tier}
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-2.5 py-0.5 text-[11px] font-semibold text-slate-700 ring-1 ring-slate-600/15">
      <Star className="h-3 w-3" strokeWidth={1.75} />
      {tier}
    </span>
  );
}

interface MembersTabProps {
  initialMembers: LoyaltyMember[];
  rewards: LoyaltyReward[];
  tierOptions: string[];
  onDataChanged: () => void;
}

export function MembersTab({
  initialMembers,
  rewards,
  tierOptions,
  onDataChanged,
}: MembersTabProps) {
  const { toast, alertDialog } = useUiFeedback();
  const [members, setMembers] = useState<LoyaltyMember[]>(initialMembers);
  const [search, setSearch] = useState('');
  const [tierFilter, setTierFilter] = useState('all');
  const [cursor, setCursor] = useState<string | null>(null);
  const [hasMore, setHasMore] = useState(false);
  const [loading, setLoading] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);

  // Adjust Modal
  const [adjustTarget, setAdjustTarget] = useState<LoyaltyMember | null>(null);
  const [adjustMode, setAdjustMode] = useState<'add' | 'deduct'>('add');
  const [adjustAmount, setAdjustAmount] = useState(50);
  const [adjustNote, setAdjustNote] = useState('');
  const [countTowardsTier, setCountTowardsTier] = useState(true);
  const [submittingAdjust, setSubmittingAdjust] = useState(false);

  // Redeem Modal
  const [redeemTarget, setRedeemTarget] = useState<LoyaltyMember | null>(null);
  const [selectedRewardId, setSelectedRewardId] = useState('');
  const [redeemNote, setRedeemNote] = useState('');
  const [submittingRedeem, setSubmittingRedeem] = useState(false);

  // Detail Drawer
  const [detailOpen, setDetailOpen] = useState(false);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailData, setDetailData] = useState<ContactLoyaltyDetail | null>(null);
  const [reconcileResult, setReconcileResult] = useState<ReconcileResult | null>(null);
  const [reconciling, setReconciling] = useState(false);

  const loadMembers = useCallback(
    async (opts?: { reset?: boolean; nextCursor?: string | null }) => {
      const isReset = opts?.reset !== false;
      if (isReset) setLoading(true);
      else setLoadingMore(true);

      const res = await fetchMembersAction({
        search,
        tier: tierFilter,
        cursor: isReset ? null : opts?.nextCursor,
        limit: 25,
      });

      if (isReset) setLoading(false);
      else setLoadingMore(false);

      if (!res.ok) {
        toast(res.error, 'error');
        return;
      }

      if (isReset) {
        setMembers(res.data.items);
      } else {
        setMembers((prev) => [...prev, ...res.data.items]);
      }
      setCursor(res.data.nextCursor);
      setHasMore(res.data.hasMore);
    },
    [search, tierFilter, toast],
  );

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void loadMembers({ reset: true });
    }, 250);
    return () => window.clearTimeout(timer);
  }, [search, tierFilter, loadMembers]);

  async function openDetail(member: LoyaltyMember) {
    setDetailOpen(true);
    setDetailLoading(true);
    setDetailData(null);
    setReconcileResult(null);
    const res = await fetchContactLoyaltyDetailAction(member.id);
    setDetailLoading(false);
    if (!res.ok) {
      toast(res.error, 'error');
      return;
    }
    setDetailData(res.data);
  }

  async function handleReconcile(contactId: string) {
    setReconciling(true);
    const res = await reconcileContactAction(contactId);
    setReconciling(false);
    if (!res.ok) {
      toast(res.error, 'error');
      return;
    }
    setReconcileResult(res.data);
    if (res.data.isConsistent) {
      toast('Audit selesai: saldo poin 100% cocok dengan buku besar!', 'success');
    } else {
      await alertDialog({
        title: 'Terdeteksi Selisih Saldo',
        message: `Saldo tersimpan (${res.data.cachedBalance.toLocaleString('id-ID')}) berbeda dengan jumlah mutasi buku besar (${res.data.ledgerSum.toLocaleString('id-ID')}).`,
        detail: `Selisih: ${res.data.difference.toLocaleString('id-ID')} poin. Silakan lakukan penyesuaian rekonsiliasi jika diperlukan.`,
        variant: 'warning',
      });
    }
  }

  async function handleAdjustSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!adjustTarget) return;
    const qty = Math.max(1, Math.floor(Number(adjustAmount) || 0));
    const delta = adjustMode === 'add' ? qty : -qty;

    setSubmittingAdjust(true);
    const res = await adjustPointsAction({
      contactId: adjustTarget.id,
      pointsDelta: delta,
      note: adjustNote.trim() || (delta > 0 ? 'Bonus poin dari Admin' : 'Pengurangan poin oleh Admin'),
      countTowardsTier: delta > 0 ? countTowardsTier : false,
    });
    setSubmittingAdjust(false);

    if (!res.ok) {
      await alertDialog({
        title: 'Gagal Menyesuaikan Poin',
        message: res.error,
        variant: 'error',
      });
      return;
    }

    toast(
      `Poin ${adjustTarget.name || adjustTarget.phone} berhasil diperbarui (${delta > 0 ? '+' : ''}${delta.toLocaleString('id-ID')} poin).`,
      'success',
    );
    setAdjustTarget(null);
    setAdjustNote('');
    await loadMembers({ reset: true });
    onDataChanged();
  }

  async function handleRedeemSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!redeemTarget || !selectedRewardId) return;

    setSubmittingRedeem(true);
    const res = await redeemRewardAction({
      contactId: redeemTarget.id,
      rewardId: selectedRewardId,
      note: redeemNote.trim() || undefined,
    });
    setSubmittingRedeem(false);

    if (!res.ok) {
      await alertDialog({
        title: 'Penukaran Hadiah Gagal',
        message: res.error,
        variant: 'error',
      });
      return;
    }

    await alertDialog({
      title: 'Penukaran Hadiah Berhasil',
      message: `${res.data.rewardTitle} berhasil ditukar (${res.data.pointsSpent.toLocaleString('id-ID')} poin). Sisa poin pelanggan: ${res.data.remainingPoints.toLocaleString('id-ID')} poin.`,
      detail: res.data.voucherCode
        ? `Kode Voucher: ${res.data.voucherCode} (otomatis siap dipakai di modul Commerce & POS)`
        : undefined,
      variant: 'success',
    });
    setRedeemTarget(null);
    setSelectedRewardId('');
    setRedeemNote('');
    await loadMembers({ reset: true });
    onDataChanged();
  }

  const activeRewards = rewards.filter((r) => r.isActive && r.stockQty > 0);

  return (
    <div className="space-y-4">
      {/* Search & Filter Toolbar */}
      <div className="flex flex-col gap-3 rounded-xl border border-slate-200/80 bg-white p-4 shadow-[0_1px_2px_rgba(15,23,42,0.04)] sm:flex-row sm:items-center sm:justify-between">
        <div className="relative flex-1 sm:max-w-sm">
          <Search
            className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400"
            strokeWidth={1.75}
          />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Cari nama, nomor HP, atau kode POS/ERP..."
            className="w-full rounded-lg border border-slate-200 bg-slate-50/50 py-2 pl-9 pr-3 text-sm text-slate-900 outline-none transition focus:border-primary focus:bg-white focus:ring-2 focus:ring-primary/20"
          />
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <span className="inline-flex items-center gap-1 text-xs font-medium text-slate-500">
            <SlidersHorizontal className="h-3.5 w-3.5" strokeWidth={1.75} />
            Tier:
          </span>
          {['all', ...tierOptions].map((t) => {
            const active = tierFilter === t;
            return (
              <button
                key={t}
                type="button"
                onClick={() => setTierFilter(t)}
                className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                  active
                    ? 'bg-primary text-primary-foreground'
                    : 'border border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                }`}
              >
                {t === 'all' ? 'Semua' : t}
              </button>
            );
          })}
          <button
            type="button"
            onClick={() => void loadMembers({ reset: true })}
            title="Muat ulang daftar member"
            className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-50"
          >
            <RefreshCw className="h-3.5 w-3.5" strokeWidth={1.75} />
          </button>
        </div>
      </div>

      {/* Members Table */}
      <div className="overflow-hidden rounded-xl border border-slate-200/80 bg-white shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
        {loading ? (
          <div className="p-4">
            <SectionSkeleton variant="table" rows={6} />
          </div>
        ) : members.length === 0 ? (
          <div className="p-6">
            <EmptyState
              icon={Star}
              title="Belum ada member ditemukan"
              description="Pelanggan akan otomatis muncul di sini begitu terdaftar di Kontak atau melakukan transaksi."
            />
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-slate-100 bg-slate-50/70 text-xs font-semibold text-slate-500">
                <tr>
                  <th className="px-5 py-3">Pelanggan</th>
                  <th className="px-4 py-3">Tier</th>
                  <th className="px-4 py-3 text-right">Saldo Poin</th>
                  <th className="hidden px-4 py-3 text-right md:table-cell">Akumulasi Poin</th>
                  <th className="hidden px-4 py-3 text-right lg:table-cell">Total Belanja</th>
                  <th className="px-5 py-3 text-right">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {members.map((m) => (
                  <tr key={m.id} className="transition hover:bg-slate-50/80">
                    <td className="px-5 py-3.5">
                      <div className="font-semibold text-slate-900">{m.name || m.phone}</div>
                      <div className="mt-0.5 flex flex-wrap items-center gap-2 text-xs text-slate-500 tabular-nums">
                        <span>{m.phone}</span>
                        {m.erpPartnerCode && (
                          <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-medium text-slate-600">
                            ERP: {m.erpPartnerCode}
                          </span>
                        )}
                        {m.externalMemberId && (
                          <span className="rounded bg-sky-50 px-1.5 py-0.5 text-[10px] font-medium text-sky-700">
                            POS: {m.externalMemberId}
                          </span>
                        )}
                      </div>
                    </td>
                    <td className="px-4 py-3.5">
                      <TierBadge tier={m.loyaltyTier} />
                    </td>
                    <td className="px-4 py-3.5 text-right font-heading font-bold text-slate-900 tabular-nums">
                      {m.loyaltyPoints.toLocaleString('id-ID')}
                    </td>
                    <td className="hidden px-4 py-3.5 text-right text-xs font-medium text-slate-600 tabular-nums md:table-cell">
                      {(m.loyaltyLifetimePoints ?? m.loyaltyPoints).toLocaleString('id-ID')}
                    </td>
                    <td className="hidden px-4 py-3.5 text-right text-xs font-medium text-slate-600 tabular-nums lg:table-cell">
                      Rp {(m.loyaltyTotalSpend ?? 0).toLocaleString('id-ID')}
                    </td>
                    <td className="px-5 py-3.5 text-right">
                      <div className="inline-flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => {
                            setAdjustTarget(m);
                            setAdjustMode('add');
                            setAdjustAmount(50);
                            setAdjustNote('');
                          }}
                          className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 transition hover:bg-slate-50"
                        >
                          +/- Poin
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setRedeemTarget(m);
                            setSelectedRewardId(activeRewards[0]?.id ?? '');
                            setRedeemNote('');
                          }}
                          disabled={activeRewards.length === 0}
                          className="inline-flex items-center gap-1 rounded-lg bg-primary px-2.5 py-1.5 text-xs font-semibold text-primary-foreground transition hover:bg-primary-hover disabled:opacity-50"
                        >
                          <Gift className="h-3.5 w-3.5" strokeWidth={1.75} />
                          Tukar
                        </button>
                        <button
                          type="button"
                          title="Lihat detail & audit poin"
                          onClick={() => void openDetail(m)}
                          className="rounded-lg border border-slate-200 bg-white p-1.5 text-slate-500 transition hover:bg-slate-50 hover:text-slate-900"
                        >
                          <Eye className="h-4 w-4" strokeWidth={1.75} />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {hasMore && (
          <div className="border-t border-slate-100 px-5 py-3 text-center">
            <button
              type="button"
              disabled={loadingMore}
              onClick={() => void loadMembers({ reset: false, nextCursor: cursor })}
              className="rounded-lg border border-slate-200 bg-white px-4 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-60"
            >
              {loadingMore ? 'Memuat...' : 'Muat Lebih Banyak'}
            </button>
          </div>
        )}
      </div>

      {/* Adjust Points Modal */}
      {adjustTarget && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-[2px]">
          <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-2xl">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div>
                <h3 className="font-heading text-base font-bold text-slate-900">
                  Sesuaikan Poin Member
                </h3>
                <p className="text-xs text-slate-500">
                  {adjustTarget.name || adjustTarget.phone} • Saldo saat ini:{' '}
                  <strong className="tabular-nums">
                    {adjustTarget.loyaltyPoints.toLocaleString('id-ID')} poin
                  </strong>
                </p>
              </div>
              <button
                type="button"
                onClick={() => setAdjustTarget(null)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
              >
                <X className="h-5 w-5" strokeWidth={1.75} />
              </button>
            </div>
            <form onSubmit={handleAdjustSubmit} className="mt-4 space-y-4">
              <div className="grid grid-cols-2 gap-2 rounded-xl bg-slate-100 p-1">
                <button
                  type="button"
                  onClick={() => setAdjustMode('add')}
                  className={`rounded-lg py-2 text-xs font-semibold transition ${
                    adjustMode === 'add'
                      ? 'bg-white text-emerald-700 shadow-sm'
                      : 'text-slate-600'
                  }`}
                >
                  + Tambah Poin
                </button>
                <button
                  type="button"
                  onClick={() => setAdjustMode('deduct')}
                  className={`rounded-lg py-2 text-xs font-semibold transition ${
                    adjustMode === 'deduct'
                      ? 'bg-white text-rose-700 shadow-sm'
                      : 'text-slate-600'
                  }`}
                >
                  − Kurangi Poin
                </button>
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  Jumlah Poin
                </label>
                <input
                  type="number"
                  min={1}
                  required
                  value={adjustAmount}
                  onChange={(e) => setAdjustAmount(Number(e.target.value))}
                  className="w-full rounded-lg border border-slate-200 px-3.5 py-2 text-sm tabular-nums outline-none focus:border-primary focus:ring-2 focus:ring-primary/20"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  Alasan / Catatan Buku Besar
                </label>
                <input
                  required
                  value={adjustNote}
                  onChange={(e) => setAdjustNote(e.target.value)}
                  placeholder="Misal: Bonus kompensasi keterlambatan kirim"
                  className="w-full rounded-lg border border-slate-200 px-3.5 py-2 text-sm outline-none focus:border-primary focus:ring-2 focus:ring-primary/20"
                />
              </div>
              {adjustMode === 'add' && (
                <label className="flex items-center gap-2 text-xs text-slate-600">
                  <input
                    type="checkbox"
                    checked={countTowardsTier}
                    onChange={(e) => setCountTowardsTier(e.target.checked)}
                    className="rounded border-slate-300 text-primary focus:ring-primary"
                  />
                  Hitung poin ini untuk progres naik tier member
                </label>
              )}
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setAdjustTarget(null)}
                  className="rounded-lg border border-slate-200 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={submittingAdjust}
                  className="rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground hover:bg-primary-hover disabled:opacity-60"
                >
                  {submittingAdjust ? 'Menyimpan...' : 'Simpan Mutasi'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Redeem Reward Modal */}
      {redeemTarget && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-[2px]">
          <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-2xl">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div>
                <h3 className="font-heading text-base font-bold text-slate-900">
                  Tukar Hadiah Pelanggan
                </h3>
                <p className="text-xs text-slate-500">
                  {redeemTarget.name || redeemTarget.phone} • Tier{' '}
                  <strong>{redeemTarget.loyaltyTier}</strong> •{' '}
                  <strong className="tabular-nums">
                    {redeemTarget.loyaltyPoints.toLocaleString('id-ID')} poin
                  </strong>
                </p>
              </div>
              <button
                type="button"
                onClick={() => setRedeemTarget(null)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
              >
                <X className="h-5 w-5" strokeWidth={1.75} />
              </button>
            </div>
            <form onSubmit={handleRedeemSubmit} className="mt-4 space-y-4">
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  Pilih Hadiah / Voucher
                </label>
                <select
                  required
                  value={selectedRewardId}
                  onChange={(e) => setSelectedRewardId(e.target.value)}
                  className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm outline-none focus:border-primary focus:ring-2 focus:ring-primary/20"
                >
                  {activeRewards.map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.title} — {r.pointsRequired.toLocaleString('id-ID')} poin (Stok: {r.stockQty},
                      Min Tier: {r.minTier})
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  Catatan (Opsional)
                </label>
                <input
                  value={redeemNote}
                  onChange={(e) => setRedeemNote(e.target.value)}
                  placeholder="Misal: Ditukar via CS WhatsApp"
                  className="w-full rounded-lg border border-slate-200 px-3.5 py-2 text-sm outline-none focus:border-primary focus:ring-2 focus:ring-primary/20"
                />
              </div>
              <div className="rounded-xl bg-slate-50 p-3 text-xs text-slate-600">
                Poin akan dipotong otomatis dari lot yang paling cepat kedaluwarsa (FIFO), dan{' '}
                <strong>tier member tidak akan turun</strong> akibat penukaran hadiah.
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setRedeemTarget(null)}
                  className="rounded-lg border border-slate-200 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={submittingRedeem || !selectedRewardId}
                  className="rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground hover:bg-primary-hover disabled:opacity-60"
                >
                  {submittingRedeem ? 'Memproses...' : 'Tukar Sekarang'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Member Detail & Reconciliation Drawer */}
      <DetailDrawer
        open={detailOpen}
        onOpenChange={setDetailOpen}
        title={detailData?.contact.name || detailData?.contact.phone || 'Detail Member Loyalty'}
        description={
          detailData
            ? `${detailData.contact.phone} • Tier ${detailData.contact.loyaltyTier}`
            : 'Memuat riwayat poin dan voucher member...'
        }
      >
        {detailLoading || !detailData ? (
          <SectionSkeleton variant="list" rows={4} />
        ) : (
          <div className="space-y-5">
            <div className="grid grid-cols-2 gap-3">
              <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5">
                <div className="text-xs text-slate-500">Saldo Poin Aktif</div>
                <div className="mt-1 font-heading text-2xl font-bold text-slate-900 tabular-nums">
                  {detailData.contact.loyaltyPoints.toLocaleString('id-ID')}
                </div>
              </div>
              <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5">
                <div className="text-xs text-slate-500">Pengali Poin Tier</div>
                <div className="mt-1 font-heading text-2xl font-bold text-primary tabular-nums">
                  {detailData.tierProgress.multiplier}x
                </div>
              </div>
            </div>

            {/* Tier Progress */}
            <div className="rounded-xl border border-slate-200 p-4">
              <div className="flex items-center justify-between text-xs font-semibold text-slate-700">
                <span>Progres Tier</span>
                <TierBadge tier={detailData.tierProgress.tier} />
              </div>
              <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-slate-100">
                <div
                  className="h-full rounded-full bg-primary transition-all"
                  style={{ width: `${detailData.tierProgress.progressPercent}%` }}
                />
              </div>
              <p className="mt-2 text-xs text-slate-500 tabular-nums">
                {detailData.tierProgress.nextTier
                  ? `Kurang ${
                      detailData.evaluationMode === 'total_spend'
                        ? `Rp ${detailData.tierProgress.pointsToNextTier.toLocaleString('id-ID')} belanja`
                        : `${detailData.tierProgress.pointsToNextTier.toLocaleString('id-ID')} poin`
                    } lagi untuk naik ke tier ${detailData.tierProgress.nextTier}.`
                  : 'Member sudah berada di tier tertinggi!'}
              </p>
            </div>

            {/* Expiry Alert */}
            {detailData.expiring30d > 0 && (
              <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-800">
                <strong className="tabular-nums">
                  {detailData.expiring30d.toLocaleString('id-ID')} poin
                </strong>{' '}
                akan kedaluwarsa dalam 30 hari ke depan (
                <span className="tabular-nums">
                  {detailData.expiring7d.toLocaleString('id-ID')} poin
                </span>{' '}
                dalam 7 hari).
              </div>
            )}

            {/* Audit Reconciliation */}
            <div className="rounded-xl border border-slate-200 p-4 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-800">
                  <ShieldCheck className="h-4 w-4 text-primary" strokeWidth={1.75} />
                  Audit Rekonsiliasi Buku Besar
                </span>
                <button
                  type="button"
                  disabled={reconciling}
                  onClick={() => void handleReconcile(detailData.contact.id)}
                  className="rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-60"
                >
                  {reconciling ? 'Memeriksa...' : 'Cek Kecocokan'}
                </button>
              </div>
              {reconcileResult && (
                <div
                  className={`rounded-lg p-2.5 text-xs tabular-nums ${
                    reconcileResult.isConsistent
                      ? 'bg-emerald-50 text-emerald-800'
                      : 'bg-amber-50 text-amber-800'
                  }`}
                >
                  <div className="flex items-center gap-1.5 font-semibold">
                    <CheckCircle2 className="h-3.5 w-3.5" strokeWidth={1.75} />
                    {reconcileResult.isConsistent
                      ? 'Saldo Akurat & Konsisten'
                      : `Terdapat selisih ${reconcileResult.difference} poin`}
                  </div>
                  <div className="mt-1">
                    Saldo Aktif: {reconcileResult.cachedBalance.toLocaleString('id-ID')} • Jumlah
                    Ledger: {reconcileResult.ledgerSum.toLocaleString('id-ID')} •{' '}
                    {reconcileResult.transactionCount} transaksi
                  </div>
                </div>
              )}
            </div>

            {/* Recent Ledger */}
            <div>
              <h4 className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-500">
                15 Mutasi Terakhir
              </h4>
              {detailData.recentTransactions.length === 0 ? (
                <p className="text-xs text-slate-400">Belum ada riwayat mutasi poin.</p>
              ) : (
                <div className="divide-y divide-slate-100 rounded-xl border border-slate-200">
                  {detailData.recentTransactions.map((tx) => (
                    <div key={tx.id} className="flex items-center justify-between gap-3 px-3.5 py-2.5 text-xs">
                      <div className="min-w-0">
                        <div className="truncate font-medium text-slate-800">
                          {tx.note || tx.txType}
                        </div>
                        <div className="text-[11px] text-slate-400 tabular-nums">
                          {new Date(tx.createdAt).toLocaleString('id-ID')} • {tx.source}
                        </div>
                      </div>
                      <div className="text-right tabular-nums">
                        <div
                          className={`font-bold ${
                            tx.pointsDelta >= 0 ? 'text-emerald-700' : 'text-rose-700'
                          }`}
                        >
                          {tx.pointsDelta >= 0 ? '+' : ''}
                          {tx.pointsDelta.toLocaleString('id-ID')}
                        </div>
                        {tx.balanceAfter !== null && (
                          <div className="text-[10px] text-slate-400">
                            Saldo: {tx.balanceAfter.toLocaleString('id-ID')}
                          </div>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}
      </DetailDrawer>
    </div>
  );
}
