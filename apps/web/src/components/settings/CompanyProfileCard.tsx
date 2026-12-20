'use client';

import { useEffect, useState } from 'react';
import { Building2, Save, Upload } from 'lucide-react';
import { useUiFeedback } from '@/components/UiFeedback';
import { apiFetch } from '@/lib/api';
import type { SettingsResponse } from './types';

interface CompanyProfileCardProps {
  shortId?: string;
  initialProfile?: SettingsResponse['companyProfile'];
  fallbackName?: string;
}

export function CompanyProfileCard({
  shortId,
  initialProfile,
  fallbackName,
}: CompanyProfileCardProps) {
  const { toast } = useUiFeedback();
  const [companyName, setCompanyName] = useState('');
  const [logoUrl, setLogoUrl] = useState('');
  const [companyPhone, setCompanyPhone] = useState('');
  const [companyWebsite, setCompanyWebsite] = useState('');
  const [companyAddress, setCompanyAddress] = useState('');
  const [escalationWaPhone, setEscalationWaPhone] = useState('');
  const [salesWaPhone, setSalesWaPhone] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (initialProfile) {
      setCompanyName(initialProfile.name || fallbackName || '');
      setLogoUrl(initialProfile.logoUrl || '');
      setCompanyPhone(initialProfile.phone || '');
      setCompanyWebsite(initialProfile.website || '');
      setCompanyAddress(initialProfile.address || '');
      setEscalationWaPhone(initialProfile.escalationWaPhone || '');
      setSalesWaPhone(initialProfile.salesWaPhone || '');
    } else if (fallbackName) {
      setCompanyName(fallbackName);
    }
  }, [initialProfile, fallbackName]);

  const handleLogoFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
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
        localStorage.setItem(
          'crm_tenant',
          JSON.stringify({
            name: res.companyProfile.name,
            shortId: res.companyProfile.shortId,
            logoUrl: res.companyProfile.logoUrl || undefined,
          }),
        );
        window.dispatchEvent(new Event('crm-tenant-updated'));
      }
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
          <span className="rounded-lg bg-muted px-2.5 py-1 font-mono text-xs font-semibold text-foreground">
            Kode Tenant: {shortId}
          </span>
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
              value={logoUrl}
              onChange={(e) => setLogoUrl(e.target.value)}
              placeholder="https://perusahaan.com/logo.png"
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
              className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm text-foreground outline-none focus:border-primary focus:ring-2 focus:ring-primary/20"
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
              className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm text-foreground outline-none focus:border-primary focus:ring-2 focus:ring-primary/20"
            />
          </div>
          <div className="flex justify-end sm:col-span-2">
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
