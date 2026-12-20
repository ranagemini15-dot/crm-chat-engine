'use client';

import { useState } from 'react';
import { Loader2, Plus, TicketPercent, Trash2, X } from 'lucide-react';
import { EmptyState } from '@/components/EmptyState';
import { TableSkeleton } from '@/components/TableSkeleton';
import { useUiFeedback } from '@/components/UiFeedback';
import {
  createVoucherAction,
  deleteVoucherAction,
  toggleVoucherActiveAction,
} from '../actions';
import type { CommerceVoucher } from '../types';

interface VouchersTabProps {
  vouchers: CommerceVoucher[];
  loading: boolean;
  onRefresh: () => void;
}

export function VouchersTab({ vouchers, loading, onRefresh }: VouchersTabProps) {
  const { confirmDialog, toast } = useUiFeedback();
  const [showModal, setShowModal] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);

  const [code, setCode] = useState('');
  const [name, setName] = useState('');
  const [discountType, setDiscountType] = useState<'fixed' | 'percent'>('fixed');
  const [discountValue, setDiscountValue] = useState('10000');
  const [maxDiscountAmount, setMaxDiscountAmount] = useState('');
  const [minOrderAmount, setMinOrderAmount] = useState('0');
  const [usageLimit, setUsageLimit] = useState('');
  const [creating, setCreating] = useState(false);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!code.trim() || !name.trim()) return;
    setCreating(true);
    try {
      const res = await createVoucherAction({
        code: code.trim().toUpperCase(),
        name: name.trim(),
        discountType,
        discountValue: Math.max(0, Number(discountValue) || 0),
        maxDiscountAmount: maxDiscountAmount.trim()
          ? Math.max(0, Math.round(Number(maxDiscountAmount)))
          : null,
        minOrderAmount: Math.max(0, Math.round(Number(minOrderAmount) || 0)),
        usageLimit: usageLimit.trim() ? Math.max(1, Math.round(Number(usageLimit))) : null,
      });
      if (!res.ok) {
        toast(res.error, 'error');
        return;
      }
      toast(`Voucher ${res.data.code} berhasil dibuat.`, 'success');
      setShowModal(false);
      setCode('');
      setName('');
      setDiscountType('fixed');
      setDiscountValue('10000');
      setMaxDiscountAmount('');
      setMinOrderAmount('0');
      setUsageLimit('');
      onRefresh();
    } finally {
      setCreating(false);
    }
  };

  const handleToggle = async (voucher: CommerceVoucher) => {
    setBusyId(voucher.id);
    try {
      const res = await toggleVoucherActiveAction(voucher.id, !voucher.isActive);
      if (!res.ok) {
        toast(res.error, 'error');
        return;
      }
      toast(
        `Voucher ${voucher.code} ${!voucher.isActive ? 'diaktifkan' : 'dinonaktifkan'}.`,
        'success',
      );
      onRefresh();
    } finally {
      setBusyId(null);
    }
  };

  const handleDelete = async (voucher: CommerceVoucher) => {
    const ok = await confirmDialog({
      title: `Hapus Voucher ${voucher.code}?`,
      message:
        'Voucher yang dihapus tidak bisa dipakai lagi pada pesanan baru. Riwayat pesanan lama tetap aman.',
      confirmLabel: 'Ya, Hapus',
      cancelLabel: 'Batal',
      danger: true,
    });
    if (!ok) return;

    setBusyId(voucher.id);
    try {
      const res = await deleteVoucherAction(voucher.id);
      if (!res.ok) {
        toast(res.error, 'error');
        return;
      }
      toast(`Voucher ${voucher.code} berhasil dihapus.`, 'success');
      onRefresh();
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="rounded-xl border border-slate-200/80 bg-white shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200/80 p-4">
        <div>
          <h3 className="font-heading text-sm font-bold text-slate-900">
            Kode Voucher &amp; Promo
          </h3>
          <p className="text-xs text-slate-500">
            Validasi minimum belanja, batas diskon, dan kuota pemakaian dijalankan otomatis di server.
          </p>
        </div>
        <button
          type="button"
          onClick={() => setShowModal(true)}
          className="inline-flex items-center gap-1.5 rounded-lg bg-primary px-3.5 py-2 text-xs font-semibold text-primary-foreground hover:bg-primary-hover"
        >
          <Plus className="h-4 w-4" strokeWidth={1.75} />
          Buat Voucher
        </button>
      </div>

      {loading && vouchers.length === 0 ? (
        <div className="p-5">
          <TableSkeleton rows={4} />
        </div>
      ) : vouchers.length === 0 ? (
        <div className="p-6">
          <EmptyState
            icon={TicketPercent}
            title="Belum Ada Voucher Promo"
            description="Buat kode diskon potongan nominal atau persentase untuk meningkatkan konversi pesanan."
            actionLabel="Buat Voucher Pertama"
            onAction={() => setShowModal(true)}
          />
        </div>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-slate-200 bg-slate-50/70 text-[11px] font-semibold uppercase tracking-wide text-slate-500">
              <tr>
                <th className="px-5 py-3">Kode &amp; Nama</th>
                <th className="px-4 py-3">Potongan</th>
                <th className="px-4 py-3">Min. Belanja</th>
                <th className="px-4 py-3">Terpakai</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-5 py-3 text-right">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {vouchers.map((v) => (
                <tr key={v.id} className="hover:bg-slate-50/80">
                  <td className="px-5 py-3.5">
                    <div className="font-mono text-xs font-bold text-slate-900">{v.code}</div>
                    <div className="text-[11px] text-slate-500">{v.name}</div>
                  </td>
                  <td className="px-4 py-3.5 tabular-nums font-semibold text-slate-800">
                    {v.discountType === 'percent' ? (
                      <>
                        {v.discountValue}%
                        {v.maxDiscountAmount ? (
                          <div className="text-[10px] font-normal text-slate-400">
                            Maks. Rp {Number(v.maxDiscountAmount).toLocaleString('id-ID')}
                          </div>
                        ) : null}
                      </>
                    ) : (
                      `Rp ${Number(v.discountValue).toLocaleString('id-ID')}`
                    )}
                  </td>
                  <td className="px-4 py-3.5 tabular-nums text-slate-600">
                    Rp {Number(v.minOrderAmount || 0).toLocaleString('id-ID')}
                  </td>
                  <td className="px-4 py-3.5 tabular-nums text-slate-600">
                    {v.usedCount} / {v.usageLimit ?? '∞'}
                  </td>
                  <td className="px-4 py-3.5">
                    <button
                      type="button"
                      disabled={busyId === v.id}
                      onClick={() => void handleToggle(v)}
                      className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[10px] font-semibold ring-1 transition ${
                        v.isActive
                          ? 'bg-emerald-50 text-emerald-700 ring-emerald-600/15 hover:bg-emerald-100'
                          : 'bg-slate-100 text-slate-600 ring-slate-300/60 hover:bg-slate-200'
                      }`}
                    >
                      <span
                        className={`h-1.5 w-1.5 rounded-full ${
                          v.isActive ? 'bg-emerald-500' : 'bg-slate-400'
                        }`}
                      />
                      {v.isActive ? 'Aktif' : 'Nonaktif'}
                    </button>
                  </td>
                  <td className="px-5 py-3.5 text-right">
                    <button
                      type="button"
                      disabled={busyId === v.id}
                      title="Hapus Voucher"
                      onClick={() => void handleDelete(v)}
                      className="rounded-lg p-1.5 text-rose-500 hover:bg-rose-50 disabled:opacity-40"
                    >
                      <Trash2 className="h-4 w-4" strokeWidth={1.75} />
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {showModal && (
        <div
          onClick={() => setShowModal(false)}
          className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-[2px]"
        >
          <form
            onClick={(e) => e.stopPropagation()}
            onSubmit={handleCreate}
            className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-2xl"
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="font-heading text-base font-bold text-slate-900">
                  Buat Voucher Baru
                </h3>
                <p className="mt-0.5 text-xs text-slate-500">
                  Atur aturan potongan harga untuk dipakai pada form pesanan.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowModal(false)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100"
              >
                <X className="h-4 w-4" strokeWidth={1.75} />
              </button>
            </div>

            <div className="mt-4 space-y-3 text-xs">
              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block font-semibold text-slate-700">
                    Kode Voucher <span className="text-rose-500">*</span>
                  </label>
                  <input
                    required
                    value={code}
                    onChange={(e) => setCode(e.target.value.toUpperCase().replace(/\s+/g, ''))}
                    placeholder="HEMAT10"
                    className="w-full rounded-lg border border-slate-200 px-3 py-2 font-mono text-sm uppercase outline-none focus:border-primary"
                  />
                </div>
                <div>
                  <label className="mb-1 block font-semibold text-slate-700">
                    Jenis Diskon
                  </label>
                  <select
                    value={discountType}
                    onChange={(e) => setDiscountType(e.target.value as 'fixed' | 'percent')}
                    className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm outline-none focus:border-primary"
                  >
                    <option value="fixed">Potongan Rupiah (Rp)</option>
                    <option value="percent">Persentase (%)</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="mb-1 block font-semibold text-slate-700">
                  Nama Promo <span className="text-rose-500">*</span>
                </label>
                <input
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Promo Akhir Tahun"
                  className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm outline-none focus:border-primary"
                />
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block font-semibold text-slate-700">
                    {discountType === 'percent' ? 'Persen Diskon (%)' : 'Nilai Diskon (Rp)'}
                  </label>
                  <input
                    required
                    type="number"
                    min={1}
                    max={discountType === 'percent' ? 100 : undefined}
                    value={discountValue}
                    onChange={(e) => setDiscountValue(e.target.value)}
                    className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm tabular-nums outline-none focus:border-primary"
                  />
                </div>
                <div>
                  <label className="mb-1 block font-semibold text-slate-700">
                    Minimum Belanja (Rp)
                  </label>
                  <input
                    type="number"
                    min={0}
                    value={minOrderAmount}
                    onChange={(e) => setMinOrderAmount(e.target.value)}
                    className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm tabular-nums outline-none focus:border-primary"
                  />
                </div>
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                {discountType === 'percent' && (
                  <div>
                    <label className="mb-1 block font-semibold text-slate-700">
                      Maks. Potongan (Rp)
                    </label>
                    <input
                      type="number"
                      min={0}
                      value={maxDiscountAmount}
                      onChange={(e) => setMaxDiscountAmount(e.target.value)}
                      placeholder="Opsional"
                      className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm tabular-nums outline-none focus:border-primary"
                    />
                  </div>
                )}
                <div className={discountType === 'percent' ? '' : 'sm:col-span-2'}>
                  <label className="mb-1 block font-semibold text-slate-700">
                    Batas Kuota Pemakaian
                  </label>
                  <input
                    type="number"
                    min={1}
                    value={usageLimit}
                    onChange={(e) => setUsageLimit(e.target.value)}
                    placeholder="Kosongkan jika tanpa batas"
                    className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm tabular-nums outline-none focus:border-primary"
                  />
                </div>
              </div>
            </div>

            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowModal(false)}
                className="rounded-xl border border-slate-200 px-4 py-2 text-xs font-semibold text-slate-700"
              >
                Batal
              </button>
              <button
                type="submit"
                disabled={creating}
                className="inline-flex items-center gap-1.5 rounded-xl bg-primary px-4 py-2 text-xs font-semibold text-primary-foreground hover:bg-primary-hover disabled:opacity-50"
              >
                {creating && <Loader2 className="h-3.5 w-3.5 animate-spin" strokeWidth={1.75} />}
                Simpan Voucher
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
