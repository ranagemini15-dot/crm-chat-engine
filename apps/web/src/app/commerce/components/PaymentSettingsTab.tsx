'use client';

import { useEffect, useState } from 'react';
import { CreditCard, Loader2, RefreshCw, Save, ShieldCheck } from 'lucide-react';
import { PasswordInput } from '@/components/PasswordInput';
import { CopyableKeyChip } from '@/components/shared';
import { useUiFeedback } from '@/components/UiFeedback';
import { updatePaymentConfigAction } from '../actions';
import type { PaymentConfig } from '../types';

interface PaymentSettingsTabProps {
  config: PaymentConfig | null;
  loading: boolean;
  onUpdated: (cfg: PaymentConfig) => void;
}

const API_BASE = (
  process.env.NEXT_PUBLIC_API_URL || 'http://localhost:3001/api/v1'
).replace(/\/$/, '');

export function PaymentSettingsTab({
  config,
  loading,
  onUpdated,
}: PaymentSettingsTabProps) {
  const { toast } = useUiFeedback();
  const [provider, setProvider] = useState('manual');
  const [isSandbox, setIsSandbox] = useState(true);
  const [isEnabled, setIsEnabled] = useState(false);
  const [merchantId, setMerchantId] = useState('');
  const [serverKey, setServerKey] = useState('');
  const [clientKey, setClientKey] = useState('');
  const [webhookSecret, setWebhookSecret] = useState('');
  const [defaultExpiryMinutes, setDefaultExpiryMinutes] = useState(1440);
  const [abandonedReminderMinutes, setAbandonedReminderMinutes] = useState(60);
  const [defaultTaxRatePct, setDefaultTaxRatePct] = useState('0');
  const [autoNotifyWa, setAutoNotifyWa] = useState(true);
  const [erpAutoSync, setErpAutoSync] = useState(false);
  const [erpSyncIntervalMinutes, setErpSyncIntervalMinutes] = useState(60);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!config) return;
    setProvider(config.provider || 'manual');
    setIsSandbox(Boolean(config.isSandbox));
    setIsEnabled(Boolean(config.isEnabled));
    setMerchantId(config.merchantId || '');
    setServerKey('');
    setClientKey('');
    setWebhookSecret('');
    setDefaultExpiryMinutes(config.defaultExpiryMinutes || 1440);
    setAbandonedReminderMinutes(config.abandonedReminderMinutes ?? 60);
    setDefaultTaxRatePct(
      config.defaultTaxRateBps ? String(config.defaultTaxRateBps / 100) : '0',
    );
    setAutoNotifyWa(config.autoNotifyWa !== false);
    setErpAutoSync(Boolean(config.erpAutoSync));
    setErpSyncIntervalMinutes(config.erpSyncIntervalMinutes || 60);
  }, [config]);

  if (loading && !config) {
    return (
      <div className="rounded-xl border border-slate-200/80 bg-white p-8 text-center text-xs text-slate-500">
        <Loader2 className="mx-auto mb-2 h-5 w-5 animate-spin text-primary" strokeWidth={1.75} />
        Memuat pengaturan pembayaran &amp; otomasi toko...
      </div>
    );
  }

  const webhookUrl = `${API_BASE}/webhooks/payments/${provider}/${config?.tenantShortId || 'tenant'}`;

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const taxPct = Number(defaultTaxRatePct);
      const safeTaxBps = Number.isFinite(taxPct)
        ? Math.min(10000, Math.max(0, Math.round(taxPct * 100)))
        : 0;

      const res = await updatePaymentConfigAction({
        provider,
        isSandbox,
        isEnabled,
        merchantId: merchantId.trim() || null,
        ...(serverKey.trim() ? { serverKey: serverKey.trim() } : {}),
        ...(clientKey.trim() ? { clientKey: clientKey.trim() } : {}),
        ...(webhookSecret.trim() ? { webhookSecret: webhookSecret.trim() } : {}),
        defaultExpiryMinutes: Math.max(5, Math.round(Number(defaultExpiryMinutes) || 1440)),
        abandonedReminderMinutes: Math.max(
          0,
          Math.round(Number(abandonedReminderMinutes) || 0),
        ),
        defaultTaxRateBps: safeTaxBps,
        autoNotifyWa,
        erpAutoSync,
        erpSyncIntervalMinutes: Math.max(15, Math.round(Number(erpSyncIntervalMinutes) || 60)),
      });
      if (!res.ok) {
        toast(res.error, 'error');
        return;
      }
      setServerKey('');
      setClientKey('');
      setWebhookSecret('');
      onUpdated(res.data);
      toast('Pengaturan pembayaran & otomasi berhasil disimpan dengan aman.', 'success');
    } finally {
      setSaving(false);
    }
  };

  return (
    <form onSubmit={handleSave} className="space-y-5">
      {/* Payment Gateway Card */}
      <div className="rounded-xl border border-slate-200/80 bg-white p-6 shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
        <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-200/80 pb-4">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-primary/10 text-primary">
              <CreditCard className="h-5 w-5" strokeWidth={1.75} />
            </div>
            <div>
              <h3 className="font-heading text-sm font-bold text-slate-900">
                Pembayaran Otomatis &amp; Keamanan Notifikasi
              </h3>
              <p className="text-xs text-slate-500">
                Semua kunci rahasia dienkripsi AES-256-GCM di server dan tidak pernah ditampilkan penuh di browser.
              </p>
            </div>
          </div>
          <label className="flex cursor-pointer items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-semibold text-slate-700">
            <input
              type="checkbox"
              checked={isEnabled}
              onChange={(e) => setIsEnabled(e.target.checked)}
              className="h-4 w-4 rounded border-slate-300 accent-primary"
            />
            Aktifkan Verifikasi Otomatis
          </label>
        </div>

        <div className="mt-5 grid gap-4 sm:grid-cols-2">
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">
              Penyedia Pembayaran
            </label>
            <select
              value={provider}
              onChange={(e) => setProvider(e.target.value)}
              className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm outline-none focus:border-primary"
            >
              <option value="manual">Manual / Transfer Bank</option>
              <option value="midtrans">Midtrans</option>
              <option value="xendit">Xendit</option>
              <option value="tripay">Tripay</option>
              <option value="stripe">Stripe</option>
            </select>
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">
              ID Merchant / Kode Toko
            </label>
            <input
              value={merchantId}
              onChange={(e) => setMerchantId(e.target.value)}
              placeholder="Opsional sesuai penyedia pembayaran"
              className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm outline-none focus:border-primary"
            />
          </div>
        </div>

        <div className="mt-4">
          <label className="flex w-fit cursor-pointer items-center gap-2 text-xs text-slate-700">
            <input
              type="checkbox"
              checked={isSandbox}
              onChange={(e) => setIsSandbox(e.target.checked)}
              className="h-4 w-4 rounded border-slate-300 accent-primary"
            />
            Gunakan mode uji coba (Sandbox) sebelum menerima pembayaran asli
          </label>
        </div>

        <div className="mt-5 grid gap-4 sm:grid-cols-3">
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">
              Kunci Server {config?.hasServerKey ? '(Tersimpan)' : ''}
            </label>
            <PasswordInput
              value={serverKey}
              onChange={(e) => setServerKey(e.target.value)}
              placeholder={config?.maskedServerKey || 'Masukkan kunci server baru'}
              className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs outline-none focus:border-primary"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">
              Kunci Klien {config?.hasClientKey ? '(Tersimpan)' : ''}
            </label>
            <PasswordInput
              value={clientKey}
              onChange={(e) => setClientKey(e.target.value)}
              placeholder={config?.maskedClientKey || 'Opsional'}
              className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs outline-none focus:border-primary"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">
              Kunci Verifikasi Callback {config?.hasWebhookSecret ? '(Tersimpan)' : ''}
            </label>
            <PasswordInput
              value={webhookSecret}
              onChange={(e) => setWebhookSecret(e.target.value)}
              placeholder={config?.maskedWebhookSecret || 'Masukkan rahasia verifikasi'}
              className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs outline-none focus:border-primary"
            />
          </div>
        </div>

        <div className="mt-5 rounded-xl border border-slate-200/80 bg-slate-50 p-4">
          <div className="mb-1.5 flex items-center gap-1.5 text-xs font-semibold text-slate-700">
            <ShieldCheck className="h-4 w-4 text-emerald-600" strokeWidth={1.75} />
            Alamat Notifikasi Pembayaran (Salin ke Dashboard {provider.toUpperCase()})
          </div>
          <CopyableKeyChip
            value={webhookUrl}
            masked={false}
            onCopied={() => toast('Alamat notifikasi pembayaran disalin!', 'success')}
          />
          <p className="mt-2 text-[11px] text-slate-500">
            Kosongkan kolom kunci di atas bila Anda tidak ingin mengganti kunci yang sudah tersimpan.
          </p>
        </div>
      </div>

      {/* Automation & SYSPRO ERP Card */}
      <div className="rounded-xl border border-slate-200/80 bg-white p-6 shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
        <div className="flex items-center gap-3 border-b border-slate-200/80 pb-4">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-blue-50 text-blue-600">
            <RefreshCw className="h-5 w-5" strokeWidth={1.75} />
          </div>
          <div>
            <h3 className="font-heading text-sm font-bold text-slate-900">
              Otomasi Pesanan &amp; Sinkronisasi Katalog SYSPRO
            </h3>
            <p className="text-xs text-slate-500">
              Atur batas waktu pembayaran otomatis, pengingat keranjang tertinggal, dan jadwal tarik stok/harga dari ERP.
            </p>
          </div>
        </div>

        <div className="mt-5 grid gap-4 sm:grid-cols-3">
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">
              Batas Waktu Bayar (menit)
            </label>
            <input
              type="number"
              min={5}
              value={defaultExpiryMinutes}
              onChange={(e) => setDefaultExpiryMinutes(Number(e.target.value) || 5)}
              className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm tabular-nums outline-none focus:border-primary"
            />
            <p className="mt-1 text-[10px] text-slate-400">
              Pesanan belum dibayar melewati batas ini otomatis batal &amp; stok dikembalikan.
            </p>
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">
              Pengingat WA Belum Bayar (menit)
            </label>
            <input
              type="number"
              min={0}
              value={abandonedReminderMinutes}
              onChange={(e) => setAbandonedReminderMinutes(Math.max(0, Number(e.target.value) || 0))}
              className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm tabular-nums outline-none focus:border-primary"
            />
            <p className="mt-1 text-[10px] text-slate-400">
              Isi 0 untuk mematikan pengingat otomatis.
            </p>
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">
              Pajak Default / PPN (%)
            </label>
            <input
              type="number"
              min={0}
              max={100}
              step="0.5"
              value={defaultTaxRatePct}
              onChange={(e) => setDefaultTaxRatePct(e.target.value)}
              className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm tabular-nums outline-none focus:border-primary"
            />
            <p className="mt-1 text-[10px] text-slate-400">
              Misal: 11 untuk PPN 11%.
            </p>
          </div>
        </div>

        <div className="mt-5 space-y-3 border-t border-slate-100 pt-4 text-xs text-slate-700">
          <label className="flex cursor-pointer items-center gap-2">
            <input
              type="checkbox"
              checked={autoNotifyWa}
              onChange={(e) => setAutoNotifyWa(e.target.checked)}
              className="h-4 w-4 rounded border-slate-300 accent-primary"
            />
            <span>Kirim notifikasi otomatis ke WhatsApp saat pesanan dibuat, lunas, atau dikirim.</span>
          </label>

          <div className="flex flex-wrap items-center gap-4">
            <label className="flex cursor-pointer items-center gap-2">
              <input
                type="checkbox"
                checked={erpAutoSync}
                onChange={(e) => setErpAutoSync(e.target.checked)}
                className="h-4 w-4 rounded border-slate-300 accent-primary"
              />
              <span>Sinkronisasi otomatis katalog, harga &amp; stok dari SYSPRO ERP</span>
            </label>
            {erpAutoSync && (
              <div className="flex items-center gap-2">
                <span className="text-slate-500">Setiap</span>
                <input
                  type="number"
                  min={15}
                  value={erpSyncIntervalMinutes}
                  onChange={(e) => setErpSyncIntervalMinutes(Math.max(15, Number(e.target.value) || 60))}
                  className="w-20 rounded-lg border border-slate-200 px-2.5 py-1 text-xs tabular-nums outline-none focus:border-primary"
                />
                <span className="text-slate-500">menit</span>
              </div>
            )}
          </div>

          {config?.erpLastSyncAt && (
            <div className="rounded-lg border border-slate-200/80 bg-slate-50 px-3 py-2 text-[11px] text-slate-600">
              Sinkronisasi SYSPRO terakhir:{' '}
              <strong className="tabular-nums text-slate-800">
                {new Date(config.erpLastSyncAt).toLocaleString('id-ID')}
              </strong>
              {config.erpLastSyncSummary?.totalFetched !== undefined && (
                <span>
                  {' '}
                  — {config.erpLastSyncSummary.totalFetched} produk dibaca (
                  {config.erpLastSyncSummary.created ?? 0} baru,{' '}
                  {config.erpLastSyncSummary.updated ?? 0} diperbarui)
                </span>
              )}
            </div>
          )}
        </div>

        <div className="mt-6 flex justify-end">
          <button
            type="submit"
            disabled={saving}
            className="inline-flex items-center gap-1.5 rounded-xl bg-primary px-5 py-2.5 text-xs font-semibold text-primary-foreground hover:bg-primary-hover disabled:opacity-50"
          >
            {saving ? (
              <Loader2 className="h-4 w-4 animate-spin" strokeWidth={1.75} />
            ) : (
              <Save className="h-4 w-4" strokeWidth={1.75} />
            )}
            {saving ? 'Menyimpan...' : 'Simpan Pengaturan'}
          </button>
        </div>
      </div>
    </form>
  );
}
