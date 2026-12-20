'use client';

import { useCallback, useEffect, useState } from 'react';
import {
  Bell,
  Link2,
  RefreshCw,
  Save,
  Send,
  Settings2,
  Sliders,
  Webhook,
} from 'lucide-react';
import { CopyableKeyChip, SectionSkeleton } from '@/components/shared';
import { useUiFeedback } from '@/components/UiFeedback';
import {
  fetchLoyaltyConfigAction,
  fetchSyncLogsAction,
  testLoyaltyWebhookAction,
  triggerSysproSyncAction,
  updateLoyaltyConfigAction,
} from '../actions';
import type {
  LoyaltyProgramConfig,
  LoyaltySyncLog,
  LoyaltyTierEvaluationMode,
  LoyaltyTierRule,
} from '../types';

export function RulesAndSyncTab({
  initialConfig,
  onConfigSaved,
}: {
  initialConfig: LoyaltyProgramConfig;
  onConfigSaved: (cfg: LoyaltyProgramConfig) => void;
}) {
  const { toast, alertDialog } = useUiFeedback();
  const [saving, setSaving] = useState(false);
  const [syncingErp, setSyncingErp] = useState(false);
  const [testingWebhook, setTestingWebhook] = useState(false);
  const [logs, setLogs] = useState<LoyaltySyncLog[]>([]);
  const [logsLoading, setLogsLoading] = useState(true);

  const [isEnabled, setIsEnabled] = useState(initialConfig.isEnabled);
  const [currencyPerPoint, setCurrencyPerPoint] = useState(initialConfig.currencyPerPoint);
  const [pointsPerUnit, setPointsPerUnit] = useState(initialConfig.pointsPerUnit);
  const [minOrderAmountForPoints, setMinOrderAmountForPoints] = useState(
    initialConfig.minOrderAmountForPoints,
  );
  const [signupBonusPoints, setSignupBonusPoints] = useState(initialConfig.signupBonusPoints);
  const [birthdayBonusPoints, setBirthdayBonusPoints] = useState(initialConfig.birthdayBonusPoints);
  const [pointExpiryDays, setPointExpiryDays] = useState<string>(
    initialConfig.pointExpiryDays ? String(initialConfig.pointExpiryDays) : '',
  );
  const [tierEvaluationMode, setTierEvaluationMode] = useState<LoyaltyTierEvaluationMode>(
    initialConfig.tierEvaluationMode,
  );
  const [tiers, setTiers] = useState<LoyaltyTierRule[]>(initialConfig.tiers);

  const [notifyOnEarn, setNotifyOnEarn] = useState(initialConfig.notifyOnEarn);
  const [notifyOnTierUp, setNotifyOnTierUp] = useState(initialConfig.notifyOnTierUp);
  const [notifyOnRedeem, setNotifyOnRedeem] = useState(initialConfig.notifyOnRedeem);
  const [warn7d, setWarn7d] = useState(initialConfig.notifyExpiryWarningDays.includes(7));
  const [warn3d, setWarn3d] = useState(initialConfig.notifyExpiryWarningDays.includes(3));
  const [notifyDailyLimit, setNotifyDailyLimit] = useState(
    initialConfig.notifyDailyLimitPerContact,
  );

  const [erpAutoSync, setErpAutoSync] = useState(initialConfig.erpAutoSyncSalesOrders);
  const [erpInterval, setErpInterval] = useState(initialConfig.erpSyncIntervalMinutes);
  const [erpLookback, setErpLookback] = useState(initialConfig.erpSyncLookbackDays);
  const [erpLastSyncAt, setErpLastSyncAt] = useState(initialConfig.erpLastSyncAt);

  const [webhookEnabled, setWebhookEnabled] = useState(initialConfig.externalWebhookEnabled);
  const [webhookUrl, setWebhookUrl] = useState(initialConfig.externalWebhookUrl);
  const [webhookSecret, setWebhookSecret] = useState('');
  const [hasWebhookSecret, setHasWebhookSecret] = useState(initialConfig.hasWebhookSecret);

  const loadLogs = useCallback(async () => {
    setLogsLoading(true);
    const [logsRes, cfgRes] = await Promise.all([
      fetchSyncLogsAction(20),
      fetchLoyaltyConfigAction(),
    ]);
    setLogsLoading(false);
    if (logsRes.ok) setLogs(logsRes.data);
    if (cfgRes.ok) setErpLastSyncAt(cfgRes.data.erpLastSyncAt);
  }, []);

  useEffect(() => {
    void loadLogs();
  }, [loadLogs]);

  function updateTier(index: number, patch: Partial<LoyaltyTierRule>) {
    setTiers((prev) => prev.map((t, i) => (i === index ? { ...t, ...patch } : t)));
  }

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    const warningDays: number[] = [];
    if (warn7d) warningDays.push(7);
    if (warn3d) warningDays.push(3);

    const res = await updateLoyaltyConfigAction({
      isEnabled,
      currencyPerPoint: Math.max(100, Number(currencyPerPoint) || 10000),
      pointsPerUnit: Math.max(1, Number(pointsPerUnit) || 1),
      minOrderAmountForPoints: Math.max(0, Number(minOrderAmountForPoints) || 0),
      signupBonusPoints: Math.max(0, Number(signupBonusPoints) || 0),
      birthdayBonusPoints: Math.max(0, Number(birthdayBonusPoints) || 0),
      pointExpiryDays: pointExpiryDays.trim() ? Math.max(1, Number(pointExpiryDays)) : null,
      tierEvaluationMode,
      tiers,
      notifyOnEarn,
      notifyOnTierUp,
      notifyOnRedeem,
      notifyExpiryWarningDays: warningDays,
      notifyDailyLimitPerContact: Math.max(1, Math.min(20, Number(notifyDailyLimit) || 3)),
      erpAutoSyncSalesOrders: erpAutoSync,
      erpSyncIntervalMinutes: Math.max(15, Math.min(1440, Number(erpInterval) || 60)),
      erpSyncLookbackDays: Math.max(1, Math.min(90, Number(erpLookback) || 7)),
      externalWebhookEnabled: webhookEnabled,
      externalWebhookUrl: webhookUrl.trim() || null,
      ...(webhookSecret.trim() ? { webhookSecret: webhookSecret.trim() } : {}),
    });

    setSaving(false);
    if (!res.ok) {
      await alertDialog({
        title: 'Gagal Menyimpan Pengaturan',
        message: res.error,
        variant: 'error',
      });
      return;
    }

    setWebhookSecret('');
    setHasWebhookSecret(res.data.hasWebhookSecret);
    setErpLastSyncAt(res.data.erpLastSyncAt);
    onConfigSaved(res.data);
    toast('Pengaturan aturan Loyalty & sinkronisasi berhasil disimpan!', 'success');
  }

  async function handleTriggerSyspro() {
    setSyncingErp(true);
    const res = await triggerSysproSyncAction();
    setSyncingErp(false);
    if (!res.ok) {
      toast(res.error, 'error');
      return;
    }
    toast(res.data.message, 'success');
    window.setTimeout(() => void loadLogs(), 2500);
  }

  async function handleTestWebhook() {
    setTestingWebhook(true);
    const res = await testLoyaltyWebhookAction();
    setTestingWebhook(false);
    if (!res.ok) {
      await alertDialog({
        title: 'Uji Kirim Webhook Gagal',
        message: res.error,
        variant: 'error',
      });
      return;
    }
    if (res.data.skipped) {
      await alertDialog({
        title: 'Webhook Belum Aktif',
        message: res.data.reason || 'Silakan aktifkan dan simpan URL Webhook terlebih dahulu.',
        variant: 'warning',
      });
      return;
    }
    toast(`Uji webhook berhasil terkirim (HTTP ${res.data.httpStatus ?? 200})!`, 'success');
    await loadLogs();
  }

  const posEndpoints = [
    { label: 'Cek Poin & Tier Member', method: 'GET', path: '/api/v1/external/loyalty/members/lookup?phone=628...' },
    { label: 'Tambah Poin Transaksi POS', method: 'POST', path: '/api/v1/external/loyalty/earn' },
    { label: 'Tukar Hadiah dari Kasir', method: 'POST', path: '/api/v1/external/loyalty/redeem' },
    { label: 'Batal / Refund Poin POS', method: 'POST', path: '/api/v1/external/loyalty/reverse' },
    { label: 'Sinkronisasi Batch Member', method: 'POST', path: '/api/v1/external/loyalty/members/sync' },
  ];

  return (
    <div className="space-y-6">
      <form onSubmit={handleSave} className="space-y-6">
        {/* Earning Rules */}
        <div className="rounded-xl border border-slate-200/80 bg-white p-6 shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-4">
            <div className="flex items-center gap-2.5">
              <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-slate-100 text-primary">
                <Settings2 className="h-4 w-4" strokeWidth={1.75} />
              </div>
              <div>
                <h3 className="font-heading text-sm font-bold text-slate-900">
                  Aturan Perolehan Poin & Masa Berlaku
                </h3>
                <p className="text-xs text-slate-500">
                  Berlaku otomatis untuk pesanan Commerce lunas, POS toko fisik, dan SYSPRO ERP.
                </p>
              </div>
            </div>
            <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-semibold text-slate-700">
              <input
                type="checkbox"
                checked={isEnabled}
                onChange={(e) => setIsEnabled(e.target.checked)}
                className="rounded border-slate-300 text-primary"
              />
              Program Loyalty Aktif
            </label>
          </div>

          <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                Setiap Kelipatan Belanja (Rp)
              </label>
              <input
                type="number"
                min={100}
                value={currencyPerPoint}
                onChange={(e) => setCurrencyPerPoint(Number(e.target.value))}
                className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm tabular-nums outline-none focus:border-primary"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                Mendapat Poin Dasar
              </label>
              <input
                type="number"
                min={1}
                value={pointsPerUnit}
                onChange={(e) => setPointsPerUnit(Number(e.target.value))}
                className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm tabular-nums outline-none focus:border-primary"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                Minimum Belanja (Rp)
              </label>
              <input
                type="number"
                min={0}
                value={minOrderAmountForPoints}
                onChange={(e) => setMinOrderAmountForPoints(Number(e.target.value))}
                className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm tabular-nums outline-none focus:border-primary"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                Masa Berlaku Poin (Hari)
              </label>
              <input
                type="number"
                min={0}
                value={pointExpiryDays}
                onChange={(e) => setPointExpiryDays(e.target.value)}
                placeholder="Kosongkan = tidak hangus"
                className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm tabular-nums outline-none focus:border-primary"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                Bonus Daftar Member Baru
              </label>
              <input
                type="number"
                min={0}
                value={signupBonusPoints}
                onChange={(e) => setSignupBonusPoints(Number(e.target.value))}
                className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm tabular-nums outline-none focus:border-primary"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                Bonus Ulang Tahun (Tahunan)
              </label>
              <input
                type="number"
                min={0}
                value={birthdayBonusPoints}
                onChange={(e) => setBirthdayBonusPoints(Number(e.target.value))}
                className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm tabular-nums outline-none focus:border-primary"
              />
            </div>
          </div>
        </div>

        {/* Tier Rules */}
        <div className="rounded-xl border border-slate-200/80 bg-white p-6 shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-4">
            <div className="flex items-center gap-2.5">
              <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-slate-100 text-primary">
                <Sliders className="h-4 w-4" strokeWidth={1.75} />
              </div>
              <div>
                <h3 className="font-heading text-sm font-bold text-slate-900">
                  Level Member (Tier) & Pengali Poin
                </h3>
                <p className="text-xs text-slate-500">
                  Tier tidak pernah turun saat pelanggan menukar hadiah.
                </p>
              </div>
            </div>
            <select
              value={tierEvaluationMode}
              onChange={(e) => setTierEvaluationMode(e.target.value as LoyaltyTierEvaluationMode)}
              className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 outline-none focus:border-primary"
            >
              <option value="lifetime_points">Berdasarkan Akumulasi Poin</option>
              <option value="total_spend">Berdasarkan Total Belanja (Rp)</option>
            </select>
          </div>

          <div className="mt-4 grid grid-cols-1 gap-3 md:grid-cols-3">
            {tiers.map((tier, idx) => (
              <div key={tier.code} className="rounded-xl border border-slate-200 bg-slate-50/70 p-4 space-y-2.5">
                <div className="font-heading text-sm font-bold text-slate-900">{tier.label}</div>
                <div>
                  <label className="mb-1 block text-[11px] font-medium text-slate-500">
                    Batas Minimum ({tierEvaluationMode === 'total_spend' ? 'Rp' : 'Poin'})
                  </label>
                  <input
                    type="number"
                    min={0}
                    value={tier.minThreshold}
                    onChange={(e) => updateTier(idx, { minThreshold: Number(e.target.value) })}
                    className="w-full rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-sm tabular-nums outline-none focus:border-primary"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[11px] font-medium text-slate-500">
                    Pengali Poin (Multiplier)
                  </label>
                  <input
                    type="number"
                    step="0.05"
                    min={0.1}
                    max={10}
                    value={tier.multiplier}
                    onChange={(e) => updateTier(idx, { multiplier: Number(e.target.value) })}
                    className="w-full rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-sm tabular-nums outline-none focus:border-primary"
                  />
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* WhatsApp Notifications */}
        <div className="rounded-xl border border-slate-200/80 bg-white p-6 shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
          <div className="flex items-center gap-2.5 border-b border-slate-100 pb-4">
            <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-slate-100 text-primary">
              <Bell className="h-4 w-4" strokeWidth={1.75} />
            </div>
            <div>
              <h3 className="font-heading text-sm font-bold text-slate-900">
                Notifikasi WhatsApp Otomatis (Anti-Spam)
              </h3>
              <p className="text-xs text-slate-500">
                Otomatis melewati pelanggan yang memilih berhenti menerima promo (Opt-Out).
              </p>
            </div>
          </div>

          <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3 text-xs text-slate-700">
            <label className="flex items-center gap-2 rounded-lg border border-slate-200 p-3">
              <input type="checkbox" checked={notifyOnEarn} onChange={(e) => setNotifyOnEarn(e.target.checked)} className="rounded text-primary" />
              Kabar poin baru masuk
            </label>
            <label className="flex items-center gap-2 rounded-lg border border-slate-200 p-3">
              <input type="checkbox" checked={notifyOnTierUp} onChange={(e) => setNotifyOnTierUp(e.target.checked)} className="rounded text-primary" />
              Ucapan selamat naik tier
            </label>
            <label className="flex items-center gap-2 rounded-lg border border-slate-200 p-3">
              <input type="checkbox" checked={notifyOnRedeem} onChange={(e) => setNotifyOnRedeem(e.target.checked)} className="rounded text-primary" />
              Konfirmasi & kode voucher hadiah
            </label>
            <label className="flex items-center gap-2 rounded-lg border border-slate-200 p-3">
              <input type="checkbox" checked={warn7d} onChange={(e) => setWarn7d(e.target.checked)} className="rounded text-primary" />
              Pengingat kedaluwarsa H-7
            </label>
            <label className="flex items-center gap-2 rounded-lg border border-slate-200 p-3">
              <input type="checkbox" checked={warn3d} onChange={(e) => setWarn3d(e.target.checked)} className="rounded text-primary" />
              Pengingat kedaluwarsa H-3
            </label>
            <div className="flex items-center justify-between gap-2 rounded-lg border border-slate-200 px-3 py-2">
              <span>Batas pesan/hari/member</span>
              <input
                type="number"
                min={1}
                max={20}
                value={notifyDailyLimit}
                onChange={(e) => setNotifyDailyLimit(Number(e.target.value))}
                className="w-16 rounded border border-slate-200 px-2 py-1 text-right text-xs tabular-nums"
              />
            </div>
          </div>
        </div>

        {/* SYSPRO ERP & Outbound Webhook Sync */}
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
          <div className="rounded-xl border border-slate-200/80 bg-white p-6 shadow-[0_1px_2px_rgba(15,23,42,0.04)] space-y-4">
            <div className="flex items-center gap-2.5 border-b border-slate-100 pb-3">
              <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-slate-100 text-primary">
                <Link2 className="h-4 w-4" strokeWidth={1.75} />
              </div>
              <div>
                <h3 className="font-heading text-sm font-bold text-slate-900">
                  Sinkronisasi SYSPRO ERP
                </h3>
                <p className="text-xs text-slate-500">
                  Tarik Sales Order SYSPRO ERP secara otomatis untuk menambah poin pelanggan.
                </p>
              </div>
            </div>
            <label className="flex items-center gap-2 text-xs font-semibold text-slate-700">
              <input type="checkbox" checked={erpAutoSync} onChange={(e) => setErpAutoSync(e.target.checked)} className="rounded text-primary" />
              Aktifkan sinkronisasi otomatis di latar belakang
            </label>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="mb-1 block text-xs text-slate-600">Interval (Menit)</label>
                <input
                  type="number"
                  min={15}
                  max={1440}
                  value={erpInterval}
                  onChange={(e) => setErpInterval(Number(e.target.value))}
                  className="w-full rounded-lg border border-slate-200 px-3 py-1.5 text-sm tabular-nums"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs text-slate-600">Rentang Hari Lalu</label>
                <input
                  type="number"
                  min={1}
                  max={90}
                  value={erpLookback}
                  onChange={(e) => setErpLookback(Number(e.target.value))}
                  className="w-full rounded-lg border border-slate-200 px-3 py-1.5 text-sm tabular-nums"
                />
              </div>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
              <span className="text-[11px] text-slate-500 tabular-nums">
                Terakhir sinkron:{' '}
                {erpLastSyncAt ? new Date(erpLastSyncAt).toLocaleString('id-ID') : 'Belum pernah'}
              </span>
              <button
                type="button"
                disabled={syncingErp}
                onClick={() => void handleTriggerSyspro()}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-60"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${syncingErp ? 'animate-spin' : ''}`} strokeWidth={1.75} />
                {syncingErp ? 'Menjadwalkan...' : 'Sinkronkan Sekarang'}
              </button>
            </div>
          </div>

          <div className="rounded-xl border border-slate-200/80 bg-white p-6 shadow-[0_1px_2px_rgba(15,23,42,0.04)] space-y-4">
            <div className="flex items-center gap-2.5 border-b border-slate-100 pb-3">
              <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-slate-100 text-primary">
                <Webhook className="h-4 w-4" strokeWidth={1.75} />
              </div>
              <div>
                <h3 className="font-heading text-sm font-bold text-slate-900">
                  Kirim Perubahan ke POS / ERP (Webhook)
                </h3>
                <p className="text-xs text-slate-500">
                  Setiap poin masuk, tukar hadiah, atau naik tier otomatis dikirim real-time.
                </p>
              </div>
            </div>
            <label className="flex items-center gap-2 text-xs font-semibold text-slate-700">
              <input type="checkbox" checked={webhookEnabled} onChange={(e) => setWebhookEnabled(e.target.checked)} className="rounded text-primary" />
              Aktifkan push otomatis ke sistem luar
            </label>
            <div>
              <label className="mb-1 block text-xs text-slate-600">Alamat URL Tujuan</label>
              <input
                value={webhookUrl}
                onChange={(e) => setWebhookUrl(e.target.value)}
                placeholder="https://pos-anda.id/api/loyalty-webhook"
                className="w-full rounded-lg border border-slate-200 px-3 py-1.5 text-sm outline-none focus:border-primary"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs text-slate-600">
                Kunci Keamanan Tanda Tangan (Terenkripsi){' '}
                {hasWebhookSecret && <span className="text-emerald-700">• Sudah tersimpan</span>}
              </label>
              <input
                type="password"
                value={webhookSecret}
                onChange={(e) => setWebhookSecret(e.target.value)}
                placeholder={hasWebhookSecret ? 'Kosongkan jika tidak ingin mengganti' : 'Masukkan secret key...'}
                className="w-full rounded-lg border border-slate-200 px-3 py-1.5 text-sm outline-none focus:border-primary"
              />
            </div>
            <div className="flex justify-end">
              <button
                type="button"
                disabled={testingWebhook}
                onClick={() => void handleTestWebhook()}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-60"
              >
                <Send className="h-3.5 w-3.5" strokeWidth={1.75} />
                {testingWebhook ? 'Mengirim...' : 'Uji Kirim Webhook'}
              </button>
            </div>
          </div>
        </div>

        <div className="flex justify-end">
          <button
            type="submit"
            disabled={saving}
            className="inline-flex items-center gap-2 rounded-xl bg-primary px-5 py-2.5 text-sm font-semibold text-primary-foreground shadow-sm transition hover:bg-primary-hover disabled:opacity-60"
          >
            <Save className="h-4 w-4" strokeWidth={1.75} />
            {saving ? 'Menyimpan...' : 'Simpan Semua Pengaturan'}
          </button>
        </div>
      </form>

      {/* Copy-Paste Integration Guide for POS */}
      <div className="rounded-xl border border-slate-200/80 bg-white p-6 shadow-[0_1px_2px_rgba(15,23,42,0.04)] space-y-3">
        <h3 className="font-heading text-sm font-bold text-slate-900">
          Panduan Koneksi POS Toko Fisik (1-Klik Salin)
        </h3>
        <p className="text-xs text-slate-500">
          Gunakan <strong>Kunci Koneksi POS/ERP</strong> pada header <code>X-API-Key</code> atau{' '}
          <code>X-Number-Key</code> serta sertakan <code>Idempotency-Key</code> unik di setiap transaksi
          agar poin tidak pernah tercatat dua kali.
        </p>
        <div className="grid grid-cols-1 gap-2 md:grid-cols-2">
          {posEndpoints.map((ep) => (
            <div
              key={ep.path}
              className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 bg-slate-50/70 px-3 py-2"
            >
              <div>
                <div className="text-xs font-semibold text-slate-800">{ep.label}</div>
                <div className="text-[10px] text-slate-500">{ep.method}</div>
              </div>
              <CopyableKeyChip
                value={ep.path}
                masked={false}
                onCopied={() => toast('Alamat koneksi berhasil disalin!', 'success')}
              />
            </div>
          ))}
        </div>
      </div>

      {/* Sync Audit Logs */}
      <div className="overflow-hidden rounded-xl border border-slate-200/80 bg-white shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
        <div className="flex items-center justify-between border-b border-slate-100 px-5 py-3.5">
          <h3 className="font-heading text-sm font-bold text-slate-900">
            Riwayat Sinkronisasi POS & SYSPRO Terbaru
          </h3>
          <button
            type="button"
            onClick={() => void loadLogs()}
            className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1 text-xs font-medium text-slate-600 hover:bg-slate-50"
          >
            <RefreshCw className="h-3.5 w-3.5" strokeWidth={1.75} />
            Muat Ulang
          </button>
        </div>
        {logsLoading ? (
          <div className="p-4">
            <SectionSkeleton variant="table" rows={3} />
          </div>
        ) : logs.length === 0 ? (
          <div className="p-6 text-center text-xs text-slate-400">
            Belum ada riwayat sinkronisasi eksternal.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-100 bg-slate-50/70 font-semibold text-slate-500">
                <tr>
                  <th className="px-5 py-2.5">Waktu</th>
                  <th className="px-4 py-2.5">Arah</th>
                  <th className="px-4 py-2.5">Sistem</th>
                  <th className="px-4 py-2.5">Kejadian</th>
                  <th className="px-4 py-2.5">Status</th>
                  <th className="px-5 py-2.5">Keterangan</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {logs.map((log) => (
                  <tr key={log.id} className="hover:bg-slate-50/80">
                    <td className="whitespace-nowrap px-5 py-2.5 text-slate-500 tabular-nums">
                      {new Date(log.createdAt).toLocaleString('id-ID')}
                    </td>
                    <td className="px-4 py-2.5 font-medium text-slate-700">
                      {log.direction === 'inbound' ? 'Masuk' : 'Keluar'}
                    </td>
                    <td className="px-4 py-2.5 uppercase text-slate-600">{log.systemType}</td>
                    <td className="px-4 py-2.5 text-slate-700">{log.eventType}</td>
                    <td className="px-4 py-2.5">
                      <span
                        className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                          log.status === 'success'
                            ? 'bg-emerald-50 text-emerald-700 ring-1 ring-emerald-600/15'
                            : 'bg-rose-50 text-rose-700 ring-1 ring-rose-600/15'
                        }`}
                      >
                        {log.status === 'success' ? 'Berhasil' : 'Gagal'}
                      </span>
                    </td>
                    <td className="max-w-xs truncate px-5 py-2.5 text-slate-500">
                      {log.errorMessage || log.referenceCode || '-'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
