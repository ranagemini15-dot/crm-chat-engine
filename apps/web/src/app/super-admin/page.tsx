'use client';

import { useEffect, useState } from 'react';
import {
  Activity,
  Building2,
  CheckCircle2,
  Database,
  Eye,
  Layers,
  Pencil,
  Plus,
  Power,
  RefreshCw,
  Server,
  Smartphone,
  Trash2,
  Users,
  X,
  XCircle, ShieldCheck,
} from 'lucide-react';
import { AppShell } from '@/components/AppShell';
import { PasswordInput } from '@/components/PasswordInput';
import { useUiFeedback } from '@/components/UiFeedback';
import { apiFetch } from '@/lib/api';

import { AuditLogsTab, type SuperAdminAuditLogItem } from './AuditLogsTab';

interface TenantItem {
  id: string;
  shortId: string;
  name: string;
  slug: string;
  timezone: string;
  quotas: {
    maxChannels?: number;
    dailyBroadcastLimit?: number;
    monthlyAiTokens?: number;
    monthlyExternalApiCalls?: number;
    logoUrl?: string;
  };
  isActive: boolean;
  createdAt: string;
  usersCount: number;
  channelsCount: number;
  connectedChannelsCount: number;
  contactsCount: number;
}

interface ChannelMonitorItem {
  id: string;
  tenantId: string;
  tenantName: string;
  tenantShortId: string;
  name: string;
  phoneNumber: string | null;
  engineType: string;
  status: string;
  instanceName: string;
  numberKey: string;
  createdAt: string;
}

interface GlobalUserItem {
  id: string;
  tenantId: string;
  tenantName: string;
  tenantShortId: string;
  fullName: string;
  email: string;
  role: string;
  isActive: boolean;
  createdAt: string;
}

interface PlatformPlanItem {
  id: string;
  code: string;
  name: string;
  description: string | null;
  priceMonthly: number;
  quotas: {
    maxChannels: number;
    dailyBroadcastLimit: number;
    monthlyAiTokens: number;
    monthlyExternalApiCalls: number;
  };
}

interface SuperAdminOverview {
  totals: {
    totalTenants: number;
    activeTenants: number;
    totalChannels: number;
    onlineChannels: number;
    totalUsers: number;
    totalContacts: number;
  };
  infrastructure: {
    postgres: string;
    redis: string;
    evolution: string;
  };
  tenants: TenantItem[];
  channels: ChannelMonitorItem[];
  users: GlobalUserItem[];
  plans: PlatformPlanItem[];
}

