'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { useUiFeedback } from '@/components/UiFeedback';
import {
  Briefcase,
  Folder,
  MessageSquare,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  Trash2,
  Upload,
  User,
  Users,
  X,
} from 'lucide-react';
import { AppShell } from '@/components/AppShell';
import { EmptyState } from '@/components/EmptyState';
import { apiFetch } from '@/lib/api';

interface ContactItem {
  id: string;
  phone: string;
  name: string | null;
  email: string | null;
  tags: string[];
  leadScore: number;
  optInBroadcast: boolean;
}

interface DealItem {
  id: string;
  contactId: string;
  contactName: string | null;
  contactPhone: string | null;
  title: string;
  stage: string;
  valueAmount: number;
}

const KANBAN_STAGES = [
  { id: 'new', label: 'Prospek Baru' },
  { id: 'qualified', label: 'Kualifikasi' },
  { id: 'proposal', label: 'Penawaran' },
  { id: 'won', label: 'Menang' },
  { id: 'lost', label: 'Kalah' },
];

export default function ContactsAndSalesPage() {
  const { confirmDialog, toast } = useUiFeedback();
  const [tab, setTab] = useState<'contacts' | 'pipeline'>('contacts');
  const [contacts, setContacts] = useState<ContactItem[]>([]);
  const [deals, setDeals] = useState<DealItem[]>([]);
  const [search, setSearch] = useState('');
  const [selectedGroup, setSelectedGroup] = useState<string>('ALL');
  const [syncingWa, setSyncingWa] = useState(false);
  const [notice, setNotice] = useState('');
  const [selectedContact, setSelectedContact] = useState<ContactItem | null>(null);
  const [detailTab, setDetailTab] = useState<'overview' | 'deals'>('overview');

  const [showCsv, setShowCsv] = useState(false);
  const [csvText, setCsvText] = useState(
    'phone,name,email,tags\n6281234567890,Budi Santoso,budi@toko.id,vip;promo',
  );
  const [showAdd, setShowAdd] = useState(false);
  const [newPhone, setNewPhone] = useState('');
  const [newName, setNewName] = useState('');
  const [newGroup, setNewGroup] = useState('');

  useEffect(() => {
    if (typeof window !== 'undefined') {
      const q = new URLSearchParams(window.location.search).get('search');
      if (q) setSearch(q);
    }
  }, []);

  const loadAll = async () => {
    const [cRes, dRes] = await Promise.all([
      apiFetch<ContactItem[]>(`/contacts${search ? `?search=${encodeURIComponent(search)}` : ''}`),
      apiFetch<DealItem[]>('/deals'),
    ]);
    setContacts(cRes);
    setDeals(dRes);
  };

  useEffect(() => {
    void loadAll();
  }, [search]);

  const handleToggleOptIn = async (id: string) => {
    await apiFetch(`/contacts/${id}/toggle-opt-in`, { method: 'POST' });
    await loadAll();
  };

  const handleImportCsv = async (e: React.FormEvent) => {
    e.preventDefault();
    await apiFetch('/contacts/import-csv', {
      method: 'POST',
      body: JSON.stringify({ csvContent: csvText }),
    });
    setShowCsv(false);
    await loadAll();
  };

  const handleAddContact = async (e: React.FormEvent) => {
    e.preventDefault();
    await apiFetch('/contacts', {
      method: 'POST',
      body: JSON.stringify({
        phone: newPhone,
        name: newName,
        tags: newGroup.trim() ? [newGroup.trim()] : [],
      }),
    });
    setShowAdd(false);
    setNewPhone('');
    setNewName('');
    setNewGroup('');
    await loadAll();
  };

  const handleSyncFromWa = async () => {
    setSyncingWa(true);
    setNotice('');
    try {
      const res = await apiFetch<{ syncedCount: number; instancesChecked: number }>(
        '/contacts/sync-wa',
        { method: 'POST' },
      );
      setNotice(
        `Berhasil menarik ${res.syncedCount} kontak dari ${res.instancesChecked} perangkat WhatsApp.`,
      );
      await loadAll();
    } finally {
      setSyncingWa(false);
    }
  };

  const handleRenameGroup = async (oldName: string) => {
    const next = window.prompt('Ubah nama grup:', oldName);
    if (!next || !next.trim() || next.trim() === oldName) return;
    await apiFetch('/contacts/groups/rename', {
      method: 'POST',
      body: JSON.stringify({ oldName, newName: next.trim() }),
    });
    if (selectedGroup === oldName) setSelectedGroup(next.trim());
    await loadAll();
  };

  const handleDeleteGroup = async (name: string) => {
    const ok = await confirmDialog({
      title: 'Hapus Grup Kontak',
      message: `Hapus grup "${name}" dari semua kontak?`,
      confirmLabel: 'Hapus Grup',
    });
    if (!ok) return;
    await apiFetch(`/contacts/groups/${encodeURIComponent(name)}`, { method: 'DELETE' });
    if (selectedGroup === name) setSelectedGroup('ALL');
    toast(`Grup "${name}" berhasil dihapus.`, 'success');
    await loadAll();
  };

  const groupMap = new Map<string, number>();
  for (const c of contacts) {
    for (const tag of c.tags) {
      if (tag) groupMap.set(tag, (groupMap.get(tag) ?? 0) + 1);
    }
  }
  const groupEntries = Array.from(groupMap.entries()).sort((a, b) => a[0].localeCompare(b[0]));
  const visibleContacts =
    selectedGroup === 'ALL'
      ? contacts
      : contacts.filter((c) => c.tags.includes(selectedGroup));

  const handleMoveStage = async (dealId: string, stage: string) => {
    await apiFetch(`/deals/${dealId}`, {
      method: 'PATCH',
      body: JSON.stringify({ stage }),
    });
    await loadAll();
  };

  const contactDeals = selectedContact
    ? deals.filter((d) => d.contactId === selectedContact.id)
    : [];

  return (
    <AppShell
      title="Kontak & Sales"
      action={
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={handleSyncFromWa}
            disabled={syncingWa}
            className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-emerald-200 bg-emerald-50 px-3 text-xs font-semibold text-emerald-700 hover:bg-emerald-100 disabled:opacity-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${syncingWa ? 'animate-spin' : ''}`} />
            {syncingWa ? 'Menarik Kontak...' : 'Tarik Kontak dari WA'}
          </button>
          <button
            onClick={() => setShowCsv(true)}
            className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-gray-200 bg-white px-3 text-xs font-medium text-gray-700 hover:bg-gray-50 dark:border-neutral-700 dark:bg-neutral-800 dark:text-neutral-200"
          >
            <Upload className="h-3.5 w-3.5" />
            Import Excel / CSV
          </button>
          <button
            onClick={() => {
              setNewGroup(selectedGroup !== 'ALL' ? selectedGroup : '');
              setShowAdd(true);
            }}
            className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-emerald-600 px-3.5 text-xs font-semibold text-white hover:bg-emerald-700"
          >
            <Plus className="h-4 w-4" />
            Tambah Kontak
          </button>
        </div>
      }
    >
      {notice && (
        <div className="mb-4 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs font-medium text-emerald-800">
          {notice}
        </div>
      )}
      <div className="mb-5 flex gap-2">
        <button
          onClick={() => setTab('contacts')}
          className={`rounded-lg px-4 py-2 text-xs font-semibold ${
            tab === 'contacts'
              ? 'bg-slate-900 text-white dark:bg-emerald-600'
              : 'border border-gray-200 bg-white text-gray-600 dark:border-neutral-700 dark:bg-neutral-800 dark:text-neutral-300'
          }`}
        >
          Buku Kontak ({contacts.length})
        </button>
        <button
          onClick={() => setTab('pipeline')}
          className={`rounded-lg px-4 py-2 text-xs font-semibold ${
            tab === 'pipeline'
              ? 'bg-slate-900 text-white dark:bg-emerald-600'
              : 'border border-gray-200 bg-white text-gray-600 dark:border-neutral-700 dark:bg-neutral-800 dark:text-neutral-300'
          }`}
        >
          Pipeline Sales ({deals.length})
        </button>
      </div>

      {tab === 'contacts' ? (
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
          {/* Left Panel: Grup / Segmen */}
          <div className="rounded-xl border border-gray-200 bg-white p-4 shadow-xs dark:border-neutral-800 dark:bg-neutral-800 lg:col-span-3">
            <div className="mb-3 flex items-center justify-between text-xs font-bold uppercase tracking-wider text-gray-500">
              <span>Grup</span>
              <span>{groupEntries.length}</span>
            </div>
            <div className="space-y-1">
              <button
                type="button"
                onClick={() => setSelectedGroup('ALL')}
                className={`flex w-full items-center justify-between rounded-lg px-3 py-2 text-xs font-semibold transition ${
                  selectedGroup === 'ALL'
                    ? 'bg-emerald-50 text-emerald-700'
                    : 'text-gray-700 hover:bg-gray-50 dark:text-neutral-200'
                }`}
              >
                <span className="flex items-center gap-2">
                  <Users className="h-3.5 w-3.5" />
                  Semua Kontak
                </span>
                <span className="tabular-nums">{contacts.length}</span>
              </button>

              {groupEntries.map(([gName, count]) => (
                <div
                  key={gName}
                  className={`group flex items-center justify-between rounded-lg px-3 py-2 text-xs transition ${
                    selectedGroup === gName
                      ? 'bg-emerald-50 font-semibold text-emerald-700'
                      : 'text-gray-700 hover:bg-gray-50 dark:text-neutral-300'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => setSelectedGroup(gName)}
                    className="flex min-w-0 flex-1 items-center gap-2 text-left"
                  >
                    <Folder className="h-3.5 w-3.5 shrink-0 text-gray-400" />
                    <span className="truncate">{gName}</span>
                  </button>
                  <div className="flex items-center gap-1">
                    <span className="text-[11px] tabular-nums text-gray-400">{count}</span>
                    <button
                      type="button"
                      onClick={() => handleRenameGroup(gName)}
                      className="hidden rounded p-0.5 text-gray-400 hover:text-gray-700 group-hover:inline-flex"
                    >
                      <Pencil className="h-3 w-3" />
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDeleteGroup(gName)}
                      className="hidden rounded p-0.5 text-gray-400 hover:text-rose-600 group-hover:inline-flex"
                    >
                      <Trash2 className="h-3 w-3" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Right Panel: Tabel Kontak */}
          <div className="overflow-hidden rounded-xl border border-gray-200 bg-white shadow-xs dark:border-neutral-800 dark:bg-neutral-800 lg:col-span-9">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-gray-200 p-4 dark:border-neutral-700">
              <div className="relative flex-1 min-w-[220px]">
                <Search className="pointer-events-none absolute start-3 top-2.5 h-4 w-4 text-gray-400" />
                <input
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Cari nama, email, atau nomor WhatsApp..."
                  className="w-full rounded-lg border border-gray-200 bg-gray-50 py-2 pe-3 ps-9 text-xs outline-none focus:border-emerald-500 focus:bg-white dark:border-neutral-700 dark:bg-neutral-900 dark:text-neutral-200"
                />
              </div>
              <span className="rounded-lg bg-emerald-50 px-3 py-1.5 text-xs font-semibold tabular-nums text-emerald-700">
                Total: {visibleContacts.length} Kontak
              </span>
            </div>

            {visibleContacts.length === 0 ? (
              <div className="p-6">
                <EmptyState
                  icon={Users}
                  title="Belum Ada Kontak"
                  description="Tarik kontak dari WhatsApp, impor CSV, atau tambahkan kontak secara manual."
                  actionLabel="+ Tambah Kontak"
                  onAction={() => setShowAdd(true)}
                />
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="min-w-full divide-y divide-gray-200 dark:divide-neutral-700">
                  <thead className="bg-gray-50 dark:bg-neutral-700/50">
                    <tr>
                      <th className="px-6 py-3 text-start text-xs font-semibold uppercase tracking-wider text-gray-500 dark:text-neutral-400">
                        Pelanggan
                      </th>
                      <th className="px-6 py-3 text-start text-xs font-semibold uppercase tracking-wider text-gray-500 dark:text-neutral-400">
                        Nomor WA
                      </th>
                      <th className="px-6 py-3 text-start text-xs font-semibold uppercase tracking-wider text-gray-500 dark:text-neutral-400">
                        Grup
                      </th>
                      <th className="px-6 py-3 text-start text-xs font-semibold uppercase tracking-wider text-gray-500 dark:text-neutral-400">
                        Izin Broadcast
                      </th>
                      <th className="px-6 py-3 text-end text-xs font-semibold uppercase tracking-wider text-gray-500 dark:text-neutral-400">
                        Detail
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-200 dark:divide-neutral-700">
                    {visibleContacts.map((c) => (
                      <tr
                        key={c.id}
                        onClick={() => {
                          setSelectedContact(c);
                          setDetailTab('overview');
                        }}
                        className="cursor-pointer hover:bg-gray-50/80 dark:hover:bg-neutral-700/40"
                      >
                        <td className="whitespace-nowrap px-6 py-4 text-sm font-medium text-gray-900 dark:text-neutral-100">
                          {c.name || 'Tanpa Nama'}
                        </td>
                        <td className="whitespace-nowrap px-6 py-4 font-mono text-xs text-emerald-700 dark:text-emerald-400">
                          +{c.phone}
                        </td>
                        <td className="whitespace-nowrap px-6 py-4">
                          {c.tags.length === 0 ? (
                            <span className="rounded-md bg-gray-100 px-2 py-0.5 text-[11px] text-gray-500">
                              Tanpa Grup
                            </span>
                          ) : (
                            <div className="flex flex-wrap gap-1">
                              {c.tags.map((t) => (
                                <span
                                  key={t}
                                  className="rounded-md bg-emerald-50 px-2 py-0.5 text-[11px] font-medium text-emerald-700"
                                >
                                  {t}
                                </span>
                              ))}
                            </div>
                          )}
                        </td>
                        <td
                          className="whitespace-nowrap px-6 py-4"
                          onClick={(e) => e.stopPropagation()}
                        >
                          <button
                            onClick={() => handleToggleOptIn(c.id)}
                            className={`rounded-full px-3 py-1 text-xs font-medium ${
                              c.optInBroadcast
                                ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-500/10 dark:text-emerald-400'
                                : 'bg-rose-50 text-rose-700 dark:bg-rose-500/10 dark:text-rose-400'
                            }`}
                          >
                            {c.optInBroadcast ? 'Aktif (Opt-In)' : 'Berhenti (Opt-Out)'}
                          </button>
                        </td>
                        <td className="whitespace-nowrap px-6 py-4 text-end text-xs font-medium text-emerald-600">
                          Lihat Detail
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-3 xl:grid-cols-5">
          {KANBAN_STAGES.map((stage) => {
            const stageDeals = deals.filter((d) => d.stage === stage.id);
            const stageTotal = stageDeals.reduce((sum, d) => sum + (d.valueAmount || 0), 0);
            return (
              <div
                key={stage.id}
                className="rounded-xl border border-gray-200 bg-white p-4 shadow-xs dark:border-neutral-800 dark:bg-neutral-800"
              >
                <div className="mb-1 flex items-center justify-between">
                  <h3 className="text-xs font-semibold uppercase tracking-wider text-gray-700 dark:text-neutral-200">
                    {stage.label}
                  </h3>
                  <span className="rounded-full bg-blue-50 px-2 py-0.5 text-xs font-semibold text-blue-700 dark:bg-blue-950 dark:text-blue-300">
                    {stageDeals.length}
                  </span>
                </div>
                <div className="mb-3 text-[11px] font-semibold tabular-nums text-slate-500">
                  Rp {stageTotal.toLocaleString('id-ID')}
                </div>
                <div className="space-y-3">
                  {stageDeals.map((d) => (
                    <div
                      key={d.id}
                      className="rounded-lg border border-gray-100 bg-gray-50 p-3 dark:border-neutral-700 dark:bg-neutral-900"
                    >
                      <div className="text-sm font-semibold text-gray-900 dark:text-neutral-100">
                        {d.title}
                      </div>
                      <div className="text-xs text-gray-500 dark:text-neutral-400">
                        {d.contactName || d.contactPhone}
                      </div>
                      <div className="mt-1 text-xs font-semibold text-emerald-700 dark:text-emerald-400">
                        Rp {d.valueAmount.toLocaleString('id-ID')}
                      </div>
                      <select
                        value={d.stage}
                        onChange={(e) => handleMoveStage(d.id, e.target.value)}
                        className="mt-2 w-full rounded-lg border border-gray-200 bg-white px-2 py-1 text-xs dark:border-neutral-700 dark:bg-neutral-800 dark:text-neutral-200"
                      >
                        {KANBAN_STAGES.map((s) => (
                          <option key={s.id} value={s.id}>
                            {s.label}
                          </option>
                        ))}
                      </select>
                    </div>
                  ))}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Preline Customer Details Slide-Over Drawer */}
      {selectedContact && (
        <div className="fixed inset-0 z-50 flex justify-end bg-gray-900/50">
          <div className="flex h-full w-full max-w-md flex-col bg-white shadow-2xl dark:bg-neutral-900">
            <div className="flex items-center justify-between border-b border-gray-200 px-6 py-4 dark:border-neutral-800">
              <div className="flex items-center gap-3">
                <div className="flex h-10 w-10 items-center justify-center rounded-full bg-emerald-50 text-emerald-600 dark:bg-emerald-500/10">
                  <User className="h-5 w-5" />
                </div>
                <div>
                  <h3 className="text-base font-semibold text-gray-900 dark:text-neutral-100">
                    {selectedContact.name || 'Pelanggan'}
                  </h3>
                  <p className="text-xs text-gray-500 dark:text-neutral-400">
                    {selectedContact.phone}
                  </p>
                </div>
              </div>
              <button
                onClick={() => setSelectedContact(null)}
                className="rounded-lg p-2 text-gray-400 hover:bg-gray-100 dark:hover:bg-neutral-800"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="flex gap-2 border-b border-gray-200 px-6 py-2.5 text-xs font-medium dark:border-neutral-800">
              <button
                onClick={() => setDetailTab('overview')}
                className={`rounded-lg px-3 py-1.5 ${
                  detailTab === 'overview'
                    ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-500/10 dark:text-emerald-400'
                    : 'text-gray-600 dark:text-neutral-400'
                }`}
              >
                Ringkasan
              </button>
              <button
                onClick={() => setDetailTab('deals')}
                className={`rounded-lg px-3 py-1.5 ${
                  detailTab === 'deals'
                    ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-500/10 dark:text-emerald-400'
                    : 'text-gray-600 dark:text-neutral-400'
                }`}
              >
                Sales Deals ({contactDeals.length})
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-6">
              {detailTab === 'overview' ? (
                <div className="space-y-4 text-sm">
                  <div className="rounded-xl border border-gray-200 p-4 dark:border-neutral-800">
                    <div className="text-xs text-gray-500">Email</div>
                    <div className="mt-0.5 font-medium text-gray-900 dark:text-neutral-100">
                      {selectedContact.email || '-'}
                    </div>
                  </div>
                  <div className="rounded-xl border border-gray-200 p-4 dark:border-neutral-800">
                    <div className="text-xs text-gray-500">Lead Score</div>
                    <div className="mt-0.5 text-lg font-bold text-indigo-600">
                      {selectedContact.leadScore}
                    </div>
                  </div>
                  <div className="rounded-xl border border-gray-200 p-4 dark:border-neutral-800">
                    <div className="mb-2 text-xs text-gray-500">Label / Tags</div>
                    <div className="flex flex-wrap gap-1.5">
                      {selectedContact.tags.length === 0 ? (
                        <span className="text-xs text-gray-400">Belum ada label</span>
                      ) : (
                        selectedContact.tags.map((t) => (
                          <span
                            key={t}
                            className="rounded-full bg-gray-100 px-2.5 py-0.5 text-xs text-gray-700 dark:bg-neutral-800 dark:text-neutral-300"
                          >
                            {t}
                          </span>
                        ))
                      )}
                    </div>
                  </div>
                  <Link
                    href="/inbox"
                    className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-emerald-600 py-2.5 text-xs font-semibold text-white hover:bg-emerald-700"
                  >
                    <MessageSquare className="h-4 w-4" />
                    Buka di Live Chat
                  </Link>
                </div>
              ) : (
                <div className="space-y-3">
                  {contactDeals.length === 0 ? (
                    <EmptyState
                      icon={Briefcase}
                      title="Belum Ada Deal"
                      description="Pelanggan ini belum memiliki prospek di Sales Pipeline."
                    />
                  ) : (
                    contactDeals.map((d) => (
                      <div
                        key={d.id}
                        className="rounded-xl border border-gray-200 p-4 dark:border-neutral-800"
                      >
                        <div className="font-semibold text-gray-900 dark:text-neutral-100">
                          {d.title}
                        </div>
                        <div className="mt-1 text-xs text-emerald-700">
                          Rp {d.valueAmount.toLocaleString('id-ID')} &bull; Tahap: {d.stage}
                        </div>
                      </div>
                    ))
                  )}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {showAdd && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <form
            onSubmit={handleAddContact}
            className="w-full max-w-sm rounded-2xl bg-white p-6 dark:bg-neutral-900"
          >
            <h3 className="text-lg font-semibold dark:text-white">Tambah Kontak Baru</h3>
            <div className="mt-4 space-y-3">
              <input
                required
                placeholder="Nomor WA (62812...)"
                value={newPhone}
                onChange={(e) => setNewPhone(e.target.value)}
                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm dark:border-neutral-700 dark:bg-neutral-800"
              />
              <input
                placeholder="Nama Lengkap"
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm dark:border-neutral-700 dark:bg-neutral-800"
              />
              <input
                placeholder="Nama Grup (opsional, misal: Reseller atau VIP)"
                value={newGroup}
                onChange={(e) => setNewGroup(e.target.value)}
                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm dark:border-neutral-700 dark:bg-neutral-800"
              />
            </div>
            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowAdd(false)}
                className="rounded-xl border border-slate-200 px-4 py-2 text-sm dark:border-neutral-700"
              >
                Batal
              </button>
              <button
                type="submit"
                className="rounded-xl bg-emerald-600 px-4 py-2 text-sm text-white"
              >
                Simpan
              </button>
            </div>
          </form>
        </div>
      )}

      {showCsv && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <form
            onSubmit={handleImportCsv}
            className="w-full max-w-lg rounded-2xl bg-white p-6 dark:bg-neutral-900"
          >
            <h3 className="text-lg font-semibold dark:text-white">Import Kontak dari CSV</h3>
            <textarea
              rows={6}
              value={csvText}
              onChange={(e) => setCsvText(e.target.value)}
              className="mt-3 w-full rounded-xl border border-slate-200 p-3 font-mono text-xs dark:border-neutral-700 dark:bg-neutral-800"
            />
            <div className="mt-4 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowCsv(false)}
                className="rounded-xl border border-slate-200 px-4 py-2 text-sm dark:border-neutral-700"
              >
                Batal
              </button>
              <button
                type="submit"
                className="rounded-xl bg-emerald-600 px-4 py-2 text-sm text-white"
              >
                Import Sekarang
              </button>
            </div>
          </form>
        </div>
      )}
    </AppShell>
  );
}
