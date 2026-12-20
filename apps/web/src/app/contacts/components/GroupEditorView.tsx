'use client';

import { useState } from 'react';
import {
  ArrowLeft,
  Copy,
  FolderPlus,
  Save,
  Search,
  UserMinus,
  Users,
  X,
} from 'lucide-react';
import type { ContactGroupItem, ContactItem } from '../types';

interface GroupEditorViewProps {
  group: ContactGroupItem;
  allGroups: ContactGroupItem[];
  contacts: ContactItem[];
  onBack: () => void;
  onSaveInfo: (payload: {
    id: string;
    name: string;
    parentId: string | null;
    description: string | null;
  }) => Promise<void>;
  onMembersAction: (
    groupId: string,
    action: 'move' | 'copy' | 'remove',
    contactIds: string[],
  ) => Promise<void>;
}

export function GroupEditorView({
  group,
  allGroups,
  contacts,
  onBack,
  onSaveInfo,
  onMembersAction,
}: GroupEditorViewProps) {
  const [name, setName] = useState(group.name);
  const [parentId, setParentId] = useState(group.parentId ?? '');
  const [desc, setDesc] = useState(group.description ?? '');
  const [saving, setSaving] = useState(false);
  const [leftSearch, setLeftSearch] = useState('');
  const [rightSearch, setRightSearch] = useState('');
  const [leftSelected, setLeftSelected] = useState<string[]>([]);
  const [rightSelected, setRightSelected] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);

  const currentMembers = contacts.filter((c) => c.tags.includes(group.name));
  const availableContacts = contacts.filter((c) => !c.tags.includes(group.name));

  const filteredLeft = currentMembers.filter((c) => {
    if (!leftSearch.trim()) return true;
    const q = leftSearch.toLowerCase();
    return (c.name ?? '').toLowerCase().includes(q) || c.phone.includes(q);
  });

  const filteredRight = availableContacts.filter((c) => {
    if (!rightSearch.trim()) return true;
    const q = rightSearch.toLowerCase();
    return (
      (c.name ?? '').toLowerCase().includes(q) ||
      c.phone.includes(q) ||
      c.tags.join(' ').toLowerCase().includes(q)
    );
  });

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    setSaving(true);
    try {
      await onSaveInfo({
        id: group.id,
        name: name.trim(),
        parentId: parentId || null,
        description: desc.trim() || null,
      });
    } finally {
      setSaving(false);
    }
  };

  const runMemberAction = async (action: 'move' | 'copy' | 'remove', ids: string[]) => {
    if (ids.length === 0) return;
    setBusy(true);
    try {
      await onMembersAction(group.id, action, ids);
      if (action === 'remove') setLeftSelected([]);
      else setRightSelected([]);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-5">
      <div>
        <button
          type="button"
          onClick={onBack}
          className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600 hover:text-slate-900"
        >
          <ArrowLeft className="h-3.5 w-3.5" strokeWidth={1.75} />
          Kembali ke Buku Kontak
        </button>
        <div className="mt-2 flex items-center gap-2.5">
          <FolderPlus className="h-5 w-5 text-primary" strokeWidth={1.75} />
          <h2 className="font-heading text-lg font-bold text-slate-900">
            Edit Grup: {group.name}
          </h2>
        </div>
        <p className="mt-0.5 text-xs text-slate-500">
          Ubah informasi grup, atur induk grup, serta tambah, pindahkan, atau keluarkan anggota grup.
        </p>
      </div>

      <form
        onSubmit={handleSave}
        className="rounded-xl border border-slate-200/80 bg-white p-5 shadow-[0_1px_2px_rgba(15,23,42,0.04)]"
      >
        <div className="mb-3 text-[11px] font-bold uppercase tracking-wider text-slate-400">
          Informasi Grup
        </div>
        <div className="grid grid-cols-1 gap-3 md:grid-cols-12 md:items-end">
          <div className="md:col-span-4">
            <label className="mb-1 block text-xs font-semibold text-slate-700">Nama Grup</label>
            <input
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs outline-none focus:border-primary"
            />
          </div>
          <div className="md:col-span-3">
            <label className="mb-1 block text-xs font-semibold text-slate-700">
              Induk Grup (Parent)
            </label>
            <select
              value={parentId}
              onChange={(e) => setParentId(e.target.value)}
              className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs"
            >
              <option value="">-- Tidak Ada (Root) --</option>
              {allGroups
                .filter((g) => g.id !== group.id && !g.id.startsWith('tag:'))
                .map((g) => (
                  <option key={g.id} value={g.id}>
                    {g.name}
                  </option>
                ))}
            </select>
          </div>
          <div className="md:col-span-3">
            <label className="mb-1 block text-xs font-semibold text-slate-700">Deskripsi</label>
            <input
              value={desc}
              onChange={(e) => setDesc(e.target.value)}
              placeholder="Catatan keterangan grup..."
              className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs"
            />
          </div>
          <div className="md:col-span-2">
            <button
              type="submit"
              disabled={saving}
              className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg bg-primary px-4 py-2 text-xs font-semibold text-primary-foreground hover:bg-primary-hover disabled:opacity-50"
            >
              <Save className="h-3.5 w-3.5" strokeWidth={1.75} />
              {saving ? 'Menyimpan...' : 'Simpan'}
            </button>
          </div>
        </div>
      </form>

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        <div className="flex flex-col rounded-xl border border-slate-200/80 bg-white p-5 shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
          <div className="flex items-start justify-between gap-2">
            <div>
              <div className="flex items-center gap-2 text-sm font-bold text-slate-900">
                <Users className="h-4 w-4 text-primary" strokeWidth={1.75} />
                Anggota Grup Saat Ini
              </div>
              <p className="mt-0.5 text-[11px] text-slate-500">
                Mengeluarkan anggota tidak menghapus kontak dari buku kontak.
              </p>
            </div>
            <span className="rounded-full bg-emerald-50 px-2.5 py-0.5 text-[11px] font-semibold tabular-nums text-emerald-700">
              {currentMembers.length} Anggota
            </span>
          </div>

          <div className="relative mt-3">
            <Search className="pointer-events-none absolute start-3 top-2.5 h-3.5 w-3.5 text-slate-400" strokeWidth={1.75} />
            <input
              value={leftSearch}
              onChange={(e) => setLeftSearch(e.target.value)}
              placeholder="Cari anggota..."
              className="w-full rounded-lg border border-slate-200 bg-slate-50 py-2 pe-3 ps-8 text-xs"
            />
          </div>

          <div className="mt-3 flex items-center justify-between rounded-lg border border-slate-200 bg-slate-50/70 px-3 py-2 text-xs">
            <label className="flex items-center gap-2 font-medium text-slate-700">
              <input
                type="checkbox"
                checked={
                  filteredLeft.length > 0 && filteredLeft.every((c) => leftSelected.includes(c.id))
                }
                onChange={(e) =>
                  setLeftSelected(e.target.checked ? filteredLeft.map((c) => c.id) : [])
                }
              />
              Pilih Semua
            </label>
            <button
              type="button"
              disabled={busy || leftSelected.length === 0}
              onClick={() => void runMemberAction('remove', leftSelected)}
              className="inline-flex items-center gap-1 rounded-lg bg-rose-600 px-3 py-1 text-xs font-semibold text-white hover:bg-rose-700 disabled:opacity-40"
            >
              <UserMinus className="h-3.5 w-3.5" strokeWidth={1.75} />
              Keluarkan ({leftSelected.length})
            </button>
          </div>

          <div className="mt-3 max-h-[380px] divide-y divide-slate-100 overflow-y-auto rounded-lg border border-slate-200/80">
            {filteredLeft.length === 0 ? (
              <div className="p-6 text-center text-xs text-slate-400">
                Belum ada anggota di grup ini pada halaman yang dimuat.
              </div>
            ) : (
              filteredLeft.map((c) => (
                <div key={c.id} className="flex items-center justify-between px-3 py-2.5">
                  <label className="flex min-w-0 flex-1 cursor-pointer items-center gap-2.5">
                    <input
                      type="checkbox"
                      checked={leftSelected.includes(c.id)}
                      onChange={(e) =>
                        setLeftSelected((prev) =>
                          e.target.checked ? [...prev, c.id] : prev.filter((id) => id !== c.id),
                        )
                      }
                    />
                    <div className="min-w-0">
                      <div className="truncate text-xs font-semibold text-slate-900">
                        {c.name || 'Tanpa Nama'}
                      </div>
                      <div className="font-mono text-[11px] tabular-nums text-emerald-700">
                        +{c.phone}
                      </div>
                    </div>
                  </label>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void runMemberAction('remove', [c.id])}
                    className="rounded p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                  >
                    <X className="h-3.5 w-3.5" strokeWidth={1.75} />
                  </button>
                </div>
              ))
            )}
          </div>
        </div>

        <div className="flex flex-col rounded-xl border border-slate-200/80 bg-white p-5 shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
          <div className="flex items-start justify-between gap-2">
            <div>
              <div className="flex items-center gap-2 text-sm font-bold text-slate-900">
                <FolderPlus className="h-4 w-4 text-primary" strokeWidth={1.75} />
                Tambah Anggota
              </div>
              <p className="mt-0.5 text-[11px] text-slate-500">
                Pindahkan atau salin kontak dari buku kontak yang dimuat ke grup ini.
              </p>
            </div>
            <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-[11px] font-semibold tabular-nums text-slate-600">
              {availableContacts.length} Tersedia
            </span>
          </div>

          <div className="relative mt-3">
            <Search className="pointer-events-none absolute start-3 top-2.5 h-3.5 w-3.5 text-slate-400" strokeWidth={1.75} />
            <input
              value={rightSearch}
              onChange={(e) => setRightSearch(e.target.value)}
              placeholder="Cari nama atau nomor..."
              className="w-full rounded-lg border border-slate-200 bg-slate-50 py-2 pe-3 ps-8 text-xs"
            />
          </div>

          <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 bg-slate-50/70 px-3 py-2 text-xs">
            <label className="flex items-center gap-2 font-medium text-slate-700">
              <input
                type="checkbox"
                checked={
                  filteredRight.length > 0 &&
                  filteredRight.every((c) => rightSelected.includes(c.id))
                }
                onChange={(e) =>
                  setRightSelected(e.target.checked ? filteredRight.map((c) => c.id) : [])
                }
              />
              Pilih ({rightSelected.length})
            </label>
            <div className="flex gap-1.5">
              <button
                type="button"
                disabled={busy || rightSelected.length === 0}
                onClick={() => void runMemberAction('move', rightSelected)}
                className="rounded-lg bg-primary px-2.5 py-1 text-xs font-semibold text-primary-foreground hover:bg-primary-hover disabled:opacity-40"
              >
                Pindahkan
              </button>
              <button
                type="button"
                disabled={busy || rightSelected.length === 0}
                onClick={() => void runMemberAction('copy', rightSelected)}
                className="inline-flex items-center gap-1 rounded-lg bg-slate-600 px-2.5 py-1 text-xs font-semibold text-white hover:bg-slate-700 disabled:opacity-40"
              >
                <Copy className="h-3 w-3" strokeWidth={1.75} />
                Salin
              </button>
            </div>
          </div>

          <div className="mt-3 max-h-[380px] divide-y divide-slate-100 overflow-y-auto rounded-lg border border-slate-200/80">
            {filteredRight.length === 0 ? (
              <div className="p-6 text-center text-xs text-slate-400">Tidak ada kontak tersedia.</div>
            ) : (
              filteredRight.map((c) => (
                <label key={c.id} className="flex cursor-pointer items-center justify-between px-3 py-2.5">
                  <div className="flex min-w-0 flex-1 items-center gap-2.5">
                    <input
                      type="checkbox"
                      checked={rightSelected.includes(c.id)}
                      onChange={(e) =>
                        setRightSelected((prev) =>
                          e.target.checked ? [...prev, c.id] : prev.filter((id) => id !== c.id),
                        )
                      }
                    />
                    <div className="min-w-0">
                      <div className="truncate text-xs font-semibold text-slate-900">
                        {c.name || 'Tanpa Nama'}
                      </div>
                      <div className="font-mono text-[11px] tabular-nums text-emerald-700">
                        +{c.phone}
                      </div>
                    </div>
                  </div>
                  <span className="max-w-[130px] truncate rounded bg-slate-100 px-2 py-0.5 text-[10px] font-medium text-slate-600">
                    {c.tags.filter((t) => !t.startsWith('offer:'))[0] || 'Tanpa Grup'}
                  </span>
                </label>
              ))
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
