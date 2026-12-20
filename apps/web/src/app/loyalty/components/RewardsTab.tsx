'use client';

import { useState } from 'react';
import { Gift, Pencil, Plus, Trash2, Truck, Tag, Package, X } from 'lucide-react';
import { EmptyState } from '@/components/shared';
import { useUiFeedback } from '@/components/UiFeedback';
import { createRewardAction, deleteRewardAction, updateRewardAction } from '../actions';
import type { LoyaltyReward, LoyaltyRewardType } from '../types';

const REWARD_TYPE_LABELS: Record<LoyaltyRewardType, string> = {
  voucher_discount: 'Voucher Diskon',
  free_shipping: 'Gratis Ongkir',
  product: 'Produk Fisik',
  custom: 'Hadiah Khusus',
};

function RewardTypeIcon({ type }: { type: LoyaltyRewardType }) {
  if (type === 'free_shipping') return <Truck className="h-4 w-4" strokeWidth={1.75} />;
  if (type === 'product') return <Package className="h-4 w-4" strokeWidth={1.75} />;
  if (type === 'voucher_discount') return <Tag className="h-4 w-4" strokeWidth={1.75} />;
  return <Gift className="h-4 w-4" strokeWidth={1.75} />;
}

interface RewardsTabProps {
  rewards: LoyaltyReward[];
  tierOptions: string[];
  showCreateModal: boolean;
  onCloseCreateModal: () => void;
  onOpenCreateModal: () => void;
  onDataChanged: () => void;
}

