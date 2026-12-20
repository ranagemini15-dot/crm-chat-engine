'use client';

import {
  Ban,
  Building2,
  CheckCircle2,
  Eye,
  Loader2,
  Pencil,
  Trash2,
  User,
  Users,
  XCircle,
} from 'lucide-react';
import { EmptyState } from '@/components/EmptyState';
import { TableSkeleton } from '@/components/TableSkeleton';
import {
  detectCustomerTypeClient,
  hasBlacklistTag,
  type ContactGroupItem,
  type ContactItem,
} from '../types';

interface ContactsTableProps {
  contacts: ContactItem[];
  groups: ContactGroupItem[];
  loading: boolean;
  loadingMore: boolean;
  hasMore: boolean;
  totalCount: number;
  selectedIds: string[];
  bulkGroupMode: 'select' | 'new';
  bulkGroupTarget: string;
  onBulkGroupModeChange: (mode: 'select' | 'new') => void;
  onBulkGroupTargetChange: (val: string) => void;
  onToggleSelect: (id: string, checked: boolean) => void;
  onToggleSelectAll: (checked: boolean) => void;
  onClearSelection: () => void;
  onBulkAssignGroup: () => void;
  onBulkOptOut: (optIn: boolean, addBlacklist?: boolean) => void;
  onOpenDetail: (contact: ContactItem) => void;
  onToggleOptIn: (id: string) => void;
  onDeleteContact: (contact: ContactItem) => void;
  onLoadMore: () => void;
  onOpenAdd: () => void;
}

