'use client';

import { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  KeyRound,
  Loader2,
  Lock,
  ShieldCheck,
  UploadCloud,
} from 'lucide-react';
import { PasswordInput } from '@/components/PasswordInput';
import {
  CopyableKeyChip,
  DetailDrawer,
  SectionSkeleton,
  StatusBadge,
} from '@/components/shared';
import { useUiFeedback } from '@/components/UiFeedback';
import { apiFetch } from '@/lib/api';
import {
  generateMetaFlowKeysAction,
  getMetaFlowConfigAction,
  testMetaFlowPingAction,
  updateMetaFlowConfigAction,
  uploadMetaPublicKeyAction,
} from '../actions';
import type { MetaFlowConfig } from '../types';

export function MetaFlowsSettingsDrawer({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const { toast, confirmDialog, alertDialog } = useUiFeedback();
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [generating, setGenerating] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [testingPing, setTestingPing] = useState(false);
  const [config, setConfig] = useState<MetaFlowConfig | null>(null);

  const [wabaId, setWabaId] = useState('');
  const [phoneNumberId, setPhoneNumberId] = useState('');
  const [graphApiVersion, setGraphApiVersion] = useState('v21.0');
  const [accessToken, setAccessToken] = useState('');
  const [appSecret, setAppSecret] = useState('');
  const [isEnabled, setIsEnabled] = useState(false);

  const loadConfig = useCallback(async () => {
    setLoading(true);
    try {
      const res = await getMetaFlowConfigAction();
      let data: MetaFlowConfig;
      if (res.ok) {
        data = res.data;
      } else if (res.fallbackToClient) {
        data = await apiFetch<MetaFlowConfig>('/flows/meta-config');
      } else {
        throw new Error(res.error);
      }
      setConfig(data);
      setWabaId(data.wabaId ?? '');
      setPhoneNumberId(data.phoneNumberId ?? '');
      setGraphApiVersion(data.graphApiVersion || 'v21.0');
      setIsEnabled(data.isEnabled);
      setAccessToken('');
      setAppSecret('');
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Gagal memuat konfigurasi Meta Flows.', 'error');
    } finally {
      setLoading(false);
    }
  }, [toast]);

  useEffect(() => {
    if (open) void loadConfig();
  }, [open, loadConfig]);

  const endpointUrl =
    config && typeof window !== 'undefined'
      ? `${window.location.origin}/api/webhooks/meta-flows/${config.endpointToken}`
      : '';

  async function handleSave() {
    setSaving(true);
    try {
      const payload: Record<string, unknown> = {
        wabaId: wabaId.trim() || null,
        phoneNumberId: phoneNumberId.trim() || null,
        graphApiVersion: graphApiVersion.trim() || 'v21.0',
        isEnabled,
      };
      if (accessToken.trim()) payload.accessToken = accessToken.trim();
      if (appSecret.trim()) payload.appSecret = appSecret.trim();

      const res = await updateMetaFlowConfigAction(payload);
      let updated: MetaFlowConfig;
      if (res.ok) {
        updated = res.data;
      } else if (res.fallbackToClient) {
        updated = await apiFetch<MetaFlowConfig>('/flows/meta-config', {
          method: 'PATCH',
          body: JSON.stringify(payload),
        });
      } else {
        throw new Error(res.error);
      }
      setConfig(updated);
      setAccessToken('');
      setAppSecret('');
      toast('Konfigurasi Meta WhatsApp Flows berhasil disimpan.', 'success');
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Gagal menyimpan konfigurasi.', 'error');
    } finally {
      setSaving(false);
    }
  }

  async function handleGenerateKeys() {
    const ok = await confirmDialog({
      title: 'Buat Kunci RSA-2048 Baru',
      message:
        'Membuat pasangan kunci baru akan menggantikan kunci lama di server. Setelah itu, Anda wajib mengunggah ulang Public Key ke Meta agar Data Exchange tetap terhubung.',
      confirmLabel: 'Buat Kunci Baru',
      danger: Boolean(config?.hasPrivateKey),
    });
    if (!ok) return;

    setGenerating(true);
    try {
      const res = await generateMetaFlowKeysAction();
      let updated: MetaFlowConfig;
      if (res.ok) {
        updated = res.data;
      } else if (res.fallbackToClient) {
        updated = await apiFetch<MetaFlowConfig>('/flows/meta-config/generate-keys', {
          method: 'POST',
        });
      } else {
        throw new Error(res.error);
      }
      setConfig(updated);
      setIsEnabled(updated.isEnabled);
      toast('Kunci RSA-2048 berhasil dibuat dan disimpan terenkripsi di server.', 'success');
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Gagal membuat kunci RSA.', 'error');
    } finally {
      setGenerating(false);
    }
  }

  async function handleUploadPublicKey() {
    setUploading(true);
    try {
      const res = await uploadMetaPublicKeyAction();
      let out: { ok: boolean; uploadedAt: string };
      if (res.ok) {
        out = res.data;
      } else if (res.fallbackToClient) {
        out = await apiFetch<{ ok: boolean; uploadedAt: string }>(
          '/flows/meta-config/upload-public-key',
          { method: 'POST' },
        );
      } else {
        throw new Error(res.error);
      }
      setConfig((prev) => (prev ? { ...prev, publicKeyUploadedAt: out.uploadedAt } : prev));
      toast('Public Key berhasil diunggah ke Meta Cloud API.', 'success');
    } catch (err) {
      void alertDialog({
        title: 'Gagal Upload Public Key',
        message: err instanceof Error ? err.message : 'Meta Graph API menolak permintaan.',
        variant: 'error',
      });
    } finally {
      setUploading(false);
    }
  }

  async function handleTestPing() {
    setTestingPing(true);
    try {
      const res = await testMetaFlowPingAction();
      let out: { ok: boolean; latencyMs: number; status: string; message: string };
      if (res.ok) {
        out = res.data;
      } else if (res.fallbackToClient) {
        out = await apiFetch<{ ok: boolean; latencyMs: number; status: string; message: string }>(
          '/flows/meta-config/test-ping',
          { method: 'POST' },
        );
      } else {
        throw new Error(res.error);
      }
      void alertDialog({
        title: out.ok ? 'Uji Enkripsi Berhasil' : 'Uji Enkripsi Gagal',
        message: out.message,
        variant: out.ok ? 'success' : 'error',
      });
      await loadConfig();
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Gagal menjalankan uji ping enkripsi.', 'error');
    } finally {
      setTestingPing(false);
    }
  }

  return (
    <DetailDrawer
      open={open}
      onOpenChange={onOpenChange}
      title="Enkripsi & Meta Graph API"
      description="Atur kunci RSA-2048, signature HMAC-SHA256, dan koneksi sinkronisasi resmi Meta WhatsApp Flows."
      className="sm:max-w-xl"
    >
      {loading || !config ? (
        <SectionSkeleton variant="list" rows={5} />
      ) : (
        <div className="space-y-5">
          {/* Status summary */}
          <div className="flex flex-wrap items-center gap-2 rounded-xl border border-slate-200/80 bg-slate-50/70 p-3.5 text-xs">
            <StatusBadge tone={config.isEnabled && config.hasPrivateKey ? 'emerald' : 'amber'} dot>
              {config.isEnabled && config.hasPrivateKey
                ? 'Enkripsi Aktif'
                : 'Belum Lengkap'}
            </StatusBadge>
            <StatusBadge tone={config.hasAppSecret ? 'emerald' : 'slate'} dot={false}>
              HMAC Signature: {config.hasAppSecret ? 'Aktif' : 'Belum Diset'}
            </StatusBadge>
            <StatusBadge tone={config.publicKeyUploadedAt ? 'sky' : 'slate'} dot={false}>
              Public Key Meta: {config.publicKeyUploadedAt ? 'Terunggah' : 'Belum'}
            </StatusBadge>
          </div>

          {/* Endpoint URL */}
          <div className="space-y-2 rounded-xl border border-slate-200/80 bg-white p-4">
            <div className="flex items-center gap-2 text-xs font-semibold text-slate-900">
              <ShieldCheck className="h-4 w-4 text-primary" strokeWidth={1.75} />
              URL Endpoint Data Exchange (Server-Only Proxy)
            </div>
            <p className="text-[11px] text-slate-500">
              Tempel URL ini pada kolom <strong>Endpoint URI</strong> di Meta WhatsApp Manager.
              Signature dan dekripsi diproses aman di server.
            </p>
            <CopyableKeyChip
              value={endpointUrl}
              masked={false}
              onCopied={() => toast('Berhasil disalin!', 'success')}
              className="w-full justify-between py-2"
            />
          </div>

          {/* RSA Keypair management */}
          <div className="space-y-3 rounded-xl border border-slate-200/80 bg-white p-4">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs font-semibold text-slate-900">
                <KeyRound className="h-4 w-4 text-primary" strokeWidth={1.75} />
                Pasangan Kunci RSA-2048 (Enkripsi Data Exchange)
              </div>
              {config.hasPrivateKey && (
                <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-semibold text-emerald-700 ring-1 ring-emerald-600/15">
                  Private Key Aman (AES-256-GCM)
                </span>
              )}
            </div>

            <p className="text-[11px] text-slate-500">
              Kunci privat tidak pernah dikirim ke browser. Seluruh dekripsi RSA-OAEP + AES-128-GCM
              dilakukan di backend API.
            </p>

            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={handleGenerateKeys}
                disabled={generating}
                className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-primary px-3 text-xs font-semibold text-primary-foreground hover:bg-primary-hover disabled:opacity-50"
              >
                {generating ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" strokeWidth={1.75} />
                ) : (
                  <KeyRound className="h-3.5 w-3.5" strokeWidth={1.75} />
                )}
                {config.hasPrivateKey ? 'Putar Kunci RSA Baru' : 'Buat Kunci RSA-2048'}
              </button>

              <button
                type="button"
                onClick={handleUploadPublicKey}
                disabled={uploading || !config.publicKeyPem}
                className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
              >
                {uploading ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" strokeWidth={1.75} />
                ) : (
                  <UploadCloud className="h-3.5 w-3.5" strokeWidth={1.75} />
                )}
                Upload Public Key ke Meta
              </button>

              <button
                type="button"
                onClick={handleTestPing}
                disabled={testingPing || !config.hasPrivateKey}
                className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
              >
                {testingPing ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" strokeWidth={1.75} />
                ) : (
                  <Activity className="h-3.5 w-3.5" strokeWidth={1.75} />
                )}
                Uji Ping Enkripsi
              </button>
            </div>

            {config.publicKeyPem && (
              <div className="space-y-1">
                <div className="text-[11px] font-medium text-slate-600">
                  Pratinjau Public Key (aman dibagikan ke Meta)
                </div>
                <textarea
                  readOnly
                  rows={4}
                  value={config.publicKeyPem}
                  className="w-full rounded-lg border border-slate-200 bg-slate-50 p-2 font-mono text-[10px] text-slate-700"
                />
              </div>
            )}

            {config.lastPingAt && (
              <p className="text-[11px] text-slate-500 tabular-nums">
                Ping enkripsi terakhir berhasil:{' '}
                {new Date(config.lastPingAt).toLocaleString('id-ID')}
              </p>
            )}
          </div>

          {/* Meta Graph API credentials */}
          <div className="space-y-3 rounded-xl border border-slate-200/80 bg-white p-4">
            <div className="flex items-center gap-2 text-xs font-semibold text-slate-900">
              <Lock className="h-4 w-4 text-primary" strokeWidth={1.75} />
              Kredensial Meta Business Cloud API
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-[11px] font-semibold text-slate-600">
                  WABA ID
                </label>
                <input
                  value={wabaId}
                  onChange={(e) => setWabaId(e.target.value)}
                  placeholder="Contoh: 109876543210123"
                  className="h-9 w-full rounded-lg border border-slate-200 px-3 text-xs tabular-nums focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/20"
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] font-semibold text-slate-600">
                  Phone Number ID
                </label>
                <input
                  value={phoneNumberId}
                  onChange={(e) => setPhoneNumberId(e.target.value)}
                  placeholder="Contoh: 112233445566778"
                  className="h-9 w-full rounded-lg border border-slate-200 px-3 text-xs tabular-nums focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/20"
                />
              </div>
            </div>

            <div>
              <label className="mb-1 block text-[11px] font-semibold text-slate-600">
                Meta System User Access Token {config.hasAccessToken ? '(Tersimpan)' : ''}
              </label>
              <PasswordInput
                value={accessToken}
                onChange={(e) => setAccessToken(e.target.value)}
                placeholder={
                  config.hasAccessToken
                    ? 'Isi hanya jika ingin mengganti token tersimpan...'
                    : 'EAAGm0PX4ZCps...'
                }
                className="h-9 w-full rounded-lg border border-slate-200 px-3 text-xs focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/20"
              />
            </div>

            <div>
              <label className="mb-1 block text-[11px] font-semibold text-slate-600">
                Meta App Secret (untuk verifikasi X-Hub-Signature-256){' '}
                {config.hasAppSecret ? '(Tersimpan)' : ''}
              </label>
              <PasswordInput
                value={appSecret}
                onChange={(e) => setAppSecret(e.target.value)}
                placeholder={
                  config.hasAppSecret
                    ? 'Isi hanya jika ingin mengganti App Secret...'
                    : 'Masukkan App Secret dari Meta Developers...'
                }
                className="h-9 w-full rounded-lg border border-slate-200 px-3 text-xs focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/20"
              />
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-[11px] font-semibold text-slate-600">
                  Versi Graph API
                </label>
                <input
                  value={graphApiVersion}
                  onChange={(e) => setGraphApiVersion(e.target.value)}
                  placeholder="v21.0"
                  className="h-9 w-full rounded-lg border border-slate-200 px-3 text-xs focus:border-primary focus:outline-none"
                />
              </div>
              <div className="flex items-end pb-2">
                <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-medium text-slate-800">
                  <input
                    type="checkbox"
                    checked={isEnabled}
                    onChange={(e) => setIsEnabled(e.target.checked)}
                    className="h-4 w-4 rounded border-slate-300 accent-primary"
                  />
                  Aktifkan endpoint Data Exchange
                </label>
              </div>
            </div>

            <button
              type="button"
              onClick={handleSave}
              disabled={saving}
              className="inline-flex h-9 w-full items-center justify-center rounded-lg bg-primary text-xs font-semibold text-primary-foreground transition hover:bg-primary-hover disabled:opacity-50"
            >
              {saving ? 'Menyimpan...' : 'Simpan Pengaturan Meta Flows'}
            </button>
          </div>
        </div>
      )}
    </DetailDrawer>
  );
}
