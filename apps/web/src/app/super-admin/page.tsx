'use client';

import { useEffect, useState } from 'react';
import {
  Activity,
  Building2,
  CheckCircle2,
  Database,
  HardDrive,
  Layers,
  Palette,
  Plus,
  RefreshCw,
  Server,
  Smartphone,
  Users,
  X,
  XCircle, ShieldCheck, SlidersHorizontal, Cpu, PlugZap,
} from 'lucide-react';
import { AppShell } from '@/components/AppShell';
import { PasswordInput } from '@/components/PasswordInput';
import { useUiFeedback } from '@/components/UiFeedback';
import { apiFetch, startImpersonationSession } from '@/lib/api';

import { AuditLogsTab, type SuperAdminAuditLogItem } from './AuditLogsTab';
import { ErpAiHubTab, type AiGovernancePayload, type ErpHubPayload } from './ErpAiHubTab';
import { QueueHealthTab, type QueueHealthPayload } from './QueueHealthTab';
import { FeatureFlagsTab } from './FeatureFlagsTab';
import { BrandingTab } from './BrandingTab';
import { MediaStorageSettings } from '@/components/settings/MediaStorageSettings';

import { TenantsTab } from './TenantsTab';
import { UsersTab } from './UsersTab';
import { PlansTab } from './PlansTab';
import { ChannelsTab } from './ChannelsTab';
import type { TenantItem, GlobalUserItem, PlatformPlanItem, SuperAdminOverview } from './types';

