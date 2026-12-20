'use client';

import { useEffect, useState } from 'react';
import { CheckCircle2, Loader2, ShieldAlert, ShieldCheck } from 'lucide-react';
import { PasswordInput } from '@/components/PasswordInput';
import { useUiFeedback } from '@/components/UiFeedback';
import {
  fetchCapiConfigAction,
  updateCapiConfigAction,
  verifyCapiConfigAction,
} from '../actions';
import type { CtwaCapiConfig } from '../types';

interface CtwaCapiSettingsTabProps {
  onConfigUpdated: () => void;
}

export function CtwaCapiSettingsTab({ onConfigUpdated }: CtwaCapiSettingsTabProps) {
  const { alertDialog, toast } = useUiFeedback();
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [verifying, setVerifying] = useState(false);
  const [cfg, setCfg] = useState<CtwaCapiConfig | null>(null);

  const [datasetId, setDatasetId] = useState('');
  const [pageId, setPageId] = useState('');
  const [wabaId, setWabaId] = useState('');
  const [graphApiVersion, setGraphApiVersion] = useState('v21.0');
  const [accessToken, setAccessToken] = useState('');
  const [appSecret, setAppSecret] = useState('');
  const [testEventCode, setTestEventCode] = useState('');
  const [isEnabled, setIsEnabled] = useState(false);

  const loadConfig = async () => {
    setLoading(true);
    try {
      const res = await fetchCapiConfigAction();
      if (res.ok) {
        setCfg(res.data);
        setDatasetId(res.data.datasetId || '');
        setPageId(res.data.pageId || '');
        setWabaId(res.data.wabaId || '');
        setGraphApiVersion(res.data.graphApiVersion || 'v21.0');
        setTestEventCode(res.data.testEventCode || '');
        setIsEnabled(Boolean(res.data.isEnabled));
      } else {
        toast(res.error, 'error');
      }
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadConfig();
  }, []);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const res = await updateCapiConfigAction({
        datasetId: datasetId.trim() || null,
        pageId: pageId.trim() || null,
        wabaId: wabaId.trim() || null,
        graphApiVersion: graphApiVersion.trim() || 'v21.0',
        ...(accessToken.trim() ? { accessToken: accessToken.trim() } : {}),
        ...(appSecret.trim() ? { appSecret: appSecret.trim() } : {}),
        testEventCode: testEventCode.trim() || null,
        isEnabled,
      });
      if (!res.ok) {
        await alertDialog({ variant: 'error', title: 'Gagal Menyimpan', message: res.error });
        return;
      }
      setCfg(res.data);
      setAccessToken('');
      setAppSecret('');
      onConfigUpdated();
      toast('Pengaturan Meta CAPI disimpan secara terenkripsi.', 'success');
    } finally {
      setSaving(false);
    }
  };

  const handleVerify = async () => {
    setVerifying(true);
    try {
      const res = await verifyCapiConfigAction();
      if (!res.ok) {
        await alertDialog({ variant: 'error', title: 'Gagal Uji Koneksi', message: res.error });
        return;
      }
      await loadConfig();
      onConfigUpdated();
      await alertDialog({
        variant: res.data.ok ? 'success' : 'warning',
        title: res.data.ok ? 'Koneksi Meta CAPI Valid' : 'Koneksi Meta Perlu Perhatian',
        message: res.data.message,
      });
    } finally {
      setVerifying(false);
    }
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center rounded-xl border border-slate-200/80 bg-white p-10 text-xs text-slate-500">
        <Loader2 className="me-2 h-4 w-4 animate-spin" strokeWidth={1.75} />
        Memuat konfigurasi Meta Conversions API...
      </div>
    );
  }

  return (
    <form
      onSubmit={handleSave}
      className="rounded-xl border border-slate-200/80 bg-white p-6 shadow-[0_1px_2px_rgba(15,23,42,0.04)]"
    >
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-100 pb-4">
        <div>
          <h3 className="font-heading text-base font-bold text-slate-900">
            Integrasi Meta Conversions API (CAPI)
          </h3>
          <p className="mt-0.5 text-xs text-slate-500">
            Kredensial dienkripsi AES-256-GCM di server dan tidak pernah dikirim ulang dalam bentuk teks biasa ke browser.
            Hanya dapat diubah oleh Admin / Owner.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <span
            className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-semibold ring-1 ${
              cfg?.tokenStatus === 'valid'
                ? 'bg-emerald-50 text-emerald-700 ring-emerald-600/15'
                : cfg?.tokenStatus === 'expired'
                  ? 'bg-rose-50 text-rose-700 ring-rose-600/15'
                  : 'bg-slate-100 text-slate-600 ring-slate-600/10'
            }`}
          >
            {cfg?.tokenStatus === 'valid' ? (
              <CheckCircle2 className="h-3.5 w-3.5" strokeWidth={1.75} />
            ) : (
              <ShieldAlert className="h-3.5 w-3.5" strokeWidth={1.75} />
            )}
            {cfg?.tokenStatus === 'valid'
              ? 'Token Valid'
              : cfg?.tokenStatus === 'expired'
                ? 'Token Kedaluwarsa'
                : cfg?.tokenStatus === 'error'
                  ? 'Perlu Cek'
                  : 'Belum Dikonfigurasi'}
          </span>
          <button
            type="button"
            disabled={verifying}
            onClick={() => void handleVerify()}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
          >
            <ShieldCheck className="h-3.5 w-3.5" strokeWidth={1.75} />
            {verifying ? 'Menguji...' : 'Uji Koneksi Meta'}
          </button>
        </div>
      </div>

      {cfg?.tokenLastError && (
        <div className="mt-4 rounded-xl border border-amber-200 bg-amber-50 px-4 py-2.5 text-xs text-amber-800">
          {cfg.tokenLastError}
        </div>
      )}

      <div className="mt-5 grid grid-cols-1 gap-4 text-xs md:grid-cols-2">
        <div>
          <label className="mb-1 block font-semibold text-slate-700">Dataset / Pixel ID</label>
          <input
            value={datasetId}
            onChange={(e) => setDatasetId(e.target.value)}
            placeholder="Contoh: 123456789012345"
            className="w-full rounded-xl border border-slate-200 px-3 py-2 font-mono text-xs"
          />
        </div>
        <div>
          <label className="mb-1 block font-semibold text-slate-700">
            Facebook Page ID (untuk CTWA)
          </label>
          <input
            value={pageId}
            onChange={(e) => setPageId(e.target.value)}
            placeholder="Contoh: 109876543210987"
            className="w-full rounded-xl border border-slate-200 px-3 py-2 font-mono text-xs"
          />
        </div>
        <div>
          <label className="mb-1 block font-semibold text-slate-700">
            WhatsApp Business Account ID (Opsional)
          </label>
          <input
            value={wabaId}
            onChange={(e) => setWabaId(e.target.value)}
            placeholder="Opsional"
            className="w-full rounded-xl border border-slate-200 px-3 py-2 font-mono text-xs"
          />
        </div>
        <div>
          <label className="mb-1 block font-semibold text-slate-700">Versi Meta Graph API</label>
          <input
            value={graphApiVersion}
            onChange={(e) => setGraphApiVersion(e.target.value)}
            placeholder="v21.0"
            className="w-full rounded-xl border border-slate-200 px-3 py-2 font-mono text-xs"
          />
        </div>
        <div>
          <label className="mb-1 block font-semibold text-slate-700">
            Meta Access Token{' '}
            {cfg?.hasAccessToken && (
              <span className="font-normal text-emerald-700">
                (Tersimpan: {cfg.maskedAccessToken})
              </span>
            )}
          </label>
          <PasswordInput
            autoComplete="new-password"
            value={accessToken}
            onChange={(e) => setAccessToken(e.target.value)}
            placeholder={
              cfg?.hasAccessToken
                ? 'Kosongkan jika tidak ingin mengganti token'
                : 'EAAG... (System User Token)'
            }
            className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs"
          />
        </div>
        <div>
          <label className="mb-1 block font-semibold text-slate-700">
            Meta App Secret (Opsional — untuk keamanan HMAC){' '}
            {cfg?.hasAppSecret && (
              <span className="font-normal text-emerald-700">
                (Tersimpan: {cfg.maskedAppSecret})
              </span>
            )}
          </label>
          <PasswordInput
            autoComplete="new-password"
            value={appSecret}
            onChange={(e) => setAppSecret(e.target.value)}
            placeholder={
              cfg?.hasAppSecret
                ? 'Kosongkan jika tidak ingin mengganti secret'
                : 'App Secret dari Meta Developer'
            }
            className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs"
          />
        </div>
        <div className="md:col-span-2">
          <label className="mb-1 block font-semibold text-slate-700">
            Test Event Code (Opsional — hanya isi saat uji di Events Manager)
          </label>
          <input
            value={testEventCode}
            onChange={(e) => setTestEventCode(e.target.value)}
            placeholder="Misal: TEST12345"
            className="w-full max-w-sm rounded-xl border border-slate-200 px-3 py-2 font-mono text-xs"
          />
        </div>
      </div>

      <label className="mt-5 flex cursor-pointer items-center gap-2.5 rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 text-xs">
        <input
          type="checkbox"
          checked={isEnabled}
          onChange={(e) => setIsEnabled(e.target.checked)}
          className="h-4 w-4 rounded border-slate-300"
        />
        <span>
          <strong>Aktifkan pengiriman otomatis Meta CAPI</strong> — mengirim event{' '}
          <code>LeadSubmitted</code> &amp; <code>Purchase</code> di latar belakang (Docker Queue) setiap ada prospek CTWA dengan <code>ctwa_clid</code>.
        </span>
      </label>

      <div className="mt-5 flex justify-end">
        <button
          type="submit"
          disabled={saving}
          className="rounded-xl bg-primary px-5 py-2 text-xs font-semibold text-primary-foreground hover:bg-primary-hover disabled:opacity-50"
        >
          {saving ? 'Menyimpan...' : 'Simpan Pengaturan Meta CAPI'}
        </button>
      </div>
    </form>
  );
}
