'use client';

import { useEffect, useState } from 'react';
import {
  AlertTriangle,
  Bot,
  Building2,
  CheckCircle2,
  Clock,
  Database,
  KeyRound,
  Pencil,
  Plus,
  RefreshCw,
  Save,
  Send,
  Sparkles,
  Trash2,
  Upload,
  Users,
  XCircle,
} from 'lucide-react';
import { AppShell } from '@/components/AppShell';
import { PasswordInput } from '@/components/PasswordInput';
import { useUiFeedback } from '@/components/UiFeedback';
import {
  AiAdvisorProfileData,
  AiStrategistOnboardingModal,
  TokenQuotaInfo,
} from '@/components/AiAdvisorModal';
import { apiFetch } from '@/lib/api';

interface MeResponse {
  user: { fullName: string; email: string; role: string } | null;
  tenant: {
    name: string;
    shortId: string;
    timezone: string;
    apiKeyPrefix: string;
    quotas: Record<string, number>;
  } | null;
}

interface TenantAiKeyItem {
  id: string;
  label: string;
  maskedKey: string;
  isActive: boolean;
  createdAt: string;
}

interface BotToggleItem {
  botRole: string;
  displayName?: string | null;
  isActive: boolean;
}

interface SettingsResponse {
  timezone: string;
  businessHours: {
    startHour: number;
    endHour: number;
    followUpDelayHours: number;
  };
  companyProfile?: {
    name: string;
    shortId: string;
    logoUrl: string;
    phone: string;
    address: string;
    website: string;
    escalationWaPhone?: string;
    salesWaPhone?: string;
  };
  hasAiApiKey?: boolean;
  aiApiKeyMasked?: string | null;
  aiKeys?: TenantAiKeyItem[];
}

interface QuotaUsageItem {
  key: string;
  label: string;
  used: number;
  limit: number;
}