export default function SuperAdminPage() {
  const { confirmDialog, toast } = useUiFeedback();
  const [tab, setTab] = useState<'tenants' | 'users' | 'plans' | 'channels' | 'flags' | 'audit' | 'queues' | 'erp-ai' | 'branding' | 'storage'>('tenants');
  const loadAuditLogs = async (limit: number): Promise<SuperAdminAuditLogItem[]> => {
    const res = await apiFetch<SuperAdminAuditLogItem[]>(`/super-admin/audit-logs?limit=${limit}`);
    return Array.isArray(res) ? res : [];
  };
  const [forceLogoutTarget, setForceLogoutTarget] = useState<
    | { kind: 'user'; id: string; label: string; subLabel: string }
    | { kind: 'tenant'; id: string; label: string; subLabel: string }
    | null
  >(null);
  const [forceLogoutBusy, setForceLogoutBusy] = useState(false);
  const [impersonatingUser, setImpersonatingUser] = useState<GlobalUserItem | null>(null);
  const [impReason, setImpReason] = useState('');
  const [impTtl, setImpTtl] = useState(15);
  const [impError, setImpError] = useState<string | null>(null);
  const [impBusy, setImpBusy] = useState(false);

  const openForceLogoutUser = (u: GlobalUserItem) => {
    setForceLogoutTarget({
      kind: 'user',
      id: u.id,
      label: u.fullName,
      subLabel: `${u.email} • ${u.tenantName} (${u.tenantShortId})`,
    });
  };
  const openForceLogoutTenant = (t: TenantItem) => {
    setForceLogoutTarget({
      kind: 'tenant',
      id: t.id,
      label: t.name,
      subLabel: `Kode: ${t.shortId} • Seluruh user non-super_admin akan dikeluarkan`,
    });
  };
  const handleConfirmForceLogout = async () => {
    if (!forceLogoutTarget) return;
    setForceLogoutBusy(true);
    try {
      if (forceLogoutTarget.kind === 'user') {
        await apiFetch(`/super-admin/users/${encodeURIComponent(forceLogoutTarget.id)}/force-logout`, {
          method: 'POST',
        });
        toast(`Seluruh sesi aktif "${forceLogoutTarget.label}" berhasil dicabut.`, 'success');
      } else {
        const res = await apiFetch<{ ok: boolean; affectedUsers: number }>(
          `/super-admin/tenants/${encodeURIComponent(forceLogoutTarget.id)}/force-logout`,
          { method: 'POST' },
        );
        toast(
          `Force logout tenant selesai (${res?.affectedUsers ?? 0} akun dicabut sesinya).`,
          'success',
        );
      }
      setForceLogoutTarget(null);
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Gagal menjalankan force logout.', 'info');
    } finally {
      setForceLogoutBusy(false);
    }
  };
  const openImpersonateModal = (u: GlobalUserItem) => {
    setImpersonatingUser(u);
    setImpReason('');
    setImpTtl(15);
    setImpError(null);
  };
  const handleSubmitImpersonate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!impersonatingUser) return;
    const cleanReason = impReason.trim();
    if (cleanReason.length < 5) {
      setImpError('Alasan atau nomor tiket minimal 5 karakter.');
      return;
    }
    setImpBusy(true);
    setImpError(null);
    try {
      const res = await apiFetch<{
        ok: boolean;
        accessToken: string;
        expiresAt: string;
        user: { id: string; tenantId: string; email: string; fullName: string; role: string };
        tenant: { id: string; shortId: string; name: string };
      }>(`/super-admin/users/${encodeURIComponent(impersonatingUser.id)}/impersonate`, {
        method: 'POST',
        body: JSON.stringify({ reason: cleanReason, ttlMinutes: impTtl }),
      });
      startImpersonationSession({
        accessToken: res.accessToken,
        user: res.user,
        tenant: res.tenant,
        reason: cleanReason,
        expiresAt: res.expiresAt,
      });
      window.location.href = '/';
    } catch (err) {
      setImpError(err instanceof Error ? err.message : 'Gagal memulai sesi impersonasi.');
    } finally {
      setImpBusy(false);
    }
  };
  const loadErpHub = async (): Promise<ErpHubPayload> => {
    return apiFetch<ErpHubPayload>('/super-admin/erp-hub');
  };
  const loadAiGovernance = async (): Promise<AiGovernancePayload> => {
    return apiFetch<AiGovernancePayload>('/super-admin/ai-governance');
  };
  const updateTenantAiAdvisor = async (
    tenantId: string,
    patch: { advisorEnabled?: boolean; monthlyAdvisorTokenCap?: number | null },
  ): Promise<void> => {
    await apiFetch(`/super-admin/tenants/${encodeURIComponent(tenantId)}/ai-advisor`, {
      method: 'PATCH',
      body: JSON.stringify(patch),
    });
    toast('Pengaturan AI Advisor tenant berhasil diperbarui.', 'success');
  };
  const loadQueueHealth = async (): Promise<QueueHealthPayload> => {
    return apiFetch<QueueHealthPayload>('/super-admin/queues');
  };
  const toggleQueuePause = async (queueName: string, pause: boolean): Promise<void> => {
    const action = pause ? 'pause' : 'resume';
    await apiFetch(`/super-admin/queues/${encodeURIComponent(queueName)}/${action}`, {
      method: 'POST',
    });
    toast(`Antrean "${queueName}" berhasil ${pause ? 'dijeda' : 'dilanjutkan'}.`, 'success');
  };
  const retryQueueJob = async (queueName: string, jobId: string): Promise<void> => {
    await apiFetch(
      `/super-admin/queues/${encodeURIComponent(queueName)}/jobs/${encodeURIComponent(jobId)}/retry`,
      { method: 'POST' },
    );
    toast(`Job #${jobId} dikirim ulang ke antrean.`, 'success');
  };
  const removeQueueJob = async (queueName: string, jobId: string): Promise<void> => {
    await apiFetch(
      `/super-admin/queues/${encodeURIComponent(queueName)}/jobs/${encodeURIComponent(jobId)}`,
      { method: 'DELETE' },
    );
    toast(`Job #${jobId} dihapus dari antrean.`, 'success');
  };
  const syncChannelStatus = async (channelId: string): Promise<void> => {
    const res = await apiFetch<{
      ok: boolean;
      id: string;
      status: string;
      updated: boolean;
      reason?: string;
    }>(`/super-admin/channels/${encodeURIComponent(channelId)}/sync-status`, {
      method: 'POST',
    });
    if (res?.status) {
      setData((prev) =>
        prev
          ? {
              ...prev,
              channels: prev.channels.map((c) =>
                c.id === channelId ? { ...c, status: res.status } : c,
              ),
              totals: {
                ...prev.totals,
                onlineChannels: prev.channels.filter((c) =>
                  c.id === channelId ? res.status === 'open' : c.status === 'open',
                ).length,
              },
            }
          : prev,
      );
    }
    if (res?.reason === 'skipped_non_evolution') {
      toast('Channel Cloud API dilewati (bukan instance Evolution/Baileys).', 'info');
    } else if (res?.reason) {
      toast(`Sinkronisasi channel selesai dengan catatan: ${res.reason}`, 'info');
    } else {
      toast(`Status channel diperbarui: ${res?.status ?? '-'}.`, 'success');
    }
  };
  const syncAllChannelsStatus = async (): Promise<void> => {
    const res = await apiFetch<{
      ok: boolean;
      total: number;
      updatedCount: number;
      results: Array<{ id: string; status: string; updated: boolean }>;
    }>('/super-admin/channels/sync-status', { method: 'POST' });
    const statusMap = new Map<string, string>();
    for (const r of res?.results ?? []) statusMap.set(r.id, r.status);
    if (statusMap.size > 0) {
      setData((prev) => {
        if (!prev) return prev;
        const nextChannels = prev.channels.map((c) =>
          statusMap.has(c.id) ? { ...c, status: statusMap.get(c.id) ?? c.status } : c,
        );
        return {
          ...prev,
          channels: nextChannels,
          totals: {
            ...prev.totals,
            onlineChannels: nextChannels.filter((c) => c.status === 'open').length,
          },
        };
      });
    }
    toast(
      `Sinkronisasi massal selesai (${res?.updatedCount ?? 0} dari ${res?.total ?? 0} channel berubah).`,
      'success',
    );
  };
  const updateTenantFlags = async (
    tenantId: string,
    flags: Record<string, boolean>,
  ): Promise<Record<string, boolean>> => {
    const res = await apiFetch<{ ok: boolean; featureFlags: Record<string, boolean> }>(
      `/super-admin/tenants/${tenantId}/flags`,
      {
        method: 'PATCH',
      body: JSON.stringify({ flags }),
      },
    );
    const updated = res?.featureFlags ?? flags;
    setData((prev) =>
      prev
        ? {
            ...prev,
            tenants: prev.tenants.map((t) =>
              t.id === tenantId
                ? { ...t, featureFlags: { ...(t.featureFlags ?? {}), ...updated } }
                : t,
            ),
          }
        : prev,
    );
    toast('Feature flag berhasil diperbarui.', 'success');
    return updated;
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
            className="inline-flex items-center gap-1.5 rounded-xl border border-border bg-card px-3 py-2 text-xs font-semibold text-foreground/90 hover:bg-muted/50"
          >
            <RefreshCw className="h-4 w-4" />
            Muat Ulang
          </button>
          <button
            onClick={() => setShowCreateTenant(true)}
            className="inline-flex items-center gap-1.5 rounded-xl bg-primary px-3.5 py-2 text-xs font-semibold text-primary-foreground hover:bg-primary-hover"
          >
            <Plus className="h-4 w-4" />
            Daftarkan Perusahaan
          </button>
        </div>
      }
    >
      {loading || !data ? (
        <div className="rounded-2xl border border-border bg-card p-10 text-center text-sm text-muted-foreground">
          Memuat data lintas tenant & kesehatan infrastruktur...
        </div>
      ) : (
        <div className="space-y-6">
          {/* Infrastructure Status Bar */}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-4">
            <div className="rounded-2xl border border-border bg-card p-5">
              <div className="flex items-center justify-between text-xs font-semibold text-muted-foreground">
                <span>PERUSAHAAN TERDAFTAR</span>
                <Building2 className="h-4 w-4 text-blue-600" />
              </div>
              <p className="mt-2 text-2xl font-bold text-foreground">{data.totals.totalTenants}</p>
              <p className="mt-1 text-xs text-emerald-700 dark:text-emerald-300">{data.totals.activeTenants} Aktif</p>
            </div>

            <div className="rounded-2xl border border-border bg-card p-5">
              <div className="flex items-center justify-between text-xs font-semibold text-muted-foreground">
                <span>TOTAL KONEKSI SALURAN</span>
                <Smartphone className="h-4 w-4 text-emerald-600" />
              </div>
              <p className="mt-2 text-2xl font-bold text-foreground">{data.totals.totalChannels}</p>
              <p className="mt-1 text-xs text-muted-foreground">
                {data.totals.onlineChannels} Terhubung (Online)
              </p>
            </div>

            <div className="rounded-2xl border border-border bg-card p-5">
              <div className="flex items-center justify-between text-xs font-semibold text-muted-foreground">
                <span>TOTAL USER & KONTAK</span>
                <Users className="h-4 w-4 text-indigo-600" />
              </div>
              <p className="mt-2 text-2xl font-bold text-foreground">{data.totals.totalUsers}</p>
              <p className="mt-1 text-xs text-muted-foreground">
                {data.totals.totalContacts.toLocaleString('id-ID')} Kontak CRM
              </p>
            </div>

            <div className="rounded-2xl border border-border bg-card p-5">
              <div className="flex items-center justify-between text-xs font-semibold text-muted-foreground">
                <span>INFRASTRUKTUR INTI</span>
                <Server className="h-4 w-4 text-muted-foreground" />
              </div>
              <div className="mt-3 space-y-1 text-xs">
                {(['postgres', 'redis', 'evolution'] as const).map((svc) => {
                  const ok = data.infrastructure[svc] === 'up';
                  return (
                    <div key={svc} className="flex items-center justify-between">
                      <span className="font-medium uppercase text-muted-foreground">{svc}</span>
                      <span
                        className={`inline-flex items-center gap-1 font-bold ${
                          ok ? 'text-emerald-700 dark:text-emerald-300' : 'text-rose-600'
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
          <div className="flex flex-wrap gap-2 border-b border-border pb-3">
            <button
              onClick={() => setTab('tenants')}
              className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 text-xs font-semibold ${
                tab === 'tenants'
                  ? 'bg-primary text-primary-foreground'
                  : 'border border-border bg-card text-muted-foreground'
              }`}
            >
              <Building2 className="h-4 w-4" />
              Perusahaan / Tenant ({data.tenants.length})
            </button>
            <button
              onClick={() => setTab('users')}
              className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 text-xs font-semibold ${
                tab === 'users'
                  ? 'bg-primary text-primary-foreground'
                  : 'border border-border bg-card text-muted-foreground'
              }`}
            >
              <Users className="h-4 w-4" />
              Semua User ({data.users.length})
            </button>
            <button
              onClick={() => setTab('plans')}
              className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 text-xs font-semibold ${
                tab === 'plans'
                  ? 'bg-primary text-primary-foreground'
                  : 'border border-border bg-card text-muted-foreground'
              }`}
            >
              <Layers className="h-4 w-4" />
              Master Paket SaaS ({data.plans.length})
            </button>
            <button
              onClick={() => setTab('channels')}
              className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 text-xs font-semibold ${
                tab === 'channels'
                  ? 'bg-primary text-primary-foreground'
                  : 'border border-border bg-card text-muted-foreground'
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
            <button
              onClick={() => setTab('flags')}
              className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 text-xs font-semibold ${
                tab === 'flags'
                  ? 'bg-primary text-primary-foreground'
                  : 'border border-border bg-card text-muted-foreground hover:bg-muted'
              }`}
            >
              <SlidersHorizontal className="h-4 w-4" strokeWidth={1.75} />
              Feature Flags
            </button>
            <button
              onClick={() => setTab('queues')}
              className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 text-xs font-semibold ${
                tab === 'queues'
                  ? 'bg-primary text-primary-foreground'
                  : 'border border-border bg-card text-muted-foreground hover:bg-muted'
              }`}
            >
              <Cpu className="h-4 w-4" strokeWidth={1.75} />
              Queue & Health
            </button>
            <button
              onClick={() => setTab('erp-ai')}
              className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 text-xs font-semibold ${
                tab === 'erp-ai'
                  ? 'bg-primary text-primary-foreground'
                  : 'border border-border bg-card text-muted-foreground hover:bg-muted'
              }`}
            >
              <PlugZap className="h-4 w-4" strokeWidth={1.75} />
              ERP & AI Hub
            </button>
            <button
              onClick={() => setTab('branding')}
              className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 text-xs font-semibold ${
                tab === 'branding'
                  ? 'bg-primary text-primary-foreground'
                  : 'border border-border bg-card text-muted-foreground hover:bg-muted'
              }`}
            >
              <Palette className="h-4 w-4" strokeWidth={1.75} />
              Branding & Favicon
            </button>
            <button
              onClick={() => setTab('storage')}
              className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 text-xs font-semibold ${
                tab === 'storage'
                  ? 'bg-primary text-primary-foreground'
                  : 'border border-border bg-card text-muted-foreground hover:bg-muted'
              }`}
            >
              <HardDrive className="h-4 w-4" strokeWidth={1.75} />
              Penyimpanan Media
            </button>
          </div>

          {tab === 'tenants' && <TenantsTab data={data} toggleTenantActive={toggleTenantActive} openEditQuotas={openEditQuotas} openForceLogoutTenant={openForceLogoutTenant} />}

          {tab === 'users' && <UsersTab data={data} setShowCreateUser={setShowCreateUser} handleChangeUserRole={handleChangeUserRole} openEditUserModal={openEditUserModal} handleDeleteUser={handleDeleteUser} openForceLogoutUser={openForceLogoutUser} openImpersonateModal={openImpersonateModal} />}

          {tab === 'plans' && <PlansTab data={data} setShowCreatePlan={setShowCreatePlan} handleDeletePlan={handleDeletePlan} />}

          {tab === 'channels' && <ChannelsTab data={data} />}

          {tab === 'audit' && <AuditLogsTab loadLogs={loadAuditLogs} />}
          {tab === 'flags' && <FeatureFlagsTab tenants={data.tenants} onToggleFlag={updateTenantFlags} />}
          {tab === 'queues' && (
            <QueueHealthTab
              channels={data.channels}
              loadHealth={loadQueueHealth}
              onTogglePause={toggleQueuePause}
              onRetryJob={retryQueueJob}
              onRemoveJob={removeQueueJob}
              onSyncChannel={syncChannelStatus}
              onSyncAllChannels={syncAllChannelsStatus}
            />
          )}
          {tab === 'erp-ai' && (
            <ErpAiHubTab
              loadErpHub={loadErpHub}
              loadAiGovernance={loadAiGovernance}
              onUpdateAdvisor={updateTenantAiAdvisor}
            />
          )}
          {tab === 'branding' && <BrandingTab />}
          {tab === 'storage' && <MediaStorageSettings embedded />}
        </div>
      )}

      {/* Create Tenant Modal */}
      {showCreateTenant && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center crm-modal-backdrop p-4">
          <div className="w-full max-w-md rounded-2xl crm-modal-panel border border-border bg-card text-card-foreground p-6 ">
            <div className="flex items-center justify-between border-b border-border pb-3">
              <h3 className="text-base font-bold text-foreground">
                Daftarkan Perusahaan / Tenant Baru
              </h3>
              <button onClick={() => setShowCreateTenant(false)}>
                <X className="h-5 w-5 text-muted-foreground" />
              </button>
            </div>
            <form onSubmit={handleCreateTenant} className="mt-4 space-y-3 text-sm">
              <input
                required
                value={newCompany}
                onChange={(e) => setNewCompany(e.target.value)}
                placeholder="Nama Perusahaan"
                className="w-full rounded-xl border border-border px-3 py-2"
              />
              <input
                required
                value={newOwnerName}
                onChange={(e) => setNewOwnerName(e.target.value)}
                placeholder="Nama Pemilik (Owner)"
                className="w-full rounded-xl border border-border px-3 py-2"
              />
              <input
                type="email"
                required
                value={newOwnerEmail}
                onChange={(e) => setNewOwnerEmail(e.target.value)}
                placeholder="Email Owner"
                className="w-full rounded-xl border border-border px-3 py-2"
              />
              <PasswordInput
                required
                minLength={8}
                value={newOwnerPass}
                onChange={(e) => setNewOwnerPass(e.target.value)}
                placeholder="Password (min 8 karakter)"
                className="w-full rounded-xl border border-border px-3 py-2"
              />
              <select
                value={newPlanCode}
                onChange={(e) => setNewPlanCode(e.target.value)}
                className="w-full rounded-xl border border-border px-3 py-2"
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
                  className="rounded-xl border border-border px-4 py-2 text-xs font-semibold"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="rounded-xl bg-primary px-4 py-2 text-xs font-semibold text-primary-foreground"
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
        <div className="fixed inset-0 z-[100] flex items-center justify-center crm-modal-backdrop p-4">
          <div className="w-full max-w-md rounded-2xl crm-modal-panel border border-border bg-card text-card-foreground p-6 ">
            <div className="flex items-center justify-between border-b border-border pb-3">
              <h3 className="text-base font-bold text-foreground">Tambah User ke Tenant</h3>
              <button onClick={() => setShowCreateUser(false)}>
                <X className="h-5 w-5 text-muted-foreground" />
              </button>
            </div>
            <form onSubmit={handleCreateUser} className="mt-4 space-y-3 text-sm">
              <select
                required
                value={uTenantId}
                onChange={(e) => setUTenantId(e.target.value)}
                className="w-full rounded-xl border border-border px-3 py-2"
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
                className="w-full rounded-xl border border-border px-3 py-2"
              />
              <input
                type="email"
                required
                value={uEmail}
                onChange={(e) => setUEmail(e.target.value)}
                placeholder="Email"
                className="w-full rounded-xl border border-border px-3 py-2"
              />
              <PasswordInput
                required
                minLength={6}
                value={uPass}
                onChange={(e) => setUPass(e.target.value)}
                placeholder="Password (min 6 karakter)"
                className="w-full rounded-xl border border-border px-3 py-2"
              />
              <select
                value={uRole}
                onChange={(e) => setURole(e.target.value)}
                className="w-full rounded-xl border border-border px-3 py-2"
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
                  className="rounded-xl border border-border px-4 py-2 text-xs font-semibold"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="rounded-xl bg-primary px-4 py-2 text-xs font-semibold text-primary-foreground"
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
        <div className="fixed inset-0 z-[100] flex items-center justify-center crm-modal-backdrop p-4">
          <div className="w-full max-w-md rounded-2xl crm-modal-panel border border-border bg-card text-card-foreground p-6 ">
            <div className="flex items-center justify-between border-b border-border pb-3">
              <h3 className="text-base font-bold text-foreground">Tambah Master Paket SaaS</h3>
              <button onClick={() => setShowCreatePlan(false)}>
                <X className="h-5 w-5 text-muted-foreground" />
              </button>
            </div>
            <form onSubmit={handleCreatePlan} className="mt-4 space-y-3 text-sm">
              <div className="grid grid-cols-2 gap-2">
                <input
                  required
                  value={pCode}
                  onChange={(e) => setPCode(e.target.value)}
                  placeholder="Kode (misal: pro)"
                  className="rounded-xl border border-border px-3 py-2"
                />
                <input
                  required
                  value={pName}
                  onChange={(e) => setPName(e.target.value)}
                  placeholder="Nama Paket"
                  className="rounded-xl border border-border px-3 py-2"
                />
              </div>
              <input
                type="number"
                value={pPrice}
                onChange={(e) => setPPrice(Number(e.target.value))}
                placeholder="Harga Bulanan (Rp)"
                className="w-full rounded-xl border border-border px-3 py-2"
              />
              <input
                value={pDesc}
                onChange={(e) => setPDesc(e.target.value)}
                placeholder="Deskripsi singkat"
                className="w-full rounded-xl border border-border px-3 py-2"
              />
              <div className="grid grid-cols-2 gap-2">
                <input
                  type="number"
                  value={maxChannels}
                  onChange={(e) => setMaxChannels(Number(e.target.value))}
                  placeholder="Max WA"
                  className="rounded-xl border border-border px-3 py-2"
                />
                <input
                  type="number"
                  value={dailyBroadcastLimit}
                  onChange={(e) => setDailyBroadcastLimit(Number(e.target.value))}
                  placeholder="Broadcast/Hari"
                  className="rounded-xl border border-border px-3 py-2"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowCreatePlan(false)}
                  className="rounded-xl border border-border px-4 py-2 text-xs font-semibold"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="rounded-xl bg-primary px-4 py-2 text-xs font-semibold text-primary-foreground"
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
        <div className="fixed inset-0 z-[100] flex items-center justify-center crm-modal-backdrop p-4">
          <div className="w-full max-w-md rounded-2xl crm-modal-panel border border-border bg-card text-card-foreground p-6 ">
            <div className="flex items-center justify-between border-b border-border pb-3">
              <div>
                <h3 className="text-base font-bold text-foreground">
                  Kelola Perusahaan &amp; Kuota
                </h3>
                <p className="text-xs text-muted-foreground">Kode: {editingTenant.shortId}</p>
              </div>
              <button onClick={() => setEditingTenant(null)}>
                <X className="h-5 w-5 text-muted-foreground" />
              </button>
            </div>
            <form onSubmit={saveQuotas} className="mt-4 space-y-3 text-sm">
              <div>
                <label className="mb-1 block text-xs font-semibold text-foreground/90">
                  Nama Perusahaan
                </label>
                <input
                  required
                  value={editTenantName}
                  onChange={(e) => setEditTenantName(e.target.value)}
                  className="w-full rounded-xl border border-border px-3 py-2 text-xs"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-foreground/90">
                  URL Logo Perusahaan (Opsional)
                </label>
                <input
                  value={editTenantLogoUrl}
                  onChange={(e) => setEditTenantLogoUrl(e.target.value)}
                  placeholder="https://perusahaan.com/logo.png"
                  className="w-full rounded-xl border border-border px-3 py-2 text-xs"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-foreground/90">
                  Terapkan Template Master Paket
                </label>
                <select
                  onChange={(e) => applyPlanPreset(e.target.value)}
                  defaultValue=""
                  className="w-full rounded-xl border border-border px-3 py-2 text-xs"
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
                <label className="mb-1 block text-xs font-semibold text-foreground/90">
                  Maksimum Nomor WA & Saluran
                </label>
                <input
                  type="number"
                  min={1}
                  value={maxChannels}
                  onChange={(e) => setMaxChannels(Number(e.target.value))}
                  className="w-full rounded-xl border border-border px-3 py-2"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-foreground/90">
                  Batas Broadcast Harian
                </label>
                <input
                  type="number"
                  min={0}
                  value={dailyBroadcastLimit}
                  onChange={(e) => setDailyBroadcastLimit(Number(e.target.value))}
                  className="w-full rounded-xl border border-border px-3 py-2"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-foreground/90">
                  Kuota Token AI Bulanan
                </label>
                <input
                  type="number"
                  min={0}
                  value={monthlyAiTokens}
                  onChange={(e) => setMonthlyAiTokens(Number(e.target.value))}
                  className="w-full rounded-xl border border-border px-3 py-2"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-foreground/90">
                  Kuota API Eksternal Bulanan
                </label>
                <input
                  type="number"
                  min={0}
                  value={monthlyExternalApiCalls}
                  onChange={(e) => setMonthlyExternalApiCalls(Number(e.target.value))}
                  className="w-full rounded-xl border border-border px-3 py-2"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setEditingTenant(null)}
                  className="rounded-xl border border-border px-4 py-2 text-xs font-semibold"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-primary px-4 py-2 text-xs font-semibold text-primary-foreground hover:bg-primary-hover disabled:opacity-50"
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
        <div className="fixed inset-0 z-[100] flex items-center justify-center crm-modal-backdrop p-4">
          <div className="w-full max-w-md rounded-2xl crm-modal-panel border border-border bg-card text-card-foreground p-6 ">
            <div className="flex items-center justify-between border-b border-border pb-3">
              <div>
                <h3 className="text-base font-bold text-foreground">
                  Edit User &amp; Reset Password
                </h3>
                <p className="text-xs text-muted-foreground">{editingUser.email}</p>
              </div>
              <button type="button" onClick={() => setEditingUser(null)}>
                <X className="h-5 w-5 text-muted-foreground" />
              </button>
            </div>
            <form onSubmit={handleSaveEditUser} className="mt-4 space-y-3 text-sm">
              <div>
                <label className="mb-1 block text-xs font-semibold text-foreground/90">
                  Nama Lengkap
                </label>
                <input
                  required
                  value={editUFullName}
                  onChange={(e) => setEditUFullName(e.target.value)}
                  className="w-full rounded-xl border border-border px-3 py-2 text-xs"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-foreground/90">
                  Email Login
                </label>
                <input
                  required
                  type="email"
                  value={editUEmail}
                  onChange={(e) => setEditUEmail(e.target.value)}
                  className="w-full rounded-xl border border-border px-3 py-2 text-xs"
                />
              </div>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs font-semibold text-foreground/90">
                    Perusahaan (Tenant)
                  </label>
                  <select
                    value={editUTenantId}
                    onChange={(e) => setEditUTenantId(e.target.value)}
                    className="w-full rounded-xl border border-border bg-card px-3 py-2 text-xs"
                  >
                    {data?.tenants.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.name} ({t.shortId})
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-foreground/90">
                    Peran (Role)
                  </label>
                  <select
                    value={editURole}
                    onChange={(e) => setEditURole(e.target.value)}
                    className="w-full rounded-xl border border-border bg-card px-3 py-2 text-xs"
                  >
                    <option value="super_admin">super_admin</option>
                    <option value="owner">owner</option>
                    <option value="admin">admin</option>
                    <option value="supervisor">supervisor</option>
                    <option value="agent">agent</option>
                  </select>
                </div>
              </div>
              <div className="flex items-center justify-between rounded-xl border border-border bg-muted/50 px-3 py-2.5">
                <span className="text-xs font-semibold text-foreground/90">Status Akun Aktif</span>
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
                    className={`inline-block h-3.5 w-3.5 transform rounded-full bg-card transition-transform ${
                      editUActive ? 'translate-x-4.5' : 'translate-x-1'
                    }`}
                  />
                </button>
              </div>
              <div className="rounded-xl border border-amber-500/25 bg-amber-500/10/50 p-3">
                <label className="mb-1 block text-xs font-semibold text-amber-900">
                  Reset Password Baru (Opsional)
                </label>
                <PasswordInput
                  value={editUPassword}
                  onChange={(e) => setEditUPassword(e.target.value)}
                  placeholder="Kosongkan jika tidak reset password (min 6 karakter)"
                  className="w-full rounded-xl border border-amber-500/25 bg-card px-3 py-2 text-xs"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setEditingUser(null)}
                  className="rounded-xl border border-border px-4 py-2 text-xs font-semibold"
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
      {forceLogoutTarget && (
        <div
          className="crm-modal-backdrop fixed inset-0 z-50 flex items-center justify-center p-4"
          onClick={() => !forceLogoutBusy && setForceLogoutTarget(null)}
        >
          <div
            className="crm-modal-panel w-full max-w-md border border-border bg-card p-5 text-card-foreground"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <h4 className="text-sm font-semibold text-foreground">
                  {forceLogoutTarget.kind === 'user'
                    ? 'Force Logout User'
                    : 'Force Logout Seluruh User Tenant'}
                </h4>
                <p className="mt-1 text-xs text-muted-foreground">
                  <strong>{forceLogoutTarget.label}</strong> — {forceLogoutTarget.subLabel}
                </p>
              </div>
              <button
                type="button"
                disabled={forceLogoutBusy}
                onClick={() => setForceLogoutTarget(null)}
                className="rounded-lg p-1 text-muted-foreground hover:bg-muted hover:text-foreground"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <p className="mt-3 rounded-lg border border-amber-500/25 bg-amber-500/10 px-3 py-2 text-xs text-amber-800 dark:text-amber-200">
              Seluruh JWT aktif milik target akan langsung ditolak pada permintaan API berikutnya dan tercatat di Audit Log.
            </p>
            <div className="mt-4 flex justify-end gap-2">
              <button
                type="button"
                disabled={forceLogoutBusy}
                onClick={() => setForceLogoutTarget(null)}
                className="h-8 rounded-lg border border-border bg-background px-3 text-xs font-semibold text-foreground hover:bg-muted"
              >
                Batal
              </button>
              <button
                type="button"
                disabled={forceLogoutBusy}
                onClick={() => void handleConfirmForceLogout()}
                className="h-8 rounded-lg bg-rose-600 px-3 text-xs font-semibold text-white hover:bg-rose-700 disabled:opacity-50"
              >
                {forceLogoutBusy ? 'Memproses...' : 'Ya, Cabut Sesi'}
              </button>
            </div>
          </div>
        </div>
      )}

      {impersonatingUser && (
        <div
          className="crm-modal-backdrop fixed inset-0 z-50 flex items-center justify-center p-4"
          onClick={() => !impBusy && setImpersonatingUser(null)}
        >
          <div
            className="crm-modal-panel w-full max-w-md border border-border bg-card p-5 text-card-foreground"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <h4 className="text-sm font-semibold text-foreground">Support Impersonation</h4>
                <p className="mt-0.5 text-xs text-muted-foreground">
                  Masuk sebagai <strong>{impersonatingUser.fullName}</strong> ({impersonatingUser.email}) —{' '}
                  {impersonatingUser.tenantName}
                </p>
              </div>
              <button
                type="button"
                disabled={impBusy}
                onClick={() => setImpersonatingUser(null)}
                className="rounded-lg p-1 text-muted-foreground hover:bg-muted hover:text-foreground"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={(e) => void handleSubmitImpersonate(e)} className="mt-4 space-y-3 text-xs">
              <div>
                <label className="mb-1 block font-medium text-foreground">
                  Alasan / Nomor Tiket (Wajib Audit Log)
                </label>
                <textarea
                  rows={2}
                  value={impReason}
                  onChange={(e) => setImpReason(e.target.value)}
                  placeholder="Contoh: Tiket #482 - cek kendala sync channel WhatsApp"
                  className="w-full rounded-lg border border-input bg-background px-3 py-2 text-xs text-foreground placeholder:text-muted-foreground focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/20"
                />
              </div>

              <div>
                <label className="mb-1 block font-medium text-foreground">Durasi Maksimal Sesi</label>
                <select
                  value={impTtl}
                  onChange={(e) => setImpTtl(Number(e.target.value))}
                  className="h-9 w-full rounded-lg border border-input bg-background px-3 text-xs text-foreground focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/20"
                >
                  <option value={10}>10 menit</option>
                  <option value={15}>15 menit (disarankan)</option>
                  <option value={30}>30 menit</option>
                </select>
              </div>

              <p className="rounded-lg border border-amber-500/25 bg-amber-500/10 px-3 py-2 text-[11px] text-amber-800 dark:text-amber-200">
                Token impersonasi tidak memiliki akses ke halaman Super Admin dan sesi asli Anda akan disimpan sementara di tab ini agar bisa kembali kapan saja.
              </p>

              {impError ? (
                <div className="rounded-lg border border-rose-500/25 bg-rose-500/10 px-3 py-2 text-rose-700 dark:text-rose-300">
                  {impError}
                </div>
              ) : null}

              <div className="flex justify-end gap-2 pt-1">
                <button
                  type="button"
                  disabled={impBusy}
                  onClick={() => setImpersonatingUser(null)}
                  className="h-8 rounded-lg border border-border bg-background px-3 text-xs font-semibold text-foreground hover:bg-muted"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={impBusy}
                  className="h-8 rounded-lg bg-primary px-3 text-xs font-semibold text-primary-foreground hover:bg-primary-hover disabled:opacity-50"
                >
                  {impBusy ? 'Membuka sesi...' : 'Masuk Sekarang'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </AppShell>
  );
}