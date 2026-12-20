'use client';

import type * as React from 'react';
import { Eye, LogOut, Pencil, Plus, Trash2, UserCheck } from 'lucide-react';
import { useUiFeedback } from '@/components/UiFeedback';
import type { GlobalUserItem, SuperAdminOverview } from './types';

export interface UsersTabProps {
  data: SuperAdminOverview;
  setShowCreateUser: React.Dispatch<React.SetStateAction<boolean>>;
  handleChangeUserRole: (u: GlobalUserItem, role: string) => Promise<void>;
  openEditUserModal: (u: GlobalUserItem) => any;
  handleDeleteUser: (u: GlobalUserItem) => Promise<void>;
  openForceLogoutUser: (u: GlobalUserItem) => void;
  openImpersonateModal: (u: GlobalUserItem) => void;
}

export function UsersTab({
  data,
  setShowCreateUser,
  handleChangeUserRole,
  openEditUserModal,
  handleDeleteUser,
  openForceLogoutUser,
  openImpersonateModal,
}: UsersTabProps) {
  const { alertDialog } = useUiFeedback();
  return (
    <div className="space-y-4">
      <div className="flex justify-end">
        <button
          onClick={() => setShowCreateUser(true)}
          className="inline-flex items-center gap-1.5 rounded-xl bg-primary px-3.5 py-2 text-xs font-semibold text-primary-foreground hover:bg-primary-hover"
        >
          <Plus className="h-4 w-4" />
          Tambah User ke Tenant
        </button>
      </div>
      <div className="overflow-x-auto rounded-2xl border border-border bg-card">
        <table className="w-full text-left text-sm">
          <thead className="border-b border-border bg-muted/50 text-xs font-semibold uppercase text-muted-foreground">
            <tr>
              <th className="px-6 py-3">Nama & Email</th>
              <th className="px-6 py-3">Perusahaan (Tenant)</th>
              <th className="px-6 py-3">Peran (Role)</th>
              <th className="px-6 py-3">Status</th>
              <th className="px-6 py-3 text-right">Aksi</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {data.users.map((u) => (
              <tr key={u.id} className="hover:bg-muted/50">
                <td className="px-6 py-3.5">
                  <div className="font-semibold text-foreground">{u.fullName}</div>
                  <div className="text-xs text-muted-foreground">{u.email}</div>
                </td>
                <td className="px-6 py-3.5">
                  <div className="font-medium text-foreground">{u.tenantName}</div>
                  <div className="font-mono text-xs text-muted-foreground">
                    {u.tenantShortId}
                  </div>
                </td>
                <td className="px-6 py-3.5">
                  <select
                    value={u.role}
                    onChange={(e) => void handleChangeUserRole(u, e.target.value)}
                    className="rounded-lg border border-border bg-card px-2.5 py-1 text-xs font-semibold"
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
                        ? 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
                        : 'bg-rose-500/10 text-rose-700 dark:text-rose-300'
                    }`}
                  >
                    {u.isActive ? 'Aktif' : 'Nonaktif'}
                  </span>
                </td>
                <td className="px-6 py-3.5 text-right">
                  <div className="inline-flex items-center gap-1">
                    {u.role !== 'super_admin' && u.isActive ? (
                      <button
                        type="button"
                        title="Masuk sebagai User (Support Impersonation)"
                        onClick={() => openImpersonateModal(u)}
                        className="rounded-lg p-1.5 text-muted-foreground hover:bg-emerald-500/10 hover:text-emerald-700 dark:hover:text-emerald-300"
                      >
                        <UserCheck className="h-4 w-4" strokeWidth={1.75} />
                      </button>
                    ) : null}
                    <button
                      type="button"
                      title="Force Logout (Cabut Semua Sesi)"
                      onClick={() => openForceLogoutUser(u)}
                      className="rounded-lg p-1.5 text-muted-foreground hover:bg-amber-500/10 hover:text-amber-700 dark:hover:text-amber-300"
                    >
                      <LogOut className="h-4 w-4" strokeWidth={1.75} />
                    </button>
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
                      className="rounded-lg p-1.5 text-muted-foreground hover:bg-blue-500/10 hover:text-blue-600"
                    >
                      <Eye className="h-4 w-4" strokeWidth={1.75} />
                    </button>
                    <button
                      type="button"
                      title="Edit User & Reset Password"
                      onClick={() => openEditUserModal(u)}
                      className="rounded-lg p-1.5 text-muted-foreground hover:bg-amber-500/10 hover:text-amber-600"
                    >
                      <Pencil className="h-4 w-4" strokeWidth={1.75} />
                    </button>
                    <button
                      type="button"
                      title="Hapus User"
                      onClick={() => void handleDeleteUser(u)}
                      className="rounded-lg p-1.5 text-muted-foreground hover:bg-rose-500/10 hover:text-rose-600"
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
  );
}
