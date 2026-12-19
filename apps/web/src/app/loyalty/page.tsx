'use client';

import { useEffect, useState } from 'react';
import { Award, Crown, Eye, Gift, Plus, Star, Trash2, X } from 'lucide-react';
import { AppShell } from '@/components/AppShell';
import { apiFetch } from '@/lib/api';

interface MemberRow {
  id: string;
  name: string | null;
  phone: string;
  loyaltyPoints: number;
  loyaltyTier: string;
}

interface RewardRow {
  id: string;
  title: string;
  description: string | null;
  pointsRequired: number;
  voucherCode: string | null;
  stockQty: number;
}

interface LoyaltySummary {
  tierCounts: { silver: number; gold: number; platinum: number };
  members: MemberRow[];
  rewards: RewardRow[];
  transactions: Array<{
    id: string;
    pointsDelta: number;
    txType: string;
    note: string | null;
    createdAt: string;
    contactName: string | null;
    contactPhone: string | null;
  }>;
}

export default function LoyaltyPage() {
  const [summary, setSummary] = useState<LoyaltySummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [showRewardModal, setShowRewardModal] = useState(false);
  const [title, setTitle] = useState('');
  const [pointsRequired, setPointsRequired] = useState(100);
  const [voucherCode, setVoucherCode] = useState('');
  const [stockQty, setStockQty] = useState(50);

  async function loadSummary() {
    setLoading(true);
    try {
      const data = await apiFetch<LoyaltySummary>('/loyalty/summary');
      setSummary(data);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void loadSummary();
  }, []);

  async function handleCreateReward(e: React.FormEvent) {
    e.preventDefault();
    await apiFetch('/loyalty/rewards', {
      method: 'POST',
      body: JSON.stringify({
        title,
        pointsRequired: Number(pointsRequired),
        voucherCode: voucherCode || undefined,
        stockQty: Number(stockQty),
      }),
    });
    setShowRewardModal(false);
    setTitle('');
    setVoucherCode('');
    await loadSummary();
  }

  async function handleDeleteReward(id: string) {
    await apiFetch(`/loyalty/rewards/${id}`, { method: 'DELETE' });
    await loadSummary();
  }

  async function handleQuickAddPoints(contactId: string, delta: number) {
    await apiFetch('/loyalty/adjust', {
      method: 'POST',
      body: JSON.stringify({ contactId, pointsDelta: delta, note: 'Bonus poin dari Admin' }),
    });
    await loadSummary();
  }

  return (
    <AppShell
      title="Loyalty (Poin, Tier & Reward)"
      action={
        <button
          onClick={() => setShowRewardModal(true)}
          className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-700"
        >
          <Plus className="h-4 w-4" />
          Tambah Hadiah / Voucher
        </button>
      }
    >
      {loading || !summary ? (
        <div className="rounded-2xl border border-slate-200 bg-white p-10 text-center text-sm text-slate-500">
          Memuat data Loyalty...
        </div>
      ) : (
        <div className="space-y-6">
          {/* Tier Cards */}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <div className="rounded-2xl border border-slate-200/80 bg-white p-5">
              <div className="flex items-center justify-between text-xs font-semibold text-slate-500">
                <span>TIER SILVER (&lt; 500 Poin)</span>
                <Star className="h-4 w-4 text-slate-400" />
              </div>
              <p className="mt-2 text-2xl font-bold text-slate-900">
                {summary.tierCounts.silver} Member
              </p>
            </div>
            <div className="rounded-2xl border border-amber-200/80 bg-amber-50/40 p-5">
              <div className="flex items-center justify-between text-xs font-semibold text-amber-700">
                <span>TIER GOLD (500 - 1.999 Poin)</span>
                <Award className="h-4 w-4 text-amber-600" />
              </div>
              <p className="mt-2 text-2xl font-bold text-amber-800">
                {summary.tierCounts.gold} Member
              </p>
            </div>
            <div className="rounded-2xl border border-indigo-200/80 bg-indigo-50/40 p-5">
              <div className="flex items-center justify-between text-xs font-semibold text-indigo-700">
                <span>TIER PLATINUM (&ge; 2.000 Poin)</span>
                <Crown className="h-4 w-4 text-indigo-600" />
              </div>
              <p className="mt-2 text-2xl font-bold text-indigo-900">
                {summary.tierCounts.platinum} Member
              </p>
            </div>
          </div>

          {/* Info Bot */}
          <div className="rounded-2xl border border-blue-200/80 bg-blue-50/70 px-4 py-3 text-xs text-blue-900">
            Pelanggan dapat langsung mengetik <strong>&ldquo;cek poin&rdquo;</strong> di WhatsApp
            untuk melihat saldo poin, tier member, dan daftar hadiah yang tersedia secara otomatis.
          </div>

          <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
            {/* Rewards */}
            <div className="rounded-2xl border border-slate-200/80 bg-white p-5 lg:col-span-5">
              <div className="flex items-center justify-between border-b border-slate-100 pb-3">
                <h3 className="text-sm font-bold text-slate-900">Katalog Hadiah & Voucher</h3>
                <Gift className="h-4 w-4 text-blue-600" />
              </div>
              {summary.rewards.length === 0 ? (
                <p className="py-8 text-center text-xs text-slate-400">
                  Belum ada hadiah/voucher.
                </p>
              ) : (
                <div className="mt-3 space-y-2.5">
                  {summary.rewards.map((r) => (
                    <div
                      key={r.id}
                      className="flex items-center justify-between rounded-xl border border-slate-200 p-3 text-xs"
                    >
                      <div>
                        <div className="font-bold text-slate-900">{r.title}</div>
                        <div className="text-slate-500">
                          {r.pointsRequired} poin • Stok: {r.stockQty}
                          {r.voucherCode ? ` • Kode: ${r.voucherCode}` : ''}
                        </div>
                      </div>
                      <div className="inline-flex items-center gap-1">
                        <button
                          type="button"
                          title="Lihat Detail Hadiah"
                          onClick={() => {
                            setShowRewardModal(true);
                          }}
                          className="rounded-lg p-1 text-slate-400 hover:bg-blue-50 hover:text-blue-600"
                        >
                          <Eye className="h-4 w-4" strokeWidth={1.75} />
                        </button>
                        <button
                          type="button"
                          title="Hapus Hadiah"
                          onClick={() => handleDeleteReward(r.id)}
                          className="rounded-lg p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                        >
                          <Trash2 className="h-4 w-4" strokeWidth={1.75} />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Members */}
            <div className="rounded-2xl border border-slate-200/80 bg-white p-5 lg:col-span-7">
              <h3 className="border-b border-slate-100 pb-3 text-sm font-bold text-slate-900">
                Daftar Poin Pelanggan
              </h3>
              <div className="mt-3 overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-slate-100 text-slate-500">
                    <tr>
                      <th className="py-2">Pelanggan</th>
                      <th className="py-2">Tier</th>
                      <th className="py-2 text-right">Poin</th>
                      <th className="py-2 text-right">Aksi</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {summary.members.slice(0, 15).map((m) => (
                      <tr key={m.id}>
                        <td className="py-2.5 font-semibold text-slate-900">
                          {m.name || m.phone}
                        </td>
                        <td className="py-2.5">
                          <span className="rounded-full bg-slate-100 px-2 py-0.5 font-semibold text-slate-700">
                            {m.loyaltyTier}
                          </span>
                        </td>
                        <td className="py-2.5 text-right font-bold text-blue-700">
                          {m.loyaltyPoints}
                        </td>
                        <td className="py-2.5 text-right">
                          <button
                            onClick={() => handleQuickAddPoints(m.id, 50)}
                            className="rounded-lg border border-slate-200 px-2 py-1 text-[11px] font-semibold text-emerald-700 hover:bg-emerald-50"
                          >
                            +50 Poin
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        </div>
      )}

      {showRewardModal && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-900/50 p-4">
          <div className="w-full max-w-md rounded-2xl bg-white p-6 shadow-xl">
            <div className="flex items-center justify-between border-b border-slate-200 pb-3">
              <h3 className="text-base font-bold text-slate-900">Tambah Hadiah / Voucher</h3>
              <button onClick={() => setShowRewardModal(false)}>
                <X className="h-5 w-5 text-slate-400" />
              </button>
            </div>
            <form onSubmit={handleCreateReward} className="mt-4 space-y-3">
              <input
                required
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="Nama Hadiah (misal: Voucher Diskon Rp 50.000)"
                className="w-full rounded-xl border border-slate-200 px-3.5 py-2 text-sm"
              />
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-600">
                    Poin Dibutuhkan
                  </label>
                  <input
                    type="number"
                    required
                    value={pointsRequired}
                    onChange={(e) => setPointsRequired(Number(e.target.value))}
                    className="w-full rounded-xl border border-slate-200 px-3.5 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-600">Stok</label>
                  <input
                    type="number"
                    required
                    value={stockQty}
                    onChange={(e) => setStockQty(Number(e.target.value))}
                    className="w-full rounded-xl border border-slate-200 px-3.5 py-2 text-sm"
                  />
                </div>
              </div>
              <input
                value={voucherCode}
                onChange={(e) => setVoucherCode(e.target.value)}
                placeholder="Kode Voucher (opsional, misal: LOYAL50)"
                className="w-full rounded-xl border border-slate-200 px-3.5 py-2 text-sm"
              />
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowRewardModal(false)}
                  className="rounded-xl border border-slate-200 px-4 py-2 text-sm"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  className="rounded-xl bg-emerald-600 px-4 py-2 text-sm font-semibold text-white"
                >
                  Simpan
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </AppShell>
  );
}
