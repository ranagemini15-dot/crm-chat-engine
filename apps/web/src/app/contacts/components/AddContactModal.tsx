'use client';

import { useState } from 'react';
import { Building2, Check, User, X } from 'lucide-react';
import { normalizePhoneE164 } from '@crm/shared';
import {
  detectCustomerTypeClient,
  type ContactCustomField,
  type ContactGroupItem,
} from '../types';

interface AddContactModalProps {
  open: boolean;
  groups: ContactGroupItem[];
  customFields: ContactCustomField[];
  defaultGroup?: string;
  onClose: () => void;
  onSubmit: (payload: {
    phone: string;
    name: string;
    email?: string;
    tags: string[];
    customerType: 'institution' | 'person';
    region?: string;
    address?: string;
    customFields?: Record<string, string | number | boolean | null>;
  }) => Promise<boolean>;
}

export function AddContactModal({
  open,
  groups,
  customFields,
  defaultGroup,
  onClose,
  onSubmit,
}: AddContactModalProps) {
  const [phone, setPhone] = useState('');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [region, setRegion] = useState('');
  const [address, setAddress] = useState('');
  const [customerType, setCustomerType] = useState<'institution' | 'person'>('person');
  const [manualType, setManualType] = useState(false);
  const [selectedGroups, setSelectedGroups] = useState<string[]>(
    defaultGroup && defaultGroup !== 'ALL' && defaultGroup !== '__NONE__' ? [defaultGroup] : [],
  );
  const [newGroupMode, setNewGroupMode] = useState(false);
  const [newGroupInput, setNewGroupInput] = useState('');
  const [customValues, setCustomValues] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);

  if (!open) return null;

  const phoneCheck = normalizePhoneE164(phone);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!phoneCheck.valid) return;
    setSaving(true);
    try {
      const extraGroups = newGroupInput
        .split(';')
        .map((g) => g.trim())
        .filter(Boolean);
      const tags = Array.from(new Set([...selectedGroups, ...extraGroups]));
      const cfPayload: Record<string, string | number | boolean | null> = {};
      for (const cf of customFields) {
        const val = customValues[cf.fieldKey];
        if (val !== undefined && val !== '') {
          if (cf.fieldType === 'number') cfPayload[cf.fieldKey] = Number(val);
          else if (cf.fieldType === 'boolean') cfPayload[cf.fieldKey] = val === 'true';
          else cfPayload[cf.fieldKey] = val;
        }
      }
      const ok = await onSubmit({
        phone: phoneCheck.normalized,
        name: name.trim(),
        email: email.trim() || undefined,
        tags,
        customerType,
        region: region.trim() || undefined,
        address: address.trim() || undefined,
        customFields: Object.keys(cfPayload).length > 0 ? cfPayload : undefined,
      });
      if (ok) {
        setPhone('');
        setName('');
        setEmail('');
        setRegion('');
        setAddress('');
        setSelectedGroups([]);
        setNewGroupInput('');
        setCustomValues({});
        setManualType(false);
        onClose();
      }
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      onClick={onClose}
      className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-[2px]"
    >
      <form
        onClick={(e) => e.stopPropagation()}
        onSubmit={handleSave}
        className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-2xl border border-slate-200 bg-white p-6 shadow-2xl"
      >
        <div className="flex items-center justify-between">
          <h3 className="font-heading text-lg font-bold text-slate-900">Tambah Kontak Baru</h3>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1 text-slate-400 hover:bg-slate-100"
          >
            <X className="h-5 w-5" strokeWidth={1.75} />
          </button>
        </div>

        <div className="mt-4 space-y-3 text-xs">
          <div>
            <label className="mb-1 block font-semibold text-slate-700">Nomor WhatsApp</label>
            <input
              required
              placeholder="Contoh: 081234567890 atau +6281234567890"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              onBlur={() => {
                if (phoneCheck.valid) setPhone(`+${phoneCheck.normalized}`);
              }}
              className="w-full rounded-xl border border-slate-200 px-3 py-2 font-mono text-sm tabular-nums outline-none focus:border-primary"
            />
            {phone.trim() && (
              <div
                className={`mt-1 flex items-center gap-1.5 text-[11px] font-medium ${
                  phoneCheck.valid ? 'text-emerald-700' : 'text-rose-600'
                }`}
              >
                {phoneCheck.valid && <Check className="h-3.5 w-3.5" strokeWidth={1.75} />}
                <span>
                  {phoneCheck.valid
                    ? `Format internasional siap disimpan: +${phoneCheck.normalized}`
                    : phoneCheck.reason}
                </span>
              </div>
            )}
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block font-semibold text-slate-700">
                Nama Lengkap / Usaha
              </label>
              <input
                required
                placeholder="Misal: CV Berkah / Budi"
                value={name}
                onChange={(e) => {
                  const val = e.target.value;
                  setName(val);
                  if (!manualType) setCustomerType(detectCustomerTypeClient(val));
                }}
                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm outline-none focus:border-primary"
              />
            </div>
            <div>
              <label className="mb-1 block font-semibold text-slate-700">Email (Opsional)</label>
              <input
                type="email"
                placeholder="nama@toko.id"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm outline-none focus:border-primary"
              />
            </div>
          </div>

          <div>
            <label className="mb-1 block font-semibold text-slate-700">Tipe Kontak</label>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => {
                  setCustomerType('institution');
                  setManualType(true);
                }}
                className={`inline-flex items-center justify-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-semibold ${
                  customerType === 'institution'
                    ? 'border-indigo-500 bg-indigo-50 text-indigo-700'
                    : 'border-slate-200 bg-white text-slate-600'
                }`}
              >
                <Building2 className="h-3.5 w-3.5" strokeWidth={1.75} />
                Institusi (CV/PT/Agen)
              </button>
              <button
                type="button"
                onClick={() => {
                  setCustomerType('person');
                  setManualType(true);
                }}
                className={`inline-flex items-center justify-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-semibold ${
                  customerType === 'person'
                    ? 'border-emerald-500 bg-emerald-50 text-emerald-700'
                    : 'border-slate-200 bg-white text-slate-600'
                }`}
              >
                <User className="h-3.5 w-3.5" strokeWidth={1.75} />
                Perorangan
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block font-semibold text-slate-700">Wilayah / Kota</label>
              <input
                placeholder="Misal: Jawa Barat"
                value={region}
                onChange={(e) => setRegion(e.target.value)}
                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm outline-none focus:border-primary"
              />
            </div>
            <div>
              <label className="mb-1 block font-semibold text-slate-700">Grup Kontak</label>
              <select
                value={newGroupMode ? '__NEW__' : ''}
                onChange={(e) => {
                  const val = e.target.value;
                  if (val === '__NEW__') {
                    setNewGroupMode(true);
                  } else if (val && !selectedGroups.includes(val)) {
                    setNewGroupMode(false);
                    setSelectedGroups((prev) => [...prev, val]);
                  }
                }}
                className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-slate-700"
              >
                <option value="">+ Pilih Grup...</option>
                {groups.map((g) => (
                  <option key={g.id} value={g.name}>
                    {g.name} ({g.memberCount})
                  </option>
                ))}
                <option value="__NEW__">+ Buat Grup Baru...</option>
              </select>
            </div>
          </div>

          {newGroupMode && (
            <div className="flex gap-2">
              <input
                placeholder="Nama grup baru (pisah ; jika lebih dari satu)"
                value={newGroupInput}
                onChange={(e) => setNewGroupInput(e.target.value)}
                className="flex-1 rounded-xl border border-slate-200 px-3 py-2 text-xs"
              />
              <button
                type="button"
                onClick={() => {
                  const parsed = newGroupInput
                    .split(';')
                    .map((s) => s.trim())
                    .filter(Boolean);
                  if (parsed.length > 0) {
                    setSelectedGroups((prev) => Array.from(new Set([...prev, ...parsed])));
                  }
                  setNewGroupInput('');
                  setNewGroupMode(false);
                }}
                className="rounded-xl bg-primary px-3 py-2 text-xs font-semibold text-primary-foreground hover:bg-primary-hover"
              >
                Tambah
              </button>
            </div>
          )}

          {selectedGroups.length > 0 && (
            <div className="flex flex-wrap gap-1.5">
              {selectedGroups.map((g) => (
                <span
                  key={g}
                  className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-0.5 text-[11px] font-medium text-emerald-700"
                >
                  {g}
                  <button
                    type="button"
                    onClick={() => setSelectedGroups((prev) => prev.filter((x) => x !== g))}
                    className="hover:text-rose-600"
                  >
                    <X className="h-3 w-3" strokeWidth={1.75} />
                  </button>
                </span>
              ))}
            </div>
          )}

          <div>
            <label className="mb-1 block font-semibold text-slate-700">Alamat Lengkap</label>
            <textarea
              rows={2}
              placeholder="Jl. Soekarno Hatta No. 123, Bandung..."
              value={address}
              onChange={(e) => setAddress(e.target.value)}
              className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs outline-none focus:border-primary"
            />
          </div>

          {customFields.length > 0 && (
            <div className="space-y-2 rounded-xl border border-slate-200 bg-slate-50/60 p-3.5">
              <div className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                Informasi Tambahan (Custom Fields)
              </div>
              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                {customFields.map((cf) => (
                  <div key={cf.id}>
                    <label className="mb-1 block text-[11px] font-semibold text-slate-700">
                      {cf.label}
                      {cf.isRequired ? ' *' : ''}
                    </label>
                    {cf.fieldType === 'dropdown' ? (
                      <select
                        required={cf.isRequired}
                        value={customValues[cf.fieldKey] ?? ''}
                        onChange={(e) =>
                          setCustomValues((prev) => ({ ...prev, [cf.fieldKey]: e.target.value }))
                        }
                        className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs"
                      >
                        <option value="">-- Pilih --</option>
                        {(cf.options ?? []).map((opt) => (
                          <option key={opt} value={opt}>
                            {opt}
                          </option>
                        ))}
                      </select>
                    ) : cf.fieldType === 'boolean' ? (
                      <select
                        value={customValues[cf.fieldKey] ?? ''}
                        onChange={(e) =>
                          setCustomValues((prev) => ({ ...prev, [cf.fieldKey]: e.target.value }))
                        }
                        className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs"
                      >
                        <option value="">-- Pilih --</option>
                        <option value="true">Ya</option>
                        <option value="false">Tidak</option>
                      </select>
                    ) : (
                      <input
                        type={cf.fieldType === 'number' ? 'number' : cf.fieldType === 'date' ? 'date' : 'text'}
                        required={cf.isRequired}
                        value={customValues[cf.fieldKey] ?? ''}
                        onChange={(e) =>
                          setCustomValues((prev) => ({ ...prev, [cf.fieldKey]: e.target.value }))
                        }
                        className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs"
                      />
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>

        <div className="mt-5 flex justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl border border-slate-200 px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            Batal
          </button>
          <button
            type="submit"
            disabled={saving || !phoneCheck.valid}
            className="rounded-xl bg-primary px-4 py-2 text-xs font-semibold text-primary-foreground hover:bg-primary-hover disabled:opacity-50"
          >
            {saving ? 'Menyimpan...' : 'Simpan Kontak'}
          </button>
        </div>
      </form>
    </div>
  );
}
