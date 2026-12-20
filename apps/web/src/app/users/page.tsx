'use client';

import { type FormEvent, useCallback, useEffect, useMemo, useState } from 'react';
import {
  Bell,
  ChevronDown,
  ChevronUp,
  Eye,
  LogOut,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  ShieldCheck,
  Trash2,
  Users,
  X,
  AlertTriangle,
  ArrowRight,
} from 'lucide-react';
import { AppShell } from '@/components/AppShell';
import { PasswordInput } from '@/components/PasswordInput';
import { useUiFeedback } from '@/components/UiFeedback';
import { apiFetch, getStoredUser } from '@/lib/api';
import { TenantAuditLogsTab, type TenantAuditLogItem } from './TenantAuditLogsTab';

type TenantRole = 'owner' | 'admin' | 'supervisor' | 'agent';
type BriefingRole = 'none' | 'sales' | 'spv' | 'manager';

interface UserItem {
  id: string;
  fullName: string;
  email: string;
  role: TenantRole | string;
  isActive: boolean;
  whatsappPhone: string | null;
  briefingRole: BriefingRole | string;
  erpSalesPersonCode: string | null;
  spvUserId: string | null;
  briefingOptIn: boolean;
  createdAt: string;
}

interface WorkSummary {
  userId: string;
  openConversations: number;
  openDeals: number;
  subordinates: number;
  activeRecommendations: number;
  totalActive: number;
}

interface OffboardModalState {
  mode: 'deactivate' | 'delete' | 'reassign';
  user: UserItem;
  summary: WorkSummary;
  pendingPatch?: Record<string, unknown>;
}


const ROLE_LABELS: Record<string, string> = {
  owner: 'Owner',
  admin: 'Admin',
  supervisor: 'Supervisor',
  agent: 'Agent',
  super_admin: 'Super Admin',
};

const BRIEFING_ROLE_LABELS: Record<string, string> = {
  none: 'Tidak ada',
  sales: 'Sales',
  spv: 'Supervisor (SPV)',
  manager: 'Manager',
};

function getRoleBadgeClass(role: string): string {
  switch (role.toLowerCase()) {
    case 'owner':
      return 'border-amber-500/30 bg-amber-500/10 text-amber-800 dark:text-amber-200';
    case 'admin':
      return 'border-indigo-500/30 bg-indigo-500/10 text-indigo-800 dark:text-indigo-200';
    case 'supervisor':
      return 'border-sky-500/30 bg-sky-500/10 text-sky-800 dark:text-sky-200';
    case 'super_admin':
      return 'border-rose-500/30 bg-rose-500/10 text-rose-800 dark:text-rose-200';
    default:
      return 'border-border bg-muted text-muted-foreground';
  }
}


function formatDateId(iso: string, withTime = false): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return withTime
    ? d.toLocaleString('id-ID', { dateStyle: 'short', timeStyle: 'short' })
    : d.toLocaleDateString('id-ID', { day: '2-digit', month: 'short', year: 'numeric' });
}

