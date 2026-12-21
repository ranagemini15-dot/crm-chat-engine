'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { AlertTriangle, Globe, Image as ImageIcon, RefreshCw, Save, Trash2, Upload } from 'lucide-react';
import { SectionSkeleton } from '@/components/shared';
import { useUiFeedback } from '@/components/UiFeedback';
import { apiFetch } from '@/lib/api';
import {
  dispatchBrandingUpdatedEvent,
  generateFaviconPreviewFromLogo,
  readFaviconFileAsDataUrl,
  readLogoFileAsDataUrl,
} from '@/lib/favicon-utils';
import type { PlatformBrandingResponse } from './types';

interface BrandingSnapshot {
  appName: string;
  appLogoUrl: string;
  appFaviconUrl: string;
  useAppLogoAsFavicon: boolean;
}

export function BrandingTab() {
  const { toast } = useUiFeedback();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const [appName, setAppName] = useState('CRMChatEngineBroadcast');
  const [appLogoUrl, setAppLogoUrl] = useState('');
  const [appFaviconUrl, setAppFaviconUrl] = useState('');
  const [useAppLogoAsFavicon, setUseAppLogoAsFavicon] = useState(false);
  const [generatedLogoFavicon64, setGeneratedLogoFavicon64] = useState('');
  const [generatedLogoFavicon32, setGeneratedLogoFavicon32] = useState('');
  const [savedSnapshot, setSavedSnapshot] = useState<BrandingSnapshot | null>(null);

  const loadBranding = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await apiFetch<PlatformBrandingResponse>('/super-admin/branding');
      const next: BrandingSnapshot = {
        appName: res.appName || 'CRMChatEngineBroadcast',
        appLogoUrl: res.appLogoUrl || '',
        appFaviconUrl: res.appFaviconUrl || '',
        useAppLogoAsFavicon: Boolean(res.useAppLogoAsFavicon),
      };
      setAppName(next.appName);
      setAppLogoUrl(next.appLogoUrl);
      setAppFaviconUrl(next.appFaviconUrl);
      setUseAppLogoAsFavicon(next.useAppLogoAsFavicon);
      setSavedSnapshot(next);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Gagal memuat pengaturan branding & favicon aplikasi.',
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadBranding();
  }, [loadBranding]);

  useEffect(() => {
    let cancelled = false;
    if (!useAppLogoAsFavicon || !appLogoUrl.trim()) {
      setGeneratedLogoFavicon64('');
      setGeneratedLogoFavicon32('');
      return;
    }
    void Promise.all([
      generateFaviconPreviewFromLogo(appLogoUrl, 64),
      generateFaviconPreviewFromLogo(appLogoUrl, 32),
    ]).then(([p64, p32]) => {
      if (cancelled) return;
      setGeneratedLogoFavicon64(p64);
      setGeneratedLogoFavicon32(p32);
    });
    return () => {
      cancelled = true;
    };
  }, [useAppLogoAsFavicon, appLogoUrl]);

  const hasUnsavedChanges = useMemo(() => {
    if (!savedSnapshot) return false;
    return (
      appName !== savedSnapshot.appName ||
      appLogoUrl !== savedSnapshot.appLogoUrl ||
      appFaviconUrl !== savedSnapshot.appFaviconUrl ||
      useAppLogoAsFavicon !== savedSnapshot.useAppLogoAsFavicon
    );
  }, [savedSnapshot, appName, appLogoUrl, appFaviconUrl, useAppLogoAsFavicon]);

  const effectivePreview = useMemo(() => {
    if (useAppLogoAsFavicon && appLogoUrl.trim()) {
      return {
        url64: generatedLogoFavicon64 || appLogoUrl.trim(),
        url32: generatedLogoFavicon32 || appLogoUrl.trim(),
        label: 'Dari Logo Aplikasi',
        badgeClass: 'bg-emerald-50 text-emerald-700 ring-1 ring-emerald-600/15',
        dotClass: 'bg-emerald-500',
      };
    }
    if (appFaviconUrl.trim()) {
      return {
        url64: appFaviconUrl.trim(),
        url32: appFaviconUrl.trim(),
        label: 'Favicon Kustom Super Admin',
        badgeClass: 'bg-sky-50 text-sky-700 ring-1 ring-sky-600/15',
        dotClass: 'bg-sky-500',
      };
    }
    return {
      url64: '/icon.svg',
      url32: '/icon.svg',
      label: 'Bawaan Sistem',
      badgeClass: 'bg-muted text-muted-foreground ring-1 ring-border',
      dotClass: 'bg-slate-400',
    };
  }, [
    useAppLogoAsFavicon,
    appLogoUrl,
    appFaviconUrl,
    generatedLogoFavicon64,
    generatedLogoFavicon32,
  ]);

  const handleUploadLogo = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const dataUrl = await readLogoFileAsDataUrl(file);
      setAppLogoUrl(dataUrl);
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Gagal memproses logo aplikasi.', 'error');
    }
  };

  const handleUploadFavicon = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const dataUrl = await readFaviconFileAsDataUrl(file);
      setAppFaviconUrl(dataUrl);
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Gagal memproses file favicon.', 'error');
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (appName.trim().length < 2) {
      toast('Nama aplikasi minimal 2 karakter.', 'error');
      return;
    }
    setSaving(true);
    try {
      const res = await apiFetch<PlatformBrandingResponse>('/super-admin/branding', {
        method: 'PATCH',
        body: JSON.stringify({
          appName: appName.trim(),
          appLogoUrl: appLogoUrl.trim(),
          appFaviconUrl: appFaviconUrl.trim(),
          useAppLogoAsFavicon,
        }),
      });
      const next: BrandingSnapshot = {
        appName: res.appName || 'CRMChatEngineBroadcast',
        appLogoUrl: res.appLogoUrl || '',
        appFaviconUrl: res.appFaviconUrl || '',
        useAppLogoAsFavicon: Boolean(res.useAppLogoAsFavicon),
      };
      setAppName(next.appName);
      setAppLogoUrl(next.appLogoUrl);
      setAppFaviconUrl(next.appFaviconUrl);
      setUseAppLogoAsFavicon(next.useAppLogoAsFavicon);
      setSavedSnapshot(next);
      dispatchBrandingUpdatedEvent();
      toast('Branding & favicon default aplikasi berhasil disimpan.', 'success');
    } catch (err) {
      toast(
        err instanceof Error ? err.message : 'Gagal menyimpan branding & favicon aplikasi.',
        'error',
      );
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return <SectionSkeleton variant="cards" rows={2} />;
  }

  if (error) {
    return (
      <div className="rounded-xl border border-rose-200 bg-rose-50 p-6 text-rose-800">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-start gap-3">
            <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0" strokeWidth={1.75} />
            <div>
              <h3 className="text-sm font-semibold">Gagal Memuat Pengaturan Branding</h3>
              <p className="mt-0.5 text-xs text-rose-700">{error}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => void loadBranding()}
            className="inline-flex items-center gap-1.5 rounded-lg bg-primary px-3.5 py-2 text-xs font-semibold text-primary-foreground transition hover:bg-primary-hover"
          >
            <RefreshCw className="h-3.5 w-3.5" strokeWidth={1.75} />
            Muat Ulang
          </button>
        </div>
      </div>
    );
  }

  const isLogoDataUrl = appLogoUrl.startsWith('data:');
  const isFaviconDataUrl = appFaviconUrl.startsWith('data:');

  return (
    <form onSubmit={handleSave} className="space-y-6">
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        {/* Card 1: Logo Aplikasi Global */}
        <div className="rounded-xl border border-border bg-card p-6 text-card-foreground shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-accent text-primary">
              <ImageIcon className="h-5 w-5" strokeWidth={1.75} />
            </div>
            <div>
              <h3 className="font-heading text-sm font-semibold text-foreground">
                Logo Aplikasi Global
              </h3>
              <p className="text-xs text-muted-foreground">
                Identitas utama platform untuk halaman masuk dan fallback logo default.
              </p>
            </div>
          </div>

          <div className="mt-5 space-y-4">
            <div>
              <label className="mb-1 block text-xs font-medium text-foreground">
                Nama Aplikasi
              </label>
              <input
                required
                minLength={2}
                value={appName}
                onChange={(e) => setAppName(e.target.value)}
                placeholder="CRMChatEngineBroadcast"
                className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm text-foreground outline-none focus:border-primary focus:ring-2 focus:ring-primary/20"
              />
            </div>

            <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-border bg-muted/40 p-5 text-center">
              {appLogoUrl ? (
                <img
                  src={appLogoUrl}
                  alt={appName || 'Logo Aplikasi'}
                  className="h-20 w-20 rounded-2xl border border-border bg-background object-contain p-1.5 shadow-sm"
                />
              ) : (
                <div className="flex h-20 w-20 items-center justify-center rounded-2xl border border-border bg-background text-muted-foreground">
                  <ImageIcon className="h-8 w-8" strokeWidth={1.5} />
                </div>
              )}

              <div className="mt-3 flex flex-wrap items-center justify-center gap-2">
                <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-border bg-background px-3 py-1.5 text-xs font-medium text-foreground transition hover:bg-muted">
                  <Upload className="h-3.5 w-3.5" strokeWidth={1.75} />
                  Upload Logo (Maks 400KB)
                  <input
                    type="file"
                    accept="image/png,image/jpeg,image/webp,image/svg+xml"
                    onChange={(e) => void handleUploadLogo(e)}
                    className="hidden"
                  />
                </label>
                {appLogoUrl && (
                  <button
                    type="button"
                    onClick={() => setAppLogoUrl('')}
                    className="inline-flex items-center gap-1 rounded-lg border border-border bg-background px-2.5 py-1.5 text-xs font-medium text-rose-600 transition hover:bg-rose-50"
                  >
                    <Trash2 className="h-3.5 w-3.5" strokeWidth={1.75} />
                    Hapus Logo
                  </button>
                )}
              </div>
              {isLogoDataUrl && (
                <p className="mt-1.5 text-[11px] font-medium text-muted-foreground">
                  Logo diunggah dari perangkat
                </p>
              )}
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-foreground">
                URL Logo Aplikasi (Opsional)
              </label>
              <input
                value={isLogoDataUrl ? '' : appLogoUrl}
                onChange={(e) => setAppLogoUrl(e.target.value)}
                placeholder={
                  isLogoDataUrl
                    ? 'Logo menggunakan file unggahan — tempel URL untuk mengganti'
                    : 'https://domainanda.com/logo.png'
                }
                className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm text-foreground outline-none focus:border-primary focus:ring-2 focus:ring-primary/20"
              />
            </div>
          </div>
        </div>

        {/* Card 2: Default Favicon Aplikasi */}
        <div className="rounded-xl border border-border bg-card p-6 text-card-foreground shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-accent text-primary">
                <Globe className="h-5 w-5" strokeWidth={1.75} />
              </div>
              <div>
                <h3 className="font-heading text-sm font-semibold text-foreground">
                  Default Favicon Aplikasi
                </h3>
                <p className="text-xs text-muted-foreground">
                  Otomatis diwarisi oleh halaman masuk dan seluruh perusahaan yang belum mengatur favicon sendiri.
                </p>
              </div>
            </div>
            <span
              className={`inline-flex shrink-0 items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-medium ${effectivePreview.badgeClass}`}
            >
              <span className={`h-1.5 w-1.5 rounded-full ${effectivePreview.dotClass}`} />
              {effectivePreview.label}
            </span>
          </div>

          <div className="mt-5 space-y-4">
            <label className="flex cursor-pointer items-start gap-3 rounded-xl border border-border bg-muted/30 p-3.5 transition hover:bg-muted/50">
              <input
                type="checkbox"
                checked={useAppLogoAsFavicon}
                onChange={(e) => setUseAppLogoAsFavicon(e.target.checked)}
                className="mt-0.5 h-4 w-4 rounded border-border text-primary accent-primary"
              />
              <div>
                <span className="block text-sm font-medium text-foreground">
                  Gunakan logo sebagai favicon
                </span>
                <span className="block text-xs text-muted-foreground">
                  Favicon default akan otomatis mengikuti Logo Aplikasi di sebelah kiri.
                </span>
              </div>
            </label>

            {useAppLogoAsFavicon && !appLogoUrl.trim() && (
              <div className="flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800">
                <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" strokeWidth={1.75} />
                <span>
                  Logo Aplikasi belum diunggah. Sementara ini favicon default akan memakai favicon kustom atau bawaan sistem.
                </span>
              </div>
            )}

            {/* Preview Tab Browser & Ukuran 32x32 / 64x64 */}
            <div className="rounded-xl border border-border bg-muted/30 p-4">
              <p className="mb-2.5 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                Preview Favicon Default Aktif
              </p>

              {/* Browser tab mockup */}
              <div className="rounded-t-lg border border-b-0 border-border bg-muted/70 px-3 pt-2">
                <div className="inline-flex max-w-[240px] items-center gap-2 rounded-t-lg border border-b-0 border-border bg-card px-3 py-1.5 text-xs font-medium text-foreground shadow-sm">
                  <img
                    src={effectivePreview.url32}
                    alt="Preview tab browser"
                    className="h-4 w-4 shrink-0 rounded-[3px] object-contain"
                  />
                  <span className="truncate">{appName || 'CRMChatEngineBroadcast'}</span>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-5 rounded-b-lg border border-border bg-background p-3.5">
                <div className="flex items-center gap-2.5">
                  <div className="flex h-10 w-10 items-center justify-center rounded-lg border border-border bg-card">
                    <img
                      src={effectivePreview.url32}
                      alt="Favicon 32x32"
                      className="h-8 w-8 object-contain"
                    />
                  </div>
                  <div>
                    <p className="text-xs font-semibold tabular-nums text-foreground">32×32 px</p>
                    <p className="text-[11px] text-muted-foreground">Tab &amp; bookmark</p>
                  </div>
                </div>
                <div className="flex items-center gap-2.5">
                  <div className="flex h-16 w-16 items-center justify-center rounded-xl border border-border bg-card">
                    <img
                      src={effectivePreview.url64}
                      alt="Favicon 64x64"
                      className="h-12 w-12 object-contain"
                    />
                  </div>
                  <div>
                    <p className="text-xs font-semibold tabular-nums text-foreground">64×64 px</p>
                    <p className="text-[11px] text-muted-foreground">Shortcut &amp; HiDPI</p>
                  </div>
                </div>
              </div>
            </div>

            {/* Manual Favicon Upload */}
            <div className={useAppLogoAsFavicon ? 'pointer-events-none opacity-50' : ''}>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label className="text-xs font-medium text-foreground">
                  Upload Default Favicon Aplikasi (.ico, .png, .svg, .webp — Maks 200KB)
                </label>
                {appFaviconUrl && !useAppLogoAsFavicon && (
                  <button
                    type="button"
                    onClick={() => setAppFaviconUrl('')}
                    className="text-[11px] font-medium text-rose-600 hover:underline"
                  >
                    Hapus Favicon
                  </button>
                )}
              </div>
              <div className="mt-2 flex flex-wrap items-center gap-2">
                <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-border bg-background px-3 py-1.5 text-xs font-medium text-foreground transition hover:bg-muted">
                  <Upload className="h-3.5 w-3.5" strokeWidth={1.75} />
                  Pilih File Favicon
                  <input
                    type="file"
                    disabled={useAppLogoAsFavicon}
                    accept=".ico,image/x-icon,image/vnd.microsoft.icon,image/png,image/jpeg,image/webp,image/svg+xml"
                    onChange={(e) => void handleUploadFavicon(e)}
                    className="hidden"
                  />
                </label>
                <input
                  disabled={useAppLogoAsFavicon}
                  value={isFaviconDataUrl ? '' : appFaviconUrl}
                  onChange={(e) => setAppFaviconUrl(e.target.value)}
                  placeholder={
                    isFaviconDataUrl
                      ? 'Favicon menggunakan file unggahan'
                      : 'https://domainanda.com/favicon.ico'
                  }
                  className="min-w-[200px] flex-1 rounded-lg border border-border bg-background px-3 py-1.5 text-xs text-foreground outline-none focus:border-primary focus:ring-2 focus:ring-primary/20"
                />
              </div>
            </div>

            {useAppLogoAsFavicon && (
              <p className="text-[11px] text-muted-foreground">
                Input upload favicon dinonaktifkan karena favicon default sedang mengikuti Logo Aplikasi.
              </p>
            )}
          </div>
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-end gap-3 rounded-xl border border-border bg-card px-5 py-3.5 shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
        {hasUnsavedChanges && (
          <span className="inline-flex items-center gap-1.5 rounded-full bg-amber-50 px-2.5 py-1 text-[11px] font-medium text-amber-700 ring-1 ring-amber-600/15">
            <span className="h-1.5 w-1.5 rounded-full bg-amber-500" />
            Perubahan belum disimpan
          </span>
        )}
        <button
          type="submit"
          disabled={saving}
          className="inline-flex items-center gap-2 rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground transition hover:bg-primary-hover disabled:opacity-50"
        >
          <Save className="h-4 w-4" strokeWidth={1.75} />
          {saving ? 'Menyimpan...' : 'Simpan Branding & Favicon'}
        </button>
      </div>
    </form>
  );
}
