'use client';

import { useEffect, useState } from 'react';
import { Plus, Search, Upload } from 'lucide-react';
import { AppShell } from '@/components/AppShell';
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
  const [tab, setTab] = useState<'contacts' | 'pipeline'>('contacts');
  const [contacts, setContacts] = useState<ContactItem[]>([]);
  const [deals, setDeals] = useState<DealItem[]>([]);
  const [search, setSearch] = useState('');
  const [showCsv, setShowCsv] = useState(false);
  const [csvText, setCsvText] = useState('phone,name,email,tags\n6281234567890,Budi Santoso,budi@toko.id,vip;promo');
  const [showAdd, setShowAdd] = useState(false);
  const [newPhone, setNewPhone] = useState('');
  const [newName, setNewName] = useState('');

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
      body: JSON.stringify({ phone: newPhone, name: newName }),
    });
    setShowAdd(false);
    setNewPhone('');
    setNewName('');
    await loadAll();
  };

  const handleMoveStage = async (dealId: string, stage: string) => {
    await apiFetch(`/deals/${dealId}`, {
      method: 'PATCH',
      body: JSON.stringify({ stage }),
    });
    await loadAll();
  };

  return (
    <AppShell
      title="Kontak & Sales"
      action={
        <div className="flex gap-2">
          <button
            onClick={() => setShowCsv(true)}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
          >
            <Upload className="h-3.5 w-3.5" />
            Import CSV
          </button>
          <button
            onClick={() => setShowAdd(true)}
            className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2 text-sm font-medium text-white hover:bg-emerald-700"
          >
            <Plus className="h-4 w-4" />
            Tambah Kontak
          </button>
        </div>
      }
    >
      <div className="mb-5 flex gap-2">
        <button
          onClick={() => setTab('contacts')}
          className={`rounded-xl px-4 py-2 text-sm font-medium ${
            tab === 'contacts' ? 'bg-slate-900 text-white' : 'bg-white text-slate-600'
          }`}
        >
          Buku Kontak ({contacts.length})
        </button>
        <button
          onClick={() => setTab('pipeline')}
          className={`rounded-xl px-4 py-2 text-sm font-medium ${
            tab === 'pipeline' ? 'bg-slate-900 text-white' : 'bg-white text-slate-600'
          }`}
        >
          Pipeline Sales ({deals.length})
        </button>
      </div>

      {tab === 'contacts' ? (
        <div className="rounded-2xl border border-slate-200/80 bg-white p-5">
          <div className="mb-4 flex items-center gap-2 rounded-xl border border-slate-200 px-3 py-2">
            <Search className="h-4 w-4 text-slate-400" />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Cari nama atau nomor WhatsApp..."
              className="w-full text-sm outline-none"
            />
          </div>

          <table className="w-full text-left text-sm">
            <thead>
              <tr className="border-b border-slate-100 text-xs text-slate-500">
                <th className="pb-3">Nama</th>
                <th className="pb-3">Nomor WA</th>
                <th className="pb-3">Lead Score</th>
                <th className="pb-3">Izin Broadcast</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {contacts.map((c) => (
                <tr key={c.id}>
                  <td className="py-3 font-medium text-slate-900">{c.name || '-'}</td>
                  <td className="py-3 text-slate-600">{c.phone}</td>
                  <td className="py-3 text-indigo-700 font-semibold">{c.leadScore}</td>
                  <td className="py-3">
                    <button
                      onClick={() => handleToggleOptIn(c.id)}
                      className={`rounded-full px-3 py-1 text-xs font-medium ${
                        c.optInBroadcast
                          ? 'bg-emerald-50 text-emerald-700'
                          : 'bg-rose-50 text-rose-700'
                      }`}
                    >
                      {c.optInBroadcast ? 'Aktif (Opt-In)' : 'Berhenti (Opt-Out)'}
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-3 xl:grid-cols-5">
          {KANBAN_STAGES.map((stage) => {
            const stageDeals = deals.filter((d) => d.stage === stage.id);
            return (
              <div
                key={stage.id}
                className="rounded-2xl border border-slate-200/80 bg-white p-4"
              >
                <div className="mb-3 flex items-center justify-between">
                  <h3 className="text-sm font-semibold text-slate-900">{stage.label}</h3>
                  <span className="rounded-full bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-600">
                    {stageDeals.length}
                  </span>
                </div>
                <div className="space-y-3">
                  {stageDeals.map((d) => (
                    <div key={d.id} className="rounded-xl border border-slate-100 bg-slate-50 p-3">
                      <div className="text-sm font-semibold text-slate-900">{d.title}</div>
                      <div className="text-xs text-slate-500">
                        {d.contactName || d.contactPhone}
                      </div>
                      <div className="mt-1 text-xs font-semibold text-emerald-700">
                        Rp {d.valueAmount.toLocaleString('id-ID')}
                      </div>
                      <select
                        value={d.stage}
                        onChange={(e) => handleMoveStage(d.id, e.target.value)}
                        className="mt-2 w-full rounded-lg border border-slate-200 bg-white px-2 py-1 text-xs"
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

      {showAdd && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <form onSubmit={handleAddContact} className="w-full max-w-sm rounded-2xl bg-white p-6">
            <h3 className="text-lg font-semibold">Tambah Kontak Baru</h3>
            <div className="mt-4 space-y-3">
              <input
                required
                placeholder="Nomor WA (62812...)"
                value={newPhone}
                onChange={(e) => setNewPhone(e.target.value)}
                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
              />
              <input
                placeholder="Nama Lengkap"
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
              />
            </div>
            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowAdd(false)}
                className="rounded-xl border border-slate-200 px-4 py-2 text-sm"
              >
                Batal
              </button>
              <button type="submit" className="rounded-xl bg-emerald-600 px-4 py-2 text-sm text-white">
                Simpan
              </button>
            </div>
          </form>
        </div>
      )}

      {showCsv && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <form onSubmit={handleImportCsv} className="w-full max-w-lg rounded-2xl bg-white p-6">
            <h3 className="text-lg font-semibold">Import Kontak dari CSV</h3>
            <textarea
              rows={6}
              value={csvText}
              onChange={(e) => setCsvText(e.target.value)}
              className="mt-3 w-full rounded-xl border border-slate-200 p-3 font-mono text-xs"
            />
            <div className="mt-4 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowCsv(false)}
                className="rounded-xl border border-slate-200 px-4 py-2 text-sm"
              >
                Batal
              </button>
              <button type="submit" className="rounded-xl bg-emerald-600 px-4 py-2 text-sm text-white">
                Import Sekarang
              </button>
            </div>
          </form>
        </div>
      )}
    </AppShell>
  );
}
