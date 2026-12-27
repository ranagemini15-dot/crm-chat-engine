'use client';

import { useCallback, useEffect, useState } from 'react';
import {
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Cloud,
  Database,
  Globe,
  HardDrive,
  Info,
  Loader2,
  PlugZap,
  Save,
  Server,
  ShieldCheck,
  Sparkles,
  XCircle,
} from 'lucide-react';
import { PasswordInput } from '@/components/PasswordInput';
import { SectionSkeleton } from '@/components/shared';
import { useUiFeedback } from '@/components/UiFeedback';
import { apiFetch } from '@/lib/api';

export type MediaStorageProvider =
  | 'local'
  | 'minio'
  | 'rustfs'
  | 'gcs'
  | 'aws_s3'
  | 'cloudflare_r2'
  | 's3_custom';

interface MediaStoragePreset {
  id: MediaStorageProvider;
  label: string;
  shortLabel: string;
  description: string;
  defaultEndpoint: string;
  defaultRegion: string;
  defaultForcePathStyle: boolean;
  requiresEndpoint: boolean;
  requiresCredentials: boolean;
  endpointPlaceholder: string;
  bucketPlaceholder: string;
  accessKeyLabel: string;
  secretKeyLabel: string;
  helpHint: string;
}

interface MediaStoragePublicView {
  provider: MediaStorageProvider;
  endpoint: string;
  region: string;
  bucket: string;
  forcePathStyle: boolean;
  publicBaseUrl: string;
  keyPrefix: string;
  fallbackToLocal: boolean;
  hasCredentials: boolean;
  accessKeyMasked: string | null;
  lastTestedAt: string | null;
  lastTestStatus: 'ok' | 'error' | null;
  lastTestMessage: string | null;
  lastTestLatencyMs: number | null;
  updatedAt: string | null;
  envMinioDetected: boolean;
  envMinioEndpoint: string | null;
  envMinioBucket: string | null;
  presets: MediaStoragePreset[];
}

interface MediaStorageTestResult {
  ok: boolean;
  provider: MediaStorageProvider;
  latencyMs: number;
  message: string;
  detail?: string;
}

function getProviderIcon(provider: MediaStorageProvider) {
  switch (provider) {
    case 'minio':
      return Server;
    case 'rustfs':
      return Database;
    case 'gcs':
    case 'cloudflare_r2':
    case 'aws_s3':
      return Cloud;
    case 's3_custom':
      return Globe;
    case 'local':
    default:
      return HardDrive;
  }
}