export default function SettingsPage() {
  const { confirmDialog, toast, alertDialog } = useUiFeedback();
  const [me, setMe] = useState<MeResponse | null>(null);
  const [quotaItems, setQuotaItems] = useState<QuotaUsageItem[]>([]);
  const [timezone, setTimezone] = useState('Asia/Jakarta');
  const [startHour, setStartHour] = useState(8);
  const [endHour, setEndHour] = useState(20);
  const [followUpDelayHours, setFollowUpDelayHours] = useState(4);
  const [aiKeys, setAiKeys] = useState<TenantAiKeyItem[]>([]);
  const [showKeyForm, setShowKeyForm] = useState(false);
  const [editingKeyId, setEditingKeyId] = useState<string | null>(null);
  const [keyLabel, setKeyLabel] = useState('');
  const [keySecret, setKeySecret] = useState('');
  const [keySaving, setKeySaving] = useState(false);
  const [bots, setBots] = useState<BotToggleItem[]>([]);
  const [companyName, setCompanyName] = useState('');
  const [logoUrl, setLogoUrl] = useState('');
  const [companyPhone, setCompanyPhone] = useState('');
  const [companyWebsite, setCompanyWebsite] = useState('');
  const [companyAddress, setCompanyAddress] = useState('');
  const [escalationWaPhone, setEscalationWaPhone] = useState('');
  const [salesWaPhone, setSalesWaPhone] = useState('');
  const [profileSaving, setProfileSaving] = useState(false);
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState('');
  const [advisorProfile, setAdvisorProfile] = useState<AiAdvisorProfileData | null>(null);
  const [tokenQuota, setTokenQuota] = useState<TokenQuotaInfo | null>(null);
  const [showAdvisorModal, setShowAdvisorModal] = useState(false);
  const [advisorAnalyzing, setAdvisorAnalyzing] = useState(false);
  const [advisorToggling, setAdvisorToggling] = useState(false);
  const [strategistTab, setStrategistTab] = useState<'erp' | 'recipients' | 'directives'>('erp');
  const [erpBaseUrl, setErpBaseUrl] = useState('');
  const [erpTenantCode, setErpTenantCode] = useState('');
  const [erpApiKey, setErpApiKey] = useState('');
  const [erpMaskedKey, setErpMaskedKey] = useState('');
  const [erpActive, setErpActive] = useState(true);
  const [erpHealth, setErpHealth] = useState<string | null>(null);
  const [erpSaving, setErpSaving] = useState(false);
  const [erpTesting, setErpTesting] = useState(false);
  const [erpPreviewLoading, setErpPreviewLoading] = useState(false);
  const [erpTenantsList, setErpTenantsList] = useState<
    Array<{ db_code: string; db_database?: string; db_active?: string }>
  >([]);
  const [erpPartnersPreview, setErpPartnersPreview] = useState<
    Array<{
      partner_id: number;
      partner_code: string;
      name: string;
      mobile_phone?: string;
      phone?: string;
      customer_group?: string;
      city?: string;
      sales_person_code?: string;
      sales_person_name?: string;
    }>
  >([]);
  const [sendingTestBriefing, setSendingTestBriefing] = useState(false);
  const [recipients, setRecipients] = useState<
    Array<{
      id: string;
      fullName: string;
      email: string;
      role: string;
      whatsappPhone: string | null;
      briefingRole: 'manager' | 'spv' | 'sales' | 'none';
      erpSalesPersonCode: string | null;
      briefingOptIn: boolean;
    }>
  >([]);
  const [savingRecipientId, setSavingRecipientId] = useState<string | null>(null);
  const [botDirectives, setBotDirectives] = useState<
    Array<{
      id: string;
      directiveDate: string;
      botRole: string;
      directiveText: string;
      status: string;
      expiresAt: string;
    }>
  >([]);
  const [briefingHistory, setBriefingHistory] = useState<
    Array<{
      id: string;
      briefingDate: string;
      recipientName: string;
      recipientRole: string;
      deliveryStatus: string;
      sentAt: string | null;
      errorReason: string | null;
    }>
  >([]);

  const loadSettingsData = async () => {
    const [meRes, settingsRes, botsRes, quotaRes, advisorRes, erpRes, recUsersRes, dirRes, brfRes] =
      await Promise.all([
        apiFetch<MeResponse>('/auth/me'),
        apiFetch<SettingsResponse>('/settings'),
        apiFetch<BotToggleItem[]>('/bots').catch(() => []),
        apiFetch<{ items: QuotaUsageItem[] }>('/dashboard/quota-usage').catch(() => ({ items: [] })),
        apiFetch<{ profile: AiAdvisorProfileData; tokenQuota: TokenQuotaInfo }>(
          '/ai-advisor/profile',
        ).catch(() => null),
        apiFetch<{
          configured: boolean;
          baseUrl: string;
          tenantCode: string;
          maskedApiKey: string;
          isActive: boolean;
          lastHealthStatus: string | null;
        }>('/ai-advisor/erp-integration').catch(() => null),
        apiFetch<
          Array<{
            id: string;
            fullName: string;
            email: string;
            role: string;
            whatsappPhone: string | null;
            briefingRole: 'manager' | 'spv' | 'sales' | 'none';
            erpSalesPersonCode: string | null;
            briefingOptIn: boolean;
          }>
        >('/ai-advisor/briefing-recipients').catch(() => []),
        apiFetch<
          Array<{
            id: string;
            directiveDate: string;
            botRole: string;
            directiveText: string;
            status: string;
            expiresAt: string;
          }>
        >('/ai-advisor/bot-directives').catch(() => []),
        apiFetch<
          Array<{
            id: string;
            briefingDate: string;
            recipientName: string;
            recipientRole: string;
            deliveryStatus: string;
            sentAt: string | null;
            errorReason: string | null;
          }>
        >('/ai-advisor/briefings').catch(() => []),
      ]);
    setMe(meRes);
    setQuotaItems(quotaRes.items ?? []);
    if (advisorRes) {
      setAdvisorProfile(advisorRes.profile);
      setTokenQuota(advisorRes.tokenQuota);
    }
    if (erpRes) {
      setErpBaseUrl(erpRes.baseUrl || '');
      setErpTenantCode(erpRes.tenantCode || '');
      setErpMaskedKey(erpRes.maskedApiKey || '');
      setErpActive(erpRes.isActive ?? true);
      setErpHealth(erpRes.lastHealthStatus);
    }
    setRecipients(recUsersRes ?? []);
    setBotDirectives(dirRes ?? []);
    setBriefingHistory(brfRes ?? []);
    if (settingsRes?.timezone) setTimezone(settingsRes.timezone);
    if (settingsRes?.businessHours) {
      setStartHour(settingsRes.businessHours.startHour ?? 8);
      setEndHour(settingsRes.businessHours.endHour ?? 20);
      setFollowUpDelayHours(settingsRes.businessHours.followUpDelayHours ?? 4);
    }
    if (settingsRes?.companyProfile) {
      setCompanyName(settingsRes.companyProfile.name || meRes?.tenant?.name || '');
      setLogoUrl(settingsRes.companyProfile.logoUrl || '');
      setCompanyPhone(settingsRes.companyProfile.phone || '');
      setCompanyWebsite(settingsRes.companyProfile.website || '');
      setCompanyAddress(settingsRes.companyProfile.address || '');
      setEscalationWaPhone(settingsRes.companyProfile.escalationWaPhone || '');
      setSalesWaPhone(settingsRes.companyProfile.salesWaPhone || '');
    } else if (meRes?.tenant?.name) {
      setCompanyName(meRes.tenant.name);
    }
    setAiKeys(settingsRes?.aiKeys ?? []);
    setBots(botsRes);
  };

  useEffect(() => {
    void loadSettingsData();
  }, []);

  const handleLogoFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 2 * 1024 * 1024) {
      setNotice('Ukuran file logo maksimal 2MB.');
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

  const handleSaveCompanyProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!companyName.trim()) return;
    setProfileSaving(true);
    setNotice('');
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
      setNotice('Master Profil & Logo Perusahaan berhasil disimpan!');
    } catch (err) {
      setNotice(
        err instanceof Error ? err.message : 'Gagal menyimpan profil perusahaan.',
      );
    } finally {
      setProfileSaving(false);
    }
  };

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setNotice('');
    try {
      await apiFetch<SettingsResponse>('/settings', {
        method: 'PATCH',
        body: JSON.stringify({
          timezone,
          businessHours: { startHour, endHour, followUpDelayHours },
        }),
      });
      setNotice('Jam kerja & zona waktu berhasil disimpan!');
    } finally {
      setSaving(false);
    }
  };

  const handleSaveAiKey = async (e: React.FormEvent) => {
    e.preventDefault();
    setKeySaving(true);
    setNotice('');
    try {
      if (editingKeyId) {
        const res = await apiFetch<{ aiKeys: TenantAiKeyItem[] }>(
          `/settings/ai-keys/${editingKeyId}`,
          {
            method: 'PATCH',
            body: JSON.stringify({
              label: keyLabel.trim(),
              ...(keySecret.trim() ? { apiKey: keySecret.trim() } : {}),
            }),
          },
        );
        setAiKeys(res.aiKeys);
        setNotice('API Key AI berhasil diperbarui.');
      } else {
        const res = await apiFetch<{ aiKeys: TenantAiKeyItem[] }>('/settings/ai-keys', {
          method: 'POST',
          body: JSON.stringify({
            label: keyLabel.trim(),
            apiKey: keySecret.trim(),
            isActive: true,
          }),
        });
        setAiKeys(res.aiKeys);
        setNotice('API Key AI baru berhasil ditambahkan dan diaktifkan.');
        setShowKeyForm(false);
        setEditingKeyId(null);
        setKeyLabel('');
        setKeySecret('');

        if (!advisorProfile?.advisorEnabled && !advisorProfile?.onboardingDismissed) {
          const accepted = await confirmDialog({
            title: 'Aktifkan AI CRM Strategist?',
            message:
              'API Key AI berhasil tersimpan. Ingin dibantu Agen AI CRM Strategist untuk menganalisa data SYSPRO ERP & chat omnichannel Anda tiap malam serta mengirim rekomendasi strategi ke WhatsApp tim tiap pagi?',
            confirmLabel: 'Ya, Aktifkan Agen Strategist',
            cancelLabel: 'Nanti Saja',
            danger: false,
          });
          if (accepted) {
            setShowAdvisorModal(true);
          } else {
            const dismissed = await apiFetch<{
              profile: AiAdvisorProfileData;
              tokenQuota: TokenQuotaInfo;
            }>('/ai-advisor/profile', {
              method: 'PUT',
              body: JSON.stringify({ onboardingDismissed: true }),
            }).catch(() => null);
            if (dismissed) {
              setAdvisorProfile(dismissed.profile);
            }
          }
          return;
        }
      }
      setShowKeyForm(false);
      setEditingKeyId(null);
      setKeyLabel('');
      setKeySecret('');
    } finally {
      setKeySaving(false);
    }
  };

  const handleToggleAiKey = async (item: TenantAiKeyItem) => {
    const res = await apiFetch<{ aiKeys: TenantAiKeyItem[] }>(`/settings/ai-keys/${item.id}`, {
      method: 'PATCH',
      body: JSON.stringify({ isActive: !item.isActive }),
    });
    setAiKeys(res.aiKeys);
  };

  const handleDeleteAiKey = async (id: string) => {
    const res = await apiFetch<{ aiKeys: TenantAiKeyItem[] }>(`/settings/ai-keys/${id}`, {
      method: 'DELETE',
    });
    setAiKeys(res.aiKeys);
    setNotice('API Key berhasil dihapus.');
  };

  const handleToggleBot = async (bot: BotToggleItem) => {
    await apiFetch(`/bots/${bot.botRole}`, {
      method: 'PATCH',
      body: JSON.stringify({ isActive: !bot.isActive }),
    });
    setBots((prev) =>
      prev.map((b) => (b.botRole === bot.botRole ? { ...b, isActive: !b.isActive } : b)),
    );
  };

  return (
    <AppShell title="Pengaturan">
      {notice && (
        <div className="mb-5 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">
          {notice}
        </div>
      )}

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        {/* Master Profil & Logo Perusahaan */}
        <form
          onSubmit={handleSaveCompanyProfile}
          className="rounded-xl border border-gray-200 bg-white p-6 shadow-sm dark:border-neutral-800 dark:bg-neutral-800 lg:col-span-2"
        >
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <Building2 className="h-5 w-5 text-blue-600" />
              <div>
                <h3 className="font-semibold text-gray-900 dark:text-white">
                  Master Profil &amp; Logo Perusahaan
                </h3>
                <p className="text-xs text-gray-500 dark:text-neutral-400">
                  Identitas perusahaan ini ditampilkan pada Sidebar, Topbar Workspace, dan menjadi konteks informasi bisnis bagi Bot AI.
                </p>
              </div>
            </div>
            {me?.tenant?.shortId && (
              <span className="rounded-lg bg-slate-100 px-2.5 py-1 font-mono text-xs font-semibold text-slate-700 dark:bg-neutral-900 dark:text-neutral-300">
                Kode Tenant: {me.tenant.shortId}
              </span>
            )}
          </div>

          <div className="mt-5 grid grid-cols-1 gap-5 md:grid-cols-12">
            <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-gray-300 bg-gray-50/70 p-4 text-center dark:border-neutral-700 dark:bg-neutral-900 md:col-span-4">
              {logoUrl ? (
                <img
                  src={logoUrl}
                  alt={companyName || 'Logo Perusahaan'}
                  className="h-20 w-20 rounded-2xl border border-gray-200 bg-white object-contain p-1 shadow-sm"
                />
              ) : (
                <div className="flex h-20 w-20 items-center justify-center rounded-2xl bg-gradient-to-br from-blue-600 to-indigo-600 text-xl font-bold uppercase text-white shadow-sm">
                  {(companyName || 'CRM')
                    .split(' ')
                    .filter(Boolean)
                    .slice(0, 2)
                    .map((w) => w[0])
                    .join('') || 'CR'}
                </div>
              )}
              <label className="mt-3 inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-gray-200 bg-white px-3 py-1.5 text-xs font-medium text-gray-700 hover:bg-gray-50 dark:border-neutral-700 dark:bg-neutral-800 dark:text-neutral-200">
                <Upload className="h-3.5 w-3.5" />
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
                <label className="mb-1 block text-xs font-medium text-gray-700 dark:text-neutral-300">
                  Nama Perusahaan / Workspace
                </label>
                <input
                  required
                  value={companyName}
                  onChange={(e) => setCompanyName(e.target.value)}
                  placeholder="Misal: PT Maju Jaya Sentosa"
                  className="w-full rounded-lg border border-gray-200 px-3 py-2 text-sm dark:border-neutral-700 dark:bg-neutral-900"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-gray-700 dark:text-neutral-300">
                  URL Logo (Opsional jika tidak upload)
                </label>
                <input
                  value={logoUrl}
                  onChange={(e) => setLogoUrl(e.target.value)}
                  placeholder="https://perusahaan.com/logo.png"
                  className="w-full rounded-lg border border-gray-200 px-3 py-2 text-sm dark:border-neutral-700 dark:bg-neutral-900"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-gray-700 dark:text-neutral-300">
                  Nomor Telepon / CS Kantor
                </label>
                <input
                  value={companyPhone}
                  onChange={(e) => setCompanyPhone(e.target.value)}
                  placeholder="022-xxxxxxx / 0812xxxxxxxx"
                  className="w-full rounded-lg border border-gray-200 px-3 py-2 text-sm dark:border-neutral-700 dark:bg-neutral-900"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-gray-700 dark:text-neutral-300">
                  Website Perusahaan
                </label>
                <input
                  value={companyWebsite}
                  onChange={(e) => setCompanyWebsite(e.target.value)}
                  placeholder="https://www.perusahaan.co.id"
                  className="w-full rounded-lg border border-gray-200 px-3 py-2 text-sm dark:border-neutral-700 dark:bg-neutral-900"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="mb-1 block text-xs font-medium text-gray-700 dark:text-neutral-300">
                  Alamat Lengkap Kantor / Toko
                </label>
                <input
                  value={companyAddress}
                  onChange={(e) => setCompanyAddress(e.target.value)}
                  placeholder="Jl. Soekarno Hatta No. 123, Bandung"
                  className="w-full rounded-lg border border-gray-200 px-3 py-2 text-sm dark:border-neutral-700 dark:bg-neutral-900"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="mb-1 block text-xs font-medium text-gray-700 dark:text-neutral-300">
                  Nomor WA PIC Pengelola (Notifikasi Eskalasi Bot)
                </label>
                <input
                  value={escalationWaPhone}
                  onChange={(e) => setEscalationWaPhone(e.target.value)}
                  placeholder="Misal: 628123456789 (dikirim notifikasi saat bot butuh keputusan manajemen)"
                  className="w-full rounded-lg border border-gray-200 px-3 py-2 text-sm dark:border-neutral-700 dark:bg-neutral-900"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="mb-1 block text-xs font-medium text-gray-700 dark:text-neutral-300">
                  Nomor WA Tim Sales / Admin (Dibagikan Bot ke Pelanggan)
                </label>
                <input
                  value={salesWaPhone}
                  onChange={(e) => setSalesWaPhone(e.target.value)}
                  placeholder="Misal: 628123456789 (diberikan bot jika pelanggan minta nomor sales langsung)"
                  className="w-full rounded-lg border border-gray-200 px-3 py-2 text-sm dark:border-neutral-700 dark:bg-neutral-900"
                />
              </div>
              <div className="sm:col-span-2 flex justify-end">
                <button
                  type="submit"
                  disabled={profileSaving}
                  className="inline-flex items-center gap-2 rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-white hover:bg-primary-hover disabled:opacity-50"
                >
                  <Save className="h-4 w-4" />
                  {profileSaving ? 'Menyimpan...' : 'Simpan Profil Perusahaan'}
                </button>
              </div>
            </div>
          </div>
        </form>

        {/* Jam Kerja Dinamis & Follow-Up */}
        <form
          onSubmit={handleSaveSettings}
          className="rounded-xl border border-gray-200 bg-white p-6 shadow-sm dark:border-neutral-800 dark:bg-neutral-800"
        >
          <div className="flex items-center gap-2">
            <Clock className="h-5 w-5 text-emerald-600" />
            <h3 className="font-semibold text-gray-900 dark:text-white">
              Jam Kerja Bot &amp; Jeda Follow-Up Otomatis
            </h3>
          </div>
          <p className="mt-1 text-xs text-gray-500 dark:text-neutral-400">
            Di luar jam kerja, bot tidak akan mengganggu pelanggan dengan pesan follow-up dan
            otomatis menjadwalkannya ke pagi hari berikutnya.
          </p>

          <div className="mt-4 space-y-3.5 text-sm">
            <div>
              <label className="mb-1 block text-xs font-medium text-gray-700 dark:text-neutral-300">
                Zona Waktu
              </label>
              <select
                value={timezone}
                onChange={(e) => setTimezone(e.target.value)}
                className="w-full rounded-lg border border-gray-200 bg-white px-3 py-2 text-sm dark:border-neutral-700 dark:bg-neutral-900"
              >
                <option value="Asia/Jakarta">Asia/Jakarta (GMT+07:00 WIB)</option>
                <option value="Asia/Makassar">Asia/Makassar (GMT+08:00 WITA)</option>
                <option value="Asia/Jayapura">Asia/Jayapura (GMT+09:00 WIT)</option>
              </select>
            </div>

            <div className="grid grid-cols-3 gap-3">
              <div>
                <label className="mb-1 block text-xs font-medium text-gray-700 dark:text-neutral-300">
                  Jam Mulai (0-23)
                </label>
                <input
                  type="number"
                  min={0}
                  max={23}
                  value={startHour}
                  onChange={(e) => setStartHour(Number(e.target.value))}
                  className="w-full rounded-lg border border-gray-200 px-3 py-2 text-sm dark:border-neutral-700 dark:bg-neutral-900"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-gray-700 dark:text-neutral-300">
                  Jam Selesai (1-24)
                </label>
                <input
                  type="number"
                  min={1}
                  max={24}
                  value={endHour}
                  onChange={(e) => setEndHour(Number(e.target.value))}
                  className="w-full rounded-lg border border-gray-200 px-3 py-2 text-sm dark:border-neutral-700 dark:bg-neutral-900"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-gray-700 dark:text-neutral-300">
                  Follow-Up (Jam)
                </label>
                <input
                  type="number"
                  min={1}
                  max={72}
                  value={followUpDelayHours}
                  onChange={(e) => setFollowUpDelayHours(Number(e.target.value))}
                  className="w-full rounded-lg border border-gray-200 px-3 py-2 text-sm dark:border-neutral-700 dark:bg-neutral-900"
                />
              </div>
            </div>

            <button
              type="submit"
              disabled={saving}
              className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-primary py-2.5 text-xs font-semibold text-white hover:bg-primary-hover disabled:opacity-50"
            >
              <Save className="h-4 w-4" />
              {saving ? 'Menyimpan...' : 'Simpan Jam Kerja'}
            </button>
          </div>
        </form>

        {/* CRUD AI API Key Entitas */}
        <div className="rounded-xl border border-gray-200 bg-white p-6 shadow-sm dark:border-neutral-800 dark:bg-neutral-800">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <KeyRound className="h-5 w-5 text-emerald-600" />
              <h3 className="font-semibold text-gray-900 dark:text-white">
                Manajemen AI API Key (Gemini)
              </h3>
            </div>
            <button
              type="button"
              onClick={() => {
                setEditingKeyId(null);
                setKeyLabel('');
                setKeySecret('');
                setShowKeyForm(!showKeyForm);
              }}
              className="inline-flex items-center gap-1 rounded-lg bg-primary px-3 py-1.5 text-xs font-semibold text-white hover:bg-primary-hover"
            >
              <Plus className="h-3.5 w-3.5" />
              {showKeyForm ? 'Tutup' : 'Tambah Key'}
            </button>
          </div>
          <p className="mt-1 text-xs text-gray-500 dark:text-neutral-400">
            Kelola kunci Gemini API per entitas (terenkripsi AES-256-GCM). Aktifkan salah satu sebagai kunci utama.
          </p>

          {showKeyForm && (
            <form
              onSubmit={handleSaveAiKey}
              className="mt-4 space-y-2.5 rounded-xl border border-gray-200 bg-gray-50/70 p-3.5 dark:border-neutral-700 dark:bg-neutral-900"
            >
              <input
                required
                placeholder="Label (misal: Gemini Utama / Cadangan)"
                value={keyLabel}
                onChange={(e) => setKeyLabel(e.target.value)}
                className="w-full rounded-lg border border-gray-200 bg-white px-3 py-2 text-xs dark:border-neutral-700 dark:bg-neutral-800"
              />
              <PasswordInput
                required={!editingKeyId}
                placeholder={
                  editingKeyId
                    ? 'Kosongkan jika API Key tidak diubah'
                    : 'Tempel Gemini API Key di sini'
                }
                value={keySecret}
                onChange={(e) => setKeySecret(e.target.value)}
                className="w-full rounded-lg border border-gray-200 bg-white px-3 py-2 text-xs dark:border-neutral-700 dark:bg-neutral-800"
              />
              <button
                type="submit"
                disabled={keySaving}
                className="w-full rounded-lg bg-primary py-2 text-xs font-semibold text-white hover:bg-primary-hover disabled:opacity-50"
              >
                {keySaving ? 'Menyimpan...' : editingKeyId ? 'Simpan Perubahan' : 'Simpan & Aktifkan Key'}
              </button>
            </form>
          )}

          <div className="mt-4 space-y-2.5">
            {aiKeys.length === 0 ? (
              <p className="rounded-lg border border-dashed border-gray-200 p-4 text-center text-xs text-gray-500">
                Belum ada API Key tersimpan. Klik + Tambah Key untuk menambahkan.
              </p>
            ) : (
              aiKeys.map((item) => (
                <div
                  key={item.id}
                  className="flex items-center justify-between rounded-xl border border-gray-200 p-3 dark:border-neutral-700"
                >
                  <div>
                    <div className="text-xs font-semibold text-gray-900 dark:text-white">
                      {item.label}
                    </div>
                    <div className="mt-0.5 font-mono text-[11px] text-gray-500">
                      {item.maskedKey}
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => handleToggleAiKey(item)}
                      className={`rounded-full px-2.5 py-1 text-[11px] font-semibold ${
                        item.isActive
                          ? 'bg-emerald-100 text-emerald-700'
                          : 'bg-gray-100 text-gray-600 hover:bg-gray-200'
                      }`}
                    >
                      {item.isActive ? 'Aktif' : 'Nonaktif'}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setEditingKeyId(item.id);
                        setKeyLabel(item.label);
                        setKeySecret('');
                        setShowKeyForm(true);
                      }}
                      className="rounded-lg p-1.5 text-gray-500 hover:bg-gray-100"
                    >
                      <Pencil className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDeleteAiKey(item.id)}
                      className="rounded-lg p-1.5 text-gray-400 hover:bg-rose-50 hover:text-rose-600"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>

        {/* Kontrol Aktif / Nonaktif Bot */}
        <div className="rounded-xl border border-gray-200 bg-white p-6 shadow-sm dark:border-neutral-800 dark:bg-neutral-800">
          <div className="flex items-center gap-2">
            <Bot className="h-5 w-5 text-emerald-600" />
            <h3 className="font-semibold text-gray-900 dark:text-white">
              Kontrol Cepat Status Bot AI
            </h3>
          </div>
          <p className="mt-1 text-xs text-gray-500 dark:text-neutral-400">
            Aktifkan atau nonaktifkan bot dengan 1 klik. Jika nonaktif, chat tidak dibalas otomatis oleh bot tersebut.
          </p>
          <div className="mt-4 space-y-2.5">
            {bots.length === 0 ? (
              <p className="text-xs text-gray-500">Belum ada bot terdaftar.</p>
            ) : (
              bots.map((bot) => (
                <div
                  key={bot.botRole}
                  className="flex items-center justify-between rounded-xl border border-gray-200 px-3.5 py-2.5 dark:border-neutral-700"
                >
                  <div>
                    <div className="text-xs font-semibold text-gray-900 dark:text-white">
                      {bot.displayName || bot.botRole}
                    </div>
                    <div className="text-[11px] text-gray-500">{bot.botRole}</div>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleToggleBot(bot)}
                    className={`rounded-full px-3 py-1 text-xs font-semibold ${
                      bot.isActive
                        ? 'bg-primary text-white'
                        : 'bg-gray-200 text-gray-600 hover:bg-gray-300'
                    }`}
                  >
                    {bot.isActive ? 'Aktif' : 'Nonaktif'}
                  </button>
                </div>
              ))
            )}
          </div>
        </div>

        {/* AI CRM Strategist (Proactive Advisor) */}
        <div className="rounded-xl border border-slate-200/80 bg-white p-6 shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-blue-50 text-blue-600">
                <Sparkles className="h-4 w-4" strokeWidth={1.75} />
              </div>
              <div>
                <h3 className="font-semibold text-slate-900">AI CRM Strategist</h3>
                <p className="text-xs text-slate-500">
                  Penasihat proaktif jadwal campaign &amp; maintenance pelanggan.
                </p>
              </div>
            </div>
            <button
              type="button"
              disabled={advisorToggling}
              onClick={async () => {
                if (!advisorProfile?.industry && !advisorProfile?.advisorEnabled) {
                  setShowAdvisorModal(true);
                  return;
                }
                setAdvisorToggling(true);
                try {
                  const res = await apiFetch<{
                    profile: AiAdvisorProfileData;
                    tokenQuota: TokenQuotaInfo;
                  }>('/ai-advisor/profile', {
                    method: 'PUT',
                    body: JSON.stringify({
                      advisorEnabled: !advisorProfile?.advisorEnabled,
                    }),
                  });
                  setAdvisorProfile(res.profile);
                  setTokenQuota(res.tokenQuota);
                  toast(
                    res.profile.advisorEnabled
                      ? 'AI CRM Strategist diaktifkan.'
                      : 'AI CRM Strategist dinonaktifkan.',
                    'success',
                  );
                } catch (err) {
                  toast(err instanceof Error ? err.message : 'Gagal mengubah status.', 'error');
                } finally {
                  setAdvisorToggling(false);
                }
              }}
              className={`rounded-full px-3 py-1 text-xs font-semibold transition ${
                advisorProfile?.advisorEnabled
                  ? 'bg-emerald-50 text-emerald-700 ring-1 ring-emerald-600/20'
                  : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
              }`}
            >
              {advisorProfile?.advisorEnabled ? 'Aktif' : 'Nonaktif'}
            </button>
          </div>

          <div className="mt-4 space-y-3 rounded-xl border border-slate-100 bg-slate-50/70 p-4 text-xs">
            <div className="flex justify-between">
              <span className="text-slate-500">Bidang Usaha</span>
              <span className="font-semibold text-slate-800">
                {advisorProfile?.industry || 'Belum diatur'}
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-500">Siklus Repeat Order</span>
              <span className="font-semibold text-slate-800 tabular-nums">
                {advisorProfile?.reorderCycleDays ?? 30} hari
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-500">Analisa Terakhir</span>
              <span className="font-medium text-slate-700">
                {advisorProfile?.lastAnalyzedAt
                  ? new Date(advisorProfile.lastAnalyzedAt).toLocaleString('id-ID')
                  : 'Belum pernah dijalankan'}
              </span>
            </div>
          </div>

          {tokenQuota && (
            <div className="mt-4 space-y-1.5">
              <div className="flex items-center justify-between text-xs">
                <span className="font-medium text-slate-600">Ketersediaan Token AI Bulanan</span>
                <span className="font-semibold text-slate-900 tabular-nums">
                  {tokenQuota.remaining.toLocaleString('id-ID')} tersisa ({100 - tokenQuota.usedPct}%)
                </span>
              </div>
              <div className="h-2 w-full overflow-hidden rounded-full bg-slate-100">
                <div
                  style={{ width: `${Math.min(100, tokenQuota.usedPct)}%` }}
                  className={`h-full rounded-full transition-all ${
                    tokenQuota.isExhausted
                      ? 'bg-rose-500'
                      : tokenQuota.isLowToken
                        ? 'bg-amber-500'
                        : 'bg-primary'
                  }`}
                />
              </div>
              {(tokenQuota.isExhausted || tokenQuota.isLowToken) && (
                <div
                  className={`mt-2 flex items-center gap-2 rounded-lg px-3 py-2 text-[11px] font-medium ${
                    tokenQuota.isExhausted
                      ? 'bg-rose-50 text-rose-700 ring-1 ring-rose-200'
                      : 'bg-amber-50 text-amber-800 ring-1 ring-amber-200'
                  }`}
                >
                  <AlertTriangle className="h-3.5 w-3.5 shrink-0" strokeWidth={1.75} />
                  <span>
                    {tokenQuota.isExhausted
                      ? 'Kuota token AI habis. Hubungi admin atau naikkan batas kuota agar analisa berjalan kembali.'
                      : 'Kuota token AI hampir habis (<20%). Pertimbangkan menaikkan batas kuota.'}
                  </span>
                </div>
              )}
            </div>
          )}

          <div className="mt-4 flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => setShowAdvisorModal(true)}
              className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              <Pencil className="h-3.5 w-3.5" strokeWidth={1.75} />
              {advisorProfile?.industry ? 'Edit Profil & Jadwal' : 'Siapkan Agen AI'}
            </button>
            <button
              type="button"
              disabled={sendingTestBriefing}
              onClick={async () => {
                setSendingTestBriefing(true);
                try {
                  const res = await apiFetch<{ sentTo: string }>('/ai-advisor/briefings/send-test', {
                    method: 'POST',
                  });
                  toast(`Contoh Morning Briefing dikirim ke ${res.sentTo}.`, 'success');
                } catch (err) {
                  await alertDialog({
                    title: 'Gagal Mengirim Contoh Briefing',
                    message:
                      err instanceof Error
                        ? err.message
                        : 'Pastikan nomor WA Anda terisi di tabel Penerima Briefing & ada channel WA aktif.',
                    variant: 'warning',
                  });
                } finally {
                  setSendingTestBriefing(false);
                }
              }}
              className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
            >
              <Send className="h-3.5 w-3.5" strokeWidth={1.75} />
              {sendingTestBriefing ? 'Mengirim...' : 'Kirim Contoh Briefing'}
            </button>
            <button
              type="button"
              disabled={advisorAnalyzing || !advisorProfile?.advisorEnabled}
              onClick={async () => {
                setAdvisorAnalyzing(true);
                try {
                  const res = await apiFetch<{
                    queued?: boolean;
                    skippedReason?: string;
                    createdCount?: number;
                  }>('/ai-advisor/analyze-now', { method: 'POST' });
                  if (res.skippedReason) {
                    await alertDialog({
                      title: 'Analisa Strategis Dilewati',
                      message: res.skippedReason,
                      variant: 'info',
                    });
                  } else {
                    toast(
                      res.createdCount
                        ? `${res.createdCount} saran strategis baru berhasil dibuat!`
                        : 'Analisa strategis selesai dijalankan.',
                      'success',
                    );
                  }
                  await loadSettingsData();
                } catch (err) {
                  await alertDialog({
                    title: 'Gagal Menjalankan Analisa',
                    message: err instanceof Error ? err.message : 'Terjadi kesalahan saat analisa.',
                    variant: 'warning',
                  });
                } finally {
                  setAdvisorAnalyzing(false);
                }
              }}
              className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg bg-primary px-3 py-2 text-xs font-semibold text-primary-foreground hover:bg-primary-hover disabled:opacity-50"
            >
              <RefreshCw
                className={`h-3.5 w-3.5 ${advisorAnalyzing ? 'animate-spin' : ''}`}
                strokeWidth={1.75}
              />
              {advisorAnalyzing ? 'Menganalisa...' : 'Analisa Sekarang'}
            </button>
          </div>
        </div>

        {/* Panel Dual-Source: Konektor SYSPRO ERP, Penerima Briefing & Arahan 3 AI Bot */}
        <div className="rounded-xl border border-slate-200/80 bg-white p-6 shadow-[0_1px_2px_rgba(15,23,42,0.04)] lg:col-span-2">
          <div className="flex flex-col gap-3 border-b border-slate-100 pb-4 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h3 className="font-semibold text-slate-900">
                Konfigurasi Dual-Source, Tim Briefing &amp; Arahan 3 AI Bot
              </h3>
              <p className="mt-0.5 text-xs text-slate-500">
                Hubungkan SYSPRO Web ERP, atur penerima Morning WhatsApp Briefing, dan kelola fokus taktis 24 jam bot.
              </p>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {[
                { id: 'erp' as const, label: 'Konektor SYSPRO ERP', Icon: Database },
                { id: 'recipients' as const, label: 'Penerima Briefing Tim', Icon: Users },
                { id: 'directives' as const, label: 'Arahan Bot & Riwayat', Icon: Bot },
              ].map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setStrategistTab(t.id)}
                  className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                    strategistTab === t.id
                      ? 'bg-primary text-primary-foreground'
                      : 'border border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                  }`}
                >
                  <t.Icon className="h-3.5 w-3.5" strokeWidth={1.75} />
                  {t.label}
                </button>
              ))}
            </div>
          </div>

          {strategistTab === 'erp' && (
            <div className="mt-4 space-y-4">
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <span className="font-medium text-slate-600">Status Sumber Data:</span>
                <span
                  className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 font-semibold ${
                    erpHealth === 'UP'
                      ? 'bg-emerald-50 text-emerald-700 ring-1 ring-emerald-600/15'
                      : 'bg-slate-100 text-slate-600'
                  }`}
                >
                  <span
                    className={`h-1.5 w-1.5 rounded-full ${
                      erpHealth === 'UP' ? 'bg-emerald-500' : 'bg-slate-400'
                    }`}
                  />
                  SYSPRO ERP: {erpHealth === 'UP' ? 'Terhubung' : 'Mode CRM-Only / Belum Teruji'}
                </span>
                <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 px-2.5 py-0.5 font-semibold text-emerald-700 ring-1 ring-emerald-600/15">
                  <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
                  CRM Omnichannel (WA &amp; Telegram): Aktif
                </span>
              </div>

              <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-700">
                    URL Server SYSPRO Web ERP
                  </label>
                  <input
                    value={erpBaseUrl}
                    onChange={(e) => setErpBaseUrl(e.target.value)}
                    placeholder="https://erp.perusahaan.com"
                    className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs outline-none focus:border-blue-500"
                  />
                </div>
                <div>
                  <div className="mb-1 flex items-center justify-between">
                    <label className="block text-xs font-semibold text-slate-700">
                      Kode Tenant / Company Code
                    </label>
                    <button
                      type="button"
                      onClick={async () => {
                        try {
                          const res = await apiFetch<{
                            ok: boolean;
                            tenants: typeof erpTenantsList;
                            message?: string;
                          }>('/ai-advisor/erp-integration/tenants');
                          if (!res.ok) {
                            toast(res.message || 'Gagal memuat daftar tenant SYSPRO.', 'error');
                          } else {
                            setErpTenantsList(res.tenants ?? []);
                            toast(`${res.tenants.length} kode perusahaan SYSPRO ditemukan.`, 'success');
                          }
                        } catch (err) {
                          toast(err instanceof Error ? err.message : 'Gagal memuat daftar.', 'error');
                        }
                      }}
                      className="text-[11px] font-semibold text-blue-600 hover:underline"
                    >
                      Muat dari SYSPRO
                    </button>
                  </div>
                  <input
                    value={erpTenantCode}
                    onChange={(e) => setErpTenantCode(e.target.value)}
                    placeholder="Misal: SMA atau SEG"
                    className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs outline-none focus:border-blue-500"
                  />
                  {erpTenantsList.length > 0 && (
                    <div className="mt-1.5 flex flex-wrap gap-1">
                      {erpTenantsList.map((t) => (
                        <button
                          key={t.db_code}
                          type="button"
                          onClick={() => setErpTenantCode(t.db_code)}
                          className={`rounded-md px-2 py-0.5 text-[10px] font-semibold ${
                            erpTenantCode === t.db_code
                              ? 'bg-primary text-primary-foreground'
                              : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                          }`}
                        >
                          {t.db_code}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-700">
                    Kunci Integrasi SYSPRO {erpMaskedKey ? `(${erpMaskedKey})` : ''}
                  </label>
                  <PasswordInput
                    value={erpApiKey}
                    onChange={(e) => setErpApiKey(e.target.value)}
                    placeholder={
                      erpMaskedKey ? 'Kosongkan jika kunci tidak diubah' : 'Tempel kunci integrasi'
                    }
                    className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs"
                  />
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3">
                <label className="flex cursor-pointer items-center gap-2 text-xs text-slate-700">
                  <input
                    type="checkbox"
                    checked={erpActive}
                    onChange={(e) => setErpActive(e.target.checked)}
                    className="rounded border-slate-300 text-blue-600"
                  />
                  <span>Aktifkan penarikan snapshot harian dari SYSPRO ERP</span>
                </label>
                <div className="flex gap-2">
                  <button
                    type="button"
                    disabled={erpTesting}
                    onClick={async () => {
                      setErpTesting(true);
                      try {
                        const res = await apiFetch<{
                          ok: boolean;
                          status: string;
                          message: string;
                        }>('/ai-advisor/erp-integration/test-connection', { method: 'POST' });
                        setErpHealth(res.status);
                        await alertDialog({
                          title: res.ok ? 'Koneksi SYSPRO Berhasil' : 'Koneksi SYSPRO Gagal',
                          message: res.message,
                          variant: res.ok ? 'success' : 'warning',
                        });
                      } catch (err) {
                        toast(err instanceof Error ? err.message : 'Gagal menguji koneksi.', 'error');
                      } finally {
                        setErpTesting(false);
                      }
                    }}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                  >
                    <RefreshCw
                      className={`h-3.5 w-3.5 ${erpTesting ? 'animate-spin' : ''}`}
                      strokeWidth={1.75}
                    />
                    {erpTesting ? 'Menguji...' : 'Tes Koneksi SYSPRO'}
                  </button>
                  <button
                    type="button"
                    disabled={erpSaving}
                    onClick={async () => {
                      if (!erpBaseUrl.trim() || !erpTenantCode.trim()) {
                        toast('URL Server dan Kode Tenant SYSPRO wajib diisi.', 'error');
                        return;
                      }
                      setErpSaving(true);
                      try {
                        const saved = await apiFetch<{
                          maskedApiKey: string;
                          lastHealthStatus: string | null;
                        }>('/ai-advisor/erp-integration', {
                          method: 'PUT',
                          body: JSON.stringify({
                            baseUrl: erpBaseUrl.trim(),
                            tenantCode: erpTenantCode.trim(),
                            ...(erpApiKey.trim() ? { apiKey: erpApiKey.trim() } : {}),
                            isActive: erpActive,
                          }),
                        });
                        setErpMaskedKey(saved.maskedApiKey);
                        setErpApiKey('');
                        toast('Konfigurasi konektor SYSPRO ERP berhasil disimpan.', 'success');
                      } catch (err) {
                        toast(err instanceof Error ? err.message : 'Gagal menyimpan.', 'error');
                      } finally {
                        setErpSaving(false);
                      }
                    }}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-primary px-3.5 py-2 text-xs font-semibold text-primary-foreground hover:bg-primary-hover disabled:opacity-50"
                  >
                    <Save className="h-3.5 w-3.5" strokeWidth={1.75} />
                    {erpSaving ? 'Menyimpan...' : 'Simpan Konektor'}
                  </button>
                  <button
                    type="button"
                    disabled={erpPreviewLoading}
                    onClick={async () => {
                      setErpPreviewLoading(true);
                      try {
                        const res = await apiFetch<{
                          ok: boolean;
                          total: number;
                          partners: typeof erpPartnersPreview;
                          message?: string;
                        }>('/ai-advisor/erp-integration/preview-partners');
                        if (!res.ok) {
                          await alertDialog({
                            title: 'Gagal Menarik Data Partner',
                            message: res.message || 'Pastikan koneksi SYSPRO aktif dan Tes Koneksi berhasil.',
                            variant: 'warning',
                          });
                        } else {
                          setErpPartnersPreview(res.partners ?? []);
                          toast(
                            `Berhasil menarik ${res.partners.length} sampel dari total ${res.total.toLocaleString('id-ID')} partner SYSPRO.`,
                            'success',
                          );
                        }
                      } catch (err) {
                        toast(err instanceof Error ? err.message : 'Gagal menarik partner.', 'error');
                      } finally {
                        setErpPreviewLoading(false);
                      }
                    }}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-blue-200 bg-blue-50 px-3.5 py-2 text-xs font-semibold text-blue-700 hover:bg-blue-100 disabled:opacity-50"
                  >
                    <Users className="h-3.5 w-3.5" strokeWidth={1.75} />
                    {erpPreviewLoading ? 'Menarik...' : 'Lihat Sampel Partner'}
                  </button>
                </div>
              </div>

              {erpPartnersPreview.length > 0 && (
                <div className="mt-3 overflow-x-auto rounded-xl border border-slate-200">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-slate-50 text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                      <tr>
                        <th className="px-3 py-2">Kode Partner</th>
                        <th className="px-3 py-2">Nama Partner</th>
                        <th className="px-3 py-2">Telepon / HP</th>
                        <th className="px-3 py-2">Grup &amp; Kota</th>
                        <th className="px-3 py-2">Sales ERP</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 bg-white">
                      {erpPartnersPreview.map((p) => (
                        <tr key={p.partner_id} className="hover:bg-slate-50/80">
                          <td className="px-3 py-2 font-mono font-semibold text-slate-800">
                            {p.partner_code}
                          </td>
                          <td className="px-3 py-2 font-medium text-slate-900">{p.name}</td>
                          <td className="px-3 py-2 tabular-nums text-slate-600">
                            {p.mobile_phone || p.phone || '-'}
                          </td>
                          <td className="px-3 py-2 text-slate-600">
                            {[p.customer_group, p.city].filter(Boolean).join(' • ') || '-'}
                          </td>
                          <td className="px-3 py-2 text-slate-700">
                            {p.sales_person_code
                              ? `${p.sales_person_code}${p.sales_person_name ? ` (${p.sales_person_name})` : ''}`
                              : '-'}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}

          {strategistTab === 'recipients' && (
            <div className="mt-4 overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-200 text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                    <th className="py-2.5 pr-3">Nama User</th>
                    <th className="py-2.5 px-3">Nomor WhatsApp (628xx)</th>
                    <th className="py-2.5 px-3">Peran Briefing</th>
                    <th className="py-2.5 px-3">Kode Sales ERP</th>
                    <th className="py-2.5 px-3">Aktif</th>
                    <th className="py-2.5 pl-3 text-right">Aksi</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {recipients.map((u) => (
                    <tr key={u.id} className="hover:bg-slate-50/80">
                      <td className="py-3 pr-3">
                        <div className="font-semibold text-slate-900">{u.fullName}</div>
                        <div className="text-[11px] text-slate-500">{u.email}</div>
                      </td>
                      <td className="py-3 px-3">
                        <input
                          value={u.whatsappPhone || ''}
                          onChange={(e) =>
                            setRecipients((prev) =>
                              prev.map((row) =>
                                row.id === u.id ? { ...row, whatsappPhone: e.target.value } : row,
                              ),
                            )
                          }
                          placeholder="628123456789"
                          className="w-36 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs tabular-nums"
                        />
                      </td>
                      <td className="py-3 px-3">
                        <select
                          value={u.briefingRole || 'none'}
                          onChange={(e) =>
                            setRecipients((prev) =>
                              prev.map((row) =>
                                row.id === u.id
                                  ? {
                                      ...row,
                                      briefingRole: e.target.value as
                                        | 'manager'
                                        | 'spv'
                                        | 'sales'
                                        | 'none',
                                    }
                                  : row,
                              ),
                            )
                          }
                          className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs"
                        >
                          <option value="none">Tidak Terima</option>
                          <option value="manager">Manager (Eksekutif)</option>
                          <option value="spv">SPV (Kontrol Tim)</option>
                          <option value="sales">Sales (Personal)</option>
                        </select>
                      </td>
                      <td className="py-3 px-3">
                        <input
                          value={u.erpSalesPersonCode || ''}
                          onChange={(e) =>
                            setRecipients((prev) =>
                              prev.map((row) =>
                                row.id === u.id
                                  ? { ...row, erpSalesPersonCode: e.target.value }
                                  : row,
                              ),
                            )
                          }
                          placeholder="SLS-04"
                          disabled={u.briefingRole !== 'sales'}
                          className="w-24 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs disabled:bg-slate-50"
                        />
                      </td>
                      <td className="py-3 px-3">
                        <input
                          type="checkbox"
                          checked={u.briefingOptIn}
                          onChange={(e) =>
                            setRecipients((prev) =>
                              prev.map((row) =>
                                row.id === u.id ? { ...row, briefingOptIn: e.target.checked } : row,
                              ),
                            )
                          }
                          className="rounded border-slate-300 text-blue-600"
                        />
                      </td>
                      <td className="py-3 pl-3 text-right">
                        <button
                          type="button"
                          disabled={savingRecipientId === u.id}
                          onClick={async () => {
                            setSavingRecipientId(u.id);
                            try {
                              await apiFetch(`/ai-advisor/briefing-recipients/${u.id}`, {
                                method: 'PATCH',
                                body: JSON.stringify({
                                  whatsappPhone: u.whatsappPhone || null,
                                  briefingRole: u.briefingRole,
                                  erpSalesPersonCode: u.erpSalesPersonCode || null,
                                  briefingOptIn: u.briefingOptIn,
                                }),
                              });
                              toast(`Pengaturan briefing ${u.fullName} disimpan.`, 'success');
                            } catch (err) {
                              toast(
                                err instanceof Error ? err.message : 'Gagal menyimpan user.',
                                'error',
                              );
                            } finally {
                              setSavingRecipientId(null);
                            }
                          }}
                          className="rounded-lg bg-primary px-2.5 py-1.5 text-[11px] font-semibold text-primary-foreground hover:bg-primary-hover disabled:opacity-50"
                        >
                          {savingRecipientId === u.id ? '...' : 'Simpan'}
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {strategistTab === 'directives' && (
            <div className="mt-4 grid grid-cols-1 gap-6 lg:grid-cols-2">
              <div className="space-y-3">
                <h4 className="text-xs font-bold uppercase tracking-wide text-slate-600">
                  Arahan Taktis 3 AI Bot (Berlaku 24 Jam)
                </h4>
                {botDirectives.length === 0 ? (
                  <p className="rounded-xl border border-dashed border-slate-200 p-4 text-center text-xs text-slate-500">
                    Belum ada arahan harian. Jalankan Analisa Sekarang untuk menghasilkan arahan 3 Bot.
                  </p>
                ) : (
                  botDirectives.map((dir) => (
                    <div
                      key={dir.id}
                      className="rounded-xl border border-slate-200/80 bg-slate-50/50 p-3.5 text-xs"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-bold uppercase text-slate-800">
                          Bot {dir.botRole} &bull; {dir.directiveDate}
                        </span>
                        <span
                          className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                            dir.status === 'active'
                              ? 'bg-emerald-50 text-emerald-700'
                              : dir.status === 'pending_approval'
                                ? 'bg-amber-50 text-amber-700'
                                : 'bg-rose-50 text-rose-700'
                          }`}
                        >
                          {dir.status === 'active'
                            ? 'Aktif (24 Jam)'
                            : dir.status === 'pending_approval'
                              ? 'Menunggu Persetujuan'
                              : 'Ditolak / Kedaluwarsa'}
                        </span>
                      </div>
                      <p className="mt-2 text-slate-700">{dir.directiveText}</p>
                      {dir.status === 'pending_approval' && (
                        <div className="mt-3 flex gap-2">
                          <button
                            type="button"
                            onClick={async () => {
                              await apiFetch(`/ai-advisor/bot-directives/${dir.id}/decision`, {
                                method: 'PATCH',
                                body: JSON.stringify({ decision: 'approve' }),
                              });
                              toast(`Arahan Bot ${dir.botRole} diaktifkan.`, 'success');
                              await loadSettingsData();
                            }}
                            className="inline-flex items-center gap-1 rounded-lg bg-primary px-2.5 py-1 text-[11px] font-semibold text-primary-foreground hover:bg-primary-hover"
                          >
                            <CheckCircle2 className="h-3 w-3" strokeWidth={1.75} />
                            Setujui &amp; Aktifkan
                          </button>
                          <button
                            type="button"
                            onClick={async () => {
                              await apiFetch(`/ai-advisor/bot-directives/${dir.id}/decision`, {
                                method: 'PATCH',
                                body: JSON.stringify({ decision: 'reject' }),
                              });
                              toast(`Arahan Bot ${dir.botRole} ditolak.`, 'info');
                              await loadSettingsData();
                            }}
                            className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-600 hover:bg-slate-50"
                          >
                            <XCircle className="h-3 w-3" strokeWidth={1.75} />
                            Tolak
                          </button>
                        </div>
                      )}
                    </div>
                  ))
                )}
              </div>

              <div className="space-y-3">
                <h4 className="text-xs font-bold uppercase tracking-wide text-slate-600">
                  Riwayat Pengiriman Morning WA Briefing
                </h4>
                {briefingHistory.length === 0 ? (
                  <p className="rounded-xl border border-dashed border-slate-200 p-4 text-center text-xs text-slate-500">
                    Belum ada riwayat pengiriman Morning Briefing.
                  </p>
                ) : (
                  <div className="space-y-2">
                    {briefingHistory.slice(0, 8).map((b) => (
                      <div
                        key={b.id}
                        className="flex items-center justify-between rounded-xl border border-slate-200/80 bg-white px-3.5 py-2.5 text-xs"
                      >
                        <div>
                          <div className="font-semibold text-slate-900">
                            {b.recipientName} ({b.recipientRole.toUpperCase()})
                          </div>
                          <div className="text-[11px] text-slate-500 tabular-nums">
                            {b.briefingDate}
                            {b.errorReason ? ` • ${b.errorReason}` : ''}
                          </div>
                        </div>
                        <span
                          className={`rounded-full px-2.5 py-0.5 text-[10px] font-semibold ${
                            b.deliveryStatus === 'sent'
                              ? 'bg-emerald-50 text-emerald-700'
                              : b.deliveryStatus === 'failed'
                                ? 'bg-rose-50 text-rose-700'
                                : 'bg-amber-50 text-amber-700'
                          }`}
                        >
                          {b.deliveryStatus === 'sent'
                            ? 'Terkirim'
                            : b.deliveryStatus === 'failed'
                              ? 'Gagal'
                              : 'Menunggu'}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}
        </div>

        {/* Profil & Kuota */}
        <div className="space-y-6">
          <div className="rounded-xl border border-gray-200 bg-white p-6 shadow-sm dark:border-neutral-800 dark:bg-neutral-800">
            <h3 className="font-semibold text-gray-900 dark:text-white">Profil Organisasi</h3>
            <div className="mt-4 space-y-3 text-sm">
              <div className="flex justify-between border-b border-gray-100 pb-2 dark:border-neutral-700">
                <span className="text-gray-500">Nama Workspace</span>
                <span className="font-medium text-gray-900 dark:text-neutral-100">
                  {me?.tenant?.name ?? '-'}
                </span>
              </div>
              <div className="flex justify-between border-b border-gray-100 pb-2 dark:border-neutral-700">
                <span className="text-gray-500">Kode Tenant</span>
                <span className="font-mono text-gray-900 dark:text-neutral-100">
                  {me?.tenant?.shortId ?? '-'}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-gray-500">Prefix Kunci API</span>
                <span className="font-mono text-gray-900 dark:text-neutral-100">
                  {me?.tenant?.apiKeyPrefix ?? '-'}
                </span>
              </div>
            </div>
          </div>

          <div className="rounded-xl border border-gray-200 bg-white p-6 shadow-sm dark:border-neutral-800 dark:bg-neutral-800">
            <h3 className="font-semibold text-gray-900 dark:text-white">
              Paket & Penggunaan Kuota SaaS
            </h3>
            <p className="mt-1 text-xs text-gray-500">
              Pemakaian aktual dibandingkan batas kuota paket workspace Anda.
            </p>
            <div className="mt-4 space-y-4 text-sm">
              {quotaItems.map((item) => {
                const pct =
                  item.limit > 0 ? Math.min(100, Math.round((item.used / item.limit) * 100)) : 0;
                const barColor =
                  pct >= 90
                    ? 'bg-rose-500'
                    : pct >= 70
                      ? 'bg-amber-500'
                      : 'bg-emerald-500';
                return (
                  <div key={item.key} className="space-y-1.5">
                    <div className="flex justify-between text-xs">
                      <span className="font-medium text-gray-700 dark:text-neutral-200">
                        {item.label}
                      </span>
                      <span className="font-semibold text-gray-900 dark:text-white">
                        {item.used.toLocaleString('id-ID')} / {item.limit.toLocaleString('id-ID')} (
                        {pct}%)
                      </span>
                    </div>
                    <div className="h-2 w-full overflow-hidden rounded-full bg-gray-100 dark:bg-neutral-700">
                      <div
                        style={{ width: `${pct}%` }}
                        className={`h-full rounded-full transition-all ${barColor}`}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      </div>

      <AiStrategistOnboardingModal
        open={showAdvisorModal}
        initialProfile={advisorProfile}
        onClose={() => setShowAdvisorModal(false)}
        onSaved={(savedProfile) => {
          setAdvisorProfile(savedProfile);
          toast('Profil AI CRM Strategist berhasil disimpan & diaktifkan.', 'success');
        }}
      />
    </AppShell>
  );
}