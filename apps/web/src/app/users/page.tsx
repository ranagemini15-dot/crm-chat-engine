'use client';

import { useEffect, useState } from 'react';
import { Eye, Pencil, Plus, ShieldCheck, Trash2, X } from 'lucide-react';
import { AppShell } from '@/components/AppShell';
import { PasswordInput } from '@/components/PasswordInput';
import { useUiFeedback } from '@/components/UiFeedback';
import { apiFetch, getStoredUser } from '@/lib/api';

interface UserItem {
  id: string;
  fullName: string;
  email: string;
  role: 'owner' | 'admin' | 'supervisor' | 'agent' | string;
  isActive: boolean;
  createdAt: string;
}

interface AuditLogItem {
  id: string;
  actorEmail: string | null;
  action: string;
  targetType: string | null;
  targetId: string | null;
  metadata: Record<string, unknown>;
  createdAt: string;
}

export default function UsersPage() {
  const { confirmDialog, toast } = useUiFeedback();
  const [users, setUsers] = useState<UserItem[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLogItem[]>([]);
  const [currentUserId, setCurrentUserId] = useState<string>('');
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');

  // Modal state
  const [showModal, setShowModal] = useState(false);
  const [editingUser, setEditingUser] = useState<UserItem | null>(null);
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [role, setRole] = useState<'owner' | 'admin' | 'supervisor' | 'agent'>('agent');
  const [password, setPassword] = useState('');
  const [isActive, setIsActive] = useState(true);
  const [saving, setSaving] = useState(false);

  const loadUsers = async () => {
    const [res, logsRes] = await Promise.all([
      apiFetch<UserItem[]>('/users'),
      apiFetch<AuditLogItem[]>('/users/audit-logs').catch(() => []),
    ]);
    setUsers(res);
    setAuditLogs(logsRes ?? []);
  };

  useEffect(() => {
    const stored = getStoredUser();
    if (stored?.id) setCurrentUserId(stored.id);
    void loadUsers();
  }, []);

  const openCreateModal = () => {
    setEditingUser(null);
    setFullName('');
    setEmail('');
    setRole('agent');
    setPassword('');
    setIsActive(true);
    setError('');
    setShowModal(true);
  };

  const openEditModal = (u: UserItem) => {
    setEditingUser(u);
    setFullName(u.fullName);
    setEmail(u.email);
    setRole((u.role as 'owner' | 'admin' | 'supervisor' | 'agent') || 'agent');
    setPassword('');
    setIsActive(u.isActive);
    setError('');
    setShowModal(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError('');
    try {
      if (editingUser) {
        await apiFetch(`/users/${editingUser.id}`, {
          method: 'PATCH',
          body: JSON.stringify({
            fullName: fullName.trim(),
            email: email.trim(),
            role,
            isActive,
            ...(password.trim() ? { password: password.trim() } : {}),
          }),
        });
        setNotice(`Akun "${fullName.trim()}" berhasil diperbarui.`);
      } else {
        await apiFetch('/users', {
          method: 'POST',
          body: JSON.stringify({
            fullName: fullName.trim(),
            email: email.trim(),
            role,
            password: password.trim(),
            isActive,
          }),
        });
        setNotice(`Pengguna baru "${fullName.trim()}" berhasil ditambahkan.`);
      }
      setShowModal(false);
      await loadUsers();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal menyimpan data pengguna.');
    } finally {
      setSaving(false);
    }
  };

  const handleToggleActive = async (u: UserItem) => {
    await apiFetch(`/users/${u.id}`, {
      method: 'PATCH',
      body: JSON.stringify({ isActive: !u.isActive }),
    });
    setUsers((prev) => prev.map((x) => (x.id === u.id ? { ...x, isActive: !x.isActive } : x)));
  };

  const handleDelete = async (u: UserItem) => {
    const ok = await confirmDialog({
      title: 'Hapus Pengguna',
      message: `Hapus pengguna "${u.fullName}" (${u.email})?`,
      confirmLabel: 'Hapus Pengguna',
    });
    if (!ok) return;
    await apiFetch(`/users/${u.id}`, { method: 'DELETE' });
    toast(`Pengguna "${u.fullName}" berhasil dihapus.`, 'success');
    setNotice(`Pengguna "${u.fullName}" berhasil dihapus.`);
    await loadUsers();
  };

  return (
    <AppShell
      title="Manajemen User"
      action={
        <button
          type="button"
          onClick={openCreateModal}
          className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-emerald-600 px-3.5 text-xs font-semibold text-white shadow-sm hover:bg-emerald-700"
        >
          <Plus className="h-4 w-4" />
          Tambah Pengguna Baru
        </button>
      }
    >
      <div className="mb-5 flex items-center gap-3">
        <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-emerald-50 text-emerald-600">
          <ShieldCheck className="h-5 w-5" />
        </div>
        <div>
          <h2 className="text-lg font-bold text-slate-900 dark:text-white">
            Manajemen Pengguna &amp; Tim
          </h2>
          <p className="text-xs text-slate-500">
            Kelola akun admin, sales, dan CS yang bisa mengakses workspace ini.
          </p>
        </div>
      </div>

      {notice && (
        <div className="mb-4 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs font-medium text-emerald-800">
          {notice}
        </div>
      )}

      <div className="overflow-hidden rounded-2xl border border-slate-200/80 bg-white shadow-sm dark:border-neutral-800 dark:bg-neutral-800">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-slate-100 bg-slate-50/70 text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:border-neutral-700 dark:bg-neutral-900/50">
                <th className="px-5 py-3.5">Nama &amp; Email</th>
                <th className="px-5 py-3.5">Role</th>
                <th className="px-5 py-3.5">Status Akun</th>
                <th className="px-5 py-3.5">Tanggal Daftar</th>
                <th className="px-5 py-3.5 text-right">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-neutral-700">
              {users.map((u) => {
                const isSelf = u.id === currentUserId;
                const isAdmin = u.role === 'owner' || u.role === 'admin';
                return (
                  <tr key={u.id} className="hover:bg-slate-50/60 dark:hover:bg-neutral-700/30">
                    <td className="px-5 py-3.5">
                      <div className="font-semibold text-slate-900 dark:text-white">
                        {u.fullName}
                      </div>
                      <div className="text-[11px] text-slate-500">{u.email}</div>
                    </td>
                    <td className="px-5 py-3.5">
                      <span
                        className={`inline-flex rounded-md px-2 py-0.5 text-[10px] font-bold uppercase ${
                          isAdmin
                            ? 'bg-purple-50 text-purple-700 ring-1 ring-purple-200/80'
                            : 'bg-slate-100 text-slate-600 ring-1 ring-slate-200/80'
                        }`}
                      >
                        {u.role}
                      </span>
                    </td>
                    <td className="px-5 py-3.5">
                      <span
                        className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[11px] font-medium ${
                          u.isActive
                            ? 'bg-emerald-50 text-emerald-700'
                            : 'bg-rose-50 text-rose-700'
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
                    <td className="px-5 py-3.5 tabular-nums text-slate-500">
                      {new Date(u.createdAt).toLocaleDateString('id-ID', {
                        day: '2-digit',
                        month: 'short',
                        year: 'numeric',
                      })}
                    </td>
                    <td className="px-5 py-3.5">
                      <div className="flex items-center justify-end gap-2">
                        <button
                          type="button"
                          onClick={() => openEditModal(u)}
                          title="Lihat Detail Pengguna"
                          className="rounded-lg p-1.5 text-slate-500 hover:bg-blue-50 hover:text-blue-600"
                        >
                          <Eye className="h-3.5 w-3.5" strokeWidth={1.75} />
                        </button>
                        <button
                          type="button"
                          onClick={() => openEditModal(u)}
                          title="Edit Pengguna"
                          className="rounded-lg p-1.5 text-slate-500 hover:bg-amber-50 hover:text-amber-600"
                        >
                          <Pencil className="h-3.5 w-3.5" strokeWidth={1.75} />
                        </button>
                        {isSelf ? (
                          <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-[11px] italic text-slate-500">
                            Akun Anda
                          </span>
                        ) : (
                          <>
                            <button
                              type="button"
                              role="switch"
                              aria-checked={u.isActive}
                              onClick={() => handleToggleActive(u)}
                              className={`relative inline-flex h-5 w-9 items-center rounded-full transition-colors ${
                                u.isActive ? 'bg-emerald-600' : 'bg-slate-300'
                              }`}
                            >
                              <span
                                className={`inline-block h-3.5 w-3.5 transform rounded-full bg-white transition-transform ${
                                  u.isActive ? 'translate-x-4.5' : 'translate-x-1'
                                }`}
                              />
                            </button>
                            <button
                              type="button"
                              onClick={() => handleDelete(u)}
                              title="Hapus Pengguna"
                              className="rounded-lg p-1.5 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* Security Audit Log */}
      <div className="mt-6 rounded-2xl border border-slate-200/80 bg-white dark:border-neutral-800 dark:bg-neutral-900">
        <div className="border-b border-slate-200 px-6 py-4 dark:border-neutral-800">
          <h3 className="text-sm font-bold text-slate-900 dark:text-white">
            Audit Log Keamanan & RBAC
          </h3>
          <p className="text-xs text-slate-500">
            Catatan aktivitas sensitif (pendaftaran workspace, tambah/ubah/hapus user & peran)
          </p>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-slate-100 bg-slate-50/70 text-slate-500">
              <tr>
                <th className="px-6 py-2.5">Waktu</th>
                <th className="px-6 py-2.5">Aktor</th>
                <th className="px-6 py-2.5">Aksi</th>
                <th className="px-6 py-2.5">Detail</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {auditLogs.length === 0 ? (
                <tr>
                  <td colSpan={4} className="px-6 py-6 text-center text-slate-400">
                    Belum ada catatan audit.
                  </td>
                </tr>
              ) : (
                auditLogs.slice(0, 20).map((log) => (
                  <tr key={log.id}>
                    <td className="px-6 py-2.5 text-slate-500">
                      {new Date(log.createdAt).toLocaleString('id-ID')}
                    </td>
                    <td className="px-6 py-2.5 font-medium text-slate-800">
                      {log.actorEmail || 'system'}
                    </td>
                    <td className="px-6 py-2.5">
                      <span className="rounded bg-blue-50 px-2 py-0.5 font-semibold text-blue-700">
                        {log.action}
                      </span>
                    </td>
                    <td className="px-6 py-2.5 text-slate-600">
                      {JSON.stringify(log.metadata)}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {showModal && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-900/50 p-4">
          <form
            onSubmit={handleSave}
            className="w-full max-w-md rounded-2xl bg-white p-6 shadow-2xl dark:bg-neutral-900"
          >
            <div className="flex items-center justify-between border-b border-slate-100 pb-3 dark:border-neutral-800">
              <h3 className="text-base font-bold text-slate-900 dark:text-white">
                {editingUser ? 'Edit Pengguna' : 'Tambah Pengguna Baru'}
              </h3>
              <button
                type="button"
                onClick={() => setShowModal(false)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="mt-4 space-y-3">
              {error && (
                <div className="rounded-xl bg-rose-50 px-3 py-2 text-xs text-rose-700">
                  {error}
                </div>
              )}
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">
                  Nama Lengkap
                </label>
                <input
                  required
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  placeholder="Misal: Siti Aminah"
                  className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">Email</label>
                <input
                  required
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="siti@tokoanda.com"
                  className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">Role</label>
                <select
                  value={role}
                  onChange={(e) =>
                    setRole(e.target.value as 'owner' | 'admin' | 'supervisor' | 'agent')
                  }
                  className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm"
                >
                  <option value="agent">Agent (CS / Sales)</option>
                  <option value="supervisor">Supervisor (Operasional & Bot)</option>
                  <option value="admin">Admin</option>
                  <option value="owner">Owner</option>
                </select>
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">
                  Password {editingUser ? '(Kosongkan jika tidak diubah)' : '(Minimal 6 karakter)'}
                </label>
                <PasswordInput
                  required={!editingUser}
                  minLength={6}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="••••••••"
                  className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
                />
              </div>
            </div>

            <div className="mt-5 flex justify-end gap-2 border-t border-slate-100 pt-4">
              <button
                type="button"
                onClick={() => setShowModal(false)}
                className="rounded-xl border border-slate-200 px-4 py-2 text-xs font-medium text-slate-600"
              >
                Batal
              </button>
              <button
                type="submit"
                disabled={saving}
                className="rounded-xl bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
              >
                {saving ? 'Menyimpan...' : 'Simpan'}
              </button>
            </div>
          </form>
        </div>
      )}
    </AppShell>
  );
}
