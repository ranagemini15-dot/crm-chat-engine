'use client';

import { useEffect, useMemo, useState } from 'react';
import { Building2, Save, Upload } from 'lucide-react';
import { CopyableKeyChip } from '@/components/shared';
import { useUiFeedback } from '@/components/UiFeedback';
import { apiFetch } from '@/lib/api';
import type { SettingsResponse } from './types';

interface CompanyProfileCardProps {
  shortId?: string;
  initialProfile?: SettingsResponse['companyProfile'];
  fallbackName?: string;
  onSaved?: (res: SettingsResponse) => void;
}

interface ProfileSnapshot {
  companyName: string;
  logoUrl: string;
  companyPhone: string;
  companyWebsite: string;
  companyAddress: string;
  escalationWaPhone: string;
  salesWaPhone: string;
}

export function CompanyProfileCard({
  shortId,
  initialProfile,
  fallbackName,
  onSaved,
}: CompanyProfileCardProps) {
  const { toast } = useUiFeedback();
  const [companyName, setCompanyName] = useState('');
  const [logoUrl, setLogoUrl] = useState('');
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
          companyPhone: initialProfile.phone || '',
          companyWebsite: initialProfile.website || '',
          companyAddress: initialProfile.address || '',
          escalationWaPhone: initialProfile.escalationWaPhone || '',
          salesWaPhone: initialProfile.salesWaPhone || '',
        }
      : {
          companyName: fallbackName || '',
          logoUrl: '',
          companyPhone: '',
          companyWebsite: '',
          companyAddress: '',
          escalationWaPhone: '',
          salesWaPhone: '',
        };
    setCompanyName(next.companyName);
    setLogoUrl(next.logoUrl);
    setCompanyPhone(next.companyPhone);
    setCompanyWebsite(next.companyWebsite);
    setCompanyAddress(next.companyAddress);
    setEscalationWaPhone(next.escalationWaPhone);
    setSalesWaPhone(next.salesWaPhone);
    setSavedSnapshot(next);
  }, [initialProfile, fallbackName]);

  const isUploadedDataUrl = logoUrl.startsWith('data:');

  const hasUnsavedChanges = useMemo(() => {
    if (!savedSnapshot) return false;
    return (
      companyName !== savedSnapshot.companyName ||
      logoUrl !== savedSnapshot.logoUrl ||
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
    companyPhone,
    companyWebsite,
    companyAddress,
    escalationWaPhone,
    salesWaPhone,
  ]);

  const handleLogoFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (file.type === 'image/svg+xml' && file.size > 400 * 1024) {
      toast('Ukuran file SVG maksimal 400KB.', 'error');
      return;
    }
    if (file.size > 2 * 1024 * 1024) {
      toast('Ukuran file logo maksimal 2MB.', 'error');
      return;
    }

    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = typeof reader.result === 'string' ? reader.result : '';
      if (!dataUrl) return;
      if (file.type === 'image/svg+xml') {
        setLogoUrl(dataUrl);
        return;
      }

      const img = new Image();
      img.onload = () => {
        const maxDim = 256;
        const scale = Math.min(1, maxDim / Math.max(img.width, img.height));
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.round(img.width * scale));
        canvas.height = Math.max(1, Math.round(img.height * scale));
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          setLogoUrl(dataUrl);
          return;
        }
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        setLogoUrl(canvas.toDataURL('image/webp', 0.88));
      };
      img.onerror = () => setLogoUrl(dataUrl);
      img.src = dataUrl;
    };
    reader.readAsDataURL(file);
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
        setSavedSnapshot({
          companyName: res.companyProfile.name,
          logoUrl: res.companyProfile.logoUrl || '',
          companyPhone: res.companyProfile.phone || '',
          companyWebsite: res.companyProfile.website || '',
          companyAddress: res.companyProfile.address || '',
          escalationWaPhone: res.companyProfile.escalationWaPhone || '',
          salesWaPhone: res.companyProfile.salesWaPhone || '',
        });
      }
      onSaved?.(res);
      toast('Master Profil & Logo Perusahaan berhasil disimpan.', 'success');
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
              onChange={handleLogoFileChange}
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
          <div className="flex flex-wrap items-center justify-end gap-3 sm:col-span-2">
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
        </div>
      </div>
    </form>
  );
}
