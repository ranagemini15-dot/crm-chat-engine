'use client';

import { useEffect, useMemo, useState } from 'react';
import { AlertTriangle, Building2, Globe, Save, Upload } from 'lucide-react';
import { CopyableKeyChip } from '@/components/shared';
import { useUiFeedback } from '@/components/UiFeedback';
import { apiFetch } from '@/lib/api';
import {
  dispatchBrandingUpdatedEvent,
  generateFaviconPreviewFromLogo,
  readFaviconFileAsDataUrl,
  readLogoFileAsDataUrl,
} from '@/lib/favicon-utils';
import type { SettingsResponse } from './types';

interface CompanyProfileCardProps {
  shortId?: string;
  initialProfile?: SettingsResponse['companyProfile'];
  platformBranding?: SettingsResponse['platformBranding'];
  fallbackName?: string;
  onSaved?: (res: SettingsResponse) => void;
}

interface ProfileSnapshot {
  companyName: string;
  logoUrl: string;
  faviconUrl: string;
  useLogoAsFavicon: boolean;
  companyPhone: string;
  companyWebsite: string;
  companyAddress: string;
  escalationWaPhone: string;
  salesWaPhone: string;
}

export function CompanyProfileCard({
  shortId,
  initialProfile,
  platformBranding,
  fallbackName,
  onSaved,
}: CompanyProfileCardProps) {
  const { toast } = useUiFeedback();
  const [companyName, setCompanyName] = useState('');
  const [logoUrl, setLogoUrl] = useState('');
  const [faviconUrl, setFaviconUrl] = useState('');
  const [useLogoAsFavicon, setUseLogoAsFavicon] = useState(false);
  const [logoFaviconPreview, setLogoFaviconPreview] = useState('');
  const [companyPhone, setCompanyPhone] = useState('');
  const [companyWebsite, setCompanyWebsite] = useState('');
  const [companyAddress, setCompanyAddress] = useState('');
  const [escalationWaPhone, setEscalationWaPhone] = useState('');
  const [salesWaPhone, setSalesWaPhone] = useState('');
  const [savedSnapshot, setSavedSnapshot] = useState<ProfileSnapshot | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    const next: ProfileSnapshot = initialProfile
      ? {
          companyName: initialProfile.name || fallbackName || '',
          logoUrl: initialProfile.logoUrl || '',
          faviconUrl: initialProfile.faviconUrl || '',
          useLogoAsFavicon: Boolean(initialProfile.useLogoAsFavicon),
          companyPhone: initialProfile.phone || '',
          companyWebsite: initialProfile.website || '',
          companyAddress: initialProfile.address || '',
          escalationWaPhone: initialProfile.escalationWaPhone || '',
          salesWaPhone: initialProfile.salesWaPhone || '',
        }
      : {
          companyName: fallbackName || '',
          logoUrl: '',
          faviconUrl: '',
          useLogoAsFavicon: false,
          companyPhone: '',
          companyWebsite: '',
          companyAddress: '',
          escalationWaPhone: '',
          salesWaPhone: '',
        };
    setCompanyName(next.companyName);
    setLogoUrl(next.logoUrl);
    setFaviconUrl(next.faviconUrl);
    setUseLogoAsFavicon(next.useLogoAsFavicon);
    setCompanyPhone(next.companyPhone);
    setCompanyWebsite(next.companyWebsite);
    setCompanyAddress(next.companyAddress);
    setEscalationWaPhone(next.escalationWaPhone);
    setSalesWaPhone(next.salesWaPhone);
    setSavedSnapshot(next);
  }, [initialProfile, fallbackName]);

  useEffect(() => {
    let cancelled = false;
    if (!useLogoAsFavicon || !logoUrl.trim()) {
      setLogoFaviconPreview('');
      return;
    }
    void generateFaviconPreviewFromLogo(logoUrl, 64).then((preview) => {
      if (!cancelled) setLogoFaviconPreview(preview);
    });
    return () => {
      cancelled = true;
    };
  }, [useLogoAsFavicon, logoUrl]);

  const isUploadedDataUrl = logoUrl.startsWith('data:');
  const isUploadedFaviconDataUrl = faviconUrl.startsWith('data:');

  const hasUnsavedChanges = useMemo(() => {
    if (!savedSnapshot) return false;
    return (
      companyName !== savedSnapshot.companyName ||
      logoUrl !== savedSnapshot.logoUrl ||
      faviconUrl !== savedSnapshot.faviconUrl ||
      useLogoAsFavicon !== savedSnapshot.useLogoAsFavicon ||
      companyPhone !== savedSnapshot.companyPhone ||
      companyWebsite !== savedSnapshot.companyWebsite ||
      companyAddress !== savedSnapshot.companyAddress ||
      escalationWaPhone !== savedSnapshot.escalationWaPhone ||
      salesWaPhone !== savedSnapshot.salesWaPhone
    );
  }, [
    savedSnapshot,
    companyName,
    logoUrl,
    faviconUrl,
    useLogoAsFavicon,
    companyPhone,
    companyWebsite,
    companyAddress,
    escalationWaPhone,
    salesWaPhone,
  ]);

  const activeFaviconPreview = useMemo(() => {
    if (useLogoAsFavicon && logoUrl.trim()) {
      return {
        url: logoFaviconPreview || logoUrl.trim(),
        label: 'Dari Logo Perusahaan',
        badgeClass: 'bg-emerald-50 text-emerald-700 ring-1 ring-emerald-600/15',
        dotClass: 'bg-emerald-500',
      };
    }
    if (faviconUrl.trim()) {
      return {
        url: faviconUrl.trim(),
        label: 'Favicon Kustom',
        badgeClass: 'bg-sky-50 text-sky-700 ring-1 ring-sky-600/15',
        dotClass: 'bg-sky-500',
      };
    }
    return {
      url: platformBranding?.effectiveFaviconUrl || '/icon.svg',
      label: 'Default Aplikasi (Super Admin)',
      badgeClass: 'bg-muted text-muted-foreground ring-1 ring-border',
      dotClass: 'bg-slate-400',
    };
  }, [useLogoAsFavicon, logoUrl, logoFaviconPreview, faviconUrl, platformBranding]);

  const handleLogoFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const nextUrl = await readLogoFileAsDataUrl(file);
      setLogoUrl(nextUrl);
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Gagal memproses file logo.', 'error');
    }
  };

  const handleFaviconFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const nextUrl = await readFaviconFileAsDataUrl(file);
      setFaviconUrl(nextUrl);
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Gagal memproses file favicon.', 'error');
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!companyName.trim()) return;
    setSaving(true);
    try {
      const res = await apiFetch<SettingsResponse>('/settings', {
        method: 'PATCH',
        body: JSON.stringify({
          companyName: companyName.trim(),
          logoUrl: logoUrl.trim(),
          faviconUrl: faviconUrl.trim(),
          useLogoAsFavicon,
          companyPhone: companyPhone.trim(),
          companyWebsite: companyWebsite.trim(),
          companyAddress: companyAddress.trim(),
          escalationWaPhone: escalationWaPhone.trim(),
          salesWaPhone: salesWaPhone.trim(),
        }),
      });
      if (res.companyProfile) {
        let existingTenant: Record<string, unknown> = {};
        try {
          existingTenant = JSON.parse(localStorage.getItem('crm_tenant') || '{}') as Record<
            string,
            unknown
          >;
        } catch {
          existingTenant = {};
        }
        localStorage.setItem(
          'crm_tenant',
          JSON.stringify({
            ...existingTenant,
            name: res.companyProfile.name,
            shortId: res.companyProfile.shortId,
            logoUrl: res.companyProfile.logoUrl || undefined,
            timezone: res.timezone ?? existingTenant.timezone,
          }),
        );
        window.dispatchEvent(new Event('crm-tenant-updated'));
        dispatchBrandingUpdatedEvent();
        setSavedSnapshot({
          companyName: res.companyProfile.name,
          logoUrl: res.companyProfile.logoUrl || '',
          faviconUrl: res.companyProfile.faviconUrl || '',
          useLogoAsFavicon: Boolean(res.companyProfile.useLogoAsFavicon),
          companyPhone: res.companyProfile.phone || '',
          companyWebsite: res.companyProfile.website || '',
          companyAddress: res.companyProfile.address || '',
          escalationWaPhone: res.companyProfile.escalationWaPhone || '',
          salesWaPhone: res.companyProfile.salesWaPhone || '',
        });
      }
      onSaved?.(res);
      toast('Master Profil, Logo & Favicon Perusahaan berhasil disimpan.', 'success');
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Gagal menyimpan profil perusahaan.', 'error');
    } finally {
      setSaving(false);
    }
  };

  const initials =
    (companyName || 'CRM')
      .split(' ')
      .filter(Boolean)
      .slice(0, 2)
      .map((w) => w[0])
      .join('') || 'CR';

  return (
    <form
      onSubmit={handleSubmit}
      className="rounded-xl border border-border bg-card p-6 text-card-foreground shadow-[0_1px_2px_rgba(15,23,42,0.04)] lg:col-span-2"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-accent text-primary">
            <Building2 className="h-5 w-5" strokeWidth={1.75} />
          </div>
          <div>
            <h3 className="font-heading font-semibold text-foreground">
              Master Profil &amp; Logo Perusahaan
            </h3>
            <p className="text-xs text-muted-foreground">
              Identitas perusahaan ini ditampilkan pada Sidebar, Topbar Workspace, dan menjadi konteks informasi bisnis bagi Bot AI.
            </p>
          </div>
        </div>
        {shortId && (
          <CopyableKeyChip
            value={shortId}
            label="Kode Tenant"
            masked={false}
            onCopied={() => toast('Kode tenant disalin!', 'success')}
          />
        )}
      </div>

      <div className="mt-5 grid grid-cols-1 gap-5 md:grid-cols-12">
        <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-border bg-muted/40 p-4 text-center md:col-span-4">
          {logoUrl ? (
            <img
              src={logoUrl}
              alt={companyName || 'Logo Perusahaan'}
              className="h-20 w-20 rounded-2xl border border-border bg-background object-contain p-1 shadow-sm"
            />
          ) : (
            <div className="flex h-20 w-20 items-center justify-center rounded-2xl bg-primary font-heading text-xl font-bold uppercase text-primary-foreground shadow-sm">
              {initials}
            </div>
          )}
          <label className="mt-3 inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-border bg-background px-3 py-1.5 text-xs font-medium text-foreground transition hover:bg-muted">
            <Upload className="h-3.5 w-3.5" strokeWidth={1.75} />
            Upload Logo (Maks 400KB)
            <input
              type="file"
              accept="image/png,image/jpeg,image/webp,image/svg+xml"
              onChange={(e) => void handleLogoFileChange(e)}
              className="hidden"
            />
          </label>
          {isUploadedDataUrl && (
            <p className="mt-1.5 text-[11px] font-medium text-muted-foreground">
              Logo diunggah dari perangkat
            </p>
          )}
          {logoUrl && (
            <button
              type="button"
              onClick={() => setLogoUrl('')}
              className="mt-1.5 text-[11px] font-medium text-rose-600 hover:underline"
            >
              Hapus Logo
            </button>
          )}
        </div>

        <div className="grid grid-cols-1 gap-3.5 text-sm sm:grid-cols-2 md:col-span-8">
          <div>
            <label className="mb-1 block text-xs font-medium text-foreground">
              Nama Perusahaan / Workspace
            </label>
            <input
              required
              value={companyName}
              onChange={(e) => setCompanyName(e.target.value)}
              placeholder="Misal: PT Maju Jaya Sentosa"
              className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm text-foreground outline-none focus:border-primary focus:ring-2 focus:ring-primary/20"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-foreground">
              URL Logo (Opsional jika tidak upload)
            </label>
            <input
              value={isUploadedDataUrl ? '' : logoUrl}
              onChange={(e) => setLogoUrl(e.target.value)}
              placeholder={
                isUploadedDataUrl
                  ? 'Logo menggunakan file unggahan — tempel URL untuk mengganti'
                  : 'https://perusahaan.com/logo.png'
              }
              className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm text-foreground outline-none focus:border-primary focus:ring-2 focus:ring-primary/20"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-foreground">
              Nomor Telepon / CS Kantor
            </label>
            <input
              value={companyPhone}
              onChange={(e) => setCompanyPhone(e.target.value)}
              placeholder="022-xxxxxxx / 0812xxxxxxxx"
              className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm text-foreground outline-none focus:border-primary focus:ring-2 focus:ring-primary/20"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-foreground">
              Website Perusahaan
            </label>
            <input
              value={companyWebsite}
              onChange={(e) => setCompanyWebsite(e.target.value)}
              placeholder="https://www.perusahaan.co.id"
              className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm text-foreground outline-none focus:border-primary focus:ring-2 focus:ring-primary/20"
            />
          </div>
          <div className="sm:col-span-2">
            <label className="mb-1 block text-xs font-medium text-foreground">
              Alamat Lengkap Kantor / Toko
            </label>
            <input
              value={companyAddress}
              onChange={(e) => setCompanyAddress(e.target.value)}
              placeholder="Jl. Soekarno Hatta No. 123, Bandung"
              className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm text-foreground outline-none focus:border-primary focus:ring-2 focus:ring-primary/20"
            />
          </div>
          <div className="sm:col-span-2">
            <label className="mb-1 block text-xs font-medium text-foreground">
              Nomor WA PIC Pengelola (Notifikasi Eskalasi Bot)
            </label>
            <input
              value={escalationWaPhone}
              onChange={(e) => setEscalationWaPhone(e.target.value)}
              placeholder="Misal: 628123456789 (dikirim notifikasi saat bot butuh keputusan manajemen)"
              className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm tabular-nums text-foreground outline-none focus:border-primary focus:ring-2 focus:ring-primary/20"
            />
          </div>
          <div className="sm:col-span-2">
            <label className="mb-1 block text-xs font-medium text-foreground">
              Nomor WA Tim Sales / Admin (Dibagikan Bot ke Pelanggan)
            </label>
            <input
              value={salesWaPhone}
              onChange={(e) => setSalesWaPhone(e.target.value)}
              placeholder="Misal: 628123456789 (diberikan bot jika pelanggan minta nomor sales langsung)"
              className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm tabular-nums text-foreground outline-none focus:border-primary focus:ring-2 focus:ring-primary/20"
            />
          </div>
        </div>
      </div>

      {/* Favicon Workspace */}
      <div className="mt-6 border-t border-border pt-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Globe className="h-4 w-4 text-primary" strokeWidth={1.75} />
            <div>
              <h4 className="font-heading text-sm font-semibold text-foreground">
                Favicon Workspace
              </h4>
              <p className="text-xs text-muted-foreground">
                Atur ikon tab browser khusus untuk workspace perusahaan Anda.
              </p>
            </div>
          </div>
          <span
            className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-medium ${activeFaviconPreview.badgeClass}`}
          >
            <span className={`h-1.5 w-1.5 rounded-full ${activeFaviconPreview.dotClass}`} />
            {activeFaviconPreview.label}
          </span>
        </div>

        <div className="mt-4 grid grid-cols-1 gap-4 md:grid-cols-12">
          <div className="space-y-3 md:col-span-7">
            <label className="flex cursor-pointer items-start gap-3 rounded-xl border border-border bg-muted/30 p-3 transition hover:bg-muted/50">
              <input
                type="checkbox"
                checked={useLogoAsFavicon}
                onChange={(e) => setUseLogoAsFavicon(e.target.checked)}
                className="mt-0.5 h-4 w-4 rounded border-border text-primary accent-primary"
              />
              <div>
                <span className="block text-xs font-semibold text-foreground">
                  Gunakan logo sebagai favicon
                </span>
                <span className="block text-[11px] text-muted-foreground">
                  Otomatis menggunakan Logo Perusahaan sebagai ikon tab browser.
                </span>
              </div>
            </label>

            {useLogoAsFavicon && !logoUrl.trim() && (
              <div className="flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800">
                <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" strokeWidth={1.75} />
                <span>
                  Logo Perusahaan belum diunggah. Sementara ini favicon akan memakai fallback favicon kustom atau Default Aplikasi (Super Admin).
                </span>
              </div>
            )}

            <div className={useLogoAsFavicon ? 'pointer-events-none opacity-50' : ''}>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label className="text-xs font-medium text-foreground">
                  Favicon Kustom (.ico, .png, .svg, .webp — Maks 200KB)
                </label>
                {faviconUrl && !useLogoAsFavicon && (
                  <button
                    type="button"
                    onClick={() => setFaviconUrl('')}
                    className="text-[11px] font-medium text-rose-600 hover:underline"
                  >
                    Hapus Favicon
                  </button>
                )}
              </div>
              <div className="mt-2 flex flex-wrap items-center gap-2">
                <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-border bg-background px-3 py-1.5 text-xs font-medium text-foreground transition hover:bg-muted">
                  <Upload className="h-3.5 w-3.5" strokeWidth={1.75} />
                  Upload Favicon
                  <input
                    type="file"
                    disabled={useLogoAsFavicon}
                    accept=".ico,image/x-icon,image/vnd.microsoft.icon,image/png,image/jpeg,image/webp,image/svg+xml"
                    onChange={(e) => void handleFaviconFileChange(e)}
                    className="hidden"
                  />
                </label>
                <input
                  disabled={useLogoAsFavicon}
                  value={isUploadedFaviconDataUrl ? '' : faviconUrl}
                  onChange={(e) => setFaviconUrl(e.target.value)}
                  placeholder={
                    isUploadedFaviconDataUrl
                      ? 'Favicon menggunakan file unggahan'
                      : 'https://perusahaan.com/favicon.ico'
                  }
                  className="min-w-[180px] flex-1 rounded-lg border border-border bg-background px-3 py-1.5 text-xs text-foreground outline-none focus:border-primary focus:ring-2 focus:ring-primary/20"
                />
              </div>
            </div>
          </div>

          <div className="rounded-xl border border-border bg-muted/30 p-3.5 md:col-span-5">
            <p className="mb-2 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
              Preview Favicon Aktif
            </p>
            <div className="rounded-t-lg border border-b-0 border-border bg-muted/70 px-2.5 pt-2">
              <div className="inline-flex max-w-full items-center gap-2 rounded-t-md border border-b-0 border-border bg-card px-2.5 py-1 text-xs font-medium text-foreground">
                <img
                  src={activeFaviconPreview.url}
                  alt="Preview favicon aktif"
                  className="h-4 w-4 shrink-0 rounded-[3px] object-contain"
                />
                <span className="truncate">{companyName || 'Workspace'}</span>
              </div>
            </div>
            <div className="flex items-center gap-3 rounded-b-lg border border-border bg-background p-3">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-border bg-card">
                <img
                  src={activeFaviconPreview.url}
                  alt="Ikon favicon 32x32"
                  className="h-7 w-7 object-contain"
                />
              </div>
              <div className="min-w-0">
                <p className="truncate text-xs font-semibold text-foreground">
                  {activeFaviconPreview.label}
                </p>
                <p className="text-[11px] text-muted-foreground">
                  Langsung diterapkan di tab browser setelah disimpan.
                </p>
              </div>
            </div>
          </div>
        </div>
      </div>

      <div className="mt-5 flex flex-wrap items-center justify-end gap-3 border-t border-border pt-4">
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
          {saving ? 'Menyimpan...' : 'Simpan Profil Perusahaan'}
        </button>
      </div>
    </form>
  );
}