export function RewardsTab({
  rewards,
  tierOptions,
  showCreateModal,
  onCloseCreateModal,
  onOpenCreateModal,
  onDataChanged,
}: RewardsTabProps) {
  const { toast, confirmDialog, alertDialog } = useUiFeedback();
  const [editing, setEditing] = useState<LoyaltyReward | null>(null);
  const [saving, setSaving] = useState(false);

  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [rewardType, setRewardType] = useState<LoyaltyRewardType>('voucher_discount');
  const [discountType, setDiscountType] = useState<'fixed' | 'percent'>('fixed');
  const [discountValue, setDiscountValue] = useState(25000);
  const [minOrderAmount, setMinOrderAmount] = useState(0);
  const [minTier, setMinTier] = useState('Silver');
  const [maxPerContact, setMaxPerContact] = useState<string>('');
  const [validDays, setValidDays] = useState(30);
  const [autoGenerateVoucher, setAutoGenerateVoucher] = useState(true);
  const [pointsRequired, setPointsRequired] = useState(100);
  const [voucherCode, setVoucherCode] = useState('');
  const [stockQty, setStockQty] = useState(50);
  const [isActive, setIsActive] = useState(true);

  const modalOpen = showCreateModal || editing !== null;

  function openEdit(r: LoyaltyReward) {
    setEditing(r);
    setTitle(r.title);
    setDescription(r.description ?? '');
    setRewardType(r.rewardType || 'voucher_discount');
    setDiscountType(r.discountType === 'percent' ? 'percent' : 'fixed');
    setDiscountValue(Number(r.discountValue ?? 0));
    setMinOrderAmount(Number(r.minOrderAmount ?? 0));
    setMinTier(r.minTier || 'Silver');
    setMaxPerContact(r.maxPerContact ? String(r.maxPerContact) : '');
    setValidDays(r.validDays || 30);
    setAutoGenerateVoucher(r.autoGenerateVoucher !== false);
    setPointsRequired(r.pointsRequired);
    setVoucherCode(r.voucherCode ?? '');
    setStockQty(r.stockQty);
    setIsActive(r.isActive);
  }

  function resetAndClose() {
    setEditing(null);
    setTitle('');
    setDescription('');
    setRewardType('voucher_discount');
    setDiscountType('fixed');
    setDiscountValue(25000);
    setMinOrderAmount(0);
    setMinTier('Silver');
    setMaxPerContact('');
    setValidDays(30);
    setAutoGenerateVoucher(true);
    setPointsRequired(100);
    setVoucherCode('');
    setStockQty(50);
    setIsActive(true);
    onCloseCreateModal();
  }

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    const payload = {
      title: title.trim(),
      description: description.trim() || undefined,
      rewardType,
      discountType: rewardType === 'voucher_discount' || rewardType === 'free_shipping' ? discountType : null,
      discountValue: rewardType === 'voucher_discount' || rewardType === 'free_shipping' ? Number(discountValue) : null,
      minOrderAmount: Math.max(0, Number(minOrderAmount) || 0),
      minTier,
      maxPerContact: maxPerContact.trim() ? Math.max(1, Number(maxPerContact)) : null,
      validDays: Math.max(1, Number(validDays) || 30),
      autoGenerateVoucher,
      pointsRequired: Math.max(1, Number(pointsRequired) || 1),
      voucherCode: voucherCode.trim() || null,
      stockQty: Math.max(0, Number(stockQty) || 0),
      isActive,
    };

    const res = editing
      ? await updateRewardAction(editing.id, payload)
      : await createRewardAction(payload);

    setSaving(false);
    if (!res.ok) {
      await alertDialog({
        title: 'Gagal Menyimpan Hadiah',
        message: res.error,
        variant: 'error',
      });
      return;
    }

    toast(editing ? 'Hadiah berhasil diperbarui!' : 'Hadiah baru berhasil ditambahkan!', 'success');
    resetAndClose();
    onDataChanged();
  }

  async function handleDelete(r: LoyaltyReward) {
    const confirmed = await confirmDialog({
      title: 'Hapus Hadiah?',
      message: `Hadiah "${r.title}" akan dinonaktifkan dari katalog dan tidak bisa ditukar lagi oleh pelanggan. Riwayat penukaran sebelumnya tetap aman.`,
      confirmLabel: 'Ya, Hapus',
      cancelLabel: 'Batal',
      danger: true,
    });
    if (!confirmed) return;

    const res = await deleteRewardAction(r.id);
    if (!res.ok) {
      toast(res.error, 'error');
      return;
    }
    toast('Hadiah berhasil dihapus dari katalog.', 'success');
    onDataChanged();
  }

  return (
    <div className="space-y-4">
      {rewards.length === 0 ? (
        <EmptyState
          icon={Gift}
          title="Belum ada katalog hadiah"
          description="Tambahkan voucher diskon, gratis ongkir, atau hadiah produk agar pelanggan termotivasi mengumpulkan poin."
          actionLabel="+ Tambah Hadiah Pertama"
          onAction={onOpenCreateModal}
        />
      ) : (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
          {rewards.map((r) => (
            <div
              key={r.id}
              className="flex flex-col justify-between rounded-xl border border-slate-200/80 bg-white p-5 shadow-[0_1px_2px_rgba(15,23,42,0.04)] transition hover:border-slate-300"
            >
              <div>
                <div className="flex items-start justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 rounded-lg bg-slate-100 px-2.5 py-1 text-[11px] font-semibold text-slate-700">
                    <RewardTypeIcon type={r.rewardType || 'voucher_discount'} />
                    {REWARD_TYPE_LABELS[r.rewardType || 'voucher_discount']}
                  </span>
                  <span
                    className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                      r.isActive && r.stockQty > 0
                        ? 'bg-emerald-50 text-emerald-700 ring-1 ring-emerald-600/15'
                        : 'bg-rose-50 text-rose-700 ring-1 ring-rose-600/15'
                    }`}
                  >
                    {!r.isActive ? 'Nonaktif' : r.stockQty <= 0 ? 'Habis' : 'Tersedia'}
                  </span>
                </div>

                <h4 className="mt-3 font-heading text-sm font-bold text-slate-900">{r.title}</h4>
                {r.description && (
                  <p className="mt-1 line-clamp-2 text-xs text-slate-500">{r.description}</p>
                )}

                <div className="mt-4 grid grid-cols-3 gap-2 rounded-xl bg-slate-50 p-3 text-center text-xs">
                  <div>
                    <div className="text-[10px] text-slate-500">Poin</div>
                    <div className="font-heading font-bold text-primary tabular-nums">
                      {r.pointsRequired.toLocaleString('id-ID')}
                    </div>
                  </div>
                  <div>
                    <div className="text-[10px] text-slate-500">Stok</div>
                    <div className="font-heading font-bold text-slate-900 tabular-nums">
                      {r.stockQty.toLocaleString('id-ID')}
                    </div>
                  </div>
                  <div>
                    <div className="text-[10px] text-slate-500">Min Tier</div>
                    <div className="font-semibold text-slate-700">{r.minTier || 'Silver'}</div>
                  </div>
                </div>

                <div className="mt-3 flex flex-wrap gap-1.5 text-[11px] text-slate-500">
                  {r.autoGenerateVoucher &&
                    (r.rewardType === 'voucher_discount' || r.rewardType === 'free_shipping') && (
                      <span className="rounded bg-sky-50 px-2 py-0.5 text-sky-700">
                        Auto-Voucher Commerce
                      </span>
                    )}
                  {r.voucherCode && (
                    <span className="rounded bg-slate-100 px-2 py-0.5 font-mono text-slate-700">
                      Prefix: {r.voucherCode}
                    </span>
                  )}
                  <span className="rounded bg-slate-100 px-2 py-0.5 tabular-nums">
                    Berlaku {r.validDays || 30} hari
                  </span>
                </div>
              </div>

              <div className="mt-4 flex items-center justify-end gap-2 border-t border-slate-100 pt-3">
                <button
                  type="button"
                  onClick={() => openEdit(r)}
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                >
                  <Pencil className="h-3.5 w-3.5" strokeWidth={1.75} />
                  Edit
                </button>
                <button
                  type="button"
                  onClick={() => void handleDelete(r)}
                  className="inline-flex items-center gap-1 rounded-lg border border-rose-200 px-3 py-1.5 text-xs font-semibold text-rose-600 hover:bg-rose-50"
                >
                  <Trash2 className="h-3.5 w-3.5" strokeWidth={1.75} />
                  Hapus
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Create / Edit Reward Modal */}
      {modalOpen && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-[2px]">
          <div className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-2xl border border-slate-200 bg-white p-6 shadow-2xl">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h3 className="font-heading text-base font-bold text-slate-900">
                {editing ? 'Edit Hadiah / Voucher' : 'Tambah Hadiah / Voucher Baru'}
              </h3>
              <button
                type="button"
                onClick={resetAndClose}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
              >
                <X className="h-5 w-5" strokeWidth={1.75} />
              </button>
            </div>
            <form onSubmit={handleSave} className="mt-4 space-y-3.5">
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  Nama Hadiah
                </label>
                <input
                  required
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="Misal: Voucher Diskon Rp 25.000"
                  className="w-full rounded-lg border border-slate-200 px-3.5 py-2 text-sm outline-none focus:border-primary focus:ring-2 focus:ring-primary/20"
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  Deskripsi Singkat (Opsional)
                </label>
                <textarea
                  rows={2}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="Syarat dan ketentuan singkat untuk pelanggan..."
                  className="w-full rounded-lg border border-slate-200 px-3.5 py-2 text-sm outline-none focus:border-primary focus:ring-2 focus:ring-primary/20"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-700">
                    Jenis Hadiah
                  </label>
                  <select
                    value={rewardType}
                    onChange={(e) => setRewardType(e.target.value as LoyaltyRewardType)}
                    className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm outline-none focus:border-primary"
                  >
                    <option value="voucher_discount">Voucher Diskon</option>
                    <option value="free_shipping">Gratis Ongkir</option>
                    <option value="product">Produk Fisik</option>
                    <option value="custom">Hadiah Khusus</option>
                  </select>
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-700">
                    Minimum Tier Member
                  </label>
                  <select
                    value={minTier}
                    onChange={(e) => setMinTier(e.target.value)}
                    className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm outline-none focus:border-primary"
                  >
                    {tierOptions.map((t) => (
                      <option key={t} value={t}>
                        {t}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {(rewardType === 'voucher_discount' || rewardType === 'free_shipping') && (
                <div className="grid grid-cols-2 gap-3 rounded-xl border border-slate-200 bg-slate-50 p-3">
                  <div>
                    <label className="mb-1 block text-xs font-semibold text-slate-700">
                      Tipe Potongan
                    </label>
                    <select
                      value={discountType}
                      onChange={(e) => setDiscountType(e.target.value as 'fixed' | 'percent')}
                      className="w-full rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-sm outline-none"
                    >
                      <option value="fixed">Nominal (Rp)</option>
                      <option value="percent">Persentase (%)</option>
                    </select>
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-semibold text-slate-700">
                      Nilai Potongan
                    </label>
                    <input
                      type="number"
                      min={0}
                      value={discountValue}
                      onChange={(e) => setDiscountValue(Number(e.target.value))}
                      className="w-full rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-sm tabular-nums outline-none"
                    />
                  </div>
                  <div className="col-span-2">
                    <label className="flex items-center gap-2 text-xs text-slate-700">
                      <input
                        type="checkbox"
                        checked={autoGenerateVoucher}
                        onChange={(e) => setAutoGenerateVoucher(e.target.checked)}
                        className="rounded border-slate-300 text-primary"
                      />
                      Buat kode voucher unik otomatis di modul Commerce saat ditukar
                    </label>
                  </div>
                </div>
              )}

              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-700">
                    Poin Diperlukan
                  </label>
                  <input
                    type="number"
                    min={1}
                    required
                    value={pointsRequired}
                    onChange={(e) => setPointsRequired(Number(e.target.value))}
                    className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm tabular-nums outline-none focus:border-primary"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-700">Stok</label>
                  <input
                    type="number"
                    min={0}
                    required
                    value={stockQty}
                    onChange={(e) => setStockQty(Number(e.target.value))}
                    className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm tabular-nums outline-none focus:border-primary"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-700">
                    Masa Berlaku (Hari)
                  </label>
                  <input
                    type="number"
                    min={1}
                    required
                    value={validDays}
                    onChange={(e) => setValidDays(Number(e.target.value))}
                    className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm tabular-nums outline-none focus:border-primary"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-700">
                    Prefix Kode Voucher
                  </label>
                  <input
                    value={voucherCode}
                    onChange={(e) => setVoucherCode(e.target.value)}
                    placeholder="Misal: LOYAL25"
                    className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm outline-none focus:border-primary"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-700">
                    Maks. Klaim / Member
                  </label>
                  <input
                    type="number"
                    min={1}
                    value={maxPerContact}
                    onChange={(e) => setMaxPerContact(e.target.value)}
                    placeholder="Tanpa batas"
                    className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm tabular-nums outline-none focus:border-primary"
                  />
                </div>
              </div>

              <label className="flex items-center gap-2 text-xs text-slate-700">
                <input
                  type="checkbox"
                  checked={isActive}
                  onChange={(e) => setIsActive(e.target.checked)}
                  className="rounded border-slate-300 text-primary"
                />
                Aktifkan hadiah agar tampil di katalog & bot WhatsApp
              </label>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={resetAndClose}
                  className="rounded-lg border border-slate-200 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground hover:bg-primary-hover disabled:opacity-60"
                >
                  <Plus className="h-4 w-4" strokeWidth={1.75} />
                  {saving ? 'Menyimpan...' : editing ? 'Simpan Perubahan' : 'Simpan Hadiah'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