export default function SuperAdminPage() {
  const { alertDialog, confirmDialog, toast } = useUiFeedback();
  const [tab, setTab] = useState<'tenants' | 'users' | 'plans' | 'channels' | 'audit'>('tenants');
  const loadAuditLogs = async (limit: number): Promise<SuperAdminAuditLogItem[]> => {
    const res = await apiFetch<SuperAdminAuditLogItem[]>(`/super-admin/audit-logs?limit=${limit}`);
    return Array.isArray(res) ? res : [];
  };
  const [data, setData] = useState<SuperAdminOverview | null>(null);
  const [loading, setLoading] = useState(true);

  // Edit Tenant & Quota Modal
  const [editingTenant, setEditingTenant] = useState<TenantItem | null>(null);
  const [editTenantName, setEditTenantName] = useState('');
  const [editTenantLogoUrl, setEditTenantLogoUrl] = useState('');
  const [maxChannels, setMaxChannels] = useState(3);
  const [dailyBroadcastLimit, setDailyBroadcastLimit] = useState(1000);
  const [monthlyAiTokens, setMonthlyAiTokens] = useState(500000);
  const [monthlyExternalApiCalls, setMonthlyExternalApiCalls] = useState(5000);
  const [saving, setSaving] = useState(false);

  // Create Tenant Modal
  const [showCreateTenant, setShowCreateTenant] = useState(false);
  const [newCompany, setNewCompany] = useState('');
  const [newOwnerName, setNewOwnerName] = useState('');
  const [newOwnerEmail, setNewOwnerEmail] = useState('');
  const [newOwnerPass, setNewOwnerPass] = useState('');
  const [newPlanCode, setNewPlanCode] = useState('starter');

  // Create / Edit Global User Modal
  const [showCreateUser, setShowCreateUser] = useState(false);
  const [editingUser, setEditingUser] = useState<GlobalUserItem | null>(null);
  const [editUFullName, setEditUFullName] = useState('');
  const [editUEmail, setEditUEmail] = useState('');
  const [editUTenantId, setEditUTenantId] = useState('');
  const [editURole, setEditURole] = useState('admin');
  const [editUActive, setEditUActive] = useState(true);
  const [editUPassword, setEditUPassword] = useState('');
  const [savingUser, setSavingUser] = useState(false);
  const [uTenantId, setUTenantId] = useState('');
  const [uName, setUName] = useState('');
  const [uEmail, setUEmail] = useState('');
  const [uPass, setUPass] = useState('');
  const [uRole, setURole] = useState('admin');

  // Create Master Plan Modal
  const [showCreatePlan, setShowCreatePlan] = useState(false);
  const [pCode, setPCode] = useState('');
  const [pName, setPName] = useState('');
  const [pPrice, setPPrice] = useState(0);
  const [pDesc, setPDesc] = useState('');

  async function loadOverview() {
    setLoading(true);
    try {
      const res = await apiFetch<SuperAdminOverview>('/super-admin/overview');
      setData(res);
      if (res.tenants.length && !uTenantId) {
        setUTenantId(res.tenants[0].id);
      }
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Gagal memuat konsol Super Admin', 'error');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void loadOverview();
  }, []);

  async function toggleTenantActive(t: TenantItem) {
    await apiFetch(`/super-admin/tenants/${t.id}`, {
      method: 'PATCH',
      body: JSON.stringify({ isActive: !t.isActive }),
    });
    toast(`Perusahaan "${t.name}" ${!t.isActive ? 'diaktifkan' : 'dinonaktifkan'}.`, 'success');
    await loadOverview();
  }

  function openEditQuotas(t: TenantItem) {
    setEditingTenant(t);
    setEditTenantName(t.name);
    setEditTenantLogoUrl(t.quotas?.logoUrl ?? '');
    setMaxChannels(t.quotas?.maxChannels ?? 3);
    setDailyBroadcastLimit(t.quotas?.dailyBroadcastLimit ?? 1000);
    setMonthlyAiTokens(t.quotas?.monthlyAiTokens ?? 500000);
    setMonthlyExternalApiCalls(t.quotas?.monthlyExternalApiCalls ?? 5000);
  }

  function applyPlanPreset(code: string) {
    const plan = data?.plans.find((p) => p.code === code);
    if (!plan) return;
    setMaxChannels(plan.quotas.maxChannels);
    setDailyBroadcastLimit(plan.quotas.dailyBroadcastLimit);
    setMonthlyAiTokens(plan.quotas.monthlyAiTokens);
    setMonthlyExternalApiCalls(plan.quotas.monthlyExternalApiCalls);
  }

  async function saveQuotas(e: React.FormEvent) {
    e.preventDefault();
    if (!editingTenant) return;
    setSaving(true);
    try {
      await apiFetch(`/super-admin/tenants/${editingTenant.id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          name: editTenantName.trim() || editingTenant.name,
          logoUrl: editTenantLogoUrl.trim(),
          quotas: {
            maxChannels: Number(maxChannels),
            dailyBroadcastLimit: Number(dailyBroadcastLimit),
            monthlyAiTokens: Number(monthlyAiTokens),
            monthlyExternalApiCalls: Number(monthlyExternalApiCalls),
          },
        }),
      });
      toast(`Perusahaan & kuota "${editTenantName.trim() || editingTenant.name}" berhasil diperbarui.`, 'success');
      setEditingTenant(null);
      await loadOverview();
    } finally {
      setSaving(false);
    }
  }

  async function handleCreateTenant(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    try {
      await apiFetch('/super-admin/tenants', {
        method: 'POST',
        body: JSON.stringify({
          companyName: newCompany,
          fullName: newOwnerName,
          email: newOwnerEmail,
          password: newOwnerPass,
          planCode: newPlanCode,
        }),
      });
      toast(`Perusahaan "${newCompany}" berhasil didaftarkan.`, 'success');
      setShowCreateTenant(false);
      setNewCompany('');
      setNewOwnerName('');
      setNewOwnerEmail('');
      setNewOwnerPass('');
      await loadOverview();
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Gagal mendaftarkan tenant', 'error');
    } finally {
      setSaving(false);
    }
  }

  async function handleCreateUser(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    try {
      await apiFetch('/super-admin/users', {
        method: 'POST',
        body: JSON.stringify({
          tenantId: uTenantId,
          fullName: uName,
          email: uEmail,
          password: uPass,
          role: uRole,
        }),
      });
      toast(`User "${uName}" berhasil ditambahkan.`, 'success');
      setShowCreateUser(false);
      setUName('');
      setUEmail('');
      setUPass('');
      await loadOverview();
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Gagal menambah user', 'error');
    } finally {
      setSaving(false);
    }
  }

  async function handleChangeUserRole(u: GlobalUserItem, role: string) {
    await apiFetch(`/super-admin/users/${u.id}`, {
      method: 'PATCH',
      body: JSON.stringify({ role }),
    });
    toast(`Peran ${u.fullName} diubah menjadi ${role}.`, 'success');
    await loadOverview();
  }

  function openEditUserModal(u: GlobalUserItem) {
    setEditingUser(u);
    setEditUFullName(u.fullName);
    setEditUEmail(u.email);
    setEditUTenantId(u.tenantId);
    setEditURole(u.role);
    setEditUActive(u.isActive);
    setEditUPassword('');
  }

  async function handleSaveEditUser(e: React.FormEvent) {
    e.preventDefault();
    if (!editingUser) return;
    if (editUPassword.trim() && editUPassword.trim().length < 6) {
      toast('Password baru minimal 6 karakter.', 'error');
      return;
    }
    setSavingUser(true);
    try {
      await apiFetch(`/super-admin/users/${editingUser.id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          fullName: editUFullName.trim(),
          email: editUEmail.trim().toLowerCase(),
          tenantId: editUTenantId,
          role: editURole,
          isActive: editUActive,
          ...(editUPassword.trim() ? { password: editUPassword.trim() } : {}),
        }),
      });
      toast(
        editUPassword.trim()
          ? `User ${editUFullName} diperbarui & password berhasil di-reset.`
          : `User ${editUFullName} berhasil diperbarui.`,
        'success',
      );
      setEditingUser(null);
      await loadOverview();
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Gagal memperbarui user.', 'error');
    } finally {
      setSavingUser(false);
    }
  }

  async function handleDeleteUser(u: GlobalUserItem) {
    const ok = await confirmDialog({
      title: 'Hapus User Platform',
      message: `Hapus user "${u.fullName}" (${u.email}) dari tenant ${u.tenantName}?`,
      confirmLabel: 'Hapus User',
    });
    if (!ok) return;
    await apiFetch(`/super-admin/users/${u.id}`, { method: 'DELETE' });
    toast(`User ${u.fullName} berhasil dihapus.`, 'success');
    await loadOverview();
  }

  async function handleCreatePlan(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    try {
      await apiFetch('/super-admin/plans', {
        method: 'POST',
        body: JSON.stringify({
          code: pCode,
          name: pName,
          description: pDesc,
          priceMonthly: Number(pPrice),
          quotas: {
            maxChannels: Number(maxChannels),
            dailyBroadcastLimit: Number(dailyBroadcastLimit),
            monthlyAiTokens: Number(monthlyAiTokens),
            monthlyExternalApiCalls: Number(monthlyExternalApiCalls),
          },
        }),
      });
      toast(`Master Paket "${pName}" berhasil dibuat.`, 'success');
      setShowCreatePlan(false);
      setPCode('');
      setPName('');
      setPDesc('');
      await loadOverview();
    } finally {
      setSaving(false);
    }
  }

  async function handleDeletePlan(p: PlatformPlanItem) {
    const ok = await confirmDialog({
      title: 'Hapus Master Paket',
      message: `Hapus paket "${p.name}"?`,
      confirmLabel: 'Hapus Paket',
    });
    if (!ok) return;
    await apiFetch(`/super-admin/plans/${p.id}`, { method: 'DELETE' });
    toast('Master Paket dihapus.', 'success');
    await loadOverview();
  }

  return (
    <AppShell
      title="Super Admin Platform (Kelola Master, Tenant & User)"
      action={
        <div className="flex items-center gap-2">
          <button
            onClick={() => void loadOverview()}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            <RefreshCw className="h-4 w-4" />
            Muat Ulang
          </button>
          <button
            onClick={() => setShowCreateTenant(true)}
            className="inline-flex items-center gap-1.5 rounded-xl bg-primary px-3.5 py-2 text-xs font-semibold text-white hover:bg-primary-hover"
          >
            <Plus className="h-4 w-4" />
            Daftarkan Perusahaan
          </button>
        </div>
      }
    >
      {loading || !data ? (
        <div className="rounded-2xl border border-slate-200 bg-white p-10 text-center text-sm text-slate-500">
          Memuat data lintas tenant & kesehatan infrastruktur...
        </div>
      ) : (
        <div className="space-y-6">
          {/* Infrastructure Status Bar */}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-4">
            <div className="rounded-2xl border border-slate-200/80 bg-white p-5">
              <div className="flex items-center justify-between text-xs font-semibold text-slate-500">
                <span>PERUSAHAAN TERDAFTAR</span>
                <Building2 className="h-4 w-4 text-blue-600" />
              </div>
              <p className="mt-2 text-2xl font-bold text-slate-900">{data.totals.totalTenants}</p>
              <p className="mt-1 text-xs text-emerald-700">{data.totals.activeTenants} Aktif</p>
            </div>

            <div className="rounded-2xl border border-slate-200/80 bg-white p-5">
              <div className="flex items-center justify-between text-xs font-semibold text-slate-500">
                <span>TOTAL KONEKSI SALURAN</span>
                <Smartphone className="h-4 w-4 text-emerald-600" />
              </div>
              <p className="mt-2 text-2xl font-bold text-slate-900">{data.totals.totalChannels}</p>
              <p className="mt-1 text-xs text-slate-500">
                {data.totals.onlineChannels} Terhubung (Online)
              </p>
            </div>

            <div className="rounded-2xl border border-slate-200/80 bg-white p-5">
              <div className="flex items-center justify-between text-xs font-semibold text-slate-500">
                <span>TOTAL USER & KONTAK</span>
                <Users className="h-4 w-4 text-indigo-600" />
              </div>
              <p className="mt-2 text-2xl font-bold text-slate-900">{data.totals.totalUsers}</p>
              <p className="mt-1 text-xs text-slate-500">
                {data.totals.totalContacts.toLocaleString('id-ID')} Kontak CRM
              </p>
            </div>

            <div className="rounded-2xl border border-slate-200/80 bg-white p-5">
              <div className="flex items-center justify-between text-xs font-semibold text-slate-500">
                <span>INFRASTRUKTUR INTI</span>
                <Server className="h-4 w-4 text-slate-600" />
              </div>
              <div className="mt-3 space-y-1 text-xs">
                {(['postgres', 'redis', 'evolution'] as const).map((svc) => {
                  const ok = data.infrastructure[svc] === 'up';
                  return (
                    <div key={svc} className="flex items-center justify-between">
                      <span className="font-medium uppercase text-slate-600">{svc}</span>
                      <span
                        className={`inline-flex items-center gap-1 font-bold ${
                          ok ? 'text-emerald-700' : 'text-rose-600'
                        }`}
                      >
                        {ok ? (
                          <CheckCircle2 className="h-3.5 w-3.5" />
                        ) : (
                          <XCircle className="h-3.5 w-3.5" />
                        )}
                        {ok ? 'UP' : 'DOWN'}
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>

          {/* 4 Tabs */}
          <div className="flex flex-wrap gap-2 border-b border-slate-200 pb-3">
            <button
              onClick={() => setTab('tenants')}
              className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 text-xs font-semibold ${
                tab === 'tenants'
                  ? 'bg-primary text-white'
                  : 'border border-slate-200 bg-white text-slate-600'
              }`}
            >
              <Building2 className="h-4 w-4" />
              Perusahaan / Tenant ({data.tenants.length})
            </button>
            <button
              onClick={() => setTab('users')}
              className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 text-xs font-semibold ${
                tab === 'users'
                  ? 'bg-primary text-white'
                  : 'border border-slate-200 bg-white text-slate-600'
              }`}
            >
              <Users className="h-4 w-4" />
              Semua User ({data.users.length})
            </button>
            <button
              onClick={() => setTab('plans')}
              className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 text-xs font-semibold ${
                tab === 'plans'
                  ? 'bg-primary text-white'
                  : 'border border-slate-200 bg-white text-slate-600'
              }`}
            >
              <Layers className="h-4 w-4" />
              Master Paket SaaS ({data.plans.length})
            </button>
            <button
              onClick={() => setTab('channels')}
              className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 text-xs font-semibold ${
                tab === 'channels'
                  ? 'bg-primary text-white'
                  : 'border border-slate-200 bg-white text-slate-600'
              }`}
            >
              <Activity className="h-4 w-4" />
              Monitor Koneksi ({data.channels.length})
            </button>
            <button
              onClick={() => setTab('audit')}
              className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 text-xs font-semibold ${
                tab === 'audit'
                  ? 'bg-primary text-primary-foreground'
                  : 'border border-border bg-card text-muted-foreground hover:bg-muted'
              }`}
            >
              <ShieldCheck className="h-4 w-4" strokeWidth={1.75} />
              Audit Log
            </button>
          </div>

          {tab === 'tenants' && (
            <div className="overflow-x-auto rounded-2xl border border-slate-200/80 bg-white">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-slate-200 bg-slate-50/70 text-xs font-semibold uppercase text-slate-500">
                  <tr>
                    <th className="px-6 py-3">Perusahaan & Kode</th>
                    <th className="px-6 py-3 text-center">User</th>
                    <th className="px-6 py-3 text-center">Saluran</th>
                    <th className="px-6 py-3 text-center">Kontak</th>
                    <th className="px-6 py-3">Kuota Paket</th>
                    <th className="px-6 py-3">Status</th>
                    <th className="px-6 py-3 text-right">Aksi</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {data.tenants.map((t) => (
                    <tr key={t.id} className="hover:bg-slate-50/60">
                      <td className="px-6 py-4">
                        <div className="flex items-center gap-3">
                          {t.quotas?.logoUrl ? (
                            <img
                              src={t.quotas.logoUrl}
                              alt={t.name}
                              className="h-9 w-9 shrink-0 rounded-xl border border-slate-200 bg-white object-contain p-0.5"
                            />
                          ) : (
                            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-blue-600 to-indigo-600 text-xs font-bold uppercase text-white">
                              {t.name
                                .split(' ')
                                .filter(Boolean)
                                .slice(0, 2)
                                .map((w) => w[0])
                                .join('') || 'CR'}
                            </span>
                          )}
                          <div>
                            <div className="font-bold text-slate-900">{t.name}</div>
                            <div className="font-mono text-xs text-slate-500">
                              {t.shortId} • {t.slug}
                            </div>
                          </div>
                        </div>
                      </td>
                      <td className="px-6 py-4 text-center font-semibold">{t.usersCount}</td>
                      <td className="px-6 py-4 text-center">
                        <span className="font-semibold text-slate-900">{t.channelsCount}</span>
                        <span className="ml-1 text-xs text-emerald-700">
                          ({t.connectedChannelsCount} online)
                        </span>
                      </td>
                      <td className="px-6 py-4 text-center font-semibold">
                        {t.contactsCount.toLocaleString('id-ID')}
                      </td>
                      <td className="px-6 py-4 text-xs text-slate-600">
                        <div>Max WA: {t.quotas?.maxChannels ?? 3}</div>
                        <div>
                          AI Token: {(t.quotas?.monthlyAiTokens ?? 500000).toLocaleString('id-ID')}
                        </div>
                      </td>
                      <td className="px-6 py-4">
                        <span
                          className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                            t.isActive
                              ? 'bg-emerald-50 text-emerald-700'
                              : 'bg-rose-50 text-rose-700'
                          }`}
                        >
                          {t.isActive ? 'Aktif' : 'Nonaktif'}
                        </span>
                      </td>
                      <td className="px-6 py-4 text-right">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            title="Lihat Detail Tenant"
                            onClick={() =>
                              void alertDialog({
                                variant: 'info',
                                title: t.name,
                                message: `Kode: ${t.shortId} • User: ${t.usersCount} • Nomor WA: ${t.channelsCount} • Kontak: ${t.contactsCount}`,
                                detail: `Max WA: ${t.quotas.maxChannels} | Broadcast/Hari: ${t.quotas.dailyBroadcastLimit} | Token AI/Bln: ${t.quotas.monthlyAiTokens}`,
                              })
                            }
                            className="rounded-lg p-1.5 text-slate-400 hover:bg-blue-50 hover:text-blue-600"
                          >
                            <Eye className="h-3.5 w-3.5" strokeWidth={1.75} />
                          </button>
                          <button
                            type="button"
                            title="Edit Perusahaan & Kuota"
                            onClick={() => openEditQuotas(t)}
                            className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1 text-xs font-semibold text-slate-700 hover:bg-amber-50 hover:text-amber-700"
                          >
                            <Pencil className="h-3.5 w-3.5" strokeWidth={1.75} />
                            Edit
                          </button>
                          <button
                            type="button"
                            onClick={() => void toggleTenantActive(t)}
                            className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-semibold ${
                              t.isActive
                                ? 'bg-rose-50 text-rose-700 hover:bg-rose-100'
                                : 'bg-emerald-50 text-emerald-700 hover:bg-emerald-100'
                            }`}
                          >
                            <Power className="h-3.5 w-3.5" strokeWidth={1.75} />
                            {t.isActive ? 'Suspend' : 'Aktifkan'}
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {tab === 'users' && (
            <div className="space-y-4">
              <div className="flex justify-end">
                <button
                  onClick={() => setShowCreateUser(true)}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-primary px-3.5 py-2 text-xs font-semibold text-white hover:bg-primary-hover"
                >
                  <Plus className="h-4 w-4" />
                  Tambah User ke Tenant
                </button>
              </div>
              <div className="overflow-x-auto rounded-2xl border border-slate-200/80 bg-white">
                <table className="w-full text-left text-sm">
                  <thead className="border-b border-slate-200 bg-slate-50/70 text-xs font-semibold uppercase text-slate-500">
                    <tr>
                      <th className="px-6 py-3">Nama & Email</th>
                      <th className="px-6 py-3">Perusahaan (Tenant)</th>
                      <th className="px-6 py-3">Peran (Role)</th>
                      <th className="px-6 py-3">Status</th>
                      <th className="px-6 py-3 text-right">Aksi</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {data.users.map((u) => (
                      <tr key={u.id} className="hover:bg-slate-50/60">
                        <td className="px-6 py-3.5">
                          <div className="font-semibold text-slate-900">{u.fullName}</div>
                          <div className="text-xs text-slate-500">{u.email}</div>
                        </td>
                        <td className="px-6 py-3.5">
                          <div className="font-medium text-slate-800">{u.tenantName}</div>
                          <div className="font-mono text-xs text-slate-400">
                            {u.tenantShortId}
                          </div>
                        </td>
                        <td className="px-6 py-3.5">
                          <select
                            value={u.role}
                            onChange={(e) => void handleChangeUserRole(u, e.target.value)}
                            className="rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-semibold"
                          >
                            <option value="super_admin">super_admin</option>
                            <option value="owner">owner</option>
                            <option value="admin">admin</option>
                            <option value="supervisor">supervisor</option>
                            <option value="agent">agent</option>
                          </select>
                        </td>
                        <td className="px-6 py-3.5">
                          <span
                            className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                              u.isActive
                                ? 'bg-emerald-50 text-emerald-700'
                                : 'bg-rose-50 text-rose-700'
                            }`}
                          >
                            {u.isActive ? 'Aktif' : 'Nonaktif'}
                          </span>
                        </td>
                        <td className="px-6 py-3.5 text-right">
                          <div className="inline-flex items-center gap-1">
                            <button
                              type="button"
                              title="Lihat Detail User"
                              onClick={() =>
                                void alertDialog({
                                  variant: 'info',
                                  title: u.fullName,
                                  message: `Email: ${u.email} • Tenant: ${u.tenantName} (${u.tenantShortId}) • Peran: ${u.role} • Status: ${u.isActive ? 'Aktif' : 'Nonaktif'}`,
                                })
                              }
                              className="rounded-lg p-1.5 text-slate-400 hover:bg-blue-50 hover:text-blue-600"
                            >
                              <Eye className="h-4 w-4" strokeWidth={1.75} />
                            </button>
                            <button
                              type="button"
                              title="Edit User & Reset Password"
                              onClick={() => openEditUserModal(u)}
                              className="rounded-lg p-1.5 text-slate-400 hover:bg-amber-50 hover:text-amber-600"
                            >
                              <Pencil className="h-4 w-4" strokeWidth={1.75} />
                            </button>
                            <button
                              type="button"
                              title="Hapus User"
                              onClick={() => void handleDeleteUser(u)}
                              className="rounded-lg p-1.5 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                            >
                              <Trash2 className="h-4 w-4" strokeWidth={1.75} />
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {tab === 'plans' && (
            <div className="space-y-4">
              <div className="flex justify-end">
                <button
                  onClick={() => setShowCreatePlan(true)}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-primary px-3.5 py-2 text-xs font-semibold text-white hover:bg-primary-hover"
                >
                  <Plus className="h-4 w-4" />
                  Tambah Master Paket
                </button>
              </div>
              <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
                {data.plans.map((p) => (
                  <div
                    key={p.id}
                    className="flex flex-col justify-between rounded-2xl border border-slate-200/80 bg-white p-5"
                  >
                    <div>
                      <div className="flex items-start justify-between">
                        <div>
                          <span className="font-mono text-xs uppercase text-blue-600">
                            {p.code}
                          </span>
                          <h3 className="text-lg font-bold text-slate-900">{p.name}</h3>
                        </div>
                        <button
                          onClick={() => void handleDeletePlan(p)}
                          className="rounded-lg p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </div>
                      <p className="mt-1 text-xl font-bold text-emerald-700">
                        Rp {p.priceMonthly.toLocaleString('id-ID')}
                        <span className="text-xs font-normal text-slate-500"> / bulan</span>
                      </p>
                      {p.description && (
                        <p className="mt-2 text-xs text-slate-500">{p.description}</p>
                      )}
                      <div className="mt-4 space-y-1 border-t border-slate-100 pt-3 text-xs text-slate-600">
                        <div>Max Nomor WA: {p.quotas.maxChannels}</div>
                        <div>
                          Broadcast/Hari: {p.quotas.dailyBroadcastLimit.toLocaleString('id-ID')}
                        </div>
                        <div>
                          Token AI/Bulan: {p.quotas.monthlyAiTokens.toLocaleString('id-ID')}
                        </div>
                        <div>
                          API Eksternal/Bulan:{' '}
                          {p.quotas.monthlyExternalApiCalls.toLocaleString('id-ID')}
                        </div>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {tab === 'channels' && (
            <div className="overflow-x-auto rounded-2xl border border-slate-200/80 bg-white">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-slate-200 bg-slate-50/70 text-xs font-semibold uppercase text-slate-500">
                  <tr>
                    <th className="px-6 py-3">Perusahaan (Tenant)</th>
                    <th className="px-6 py-3">Nama Saluran & Nomor</th>
                    <th className="px-6 py-3">Tipe Engine</th>
                    <th className="px-6 py-3">Instance / Number Key</th>
                    <th className="px-6 py-3">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {data.channels.map((ch) => (
                    <tr key={ch.id} className="hover:bg-slate-50/60">
                      <td className="px-6 py-3.5">
                        <div className="font-semibold text-slate-900">{ch.tenantName}</div>
                        <div className="font-mono text-xs text-slate-400">{ch.tenantShortId}</div>
                      </td>
                      <td className="px-6 py-3.5">
                        <div className="font-semibold text-slate-900">{ch.name}</div>
                        <div className="text-xs text-slate-500">{ch.phoneNumber || '-'}</div>
                      </td>
                      <td className="px-6 py-3.5 text-xs font-semibold text-blue-700">
                        {ch.engineType}
                      </td>
                      <td className="px-6 py-3.5 font-mono text-xs text-slate-600">
                        <div>{ch.instanceName}</div>
                        <div className="text-slate-400">{ch.numberKey}</div>
                      </td>
                      <td className="px-6 py-3.5">
                        <span
                          className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                            ch.status === 'open'
                              ? 'bg-emerald-50 text-emerald-700'
                              : 'bg-rose-50 text-rose-700'
                          }`}
                        >
                          {ch.status === 'open' ? 'Terhubung' : ch.status}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {tab === 'audit' && <AuditLogsTab loadLogs={loadAuditLogs} />}
        </div>
      )}

      {/* Create Tenant Modal */}
      {showCreateTenant && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-900/50 p-4">
          <div className="w-full max-w-md rounded-2xl bg-white p-6 shadow-xl">
            <div className="flex items-center justify-between border-b border-slate-200 pb-3">
              <h3 className="text-base font-bold text-slate-900">
                Daftarkan Perusahaan / Tenant Baru
              </h3>
              <button onClick={() => setShowCreateTenant(false)}>
                <X className="h-5 w-5 text-slate-400" />
              </button>
            </div>
            <form onSubmit={handleCreateTenant} className="mt-4 space-y-3 text-sm">
              <input
                required
                value={newCompany}
                onChange={(e) => setNewCompany(e.target.value)}
                placeholder="Nama Perusahaan"
                className="w-full rounded-xl border border-slate-200 px-3 py-2"
              />
              <input
                required
                value={newOwnerName}
                onChange={(e) => setNewOwnerName(e.target.value)}
                placeholder="Nama Pemilik (Owner)"
                className="w-full rounded-xl border border-slate-200 px-3 py-2"
              />
              <input
                type="email"
                required
                value={newOwnerEmail}
                onChange={(e) => setNewOwnerEmail(e.target.value)}
                placeholder="Email Owner"
                className="w-full rounded-xl border border-slate-200 px-3 py-2"
              />
              <PasswordInput
                required
                minLength={8}
                value={newOwnerPass}
                onChange={(e) => setNewOwnerPass(e.target.value)}
                placeholder="Password (min 8 karakter)"
                className="w-full rounded-xl border border-slate-200 px-3 py-2"
              />
              <select
                value={newPlanCode}
                onChange={(e) => setNewPlanCode(e.target.value)}
                className="w-full rounded-xl border border-slate-200 px-3 py-2"
              >
                {data?.plans.map((p) => (
                  <option key={p.id} value={p.code}>
                    Paket {p.name} (Rp {p.priceMonthly.toLocaleString('id-ID')}/bln)
                  </option>
                ))}
              </select>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowCreateTenant(false)}
                  className="rounded-xl border border-slate-200 px-4 py-2 text-xs font-semibold"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="rounded-xl bg-primary px-4 py-2 text-xs font-semibold text-white"
                >
                  {saving ? 'Mendaftarkan...' : 'Daftarkan'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Create Global User Modal */}
      {showCreateUser && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-900/50 p-4">
          <div className="w-full max-w-md rounded-2xl bg-white p-6 shadow-xl">
            <div className="flex items-center justify-between border-b border-slate-200 pb-3">
              <h3 className="text-base font-bold text-slate-900">Tambah User ke Tenant</h3>
              <button onClick={() => setShowCreateUser(false)}>
                <X className="h-5 w-5 text-slate-400" />
              </button>
            </div>
            <form onSubmit={handleCreateUser} className="mt-4 space-y-3 text-sm">
              <select
                required
                value={uTenantId}
                onChange={(e) => setUTenantId(e.target.value)}
                className="w-full rounded-xl border border-slate-200 px-3 py-2"
              >
                {data?.tenants.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name} ({t.shortId})
                  </option>
                ))}
              </select>
              <input
                required
                value={uName}
                onChange={(e) => setUName(e.target.value)}
                placeholder="Nama Lengkap"
                className="w-full rounded-xl border border-slate-200 px-3 py-2"
              />
              <input
                type="email"
                required
                value={uEmail}
                onChange={(e) => setUEmail(e.target.value)}
                placeholder="Email"
                className="w-full rounded-xl border border-slate-200 px-3 py-2"
              />
              <PasswordInput
                required
                minLength={6}
                value={uPass}
                onChange={(e) => setUPass(e.target.value)}
                placeholder="Password (min 6 karakter)"
                className="w-full rounded-xl border border-slate-200 px-3 py-2"
              />
              <select
                value={uRole}
                onChange={(e) => setURole(e.target.value)}
                className="w-full rounded-xl border border-slate-200 px-3 py-2"
              >
                <option value="owner">owner</option>
                <option value="admin">admin</option>
                <option value="supervisor">supervisor</option>
                <option value="agent">agent</option>
                <option value="super_admin">super_admin</option>
              </select>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowCreateUser(false)}
                  className="rounded-xl border border-slate-200 px-4 py-2 text-xs font-semibold"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="rounded-xl bg-primary px-4 py-2 text-xs font-semibold text-white"
                >
                  {saving ? 'Menyimpan...' : 'Simpan User'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Create Master Plan Modal */}
      {showCreatePlan && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-900/50 p-4">
          <div className="w-full max-w-md rounded-2xl bg-white p-6 shadow-xl">
            <div className="flex items-center justify-between border-b border-slate-200 pb-3">
              <h3 className="text-base font-bold text-slate-900">Tambah Master Paket SaaS</h3>
              <button onClick={() => setShowCreatePlan(false)}>
                <X className="h-5 w-5 text-slate-400" />
              </button>
            </div>
            <form onSubmit={handleCreatePlan} className="mt-4 space-y-3 text-sm">
              <div className="grid grid-cols-2 gap-2">
                <input
                  required
                  value={pCode}
                  onChange={(e) => setPCode(e.target.value)}
                  placeholder="Kode (misal: pro)"
                  className="rounded-xl border border-slate-200 px-3 py-2"
                />
                <input
                  required
                  value={pName}
                  onChange={(e) => setPName(e.target.value)}
                  placeholder="Nama Paket"
                  className="rounded-xl border border-slate-200 px-3 py-2"
                />
              </div>
              <input
                type="number"
                value={pPrice}
                onChange={(e) => setPPrice(Number(e.target.value))}
                placeholder="Harga Bulanan (Rp)"
                className="w-full rounded-xl border border-slate-200 px-3 py-2"
              />
              <input
                value={pDesc}
                onChange={(e) => setPDesc(e.target.value)}
                placeholder="Deskripsi singkat"
                className="w-full rounded-xl border border-slate-200 px-3 py-2"
              />
              <div className="grid grid-cols-2 gap-2">
                <input
                  type="number"
                  value={maxChannels}
                  onChange={(e) => setMaxChannels(Number(e.target.value))}
                  placeholder="Max WA"
                  className="rounded-xl border border-slate-200 px-3 py-2"
                />
                <input
                  type="number"
                  value={dailyBroadcastLimit}
                  onChange={(e) => setDailyBroadcastLimit(Number(e.target.value))}
                  placeholder="Broadcast/Hari"
                  className="rounded-xl border border-slate-200 px-3 py-2"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowCreatePlan(false)}
                  className="rounded-xl border border-slate-200 px-4 py-2 text-xs font-semibold"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="rounded-xl bg-primary px-4 py-2 text-xs font-semibold text-white"
                >
                  {saving ? 'Menyimpan...' : 'Simpan Paket'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Edit Tenant Quota Modal */}
      {editingTenant && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-900/50 p-4">
          <div className="w-full max-w-md rounded-2xl bg-white p-6 shadow-xl">
            <div className="flex items-center justify-between border-b border-slate-200 pb-3">
              <div>
                <h3 className="text-base font-bold text-slate-900">
                  Kelola Perusahaan &amp; Kuota
                </h3>
                <p className="text-xs text-slate-500">Kode: {editingTenant.shortId}</p>
              </div>
              <button onClick={() => setEditingTenant(null)}>
                <X className="h-5 w-5 text-slate-400" />
              </button>
            </div>
            <form onSubmit={saveQuotas} className="mt-4 space-y-3 text-sm">
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  Nama Perusahaan
                </label>
                <input
                  required
                  value={editTenantName}
                  onChange={(e) => setEditTenantName(e.target.value)}
                  className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  URL Logo Perusahaan (Opsional)
                </label>
                <input
                  value={editTenantLogoUrl}
                  onChange={(e) => setEditTenantLogoUrl(e.target.value)}
                  placeholder="https://perusahaan.com/logo.png"
                  className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  Terapkan Template Master Paket
                </label>
                <select
                  onChange={(e) => applyPlanPreset(e.target.value)}
                  defaultValue=""
                  className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs"
                >
                  <option value="" disabled>
                    -- Pilih Master Paket untuk isi otomatis --
                  </option>
                  {data?.plans.map((p) => (
                    <option key={p.id} value={p.code}>
                      {p.name} (Max WA: {p.quotas.maxChannels})
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  Maksimum Nomor WA & Saluran
                </label>
                <input
                  type="number"
                  min={1}
                  value={maxChannels}
                  onChange={(e) => setMaxChannels(Number(e.target.value))}
                  className="w-full rounded-xl border border-slate-200 px-3 py-2"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  Batas Broadcast Harian
                </label>
                <input
                  type="number"
                  min={0}
                  value={dailyBroadcastLimit}
                  onChange={(e) => setDailyBroadcastLimit(Number(e.target.value))}
                  className="w-full rounded-xl border border-slate-200 px-3 py-2"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  Kuota Token AI Bulanan
                </label>
                <input
                  type="number"
                  min={0}
                  value={monthlyAiTokens}
                  onChange={(e) => setMonthlyAiTokens(Number(e.target.value))}
                  className="w-full rounded-xl border border-slate-200 px-3 py-2"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  Kuota API Eksternal Bulanan
                </label>
                <input
                  type="number"
                  min={0}
                  value={monthlyExternalApiCalls}
                  onChange={(e) => setMonthlyExternalApiCalls(Number(e.target.value))}
                  className="w-full rounded-xl border border-slate-200 px-3 py-2"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setEditingTenant(null)}
                  className="rounded-xl border border-slate-200 px-4 py-2 text-xs font-semibold"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-primary px-4 py-2 text-xs font-semibold text-white hover:bg-primary-hover disabled:opacity-50"
                >
                  <Database className="h-3.5 w-3.5" />
                  {saving ? 'Menyimpan...' : 'Simpan Perubahan'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {editingUser && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-900/50 p-4">
          <div className="w-full max-w-md rounded-2xl bg-white p-6 shadow-xl">
            <div className="flex items-center justify-between border-b border-slate-200 pb-3">
              <div>
                <h3 className="text-base font-bold text-slate-900">
                  Edit User &amp; Reset Password
                </h3>
                <p className="text-xs text-slate-500">{editingUser.email}</p>
              </div>
              <button type="button" onClick={() => setEditingUser(null)}>
                <X className="h-5 w-5 text-slate-400" />
              </button>
            </div>
            <form onSubmit={handleSaveEditUser} className="mt-4 space-y-3 text-sm">
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  Nama Lengkap
                </label>
                <input
                  required
                  value={editUFullName}
                  onChange={(e) => setEditUFullName(e.target.value)}
                  className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  Email Login
                </label>
                <input
                  required
                  type="email"
                  value={editUEmail}
                  onChange={(e) => setEditUEmail(e.target.value)}
                  className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs"
                />
              </div>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-700">
                    Perusahaan (Tenant)
                  </label>
                  <select
                    value={editUTenantId}
                    onChange={(e) => setEditUTenantId(e.target.value)}
                    className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs"
                  >
                    {data?.tenants.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.name} ({t.shortId})
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-700">
                    Peran (Role)
                  </label>
                  <select
                    value={editURole}
                    onChange={(e) => setEditURole(e.target.value)}
                    className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs"
                  >
                    <option value="super_admin">super_admin</option>
                    <option value="owner">owner</option>
                    <option value="admin">admin</option>
                    <option value="supervisor">supervisor</option>
                    <option value="agent">agent</option>
                  </select>
                </div>
              </div>
              <div className="flex items-center justify-between rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5">
                <span className="text-xs font-semibold text-slate-700">Status Akun Aktif</span>
                <button
                  type="button"
                  role="switch"
                  aria-checked={editUActive}
                  onClick={() => setEditUActive((v) => !v)}
                  className={`relative inline-flex h-5 w-9 items-center rounded-full transition-colors ${
                    editUActive ? 'bg-primary' : 'bg-slate-300'
                  }`}
                >
                  <span
                    className={`inline-block h-3.5 w-3.5 transform rounded-full bg-white transition-transform ${
                      editUActive ? 'translate-x-4.5' : 'translate-x-1'
                    }`}
                  />
                </button>
              </div>
              <div className="rounded-xl border border-amber-200/80 bg-amber-50/50 p-3">
                <label className="mb-1 block text-xs font-semibold text-amber-900">
                  Reset Password Baru (Opsional)
                </label>
                <PasswordInput
                  value={editUPassword}
                  onChange={(e) => setEditUPassword(e.target.value)}
                  placeholder="Kosongkan jika tidak reset password (min 6 karakter)"
                  className="w-full rounded-xl border border-amber-200 bg-white px-3 py-2 text-xs"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setEditingUser(null)}
                  className="rounded-xl border border-slate-200 px-4 py-2 text-xs font-semibold"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={savingUser}
                  className="rounded-xl bg-primary px-4 py-2 text-xs font-semibold text-primary-foreground hover:bg-primary-hover disabled:opacity-50"
                >
                  {savingUser ? 'Menyimpan...' : 'Simpan Perubahan'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </AppShell>
  );
}