export default function UsersPage() {
  const { confirmDialog, toast } = useUiFeedback();
  const [tab, setTab] = useState<'users' | 'audit'>('users');
  const [users, setUsers] = useState<UserItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [currentUserId, setCurrentUserId] = useState('');
  const [callerRole, setCallerRole] = useState('agent');
  const [busyId, setBusyId] = useState<string | null>(null);

  // Filters
  const [search, setSearch] = useState('');
  const [roleFilter, setRoleFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState<'all' | 'active' | 'inactive'>('all');


  // Create / Edit modal state
  const [showModal, setShowModal] = useState(false);
  const [editingUser, setEditingUser] = useState<UserItem | null>(null);
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [role, setRole] = useState<TenantRole>('agent');
  const [password, setPassword] = useState('');
  const [isActive, setIsActive] = useState(true);
  const [showBriefingFields, setShowBriefingFields] = useState(false);
  const [whatsappPhone, setWhatsappPhone] = useState('');
  const [briefingRole, setBriefingRole] = useState<BriefingRole>('none');
  const [erpSalesPersonCode, setErpSalesPersonCode] = useState('');
  const [spvUserId, setSpvUserId] = useState('');
  const [briefingOptIn, setBriefingOptIn] = useState(false);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState('');

  // Read-only detail modals
  const [detailUser, setDetailUser] = useState<UserItem | null>(null);
  const [offboardModal, setOffboardModal] = useState<OffboardModalState | null>(null);
  const [offboardTargetId, setOffboardTargetId] = useState<string>('');
  const [offboardBusy, setOffboardBusy] = useState(false);
  const [offboardError, setOffboardError] = useState('');


  const isPrivileged = callerRole === 'owner' || callerRole === 'super_admin';

  const loadUsers = useCallback(async () => {
    setLoading(true);
    setLoadError('');
    try {
      const res = await apiFetch<UserItem[]>('/users');
      setUsers(Array.isArray(res) ? res : []);
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : 'Gagal memuat daftar pengguna.');
    } finally {
      setLoading(false);
    }
  }, []);

  const loadAuditLogs = useCallback(async (limit: number): Promise<TenantAuditLogItem[]> => {
    const res = await apiFetch<TenantAuditLogItem[]>(`/users/audit-logs?limit=${limit}`);
    return Array.isArray(res) ? res : [];
  }, []);

  useEffect(() => {
    const stored = getStoredUser();
    if (stored?.id) setCurrentUserId(stored.id);
    if (stored?.role) setCallerRole(stored.role.toLowerCase());
    void loadUsers();
  }, [loadUsers]);

  const userNameMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const u of users) map.set(u.id, u.fullName);
    return map;
  }, [users]);

  const stats = useMemo(() => {
    const total = users.length;
    const active = users.filter((u) => u.isActive).length;
    const inactive = total - active;
    const briefingReady = users.filter((u) => u.isActive && u.briefingOptIn && u.whatsappPhone).length;
    return { total, active, inactive, briefingReady };
  }, [users]);

  const filteredUsers = useMemo(() => {
    const q = search.trim().toLowerCase();
    return users.filter((u) => {
      if (roleFilter !== 'all' && u.role !== roleFilter) return false;
      if (statusFilter === 'active' && !u.isActive) return false;
      if (statusFilter === 'inactive' && u.isActive) return false;
      if (!q) return true;
      return (
        u.fullName.toLowerCase().includes(q) ||
        u.email.toLowerCase().includes(q) ||
        (u.erpSalesPersonCode ?? '').toLowerCase().includes(q) ||
        (u.whatsappPhone ?? '').toLowerCase().includes(q)
      );
    });
  }, [users, search, roleFilter, statusFilter]);


  const spvCandidates = useMemo(
    () =>
      users.filter(
        (u) =>
          u.isActive &&
          u.id !== editingUser?.id &&
          ['owner', 'admin', 'supervisor'].includes(u.role.toLowerCase()),
      ),
    [users, editingUser],
  );

  const canManageTarget = (u: UserItem): boolean => {
    const targetRole = u.role.toLowerCase();
    if (targetRole === 'super_admin' && callerRole !== 'super_admin') return false;
    if (targetRole === 'owner' && !isPrivileged) return false;
    return true;
  };

  const openCreateModal = () => {
    setEditingUser(null);
    setFullName('');
    setEmail('');
    setRole('agent');
    setPassword('');
    setIsActive(true);
    setWhatsappPhone('');
    setBriefingRole('none');
    setErpSalesPersonCode('');
    setSpvUserId('');
    setBriefingOptIn(false);
    setShowBriefingFields(false);
    setFormError('');
    setShowModal(true);
  };

  const openEditModal = (u: UserItem) => {
    if (!canManageTarget(u)) {
      toast('Hanya Owner yang dapat mengubah akun Owner.', 'info');
      return;
    }
    setEditingUser(u);
    setFullName(u.fullName);
    setEmail(u.email);
    const validRole: TenantRole = ['owner', 'admin', 'supervisor', 'agent'].includes(u.role)
      ? (u.role as TenantRole)
      : 'agent';
    setRole(validRole);
    setPassword('');
    setIsActive(u.isActive);
    setWhatsappPhone(u.whatsappPhone ?? '');
    const validBriefing: BriefingRole = ['none', 'sales', 'spv', 'manager'].includes(
      u.briefingRole,
    )
      ? (u.briefingRole as BriefingRole)
      : 'none';
    setBriefingRole(validBriefing);
    setErpSalesPersonCode(u.erpSalesPersonCode ?? '');
    setSpvUserId(u.spvUserId ?? '');
    setBriefingOptIn(Boolean(u.briefingOptIn));
    setShowBriefingFields(
      Boolean(
        u.whatsappPhone ||
          (u.briefingRole && u.briefingRole !== 'none') ||
          u.erpSalesPersonCode ||
          u.spvUserId ||
          u.briefingOptIn,
      ),
    );
    setFormError('');
    setShowModal(true);
  };

  const handleSave = async (e: FormEvent) => {
    e.preventDefault();
    setFormError('');

    const cleanName = fullName.trim();
    const cleanEmail = email.trim();
    const cleanPassword = password.trim();
    const cleanPhone = whatsappPhone.trim();
    const cleanErp = erpSalesPersonCode.trim();

    if (cleanName.length < 2) {
      setFormError('Nama lengkap minimal 2 karakter.');
      return;
    }
    if (!editingUser && cleanPassword.length < 8) {
      setFormError('Kata sandi minimal 8 karakter.');
      return;
    }
    if (editingUser && cleanPassword.length > 0 && cleanPassword.length < 8) {
      setFormError('Kata sandi baru minimal 8 karakter.');
      return;
    }
    if (briefingOptIn && !cleanPhone) {
      setShowBriefingFields(true);
      setFormError('Nomor WhatsApp wajib diisi apabila Morning WA Briefing diaktifkan.');
      return;
    }

    const commonPayload = {
      fullName: cleanName,
      email: cleanEmail,
      role,
      isActive,
      whatsappPhone: cleanPhone || null,
      briefingRole,
      erpSalesPersonCode: cleanErp || null,
      spvUserId: spvUserId || null,
      briefingOptIn,
    };

    setSaving(true);
    try {
      if (editingUser) {
        const patchBody = {
          ...commonPayload,
          ...(cleanPassword ? { password: cleanPassword } : {}),
        };
        if (editingUser.isActive && !isActive) {
          const summary = await apiFetch<WorkSummary>(
            `/users/${encodeURIComponent(editingUser.id)}/work-summary`,
          );
          if (summary.totalActive > 0) {
            setSaving(false);
            setShowModal(false);
            const firstCand = users.find((x) => x.isActive && x.id !== editingUser.id);
            setOffboardTargetId(firstCand?.id ?? '');
            setOffboardError('');
            setOffboardModal({
              mode: 'deactivate',
              user: editingUser,
              summary,
              pendingPatch: patchBody,
            });
            return;
          }
        }
        await apiFetch(`/users/${encodeURIComponent(editingUser.id)}`, {
          method: 'PATCH',
          body: JSON.stringify(patchBody),
        });
        toast(`Akun "${cleanName}" berhasil diperbarui.`, 'success');
      } else {
        await apiFetch('/users', {
          method: 'POST',
          body: JSON.stringify({
            ...commonPayload,
            password: cleanPassword,
          }),
        });
        toast(`Pengguna baru "${cleanName}" berhasil ditambahkan.`, 'success');
      }
      setShowModal(false);
      await loadUsers();
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Gagal menyimpan data pengguna.');
    } finally {
      setSaving(false);
    }
  };

  const fetchWorkSummary = async (userId: string): Promise<WorkSummary> => {
    return apiFetch<WorkSummary>(`/users/${encodeURIComponent(userId)}/work-summary`);
  };

  const openOffboardDialog = (
    mode: OffboardModalState['mode'],
    u: UserItem,
    summary: WorkSummary,
    pendingPatch?: Record<string, unknown>,
  ) => {
    const firstCand = users.find((x) => x.isActive && x.id !== u.id);
    setOffboardTargetId(firstCand?.id ?? '');
    setOffboardError('');
    setOffboardModal({ mode, user: u, summary, pendingPatch });
  };

  const handleOpenReassign = async (u: UserItem) => {
    if (!canManageTarget(u)) {
      toast('Hanya Owner yang dapat mengalihkan tugas akun Owner.', 'info');
      return;
    }
    setBusyId(`reassign:${u.id}`);
    try {
      const summary = await fetchWorkSummary(u.id);
      if (summary.totalActive === 0) {
        toast(
          `"${u.fullName}" tidak memiliki tiket, deal, bawahan, atau rekomendasi AI aktif.`,
          'info',
        );
        return;
      }
      openOffboardDialog('reassign', u, summary);
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Gagal memeriksa tugas aktif pengguna.', 'error');
    } finally {
      setBusyId(null);
    }
  };

  const handleToggleActive = async (u: UserItem) => {
    if (!canManageTarget(u)) {
      toast('Hanya Owner yang dapat mengubah status akun Owner.', 'info');
      return;
    }
    setBusyId(`toggle:${u.id}`);
    try {
      if (u.isActive) {
        const summary = await fetchWorkSummary(u.id);
        if (summary.totalActive > 0) {
          openOffboardDialog('deactivate', u, summary);
          return;
        }
      }
      await apiFetch(`/users/${encodeURIComponent(u.id)}`, {
        method: 'PATCH',
        body: JSON.stringify({ isActive: !u.isActive }),
      });
      toast(
        `Akun "${u.fullName}" berhasil ${!u.isActive ? 'diaktifkan kembali' : 'dinonaktifkan & sesinya dicabut'}.`,
        'success',
      );
      await loadUsers();
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Gagal mengubah status pengguna.', 'error');
    } finally {
      setBusyId(null);
    }
  };

  const handleForceLogout = async (u: UserItem) => {
    if (!canManageTarget(u)) {
      toast('Hanya Owner yang dapat melakukan force logout akun Owner.', 'info');
      return;
    }
    const ok = await confirmDialog({
      title: 'Force Logout Pengguna',
      message: `Cabut seluruh sesi login aktif milik "${u.fullName}" (${u.email})? Pengguna harus masuk kembali pada perangkatnya.`,
      confirmLabel: 'Ya, Cabut Sesi',
      danger: true,
    });
    if (!ok) return;

    setBusyId(`logout:${u.id}`);
    try {
      await apiFetch(`/users/${encodeURIComponent(u.id)}/force-logout`, { method: 'POST' });
      toast(`Seluruh sesi aktif "${u.fullName}" berhasil dicabut.`, 'success');
      await loadUsers();
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Gagal menjalankan force logout.', 'error');
    } finally {
      setBusyId(null);
    }
  };

  const handleDelete = async (u: UserItem) => {
    setBusyId(`del:${u.id}`);
    try {
      const summary = await fetchWorkSummary(u.id);
      if (summary.totalActive > 0) {
        openOffboardDialog('delete', u, summary);
        return;
      }
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Gagal memeriksa tugas aktif pengguna.', 'error');
      setBusyId(null);
      return;
    } finally {
      setBusyId(null);
    }

    const ok = await confirmDialog({
      title: 'Hapus Pengguna',
      message: `Hapus (nonaktifkan permanen) pengguna "${u.fullName}" (${u.email})? Histori percakapan dan audit log tetap tersimpan.`,
      confirmLabel: 'Hapus Pengguna',
      danger: true,
    });
    if (!ok) return;

    setBusyId(`del:${u.id}`);
    try {
      await apiFetch(`/users/${encodeURIComponent(u.id)}`, { method: 'DELETE' });
      toast(`Pengguna "${u.fullName}" berhasil dihapus.`, 'success');
      await loadUsers();
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Gagal menghapus pengguna.', 'error');
    } finally {
      setBusyId(null);
    }
  };

  const handleConfirmOffboard = async () => {
    if (!offboardModal) return;
    setOffboardBusy(true);
    setOffboardError('');
    const targetValue = offboardTargetId.trim() || null;

    try {
      if (offboardModal.mode === 'reassign') {
        const res = await apiFetch<{ totalMoved: number }>(
          `/users/${encodeURIComponent(offboardModal.user.id)}/reassign`,
          {
            method: 'POST',
            body: JSON.stringify({ targetUserId: targetValue }),
          },
        );
        toast(
          `${res.totalMoved} tugas aktif milik "${offboardModal.user.fullName}" berhasil dialihkan.`,
          'success',
        );
      } else if (offboardModal.mode === 'deactivate') {
        await apiFetch(`/users/${encodeURIComponent(offboardModal.user.id)}`, {
          method: 'PATCH',
          body: JSON.stringify({
            ...(offboardModal.pendingPatch ?? {}),
            isActive: false,
            reassignToUserId: targetValue,
          }),
        });
        toast(
          `Tugas aktif dialihkan dan akun "${offboardModal.user.fullName}" dinonaktifkan.`,
          'success',
        );
      } else {
        const q = targetValue ? encodeURIComponent(targetValue) : 'unassign';
        await apiFetch(`/users/${encodeURIComponent(offboardModal.user.id)}?reassignToUserId=${q}`, {
          method: 'DELETE',
        });
        toast(
          `Tugas aktif dialihkan dan akun "${offboardModal.user.fullName}" dihapus.`,
          'success',
        );
      }
      setOffboardModal(null);
      await loadUsers();
    } catch (err) {
      setOffboardError(err instanceof Error ? err.message : 'Gagal memproses pengalihan tugas.');
    } finally {
      setOffboardBusy(false);
    }
  };

  return (
    <AppShell
      title="Manajemen User"
      action={
        <div className="flex items-center gap-2">
          {tab === 'users' ? (
            <button
              type="button"
              onClick={() => void loadUsers()}
              disabled={loading}
              className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-border bg-card px-3 text-xs font-semibold text-foreground transition-colors hover:bg-muted disabled:opacity-50"
            >
              <RefreshCw
                className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`}
                strokeWidth={1.75}
              />
              Muat Ulang
            </button>
          ) : null}
          <button
            type="button"
            onClick={openCreateModal}
            className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-primary px-3.5 text-xs font-semibold text-primary-foreground shadow-sm transition-colors hover:bg-primary-hover"
          >
            <Plus className="h-4 w-4" strokeWidth={1.75} />
            Tambah Pengguna
          </button>
        </div>
      }
    >
      <div className="space-y-6">
        {/* Header */}
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-accent text-accent-foreground">
            <ShieldCheck className="h-5 w-5" strokeWidth={1.75} />
          </div>
          <div>
            <h2 className="text-lg font-bold text-foreground">Manajemen Pengguna &amp; Tim</h2>
            <p className="text-xs text-muted-foreground">
              Kelola akses role, pencabutan sesi aktif (Force Logout), serta pengaturan Morning WA
              Briefing dan kode sales ERP untuk tim Anda.
            </p>
          </div>
        </div>

        {/* KPI Cards */}
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <div className="rounded-xl border border-border bg-card p-4">
            <div className="flex items-center justify-between text-[11px] font-medium text-muted-foreground">
              <span>Total Pengguna</span>
              <Users className="h-4 w-4" strokeWidth={1.75} />
            </div>
            <div className="mt-1 text-2xl font-bold text-foreground tabular-nums">{stats.total}</div>
          </div>
          <div className="rounded-xl border border-border bg-card p-4">
            <div className="text-[11px] font-medium text-muted-foreground">Akun Aktif</div>
            <div className="mt-1 text-2xl font-bold text-emerald-700 dark:text-emerald-300 tabular-nums">
              {stats.active}
            </div>
          </div>
          <div className="rounded-xl border border-border bg-card p-4">
            <div className="text-[11px] font-medium text-muted-foreground">Nonaktif</div>
            <div className="mt-1 text-2xl font-bold text-foreground tabular-nums">
              {stats.inactive}
            </div>
          </div>
          <div className="rounded-xl border border-border bg-card p-4">
            <div className="flex items-center justify-between text-[11px] font-medium text-muted-foreground">
              <span>Siap Morning Briefing</span>
              <Bell className="h-4 w-4" strokeWidth={1.75} />
            </div>
            <div className="mt-1 text-2xl font-bold text-foreground tabular-nums">
              {stats.briefingReady}
            </div>
          </div>
        </div>

        {loadError ? (
          <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-4 py-3 text-xs font-medium text-rose-700 dark:text-rose-300">
            {loadError}
          </div>
        ) : null}

        {/* Tabs (konsisten dengan Super Admin) */}
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => setTab('users')}
            className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 text-xs font-semibold transition-colors ${
              tab === 'users'
                ? 'bg-primary text-primary-foreground'
                : 'border border-border bg-card text-muted-foreground hover:bg-muted'
            }`}
          >
            <Users className="h-4 w-4" strokeWidth={1.75} />
            Daftar Pengguna
          </button>
          <button
            type="button"
            onClick={() => setTab('audit')}
            className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 text-xs font-semibold transition-colors ${
              tab === 'audit'
                ? 'bg-primary text-primary-foreground'
                : 'border border-border bg-card text-muted-foreground hover:bg-muted'
            }`}
          >
            <ShieldCheck className="h-4 w-4" strokeWidth={1.75} />
            Audit Log
          </button>
        </div>

        {/* Filter Bar + Users Table */}
        {tab === 'users' && (
          <div className="overflow-hidden rounded-2xl border border-border bg-card">
          <div className="flex flex-col gap-3 border-b border-border px-5 py-3.5 sm:flex-row sm:items-center sm:justify-between">
            <div className="relative w-full sm:max-w-xs">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Cari nama, email, WA, kode ERP..."
                className="h-8 w-full rounded-lg border border-input bg-background pl-8 pr-3 text-xs text-foreground placeholder:text-muted-foreground focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/20"
              />
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <select
                value={roleFilter}
                onChange={(e) => setRoleFilter(e.target.value)}
                aria-label="Filter role"
                className="h-8 rounded-lg border border-input bg-background px-2.5 text-xs text-foreground focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/20"
              >
                <option value="all">Semua Role</option>
                <option value="owner">Owner</option>
                <option value="admin">Admin</option>
                <option value="supervisor">Supervisor</option>
                <option value="agent">Agent</option>
              </select>

              <select
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value as 'all' | 'active' | 'inactive')}
                aria-label="Filter status akun"
                className="h-8 rounded-lg border border-input bg-background px-2.5 text-xs text-foreground focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/20"
              >
                <option value="all">Semua Status</option>
                <option value="active">Aktif</option>
                <option value="inactive">Nonaktif</option>
              </select>
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full min-w-[820px] text-left text-xs">
              <thead className="border-b border-border bg-muted/50 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                <tr>
                  <th className="px-5 py-3">Nama &amp; Email</th>
                  <th className="px-5 py-3">Role</th>
                  <th className="px-5 py-3">Briefing &amp; ERP</th>
                  <th className="px-5 py-3">Status</th>
                  <th className="px-5 py-3">Terdaftar</th>
                  <th className="px-5 py-3 text-right">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {loading && users.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="px-5 py-10 text-center text-muted-foreground">
                      Memuat daftar pengguna...
                    </td>
                  </tr>
                ) : filteredUsers.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="px-5 py-10 text-center text-muted-foreground">
                      Tidak ada pengguna yang sesuai dengan filter.
                    </td>
                  </tr>
                ) : (
                  filteredUsers.map((u) => {
                    const isSelf = u.id === currentUserId;
                    const manageable = canManageTarget(u);
                    const canDelete = !isSelf && manageable && u.role !== 'owner' && u.role !== 'super_admin';
                    const isBusy =
                      busyId === `toggle:${u.id}` ||
                      busyId === `logout:${u.id}` ||
                      busyId === `del:${u.id}` ||
                      busyId === `reassign:${u.id}`;

                    return (
                      <tr key={u.id} className="transition-colors hover:bg-muted/35">
                        <td className="px-5 py-3.5">
                          <div className="flex items-center gap-2">
                            <span className="font-semibold text-foreground">{u.fullName}</span>
                            {isSelf ? (
                              <span className="rounded-full bg-accent px-2 py-0.5 text-[10px] font-semibold text-accent-foreground">
                                Anda
                              </span>
                            ) : null}
                          </div>
                          <div className="text-[11px] text-muted-foreground">{u.email}</div>
                        </td>
                        <td className="px-5 py-3.5">
                          <span
                            className={`inline-flex rounded-full border px-2.5 py-0.5 text-[10px] font-bold uppercase ${getRoleBadgeClass(u.role)}`}
                          >
                            {ROLE_LABELS[u.role] ?? u.role}
                          </span>
                        </td>
                        <td className="px-5 py-3.5">
                          <div className="flex flex-wrap items-center gap-1.5">
                            {u.briefingOptIn ? (
                              <span className="inline-flex items-center gap-1 rounded-full border border-emerald-500/25 bg-emerald-500/10 px-2 py-0.5 text-[10px] font-semibold text-emerald-700 dark:text-emerald-300">
                                <Bell className="h-2.5 w-2.5" strokeWidth={1.75} />
                                {BRIEFING_ROLE_LABELS[u.briefingRole] ?? u.briefingRole}
                              </span>
                            ) : u.briefingRole && u.briefingRole !== 'none' ? (
                              <span className="rounded-full border border-border bg-muted px-2 py-0.5 text-[10px] font-medium text-muted-foreground">
                                {BRIEFING_ROLE_LABELS[u.briefingRole] ?? u.briefingRole} (off)
                              </span>
                            ) : null}
                            {u.erpSalesPersonCode ? (
                              <span className="rounded border border-border bg-muted/60 px-1.5 py-0.5 font-mono text-[10px] text-foreground">
                                ERP: {u.erpSalesPersonCode}
                              </span>
                            ) : null}
                            {!u.briefingOptIn &&
                            (!u.briefingRole || u.briefingRole === 'none') &&
                            !u.erpSalesPersonCode ? (
                              <span className="text-[11px] text-muted-foreground">-</span>
                            ) : null}
                          </div>
                          {u.whatsappPhone ? (
                            <div className="mt-0.5 font-mono text-[10px] text-muted-foreground tabular-nums">
                              {u.whatsappPhone}
                            </div>
                          ) : null}
                        </td>
                        <td className="px-5 py-3.5">
                          <span
                            className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${
                              u.isActive
                                ? 'border-emerald-500/25 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
                                : 'border-rose-500/25 bg-rose-500/10 text-rose-700 dark:text-rose-300'
                            }`}
                          >
                            <span
                              className={`h-1.5 w-1.5 rounded-full ${
                                u.isActive ? 'bg-emerald-500' : 'bg-rose-500'
                              }`}
                            />
                            {u.isActive ? 'Aktif' : 'Nonaktif'}
                          </span>
                        </td>
                        <td className="whitespace-nowrap px-5 py-3.5 text-muted-foreground tabular-nums">
                          {formatDateId(u.createdAt)}
                        </td>
                        <td className="px-5 py-3.5">
                          <div className="flex items-center justify-end gap-1.5">
                            <button
                              type="button"
                              onClick={() => setDetailUser(u)}
                              title="Lihat Detail Pengguna"
                              aria-label="Lihat Detail Pengguna"
                              className="rounded-lg p-1.5 text-muted-foreground hover:bg-muted hover:text-foreground"
                            >
                              <Eye className="h-3.5 w-3.5" strokeWidth={1.75} />
                            </button>

                            <button
                              type="button"
                              disabled={!manageable || isBusy}
                              onClick={() => void handleOpenReassign(u)}
                              title={
                                manageable
                                  ? 'Alih Tugaskan Tiket, Deal & Bawahan Aktif'
                                  : 'Hanya Owner yang dapat mengalihkan tugas akun Owner'
                              }
                              aria-label="Alih Tugaskan Pekerjaan"
                              className="rounded-lg p-1.5 text-muted-foreground hover:bg-sky-500/10 hover:text-sky-700 disabled:cursor-not-allowed disabled:opacity-35 dark:hover:text-sky-300"
                            >
                              <ArrowRight className="h-3.5 w-3.5" strokeWidth={1.75} />
                            </button>

                            <button
                              type="button"
                              disabled={!manageable || isBusy}
                              onClick={() => openEditModal(u)}
                              title={
                                manageable
                                  ? 'Edit Pengguna'
                                  : 'Hanya Owner yang dapat mengelola akun Owner'
                              }
                              aria-label="Edit Pengguna"
                              className="rounded-lg p-1.5 text-muted-foreground hover:bg-amber-500/10 hover:text-amber-700 disabled:cursor-not-allowed disabled:opacity-35 dark:hover:text-amber-300"
                            >
                              <Pencil className="h-3.5 w-3.5" strokeWidth={1.75} />
                            </button>

                            {!isSelf ? (
                              <>
                                <button
                                  type="button"
                                  disabled={!manageable || isBusy}
                                  onClick={() => void handleForceLogout(u)}
                                  title={
                                    manageable
                                      ? 'Force Logout (Cabut Semua Sesi Aktif)'
                                      : 'Hanya Owner yang dapat mencabut sesi Owner'
                                  }
                                  aria-label="Force Logout Pengguna"
                                  className="rounded-lg p-1.5 text-muted-foreground hover:bg-amber-500/10 hover:text-amber-700 disabled:cursor-not-allowed disabled:opacity-35 dark:hover:text-amber-300"
                                >
                                  <LogOut className="h-3.5 w-3.5" strokeWidth={1.75} />
                                </button>

                                <button
                                  type="button"
                                  role="switch"
                                  aria-checked={u.isActive}
                                  aria-label={`Ubah status aktif ${u.fullName}`}
                                  disabled={!manageable || isBusy}
                                  onClick={() => void handleToggleActive(u)}
                                  className={`inline-flex h-5 w-9 items-center rounded-full p-0.5 transition-colors disabled:cursor-not-allowed disabled:opacity-35 ${
                                    u.isActive
                                      ? 'justify-end bg-primary'
                                      : 'justify-start border border-border bg-muted'
                                  }`}
                                >
                                  <span
                                    className={`h-3.5 w-3.5 rounded-full ${
                                      u.isActive
                                        ? 'bg-primary-foreground'
                                        : 'bg-muted-foreground/70'
                                    }`}
                                  />
                                </button>

                                {canDelete ? (
                                  <button
                                    type="button"
                                    disabled={isBusy}
                                    onClick={() => void handleDelete(u)}
                                    title="Hapus Pengguna"
                                    aria-label="Hapus Pengguna"
                                    className="rounded-lg p-1.5 text-muted-foreground hover:bg-rose-500/10 hover:text-rose-700 disabled:opacity-35 dark:hover:text-rose-300"
                                  >
                                    <Trash2 className="h-3.5 w-3.5" strokeWidth={1.75} />
                                  </button>
                                ) : null}
                              </>
                            ) : null}
                          </div>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>

        )}

        {tab === 'audit' && <TenantAuditLogsTab loadLogs={loadAuditLogs} />}
      </div>

      {/* Modal Tambah / Edit Pengguna */}
      {showModal ? (
        <div
          className="crm-modal-backdrop fixed inset-0 z-[100] flex items-center justify-center p-4"
          onClick={() => !saving && setShowModal(false)}
        >
          <form
            onSubmit={(e) => void handleSave(e)}
            onClick={(e) => e.stopPropagation()}
            className="crm-modal-panel max-h-[90vh] w-full max-w-lg overflow-y-auto border border-border bg-card p-6 text-card-foreground shadow-2xl"
          >
            <div className="flex items-center justify-between border-b border-border pb-3">
              <div>
                <h3 className="text-base font-bold text-foreground">
                  {editingUser ? 'Edit Pengguna' : 'Tambah Pengguna Baru'}
                </h3>
                <p className="mt-0.5 text-xs text-muted-foreground">
                  {editingUser
                    ? 'Perubahan role, status aktif, atau password otomatis mencabut sesi login lama pengguna.'
                    : 'Akun baru akan langsung bisa masuk sesuai role yang diberikan.'}
                </p>
              </div>
              <button
                type="button"
                disabled={saving}
                onClick={() => setShowModal(false)}
                aria-label="Tutup modal pengguna"
                className="rounded-lg p-1 text-muted-foreground hover:bg-muted hover:text-foreground"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="mt-4 space-y-3.5 text-xs">
              {formError ? (
                <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-rose-700 dark:text-rose-300">
                  {formError}
                </div>
              ) : null}

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block font-medium text-foreground">Nama Lengkap</label>
                  <input
                    required
                    minLength={2}
                    maxLength={150}
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    placeholder="Misal: Siti Aminah"
                    className="h-9 w-full rounded-xl border border-input bg-background px-3 text-sm text-foreground placeholder:text-muted-foreground focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/20"
                  />
                </div>
                <div>
                  <label className="mb-1 block font-medium text-foreground">Email</label>
                  <input
                    required
                    type="email"
                    maxLength={255}
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="siti@tokoanda.com"
                    className="h-9 w-full rounded-xl border border-input bg-background px-3 text-sm text-foreground placeholder:text-muted-foreground focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/20"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block font-medium text-foreground">Role Akses</label>
                  <select
                    value={role}
                    onChange={(e) => setRole(e.target.value as TenantRole)}
                    className="h-9 w-full rounded-xl border border-input bg-background px-3 text-sm text-foreground focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/20"
                  >
                    <option value="agent">Agent (CS / Sales)</option>
                    <option value="supervisor">Supervisor (Operasional &amp; Bot)</option>
                    <option value="admin">Admin</option>
                    {isPrivileged || editingUser?.role === 'owner' ? (
                      <option value="owner">Owner</option>
                    ) : null}
                  </select>
                </div>
                <div>
                  <label className="mb-1 block font-medium text-foreground">
                    Password{' '}
                    <span className="font-normal text-muted-foreground">
                      {editingUser ? '(Opsional, min. 8)' : '(Min. 8 karakter)'}
                    </span>
                  </label>
                  <PasswordInput
                    required={!editingUser}
                    minLength={8}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="••••••••"
                    className="h-9 w-full rounded-xl border border-input bg-background px-3 text-sm text-foreground placeholder:text-muted-foreground focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/20"
                  />
                </div>
              </div>

              {!(editingUser && editingUser.id === currentUserId) ? (
                <label className="flex cursor-pointer items-center justify-between rounded-xl border border-border bg-muted/35 px-3.5 py-2.5">
                  <div>
                    <div className="font-semibold text-foreground">Status Akun Aktif</div>
                    <div className="text-[11px] text-muted-foreground">
                      Matikan untuk memblokir login dan mencabut seluruh sesi aktif.
                    </div>
                  </div>
                  <input
                    type="checkbox"
                    checked={isActive}
                    onChange={(e) => setIsActive(e.target.checked)}
                    className="h-4 w-4 accent-emerald-600"
                  />
                </label>
              ) : null}

              {/* Progressive Disclosure: Morning Briefing & ERP */}
              <div className="overflow-hidden rounded-xl border border-border">
                <button
                  type="button"
                  onClick={() => setShowBriefingFields((v) => !v)}
                  className="flex w-full items-center justify-between bg-muted/40 px-3.5 py-2.5 text-left font-semibold text-foreground hover:bg-muted/70"
                >
                  <span className="inline-flex items-center gap-2">
                    <Bell className="h-3.5 w-3.5 text-primary" strokeWidth={1.75} />
                    Morning WA Briefing &amp; Integrasi ERP (Opsional)
                  </span>
                  {showBriefingFields ? (
                    <ChevronUp className="h-4 w-4 text-muted-foreground" />
                  ) : (
                    <ChevronDown className="h-4 w-4 text-muted-foreground" />
                  )}
                </button>

                {showBriefingFields ? (
                  <div className="space-y-3 border-t border-border bg-card p-3.5">
                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                      <div>
                        <label className="mb-1 block font-medium text-foreground">
                          Nomor WhatsApp Pribadi
                        </label>
                        <input
                          value={whatsappPhone}
                          onChange={(e) => setWhatsappPhone(e.target.value)}
                          placeholder="6281234567890"
                          className="h-9 w-full rounded-xl border border-input bg-background px-3 font-mono text-xs text-foreground placeholder:text-muted-foreground focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/20"
                        />
                      </div>
                      <div>
                        <label className="mb-1 block font-medium text-foreground">
                          Peran Morning Briefing
                        </label>
                        <select
                          value={briefingRole}
                          onChange={(e) => setBriefingRole(e.target.value as BriefingRole)}
                          className="h-9 w-full rounded-xl border border-input bg-background px-3 text-xs text-foreground focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/20"
                        >
                          <option value="none">Tidak menerima briefing</option>
                          <option value="sales">Sales (Prioritas Pribadi)</option>
                          <option value="spv">SPV (Kontrol Tim)</option>
                          <option value="manager">Manager (Ringkasan Eksekutif)</option>
                        </select>
                      </div>
                    </div>

                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                      <div>
                        <label className="mb-1 block font-medium text-foreground">
                          Kode Sales ERP
                        </label>
                        <input
                          value={erpSalesPersonCode}
                          onChange={(e) => setErpSalesPersonCode(e.target.value)}
                          placeholder="Misal: SLS-001"
                          className="h-9 w-full rounded-xl border border-input bg-background px-3 font-mono text-xs text-foreground placeholder:text-muted-foreground focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/20"
                        />
                      </div>
                      <div>
                        <label className="mb-1 block font-medium text-foreground">
                          Atasan Langsung (SPV)
                        </label>
                        <select
                          value={spvUserId}
                          onChange={(e) => setSpvUserId(e.target.value)}
                          className="h-9 w-full rounded-xl border border-input bg-background px-3 text-xs text-foreground focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/20"
                        >
                          <option value="">Tidak ada / langsung Owner</option>
                          {spvCandidates.map((cand) => (
                            <option key={cand.id} value={cand.id}>
                              {cand.fullName} ({ROLE_LABELS[cand.role] ?? cand.role})
                            </option>
                          ))}
                        </select>
                      </div>
                    </div>

                    <label className="flex cursor-pointer items-center justify-between rounded-lg border border-border bg-muted/30 px-3 py-2">
                      <span className="font-medium text-foreground">
                        Kirim Morning WA Briefing (Opt-In)
                      </span>
                      <input
                        type="checkbox"
                        checked={briefingOptIn}
                        onChange={(e) => setBriefingOptIn(e.target.checked)}
                        className="h-4 w-4 accent-emerald-600"
                      />
                    </label>
                  </div>
                ) : null}
              </div>
            </div>

            <div className="mt-5 flex justify-end gap-2 border-t border-border pt-4">
              <button
                type="button"
                disabled={saving}
                onClick={() => setShowModal(false)}
                className="h-9 rounded-xl border border-border bg-background px-4 text-xs font-semibold text-foreground hover:bg-muted"
              >
                Batal
              </button>
              <button
                type="submit"
                disabled={saving}
                className="h-9 rounded-xl bg-primary px-4 text-xs font-semibold text-primary-foreground hover:bg-primary-hover disabled:opacity-50"
              >
                {saving ? 'Menyimpan...' : 'Simpan'}
              </button>
            </div>
          </form>
        </div>
      ) : null}

      {/* Modal Read-Only Detail Pengguna */}
      {detailUser ? (
        <div
          className="crm-modal-backdrop fixed inset-0 z-[100] flex items-center justify-center p-4"
          onClick={() => setDetailUser(null)}
        >
          <div
            className="crm-modal-panel w-full max-w-md border border-border bg-card p-5 text-card-foreground shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3 border-b border-border pb-3">
              <div>
                <h4 className="text-sm font-bold text-foreground">{detailUser.fullName}</h4>
                <p className="mt-0.5 text-xs text-muted-foreground">{detailUser.email}</p>
              </div>
              <button
                type="button"
                onClick={() => setDetailUser(null)}
                aria-label="Tutup detail pengguna"
                className="rounded-lg p-1 text-muted-foreground hover:bg-muted hover:text-foreground"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="mt-4 grid grid-cols-3 gap-y-2.5 rounded-xl border border-border bg-muted/30 p-3.5 text-xs">
              <span className="text-muted-foreground">Role</span>
              <span className="col-span-2 font-semibold text-foreground">
                {ROLE_LABELS[detailUser.role] ?? detailUser.role}
              </span>
              <span className="text-muted-foreground">Status</span>
              <span className="col-span-2 font-semibold text-foreground">
                {detailUser.isActive ? 'Aktif' : 'Nonaktif'}
              </span>
              <span className="text-muted-foreground">Terdaftar</span>
              <span className="col-span-2 text-foreground tabular-nums">
                {formatDateId(detailUser.createdAt, true)}
              </span>
              <span className="text-muted-foreground">WhatsApp</span>
              <span className="col-span-2 font-mono text-[11px] text-foreground tabular-nums">
                {detailUser.whatsappPhone || '-'}
              </span>
              <span className="text-muted-foreground">Briefing</span>
              <span className="col-span-2 text-foreground">
                {BRIEFING_ROLE_LABELS[detailUser.briefingRole] ?? detailUser.briefingRole} ·{' '}
                {detailUser.briefingOptIn ? 'Opt-In Aktif' : 'Nonaktif'}
              </span>
              <span className="text-muted-foreground">Kode ERP</span>
              <span className="col-span-2 font-mono text-[11px] text-foreground">
                {detailUser.erpSalesPersonCode || '-'}
              </span>
              <span className="text-muted-foreground">Atasan (SPV)</span>
              <span className="col-span-2 text-foreground">
                {detailUser.spvUserId ? userNameMap.get(detailUser.spvUserId) ?? '-' : '-'}
              </span>
            </div>

            <div className="mt-4 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setDetailUser(null)}
                className="h-8 rounded-lg border border-border bg-background px-3 text-xs font-semibold text-foreground hover:bg-muted"
              >
                Tutup
              </button>
              {canManageTarget(detailUser) ? (
                <button
                  type="button"
                  onClick={() => {
                    const target = detailUser;
                    setDetailUser(null);
                    openEditModal(target);
                  }}
                  className="h-8 rounded-lg bg-primary px-3 text-xs font-semibold text-primary-foreground hover:bg-primary-hover"
                >
                  Edit Pengguna
                </button>
              ) : null}
            </div>
          </div>
        </div>
      ) : null}

      {/* Modal Alih Tugaskan & Offboarding */}
      {offboardModal ? (
        <div
          className="crm-modal-backdrop fixed inset-0 z-[100] flex items-center justify-center p-4"
          onClick={() => !offboardBusy && setOffboardModal(null)}
        >
          <div
            className="crm-modal-panel w-full max-w-md border border-border bg-card p-5 text-card-foreground shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3 border-b border-border pb-3">
              <div className="flex items-start gap-2.5">
                <div className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-amber-500/15 text-amber-700 dark:text-amber-300">
                  <AlertTriangle className="h-4 w-4" strokeWidth={1.75} />
                </div>
                <div>
                  <h4 className="text-sm font-bold text-foreground">
                    {offboardModal.mode === 'delete'
                      ? 'Alih Tugaskan & Hapus Akun'
                      : offboardModal.mode === 'deactivate'
                        ? 'Alih Tugaskan & Nonaktifkan Akun'
                        : 'Alih Tugaskan Pekerjaan Aktif'}
                  </h4>
                  <p className="mt-0.5 text-xs text-muted-foreground">
                    {offboardModal.user.fullName} ({offboardModal.user.email})
                  </p>
                </div>
              </div>
              <button
                type="button"
                disabled={offboardBusy}
                onClick={() => setOffboardModal(null)}
                aria-label="Tutup modal pengalihan tugas"
                className="rounded-lg p-1 text-muted-foreground hover:bg-muted hover:text-foreground"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="mt-4 space-y-3.5 text-xs">
              <div className="grid grid-cols-2 gap-2 rounded-xl border border-border bg-muted/35 p-3 tabular-nums">
                <div>
                  <div className="text-[11px] text-muted-foreground">Tiket / Chat Terbuka</div>
                  <div className="text-base font-bold text-foreground">
                    {offboardModal.summary.openConversations}
                  </div>
                </div>
                <div>
                  <div className="text-[11px] text-muted-foreground">Deal Pipeline Aktif</div>
                  <div className="text-base font-bold text-foreground">
                    {offboardModal.summary.openDeals}
                  </div>
                </div>
                <div>
                  <div className="text-[11px] text-muted-foreground">Bawahan (SPV)</div>
                  <div className="text-base font-bold text-foreground">
                    {offboardModal.summary.subordinates}
                  </div>
                </div>
                <div>
                  <div className="text-[11px] text-muted-foreground">Rekomendasi AI Aktif</div>
                  <div className="text-base font-bold text-foreground">
                    {offboardModal.summary.activeRecommendations}
                  </div>
                </div>
              </div>

              <div>
                <label className="mb-1 block font-medium text-foreground">
                  Pindahkan ke Pengguna Aktif
                </label>
                <select
                  value={offboardTargetId}
                  onChange={(e) => setOffboardTargetId(e.target.value)}
                  className="h-9 w-full rounded-xl border border-input bg-background px-3 text-xs text-foreground focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/20"
                >
                  <option value="">Biarkan belum ditugaskan (antrean umum)</option>
                  {users
                    .filter((x) => x.isActive && x.id !== offboardModal.user.id)
                    .map((cand) => (
                      <option key={cand.id} value={cand.id}>
                        {cand.fullName} ({ROLE_LABELS[cand.role] ?? cand.role})
                      </option>
                    ))}
                </select>
                <p className="mt-1.5 text-[11px] text-muted-foreground">
                  Tiket yang sudah selesai/ditutup dan deal Won/Lost tidak diubah agar histori
                  laporan dan Agent Scorecard tetap akurat.
                </p>
              </div>

              {offboardError ? (
                <div className="rounded-lg border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-rose-700 dark:text-rose-300">
                  {offboardError}
                </div>
              ) : null}
            </div>

            <div className="mt-5 flex justify-end gap-2 border-t border-border pt-4">
              <button
                type="button"
                disabled={offboardBusy}
                onClick={() => setOffboardModal(null)}
                className="h-9 rounded-xl border border-border bg-background px-4 text-xs font-semibold text-foreground hover:bg-muted"
              >
                Batal
              </button>
              <button
                type="button"
                disabled={offboardBusy}
                onClick={() => void handleConfirmOffboard()}
                className={`h-9 rounded-xl px-4 text-xs font-semibold text-white disabled:opacity-50 ${
                  offboardModal.mode === 'reassign'
                    ? 'bg-primary text-primary-foreground hover:bg-primary-hover'
                    : 'bg-rose-600 hover:bg-rose-700'
                }`}
              >
                {offboardBusy
                  ? 'Memproses...'
                  : offboardModal.mode === 'delete'
                    ? 'Alihkan & Hapus'
                    : offboardModal.mode === 'deactivate'
                      ? 'Alihkan & Nonaktifkan'
                      : 'Alihkan Sekarang'}
              </button>
            </div>
          </div>
        </div>
      ) : null}

    </AppShell>
  );
}