export function MediaStorageSettings({ embedded = false }: { embedded?: boolean }) {
  const { toast, confirmDialog, alertDialog } = useUiFeedback();
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [saved, setSaved] = useState<MediaStoragePublicView | null>(null);

  const [provider, setProvider] = useState<MediaStorageProvider>('local');
  const [endpoint, setEndpoint] = useState('');
  const [region, setRegion] = useState('us-east-1');
  const [bucket, setBucket] = useState('');
  const [forcePathStyle, setForcePathStyle] = useState(true);
  const [publicBaseUrl, setPublicBaseUrl] = useState('');
  const [keyPrefix, setKeyPrefix] = useState('');
  const [fallbackToLocal, setFallbackToLocal] = useState(true);

  const [accessKeyId, setAccessKeyId] = useState('');
  const [secretAccessKey, setSecretAccessKey] = useState('');
  const [useEnvMinio, setUseEnvMinio] = useState(false);

  const [showAdvanced, setShowAdvanced] = useState(false);
  const [testing, setTesting] = useState(false);
  const [saving, setSaving] = useState(false);
  const [testResult, setTestResult] = useState<MediaStorageTestResult | null>(null);

  const applyView = useCallback((view: MediaStoragePublicView) => {
    setSaved(view);
    setProvider(view.provider);
    setEndpoint(view.endpoint);
    setRegion(view.region || 'us-east-1');
    setBucket(view.bucket);
    setForcePathStyle(view.forcePathStyle);
    setPublicBaseUrl(view.publicBaseUrl);
    setKeyPrefix(view.keyPrefix);
    setFallbackToLocal(view.fallbackToLocal);
    setAccessKeyId('');
    setSecretAccessKey('');
    setUseEnvMinio(false);
  }, []);

  const loadSettings = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const data = await apiFetch<MediaStoragePublicView>('/super-admin/storage');
      applyView(data);
    } catch (err) {
      setLoadError(
        err instanceof Error
          ? err.message
          : 'Gagal memuat pengaturan penyimpanan media.',
      );
    } finally {
      setLoading(false);
    }
  }, [applyView]);

  useEffect(() => {
    void loadSettings();
  }, [loadSettings]);

  const presets = saved?.presets ?? [];
  const activePreset = presets.find((p) => p.id === provider) ?? presets[0];
  const savedPreset = presets.find((p) => p.id === saved?.provider);

  const handleSelectProvider = (next: MediaStoragePreset) => {
    setProvider(next.id);
    setTestResult(null);
    setUseEnvMinio(false);
    setAccessKeyId('');
    setSecretAccessKey('');

    if (saved && saved.provider === next.id) {
      setEndpoint(saved.endpoint);
      setRegion(saved.region || next.defaultRegion);
      setBucket(saved.bucket);
      setForcePathStyle(saved.forcePathStyle);
      setPublicBaseUrl(saved.publicBaseUrl);
      setKeyPrefix(saved.keyPrefix);
      return;
    }

    if (next.id === 'minio' && saved?.envMinioDetected) {
      setEndpoint(saved.envMinioEndpoint || next.defaultEndpoint);
      setBucket(saved.envMinioBucket || next.bucketPlaceholder);
    } else {
      setEndpoint(next.defaultEndpoint);
      if (next.id === 'local') {
        setBucket('');
      } else if (!bucket) {
        setBucket('crm-media');
      }
    }
    setRegion(next.defaultRegion);
    setForcePathStyle(next.defaultForcePathStyle);
  };

  const handleAdoptEnvMinio = () => {
    if (!saved?.envMinioDetected) return;
    setProvider('minio');
    setEndpoint(saved.envMinioEndpoint || 'http://crm-minio:9000');
    setBucket(saved.envMinioBucket || 'crm-media');
    setRegion('us-east-1');
    setForcePathStyle(true);
    setAccessKeyId('');
    setSecretAccessKey('');
    setUseEnvMinio(true);
    setTestResult(null);
    toast('Kredensial MinIO bawaan server siap dipakai. Klik Uji Koneksi atau Simpan.', 'info');
  };

  const buildPayload = () => ({
    provider,
    endpoint: endpoint.trim(),
    region: region.trim(),
    bucket: bucket.trim(),
    forcePathStyle,
    publicBaseUrl: publicBaseUrl.trim(),
    keyPrefix: keyPrefix.trim(),
    fallbackToLocal,
    ...(accessKeyId.trim() ? { accessKeyId: accessKeyId.trim() } : {}),
    ...(secretAccessKey.trim() ? { secretAccessKey: secretAccessKey.trim() } : {}),
    ...(useEnvMinio ? { useEnvMinioCredentials: true } : {}),
  });

  const handleTest = async () => {
    setTesting(true);
    setTestResult(null);
    try {
      const res = await apiFetch<MediaStorageTestResult>('/super-admin/storage/test', {
        method: 'POST',
        body: JSON.stringify(buildPayload()),
      });
      setTestResult(res);
      if (res.ok) {
        toast('Uji koneksi penyimpanan berhasil!', 'success');
      } else {
        toast('Uji koneksi belum berhasil. Periksa detail pesan.', 'info');
      }
    } catch (err) {
      setTestResult({
        ok: false,
        provider,
        latencyMs: 0,
        message:
          err instanceof Error
            ? err.message
            : 'Gagal menjalankan uji koneksi penyimpanan.',
      });
    } finally {
      setTesting(false);
    }
  };

  const handleSave = async () => {
    if (provider !== 'local' && !bucket.trim()) {
      await alertDialog({
        title: 'Nama Bucket Wajib Diisi',
        message: 'Masukkan nama bucket terlebih dahulu sebelum menyimpan pengaturan penyimpanan.',
        variant: 'warning',
      });
      return;
    }

    const changingProvider = saved && saved.provider !== provider;
    if (changingProvider) {
      const confirmed = await confirmDialog({
        title: 'Ganti Penyimpanan Media Aktif?',
        message: `Penyimpanan file baru akan beralih dari ${savedPreset?.shortLabel ?? saved.provider} ke ${activePreset?.shortLabel ?? provider}. File lama tetap aman dan tetap bisa dibaca dari lokasi sebelumnya.`,
        confirmLabel: 'Ya, Ganti & Simpan',
        cancelLabel: 'Batal',
        danger: false,
      });
      if (!confirmed) return;
    }

    setSaving(true);
    try {
      const updated = await apiFetch<MediaStoragePublicView>('/super-admin/storage', {
        method: 'PATCH',
        body: JSON.stringify(buildPayload()),
      });
      applyView(updated);
      toast('Pengaturan penyimpanan media berhasil disimpan!', 'success');
    } catch (err) {
      await alertDialog({
        title: 'Gagal Menyimpan Pengaturan',
        message:
          err instanceof Error
            ? err.message
            : 'Periksa kembali alamat server, nama bucket, dan kunci akses Anda.',
        variant: 'error',
      });
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return <SectionSkeleton variant="cards" rows={3} />;
  }

  if (loadError || !saved) {
    return (
      <div className="rounded-xl border border-rose-200 bg-rose-50/70 p-6 text-sm text-rose-700 dark:border-rose-900/60 dark:bg-rose-950/30 dark:text-rose-300">
        <p className="font-semibold">Tidak dapat memuat pengaturan penyimpanan media.</p>
        <p className="mt-1 text-xs">{loadError}</p>
        <button
          type="button"
          onClick={() => void loadSettings()}
          className="mt-4 rounded-lg bg-primary px-3.5 py-2 text-xs font-semibold text-primary-foreground hover:bg-primary-hover"
        >
          Muat Ulang
        </button>
      </div>
    );
  }

  const isCloud = provider !== 'local';
  const sameSavedProvider = saved.provider === provider;

  return (
    <div className={embedded ? 'space-y-5' : 'space-y-6'}>
      {/* Active Status Summary Banner */}
      <div className="rounded-xl border border-slate-200/80 bg-white p-5 shadow-[0_1px_2px_rgba(15,23,42,0.04)] dark:border-neutral-800 dark:bg-neutral-900">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-start gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-accent text-accent-foreground">
              <HardDrive className="h-5 w-5" strokeWidth={1.75} />
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="font-heading text-sm font-bold text-slate-900 dark:text-white">
                  Penyimpanan Aktif: {savedPreset?.label ?? saved.provider}
                </h2>
                <span
                  className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[11px] font-semibold ring-1 ${
                    saved.lastTestStatus === 'ok'
                      ? 'bg-emerald-50 text-emerald-700 ring-emerald-600/15 dark:bg-emerald-950/40 dark:text-emerald-300'
                      : saved.lastTestStatus === 'error'
                        ? 'bg-rose-50 text-rose-700 ring-rose-600/15 dark:bg-rose-950/40 dark:text-rose-300'
                        : 'bg-slate-100 text-slate-600 ring-slate-300/60 dark:bg-neutral-800 dark:text-neutral-300'
                  }`}
                >
                  <span
                    className={`h-1.5 w-1.5 rounded-full ${
                      saved.lastTestStatus === 'ok'
                        ? 'bg-emerald-500'
                        : saved.lastTestStatus === 'error'
                          ? 'bg-rose-500'
                          : 'bg-slate-400'
                    }`}
                  />
                  {saved.lastTestStatus === 'ok'
                    ? 'Teruji Sehat'
                    : saved.lastTestStatus === 'error'
                      ? 'Perlu Periksa'
                      : 'Belum Diuji'}
                </span>
              </div>
              <p className="mt-1 text-xs text-slate-500 dark:text-neutral-400">
                {saved.provider === 'local'
                  ? 'Media Live Chat & Galeri Bot disimpan langsung di folder uploads/ pada server.'
                  : `Bucket "${saved.bucket || '-'}" di ${saved.endpoint || '-'}${saved.accessKeyMasked ? ` • Kunci ${saved.accessKeyMasked}` : ''}`}
                {saved.lastTestLatencyMs !== null && (
                  <span className="ml-2 font-medium tabular-nums text-slate-600 dark:text-neutral-300">
                    ({saved.lastTestLatencyMs} ms)
                  </span>
                )}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 text-[11px] text-slate-500 dark:text-neutral-400">
            <ShieldCheck className="h-4 w-4 text-emerald-600" strokeWidth={1.75} />
            <span>Kunci akses dienkripsi AES-256-GCM</span>
          </div>
        </div>
      </div>

      {/* Provider Selector Grid */}
      <div className="rounded-xl border border-slate-200/80 bg-white p-5 shadow-[0_1px_2px_rgba(15,23,42,0.04)] dark:border-neutral-800 dark:bg-neutral-900">
        <h3 className="font-heading text-sm font-bold text-slate-900 dark:text-white">
          1. Pilih Lokasi Penyimpanan Media
        </h3>
        <p className="mt-1 text-xs text-slate-500 dark:text-neutral-400">
          Anda bisa berpindah kapan saja antara MinIO, RustFS, Google Cloud Storage, Cloudflare R2, Amazon S3, atau Disk Lokal tanpa kehilangan file lama.
        </p>

        <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {presets.map((preset) => {
            const Icon = getProviderIcon(preset.id);
            const selected = provider === preset.id;
            const isCurrent = saved.provider === preset.id;
            return (
              <button
                key={preset.id}
                type="button"
                onClick={() => handleSelectProvider(preset)}
                className={`flex flex-col items-start rounded-xl border p-4 text-left transition ${
                  selected
                    ? 'border-primary bg-accent/60 ring-2 ring-primary/20'
                    : 'border-slate-200/80 bg-white hover:border-slate-300 hover:bg-slate-50/70 dark:border-neutral-800 dark:bg-neutral-900 dark:hover:bg-neutral-800/60'
                }`}
              >
                <div className="flex w-full items-center justify-between gap-2">
                  <div
                    className={`flex h-9 w-9 items-center justify-center rounded-lg ${
                      selected
                        ? 'bg-primary text-primary-foreground'
                        : 'bg-slate-100 text-slate-600 dark:bg-neutral-800 dark:text-neutral-300'
                    }`}
                  >
                    <Icon className="h-4 w-4" strokeWidth={1.75} />
                  </div>
                  {isCurrent && (
                    <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-semibold text-emerald-700 ring-1 ring-emerald-600/15">
                      Aktif
                    </span>
                  )}
                </div>
                <span className="mt-3 text-xs font-bold text-slate-900 dark:text-white">
                  {preset.label}
                </span>
                <span className="mt-1 text-[11px] leading-relaxed text-slate-500 dark:text-neutral-400">
                  {preset.description}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Configuration Form */}
      <div className="rounded-xl border border-slate-200/80 bg-white p-5 shadow-[0_1px_2px_rgba(15,23,42,0.04)] dark:border-neutral-800 dark:bg-neutral-900">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h3 className="font-heading text-sm font-bold text-slate-900 dark:text-white">
              2. Konfigurasi {activePreset?.label ?? provider}
            </h3>
            {activePreset?.helpHint && (
              <p className="mt-1 flex items-start gap-1.5 text-xs text-slate-500 dark:text-neutral-400">
                <Info className="mt-0.5 h-3.5 w-3.5 shrink-0 text-sky-600" strokeWidth={1.75} />
                <span>{activePreset.helpHint}</span>
              </p>
            )}
          </div>

          {provider === 'minio' && saved.envMinioDetected && (
            <button
              type="button"
              onClick={handleAdoptEnvMinio}
              className="inline-flex items-center gap-1.5 rounded-lg border border-primary/30 bg-accent px-3 py-1.5 text-xs font-semibold text-accent-foreground transition hover:opacity-90"
            >
              <Sparkles className="h-3.5 w-3.5" strokeWidth={1.75} />
              Pakai Kredensial MinIO Server
            </button>
          )}
        </div>

        {isCloud ? (
          <div className="mt-5 space-y-4">
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              <label className="block">
                <span className="text-xs font-semibold text-slate-700 dark:text-neutral-200">
                  Alamat Server (Endpoint URL)
                </span>
                <input
                  type="text"
                  value={endpoint}
                  onChange={(e) => setEndpoint(e.target.value)}
                  placeholder={activePreset?.endpointPlaceholder || 'https://...'}
                  className="mt-1.5 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-900 outline-none focus:border-primary focus:ring-2 focus:ring-primary/20 dark:border-neutral-700 dark:bg-neutral-950 dark:text-white"
                />
              </label>

              <div className="grid grid-cols-2 gap-3">
                <label className="block">
                  <span className="text-xs font-semibold text-slate-700 dark:text-neutral-200">
                    Nama Bucket
                  </span>
                  <input
                    type="text"
                    value={bucket}
                    onChange={(e) => setBucket(e.target.value)}
                    placeholder={activePreset?.bucketPlaceholder || 'crm-media'}
                    className="mt-1.5 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-900 outline-none focus:border-primary focus:ring-2 focus:ring-primary/20 dark:border-neutral-700 dark:bg-neutral-950 dark:text-white"
                  />
                </label>

                <label className="block">
                  <span className="text-xs font-semibold text-slate-700 dark:text-neutral-200">
                    Region
                  </span>
                  <input
                    type="text"
                    value={region}
                    onChange={(e) => setRegion(e.target.value)}
                    placeholder={activePreset?.defaultRegion || 'us-east-1'}
                    className="mt-1.5 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-900 outline-none focus:border-primary focus:ring-2 focus:ring-primary/20 dark:border-neutral-700 dark:bg-neutral-950 dark:text-white"
                  />
                </label>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              <label className="block">
                <span className="text-xs font-semibold text-slate-700 dark:text-neutral-200">
                  {activePreset?.accessKeyLabel || 'Access Key'}
                </span>
                <input
                  type="text"
                  value={accessKeyId}
                  onChange={(e) => {
                    setAccessKeyId(e.target.value);
                    setUseEnvMinio(false);
                  }}
                  placeholder={
                    useEnvMinio
                      ? 'Menggunakan kredensial MinIO server'
                      : sameSavedProvider && saved.accessKeyMasked
                        ? `Kosongkan jika tetap memakai ${saved.accessKeyMasked}`
                        : 'Masukkan Access Key'
                  }
                  className="mt-1.5 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-900 outline-none focus:border-primary focus:ring-2 focus:ring-primary/20 dark:border-neutral-700 dark:bg-neutral-950 dark:text-white"
                />
              </label>

              <label className="block">
                <span className="text-xs font-semibold text-slate-700 dark:text-neutral-200">
                  {activePreset?.secretKeyLabel || 'Secret Key'}
                </span>
                <div className="mt-1.5">
                  <PasswordInput
                    value={secretAccessKey}
                    onChange={(e) => {
                      setSecretAccessKey(e.target.value);
                      setUseEnvMinio(false);
                    }}
                    placeholder={
                      useEnvMinio
                        ? 'Otomatis diambil dari server'
                        : sameSavedProvider && saved.hasCredentials
                          ? 'Kosongkan jika tidak ingin mengubah Secret Key'
                          : 'Masukkan Secret Key'
                    }
                    className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-900 outline-none focus:border-primary focus:ring-2 focus:ring-primary/20 dark:border-neutral-700 dark:bg-neutral-950 dark:text-white"
                  />
                </div>
              </label>
            </div>

            <label className="flex items-start gap-2.5 rounded-lg border border-slate-200/80 bg-slate-50/70 p-3 dark:border-neutral-800 dark:bg-neutral-950/60">
              <input
                type="checkbox"
                checked={fallbackToLocal}
                onChange={(e) => setFallbackToLocal(e.target.checked)}
                className="mt-0.5 h-4 w-4 rounded border-slate-300 text-primary focus:ring-primary"
              />
              <span>
                <span className="block text-xs font-semibold text-slate-800 dark:text-neutral-100">
                  Simpan sementara ke Disk Lokal jika server cloud sedang gangguan
                </span>
                <span className="mt-0.5 block text-[11px] text-slate-500 dark:text-neutral-400">
                  Direkomendasikan aktif agar pengiriman foto/dokumen di Live Chat tidak gagal saat pindah server.
                </span>
              </span>
            </label>

            {/* Collapsible Advanced Settings */}
            <div className="rounded-lg border border-slate-200/80 dark:border-neutral-800">
              <button
                type="button"
                onClick={() => setShowAdvanced((prev) => !prev)}
                className="flex w-full items-center justify-between px-4 py-2.5 text-xs font-semibold text-slate-700 transition hover:bg-slate-50 dark:text-neutral-200 dark:hover:bg-neutral-800/50"
              >
                <span>Pengaturan Lanjutan</span>
                {showAdvanced ? (
                  <ChevronUp className="h-4 w-4 text-slate-400" strokeWidth={1.75} />
                ) : (
                  <ChevronDown className="h-4 w-4 text-slate-400" strokeWidth={1.75} />
                )}
              </button>

              {showAdvanced && (
                <div className="space-y-4 border-t border-slate-200/80 p-4 dark:border-neutral-800">
                  <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                    <label className="block">
                      <span className="text-xs font-semibold text-slate-700 dark:text-neutral-200">
                        Prefix Folder (Opsional)
                      </span>
                      <input
                        type="text"
                        value={keyPrefix}
                        onChange={(e) => setKeyPrefix(e.target.value)}
                        placeholder="misal: crm-prod"
                        className="mt-1.5 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-900 outline-none focus:border-primary focus:ring-2 focus:ring-primary/20 dark:border-neutral-700 dark:bg-neutral-950 dark:text-white"
                      />
                    </label>

                    <label className="block">
                      <span className="text-xs font-semibold text-slate-700 dark:text-neutral-200">
                        URL Publik / CDN (Opsional)
                      </span>
                      <input
                        type="text"
                        value={publicBaseUrl}
                        onChange={(e) => setPublicBaseUrl(e.target.value)}
                        placeholder="misal: https://cdn.domainanda.com"
                        className="mt-1.5 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-900 outline-none focus:border-primary focus:ring-2 focus:ring-primary/20 dark:border-neutral-700 dark:bg-neutral-950 dark:text-white"
                      />
                    </label>
                  </div>

                  <label className="flex items-start gap-2.5">
                    <input
                      type="checkbox"
                      checked={forcePathStyle}
                      onChange={(e) => setForcePathStyle(e.target.checked)}
                      className="mt-0.5 h-4 w-4 rounded border-slate-300 text-primary focus:ring-primary"
                    />
                    <span>
                      <span className="block text-xs font-semibold text-slate-800 dark:text-neutral-100">
                        Gunakan format alamat Path-Style
                      </span>
                      <span className="mt-0.5 block text-[11px] text-slate-500 dark:text-neutral-400">
                        Aktifkan untuk MinIO, RustFS, Cloudflare R2, dan GCS. Nonaktifkan untuk Amazon S3 standar.
                      </span>
                    </span>
                  </label>
                </div>
              )}
            </div>
          </div>
        ) : (
          <div className="mt-4 rounded-lg border border-slate-200/80 bg-slate-50/70 p-4 text-xs text-slate-600 dark:border-neutral-800 dark:bg-neutral-950/60 dark:text-neutral-300">
            Seluruh file media baru akan disimpan langsung di folder <code className="rounded bg-white px-1.5 py-0.5 font-mono text-[11px] dark:bg-neutral-900">uploads/</code> di server. Pastikan folder tersebut masuk dalam backup harian Anda.
          </div>
        )}

        {/* Inline Test Result Card */}
        {testResult && (
          <div
            className={`mt-5 flex items-start gap-3 rounded-xl border p-4 text-xs ${
              testResult.ok
                ? 'border-emerald-200 bg-emerald-50/80 text-emerald-800 dark:border-emerald-900/60 dark:bg-emerald-950/30 dark:text-emerald-200'
                : 'border-rose-200 bg-rose-50/80 text-rose-800 dark:border-rose-900/60 dark:bg-rose-950/30 dark:text-rose-200'
            }`}
          >
            {testResult.ok ? (
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" strokeWidth={1.75} />
            ) : (
              <XCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-600" strokeWidth={1.75} />
            )}
            <div className="flex-1">
              <div className="flex items-center justify-between gap-2">
                <p className="font-bold">
                  {testResult.ok ? 'Uji Koneksi Berhasil' : 'Uji Koneksi Gagal'}
                </p>
                <span className="font-semibold tabular-nums opacity-80">
                  {testResult.latencyMs} ms
                </span>
              </div>
              <p className="mt-1 leading-relaxed">{testResult.message}</p>
            </div>
          </div>
        )}

        {/* Action Footer */}
        <div className="mt-6 flex flex-wrap items-center justify-end gap-3 border-t border-slate-100 pt-4 dark:border-neutral-800">
          <button
            type="button"
            disabled={testing || saving}
            onClick={() => void handleTest()}
            className="inline-flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-700 transition hover:bg-slate-50 disabled:opacity-50 dark:border-neutral-700 dark:bg-neutral-900 dark:text-neutral-200 dark:hover:bg-neutral-800"
          >
            {testing ? (
              <Loader2 className="h-4 w-4 animate-spin" strokeWidth={1.75} />
            ) : (
              <PlugZap className="h-4 w-4" strokeWidth={1.75} />
            )}
            Uji Koneksi
          </button>

          <button
            type="button"
            disabled={saving || testing}
            onClick={() => void handleSave()}
            className="inline-flex items-center gap-2 rounded-lg bg-primary px-5 py-2 text-xs font-semibold text-primary-foreground transition hover:bg-primary-hover disabled:opacity-50"
          >
            {saving ? (
              <Loader2 className="h-4 w-4 animate-spin" strokeWidth={1.75} />
            ) : (
              <Save className="h-4 w-4" strokeWidth={1.75} />
            )}
            Simpan Pengaturan
          </button>
        </div>
      </div>
    </div>
  );
}
