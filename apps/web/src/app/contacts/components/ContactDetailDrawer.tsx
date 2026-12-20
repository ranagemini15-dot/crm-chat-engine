'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import {
  Briefcase,
  Building2,
  Clock,
  Loader2,
  Megaphone,
  MessageSquare,
  Power,
  Send,
  ShieldAlert,
  Trash2,
  User,
  X,
} from 'lucide-react';
import { normalizePhoneE164 } from '@crm/shared';
import { EmptyState } from '@/components/EmptyState';
import {
  addContactNoteAction,
  deleteContactNoteAction,
  fetchContactTimelineAction,
} from '../actions';
import {
  detectCustomerTypeClient,
  hasBlacklistTag,
  type ContactCustomField,
  type ContactGroupItem,
  type ContactItem,
  type ContactTimelineItem,
  type DealItem,
} from '../types';

interface ContactDetailDrawerProps {
  contact: ContactItem | null;
  groups: ContactGroupItem[];
  customFields: ContactCustomField[];
  deals: DealItem[];
  onClose: () => void;
  onSave: (
    id: string,
    payload: {
      phone: string;
      name?: string;
      email?: string;
      address: string;
      region: string;
      tags: string[];
      customerType: 'institution' | 'person';
      customFields: Record<string, string | number | boolean | null>;
    },
  ) => Promise<void>;
  onToggleActive: (contact: ContactItem, nextActive: boolean) => Promise<void>;
  onToggleOptIn: (id: string) => Promise<void>;
}