export function ContactsTable({
  contacts,
  groups,
  loading,
  loadingMore,
  hasMore,
  totalCount,
  selectedIds,
  bulkGroupMode,
  bulkGroupTarget,
  onBulkGroupModeChange,
  onBulkGroupTargetChange,
  onToggleSelect,
  onToggleSelectAll,
  onClearSelection,
  onBulkAssignGroup,
  onBulkOptOut,
  onOpenDetail,
  onToggleOptIn,
  onDeleteContact,
  onLoadMore,
  onOpenAdd,
}: ContactsTableProps) {
  const allVisibleSelected =
    contacts.length > 0 && contacts.every((c) => selectedIds.includes(c.id));

  if (loading && contacts.length === 0) {
    return (
      <div className="p-5">
        <TableSkeleton rows={8} />
      </div>
    );
  }

  return (
    <div>
      {selectedIds.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-blue-100 bg-blue-50/70 px-4 py-2.5 text-xs">
          <span className="font-semibold tabular-nums text-blue-800">
            {selectedIds.length.toLocaleString('id-ID')} kontak dipilih
          </span>
          <div className="flex flex-wrap items-center gap-2">
            <select
              value={bulkGroupMode === 'new' ? '__NEW__' : bulkGroupTarget}
              onChange={(e) => {
                if (e.target.value === '__NEW__') {
                  onBulkGroupModeChange('new');
                  onBulkGroupTargetChange('');
                } else {
                  onBulkGroupModeChange('select');
                  onBulkGroupTargetChange(e.target.value);
                }
              }}
              className="rounded-lg border border-blue-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-700"
            >
              <option value="">-- Pilih Grup Tujuan --</option>
              {groups.map((g) => (
                <option key={g.id} value={g.name}>
                  {g.name} ({g.memberCount})
                </option>
              ))}
              <option value="__NEW__">+ Buat Grup Baru...</option>
            </select>
            {bulkGroupMode === 'new' && (
              <input
                value={bulkGroupTarget}
                onChange={(e) => onBulkGroupTargetChange(e.target.value)}
                placeholder="Nama grup baru..."
                className="rounded-lg border border-blue-200 bg-white px-2.5 py-1 text-xs"
              />
            )}
            <button
              type="button"
              disabled={!bulkGroupTarget.trim()}
              onClick={onBulkAssignGroup}
              className="rounded-lg bg-primary px-3 py-1 font-semibold text-primary-foreground hover:bg-primary-hover disabled:opacity-50"
            >
              Masukkan ke Grup
            </button>
            <button
              type="button"
              onClick={() => onBulkOptOut(false, true)}
              className="inline-flex items-center gap-1 rounded-lg border border-rose-200 bg-white px-2.5 py-1 font-semibold text-rose-700 hover:bg-rose-50"
            >
              <Ban className="h-3 w-3" strokeWidth={1.75} />
              Blokir Promo
            </button>
            <button
              type="button"
              onClick={() => onBulkOptOut(true, false)}
              className="inline-flex items-center gap-1 rounded-lg border border-emerald-200 bg-white px-2.5 py-1 font-semibold text-emerald-700 hover:bg-emerald-50"
            >
              <CheckCircle2 className="h-3 w-3" strokeWidth={1.75} />
              Aktifkan Promo
            </button>
            <button
              type="button"
              onClick={onClearSelection}
              className="rounded-lg px-2 py-1 text-slate-600 hover:bg-white"
            >
              Batal
            </button>
          </div>
        </div>
      )}

      {contacts.length === 0 ? (
        <div className="p-6">
          <EmptyState
            icon={Users}
            title="Belum Ada Kontak"
            description="Tarik kontak dari WhatsApp, impor file Excel/CSV, atau tambahkan kontak baru secara manual."
            actionLabel="+ Tambah Kontak"
            onAction={onOpenAdd}
          />
        </div>
      ) : (
        <>
          <div className="overflow-x-auto">
            <table className="min-w-full divide-y divide-slate-200">
              <thead className="bg-slate-50/80">
                <tr>
                  <th className="w-10 px-4 py-3">
                    <input
                      type="checkbox"
                      checked={allVisibleSelected}
                      onChange={(e) => onToggleSelectAll(e.target.checked)}
                      className="h-3.5 w-3.5 rounded border-slate-300"
                    />
                  </th>
                  <th className="px-4 py-3 text-start text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                    Pelanggan
                  </th>
                  <th className="px-4 py-3 text-start text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                    Nomor WA
                  </th>
                  <th className="px-4 py-3 text-start text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                    Grup
                  </th>
                  <th className="px-4 py-3 text-start text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                    Izin Broadcast
                  </th>
                  <th className="px-4 py-3 text-end text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                    Aksi
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {contacts.map((c) => {
                  const cType = c.metadata?.customerType ?? detectCustomerTypeClient(c.name);
                  const cleanDigits = c.phone.replace(/[^0-9]/g, '');
                  const formatOk = /^[1-9]\d{8,14}$/.test(cleanDigits);
                  const waExists = c.metadata?.waCheck?.exists;
                  const blacklisted = hasBlacklistTag(c.tags);
                  const userTags = (c.tags ?? []).filter((t) => t && !t.startsWith('offer:'));

                  return (
                    <tr
                      key={c.id}
                      onClick={() => onOpenDetail(c)}
                      className="cursor-pointer transition hover:bg-slate-50/80"
                    >
                      <td className="px-4 py-3.5" onClick={(e) => e.stopPropagation()}>
                        <input
                          type="checkbox"
                          checked={selectedIds.includes(c.id)}
                          onChange={(e) => onToggleSelect(c.id, e.target.checked)}
                          className="h-3.5 w-3.5 rounded border-slate-300"
                        />
                      </td>
                      <td className="whitespace-nowrap px-4 py-3.5 text-sm font-medium text-slate-900">
                        <div className="flex items-center gap-2">
                          <span className={c.isActive === false ? 'text-slate-400 line-through' : ''}>
                            {c.name || 'Tanpa Nama'}
                          </span>
                          {cType === 'institution' ? (
                            <span className="inline-flex items-center gap-1 rounded-md bg-indigo-50 px-1.5 py-0.5 text-[10px] font-semibold text-indigo-700">
                              <Building2 className="h-2.5 w-2.5" strokeWidth={1.75} />
                              Institusi
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 rounded-md bg-slate-100 px-1.5 py-0.5 text-[10px] font-medium text-slate-600">
                              <User className="h-2.5 w-2.5" strokeWidth={1.75} />
                              Person
                            </span>
                          )}
                          {c.isActive === false && (
                            <span
                              title={c.inactiveReason || 'Kontak dinonaktifkan'}
                              className="inline-flex items-center rounded-full bg-rose-50 px-2 py-0.5 text-[10px] font-semibold text-rose-700 ring-1 ring-rose-600/15"
                            >
                              Nonaktif
                            </span>
                          )}
                        </div>
                        {c.email && (
                          <div className="mt-0.5 text-[11px] font-normal text-slate-400">
                            {c.email}
                          </div>
                        )}
                      </td>
                      <td className="whitespace-nowrap px-4 py-3.5">
                        <div className="inline-flex items-center gap-1.5">
                          <span className="font-mono text-xs tabular-nums text-emerald-700">
                            +{c.phone}
                          </span>
                          {!formatOk || waExists === false ? (
                            <span
                              title={
                                !formatOk
                                  ? 'Format nomor belum standar internasional'
                                  : 'Nomor tidak terdaftar di WhatsApp'
                              }
                              className="inline-flex h-5 w-5 items-center justify-center rounded-full bg-rose-50 text-rose-500"
                            >
                              <XCircle className="h-3.5 w-3.5" strokeWidth={1.75} />
                            </span>
                          ) : (
                            <span
                              title={
                                waExists === true
                                  ? 'Terverifikasi aktif di WhatsApp'
                                  : 'Format standar valid (klik Cek Nomor WA untuk verifikasi)'
                              }
                              className={`inline-flex h-5 w-5 items-center justify-center rounded-full ${
                                waExists === true
                                  ? 'bg-emerald-50 text-emerald-600'
                                  : 'bg-slate-100 text-slate-400'
                              }`}
                            >
                              <CheckCircle2 className="h-3.5 w-3.5" strokeWidth={1.75} />
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="px-4 py-3.5">
                        {userTags.length === 0 ? (
                          <span className="rounded-md bg-slate-100 px-2 py-0.5 text-[11px] text-slate-500">
                            Tanpa Grup
                          </span>
                        ) : (
                          <div className="flex max-w-[220px] flex-wrap gap-1">
                            {userTags.slice(0, 3).map((t) => (
                              <span
                                key={t}
                                className={`rounded-md px-2 py-0.5 text-[11px] font-medium ${
                                  t.toLowerCase() === 'blacklist' || t.toLowerCase() === 'unsubscribed'
                                    ? 'bg-rose-50 text-rose-700 ring-1 ring-rose-600/15'
                                    : 'bg-emerald-50 text-emerald-700'
                                }`}
                              >
                                {t}
                              </span>
                            ))}
                            {userTags.length > 3 && (
                              <span className="rounded-md bg-slate-100 px-1.5 py-0.5 text-[10px] font-medium tabular-nums text-slate-500">
                                +{userTags.length - 3}
                              </span>
                            )}
                          </div>
                        )}
                      </td>
                      <td className="whitespace-nowrap px-4 py-3.5" onClick={(e) => e.stopPropagation()}>
                        <button
                          type="button"
                          onClick={() => onToggleOptIn(c.id)}
                          title={c.optOutReason || 'Klik untuk ubah status izin broadcast'}
                          className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-medium ring-1 ${
                            c.optInBroadcast && !blacklisted
                              ? 'bg-emerald-50 text-emerald-700 ring-emerald-600/15'
                              : 'bg-rose-50 text-rose-700 ring-rose-600/15'
                          }`}
                        >
                          <span
                            className={`h-1.5 w-1.5 rounded-full ${
                              c.optInBroadcast && !blacklisted ? 'bg-emerald-500' : 'bg-rose-500'
                            }`}
                          />
                          {blacklisted
                            ? 'Daftar Blokir'
                            : c.optInBroadcast
                              ? 'Aktif (Opt-In)'
                              : 'Berhenti (Opt-Out)'}
                        </button>
                      </td>
                      <td
                        className="whitespace-nowrap px-4 py-3.5 text-end"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            title="Lihat Detail & Timeline"
                            onClick={() => onOpenDetail(c)}
                            className="rounded-lg p-1.5 text-slate-500 hover:bg-blue-50 hover:text-blue-600"
                          >
                            <Eye className="h-4 w-4" strokeWidth={1.75} />
                          </button>
                          <button
                            type="button"
                            title="Edit Kontak"
                            onClick={() => onOpenDetail(c)}
                            className="rounded-lg p-1.5 text-slate-500 hover:bg-amber-50 hover:text-amber-600"
                          >
                            <Pencil className="h-4 w-4" strokeWidth={1.75} />
                          </button>
                          <button
                            type="button"
                            title="Hapus Kontak"
                            onClick={() => onDeleteContact(c)}
                            className="rounded-lg p-1.5 text-slate-500 hover:bg-rose-50 hover:text-rose-600"
                          >
                            <Trash2 className="h-4 w-4" strokeWidth={1.75} />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200/80 bg-slate-50/50 px-4 py-3 text-xs text-slate-500">
            <span className="tabular-nums">
              Menampilkan <strong className="text-slate-800">{contacts.length.toLocaleString('id-ID')}</strong> dari{' '}
              <strong className="text-slate-800">{totalCount.toLocaleString('id-ID')}</strong> kontak
            </span>
            {hasMore && (
              <button
                type="button"
                disabled={loadingMore}
                onClick={onLoadMore}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-4 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
              >
                {loadingMore && <Loader2 className="h-3.5 w-3.5 animate-spin" strokeWidth={1.75} />}
                {loadingMore ? 'Memuat...' : 'Muat Lebih Banyak'}
              </button>
            )}
          </div>
        </>
      )}
    </div>
  );
}