export function ContactDetailDrawer({
  contact,
  groups,
  customFields,
  deals,
  onClose,
  onSave,
  onToggleActive,
  onToggleOptIn,
}: ContactDetailDrawerProps) {
  const [detailTab, setDetailTab] = useState<'overview' | 'timeline' | 'deals'>('overview');
  const [editPhone, setEditPhone] = useState('');
  const [editName, setEditName] = useState('');
  const [editEmail, setEditEmail] = useState('');
  const [editAddress, setEditAddress] = useState('');
  const [editRegion, setEditRegion] = useState('');
  const [editGroups, setEditGroups] = useState<string[]>([]);
  const [editGroupInput, setEditGroupInput] = useState('');
  const [editCustomerType, setEditCustomerType] = useState<'institution' | 'person'>('person');
  const [editCustom, setEditCustom] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);

  // Timeline state
  const [timeline, setTimeline] = useState<ContactTimelineItem[]>([]);
  const [timelineLoading, setTimelineLoading] = useState(false);
  const [noteInput, setNoteInput] = useState('');
  const [addingNote, setAddingNote] = useState(false);

  useEffect(() => {
    if (!contact) return;
    setDetailTab('overview');
    setEditPhone(contact.phone ? `+${contact.phone}` : '');
    setEditName(contact.name || '');
    setEditEmail(contact.email || '');
    setEditAddress(contact.metadata?.address || '');
    setEditRegion(contact.metadata?.region || '');
    setEditGroups((contact.tags ?? []).filter((t) => t && !t.startsWith('offer:')));
    setEditGroupInput('');
    setEditCustomerType(contact.metadata?.customerType ?? detectCustomerTypeClient(contact.name));

    const existingCf = contact.metadata?.customFields ?? {};
    const mapped: Record<string, string> = {};
    for (const cf of customFields) {
      const val = existingCf[cf.fieldKey];
      mapped[cf.fieldKey] = val === null || val === undefined ? '' : String(val);
    }
    setEditCustom(mapped);
  }, [contact?.id, customFields]);

  const loadTimeline = async (contactId: string) => {
    setTimelineLoading(true);
    try {
      const res = await fetchContactTimelineAction(contactId, 40);
      if (res.ok) setTimeline(res.data.items ?? []);
    } finally {
      setTimelineLoading(false);
    }
  };

  useEffect(() => {
    if (contact && detailTab === 'timeline') {
      void loadTimeline(contact.id);
    }
  }, [contact?.id, detailTab]);

  if (!contact) return null;

  const phoneNorm = normalizePhoneE164(editPhone);
  const contactDeals = deals.filter((d) => d.contactId === contact.id);
  const blacklisted = hasBlacklistTag(contact.tags);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!phoneNorm.valid) return;
    setSaving(true);
    try {
      const systemTags = (contact.tags ?? []).filter((t) => t.startsWith('offer:'));
      const nextTags = Array.from(new Set([...systemTags, ...editGroups]));
      const cfPayload: Record<string, string | number | boolean | null> = {};
      for (const cf of customFields) {
        const val = editCustom[cf.fieldKey] ?? '';
        if (!val) cfPayload[cf.fieldKey] = null;
        else if (cf.fieldType === 'number') cfPayload[cf.fieldKey] = Number(val);
        else if (cf.fieldType === 'boolean') cfPayload[cf.fieldKey] = val === 'true';
        else cfPayload[cf.fieldKey] = val;
      }
      await onSave(contact.id, {
        phone: phoneNorm.normalized,
        name: editName.trim() || undefined,
        email: editEmail.trim() || undefined,
        address: editAddress.trim(),
        region: editRegion.trim(),
        tags: nextTags,
        customerType: editCustomerType,
        customFields: cfPayload,
      });
    } finally {
      setSaving(false);
    }
  };

  const handleAddNote = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!noteInput.trim()) return;
    setAddingNote(true);
    try {
      const res = await addContactNoteAction(contact.id, noteInput.trim());
      if (res.ok) {
        setNoteInput('');
        await loadTimeline(contact.id);
      }
    } finally {
      setAddingNote(false);
    }
  };

  const handleDeleteNote = async (noteId: string) => {
    const res = await deleteContactNoteAction(contact.id, noteId);
    if (res.ok) {
      await loadTimeline(contact.id);
    }
  };

  return (
    <div
      onClick={onClose}
      className="fixed inset-0 z-[100] flex justify-end bg-slate-900/50 backdrop-blur-[2px]"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="flex h-full w-full max-w-lg flex-col bg-white shadow-2xl"
      >
        <div className="flex items-center justify-between border-b border-slate-200 px-6 py-4">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-full bg-accent text-accent-foreground">
              <User className="h-5 w-5" strokeWidth={1.75} />
            </div>
            <div>
              <h3 className="font-heading text-base font-bold text-slate-900">
                {contact.name || 'Pelanggan'}
              </h3>
              <p className="font-mono text-xs tabular-nums text-slate-500">+{contact.phone}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-2 text-slate-400 hover:bg-slate-100"
          >
            <X className="h-5 w-5" strokeWidth={1.75} />
          </button>
        </div>

        <div className="flex gap-1.5 border-b border-slate-200 px-6 py-2.5 text-xs font-semibold">
          {[
            { id: 'overview', label: 'Ringkasan & Field' },
            { id: 'timeline', label: 'Timeline & Catatan' },
            { id: 'deals', label: `Sales Deals (${contactDeals.length})` },
          ].map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setDetailTab(t.id as 'overview' | 'timeline' | 'deals')}
              className={`rounded-lg px-3 py-1.5 transition ${
                detailTab === t.id
                  ? 'bg-accent text-accent-foreground'
                  : 'text-slate-600 hover:bg-slate-100'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        <div className="flex-1 overflow-y-auto p-6">
          {detailTab === 'overview' ? (
            <form onSubmit={handleSave} className="space-y-4 text-xs">
              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3">
                  <div className="font-semibold text-slate-800">
                    Status: {contact.isActive === false ? 'Nonaktif' : 'Aktif'}
                  </div>
                  <button
                    type="button"
                    onClick={() => void onToggleActive(contact, contact.isActive === false)}
                    className={`mt-2 inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-[11px] font-semibold ${
                      contact.isActive === false
                        ? 'bg-primary text-primary-foreground hover:bg-primary-hover'
                        : 'border border-rose-200 bg-white text-rose-700 hover:bg-rose-50'
                    }`}
                  >
                    <Power className="h-3 w-3" strokeWidth={1.75} />
                    {contact.isActive === false ? 'Aktifkan Kembali' : 'Nonaktifkan'}
                  </button>
                </div>

                <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3">
                  <div className="font-semibold text-slate-800">
                    Izin Promo: {contact.optInBroadcast && !blacklisted ? 'Opt-In' : 'Opt-Out'}
                  </div>
                  <button
                    type="button"
                    onClick={() => void onToggleOptIn(contact.id)}
                    className={`mt-2 inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-[11px] font-semibold ${
                      contact.optInBroadcast
                        ? 'border border-rose-200 bg-white text-rose-700 hover:bg-rose-50'
                        : 'bg-primary text-primary-foreground hover:bg-primary-hover'
                    }`}
                  >
                    <ShieldAlert className="h-3 w-3" strokeWidth={1.75} />
                    {contact.optInBroadcast ? 'Hentikan Promo' : 'Izinkan Promo'}
                  </button>
                </div>
              </div>

              {!contact.optInBroadcast && contact.optOutReason && (
                <div className="rounded-lg border border-rose-200 bg-rose-50/70 px-3 py-2 text-[11px] text-rose-700">
                  Alasan berhenti: <strong>{contact.optOutReason}</strong>
                  {contact.optOutSource ? ` (${contact.optOutSource})` : ''}
                </div>
              )}

              <div className="space-y-3 rounded-xl border border-slate-200 p-4">
                <div>
                  <label className="mb-1 block font-semibold text-slate-700">
                    Nomor WhatsApp
                  </label>
                  <input
                    required
                    value={editPhone}
                    onChange={(e) => setEditPhone(e.target.value)}
                    onBlur={() => {
                      if (phoneNorm.valid) setEditPhone(`+${phoneNorm.normalized}`);
                    }}
                    className="w-full rounded-lg border border-slate-200 px-3 py-2 font-mono text-xs tabular-nums"
                  />
                  {!phoneNorm.valid && editPhone.trim() && (
                    <div className="mt-1 text-[11px] text-rose-600">{phoneNorm.reason}</div>
                  )}
                </div>

                <div>
                  <label className="mb-1 block font-semibold text-slate-700">
                    Nama Pelanggan / Institusi
                  </label>
                  <input
                    value={editName}
                    onChange={(e) => setEditName(e.target.value)}
                    className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs"
                  />
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setEditCustomerType('institution')}
                    className={`inline-flex items-center justify-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-semibold ${
                      editCustomerType === 'institution'
                        ? 'border-indigo-500 bg-indigo-50 text-indigo-700'
                        : 'border-slate-200 bg-white text-slate-600'
                    }`}
                  >
                    <Building2 className="h-3.5 w-3.5" strokeWidth={1.75} />
                    Institusi
                  </button>
                  <button
                    type="button"
                    onClick={() => setEditCustomerType('person')}
                    className={`inline-flex items-center justify-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-semibold ${
                      editCustomerType === 'person'
                        ? 'border-emerald-500 bg-emerald-50 text-emerald-700'
                        : 'border-slate-200 bg-white text-slate-600'
                    }`}
                  >
                    <User className="h-3.5 w-3.5" strokeWidth={1.75} />
                    Perorangan
                  </button>
                </div>

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div>
                    <label className="mb-1 block font-semibold text-slate-700">Email</label>
                    <input
                      type="email"
                      value={editEmail}
                      onChange={(e) => setEditEmail(e.target.value)}
                      className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block font-semibold text-slate-700">Wilayah</label>
                    <input
                      value={editRegion}
                      onChange={(e) => setEditRegion(e.target.value)}
                      className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs"
                    />
                  </div>
                </div>

                <div>
                  <label className="mb-1 block font-semibold text-slate-700">Grup Kontak</label>
                  <select
                    value=""
                    onChange={(e) => {
                      const val = e.target.value;
                      if (val === '__NEW__') setEditGroupInput(' ');
                      else if (val && !editGroups.includes(val)) setEditGroups((p) => [...p, val]);
                    }}
                    className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs"
                  >
                    <option value="">+ Tambah dari Daftar Grup...</option>
                    {groups.map((g) => (
                      <option key={g.id} value={g.name}>
                        {g.name}
                      </option>
                    ))}
                    <option value="__NEW__">+ Ketik Grup Baru...</option>
                  </select>
                  {editGroupInput !== '' && (
                    <div className="mt-2 flex gap-1.5">
                      <input
                        value={editGroupInput.trimStart()}
                        onChange={(e) => setEditGroupInput(e.target.value)}
                        placeholder="Pisahkan dengan ; jika lebih dari 1"
                        className="flex-1 rounded-lg border border-slate-200 px-3 py-1.5 text-xs"
                      />
                      <button
                        type="button"
                        onClick={() => {
                          const parsed = editGroupInput
                            .split(';')
                            .map((s) => s.trim())
                            .filter(Boolean);
                          if (parsed.length > 0) {
                            setEditGroups((prev) => Array.from(new Set([...prev, ...parsed])));
                          }
                          setEditGroupInput('');
                        }}
                        className="rounded-lg bg-primary px-3 py-1.5 text-xs font-semibold text-primary-foreground"
                      >
                        Tambah
                      </button>
                    </div>
                  )}
                  {editGroups.length > 0 && (
                    <div className="mt-2 flex flex-wrap gap-1.5">
                      {editGroups.map((g) => (
                        <span
                          key={g}
                          className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-0.5 text-[11px] font-medium text-emerald-700"
                        >
                          {g}
                          <button
                            type="button"
                            onClick={() => setEditGroups((prev) => prev.filter((x) => x !== g))}
                            className="hover:text-rose-600"
                          >
                            <X className="h-3 w-3" strokeWidth={1.75} />
                          </button>
                        </span>
                      ))}
                    </div>
                  )}
                </div>

                <div>
                  <label className="mb-1 block font-semibold text-slate-700">Alamat Lengkap</label>
                  <textarea
                    rows={2}
                    value={editAddress}
                    onChange={(e) => setEditAddress(e.target.value)}
                    className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs"
                  />
                </div>

                {customFields.length > 0 && (
                  <div className="space-y-2.5 border-t border-slate-100 pt-3">
                    <div className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                      Field Tambahan (Variabel Broadcast)
                    </div>
                    {customFields.map((cf) => (
                      <div key={cf.id}>
                        <label className="mb-1 flex items-center justify-between text-[11px] font-semibold text-slate-700">
                          <span>{cf.label}</span>
                          <span className="font-mono text-[10px] font-normal text-slate-400">
                            {`{{${cf.fieldKey}}}`}
                          </span>
                        </label>
                        {cf.fieldType === 'dropdown' ? (
                          <select
                            value={editCustom[cf.fieldKey] ?? ''}
                            onChange={(e) =>
                              setEditCustom((prev) => ({ ...prev, [cf.fieldKey]: e.target.value }))
                            }
                            className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs"
                          >
                            <option value="">-- Kosong --</option>
                            {(cf.options ?? []).map((opt) => (
                              <option key={opt} value={opt}>
                                {opt}
                              </option>
                            ))}
                          </select>
                        ) : cf.fieldType === 'boolean' ? (
                          <select
                            value={editCustom[cf.fieldKey] ?? ''}
                            onChange={(e) =>
                              setEditCustom((prev) => ({ ...prev, [cf.fieldKey]: e.target.value }))
                            }
                            className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs"
                          >
                            <option value="">-- Kosong --</option>
                            <option value="true">Ya</option>
                            <option value="false">Tidak</option>
                          </select>
                        ) : (
                          <input
                            type={
                              cf.fieldType === 'number'
                                ? 'number'
                                : cf.fieldType === 'date'
                                  ? 'date'
                                  : 'text'
                            }
                            value={editCustom[cf.fieldKey] ?? ''}
                            onChange={(e) =>
                              setEditCustom((prev) => ({ ...prev, [cf.fieldKey]: e.target.value }))
                            }
                            className="w-full rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs"
                          />
                        )}
                      </div>
                    ))}
                  </div>
                )}

                <button
                  type="submit"
                  disabled={saving || !phoneNorm.valid}
                  className="w-full rounded-lg bg-primary py-2 text-xs font-semibold text-primary-foreground hover:bg-primary-hover disabled:opacity-50"
                >
                  {saving ? 'Menyimpan...' : 'Simpan Perubahan Kontak'}
                </button>
              </div>

              <div className="flex items-center justify-between rounded-xl border border-slate-200 p-4">
                <div>
                  <div className="text-[11px] text-slate-500">Lead Score</div>
                  <div className="text-lg font-bold tabular-nums text-indigo-600">
                    {contact.leadScore}
                  </div>
                </div>
                <Link
                  href={`/inbox?contactId=${encodeURIComponent(contact.id)}`}
                  className="inline-flex items-center gap-2 rounded-xl bg-primary px-4 py-2 text-xs font-semibold text-primary-foreground hover:bg-primary-hover"
                >
                  <MessageSquare className="h-4 w-4" strokeWidth={1.75} />
                  Buka di Live Chat
                </Link>
              </div>
            </form>
          ) : detailTab === 'timeline' ? (
            <div className="space-y-4">
              <form onSubmit={handleAddNote} className="space-y-2 rounded-xl border border-slate-200 bg-slate-50/70 p-3.5">
                <label className="block text-xs font-semibold text-slate-700">
                  Tambah Catatan Internal Agen
                </label>
                <textarea
                  rows={2}
                  value={noteInput}
                  onChange={(e) => setNoteInput(e.target.value)}
                  placeholder="Contoh: Sudah dihubungi via telepon, minta penawaran ulang minggu depan..."
                  className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs outline-none focus:border-primary"
                />
                <div className="flex justify-end">
                  <button
                    type="submit"
                    disabled={addingNote || !noteInput.trim()}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-primary px-3 py-1.5 text-xs font-semibold text-primary-foreground hover:bg-primary-hover disabled:opacity-50"
                  >
                    <Send className="h-3 w-3" strokeWidth={1.75} />
                    {addingNote ? 'Menyimpan...' : 'Simpan Catatan'}
                  </button>
                </div>
              </form>

              {timelineLoading ? (
                <div className="flex items-center justify-center py-8 text-xs text-slate-400">
                  <Loader2 className="me-2 h-4 w-4 animate-spin" strokeWidth={1.75} />
                  Memuat riwayat aktivitas...
                </div>
              ) : timeline.length === 0 ? (
                <EmptyState
                  icon={Clock}
                  title="Belum Ada Riwayat"
                  description="Aktivitas chat, broadcast, catatan agen, dan perubahan data akan tampil di sini."
                />
              ) : (
                <div className="space-y-2.5">
                  {timeline.map((item) => (
                    <div
                      key={item.id}
                      className="rounded-xl border border-slate-200/80 bg-white p-3.5 text-xs"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex items-center gap-2 font-semibold text-slate-900">
                          {item.type === 'chat' && (
                            <MessageSquare className="h-3.5 w-3.5 text-blue-600" strokeWidth={1.75} />
                          )}
                          {item.type === 'broadcast' && (
                            <Megaphone className="h-3.5 w-3.5 text-emerald-600" strokeWidth={1.75} />
                          )}
                          {item.type === 'note' && (
                            <Clock className="h-3.5 w-3.5 text-amber-600" strokeWidth={1.75} />
                          )}
                          {item.type === 'audit' && (
                            <ShieldAlert className="h-3.5 w-3.5 text-slate-500" strokeWidth={1.75} />
                          )}
                          <span>{item.title}</span>
                        </div>
                        <div className="flex items-center gap-1.5">
                          <span className="shrink-0 text-[10px] tabular-nums text-slate-400">
                            {new Date(item.timestamp).toLocaleString('id-ID', {
                              dateStyle: 'short',
                              timeStyle: 'short',
                            })}
                          </span>
                          {item.type === 'note' && item.noteId && (
                            <button
                              type="button"
                              onClick={() => void handleDeleteNote(item.noteId!)}
                              className="rounded p-0.5 text-slate-400 hover:text-rose-600"
                            >
                              <Trash2 className="h-3 w-3" strokeWidth={1.75} />
                            </button>
                          )}
                        </div>
                      </div>
                      <p className="mt-1.5 whitespace-pre-wrap text-[11px] text-slate-600">
                        {item.description}
                      </p>
                    </div>
                  ))}
                </div>
              )}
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
                  <div key={d.id} className="rounded-xl border border-slate-200 p-4">
                    <div className="font-semibold text-slate-900">{d.title}</div>
                    <div className="mt-1 text-xs tabular-nums text-emerald-700">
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
  );
}
