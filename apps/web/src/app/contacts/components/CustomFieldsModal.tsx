'use client';

import { useState } from 'react';
import { Copy, Plus, SlidersHorizontal, Trash2, X } from 'lucide-react';
import { useUiFeedback } from '@/components/UiFeedback';
import type { ContactCustomField, CustomFieldType } from '../types';

interface CustomFieldsModalProps {
  open: boolean;
  fields: ContactCustomField[];
  onClose: () => void;
  onCreate: (payload: {
    fieldKey: string;
    label: string;
    fieldType: CustomFieldType;
    options?: string[];
  }) => Promise<boolean>;
  onDelete: (id: string, label: string) => Promise<void>;
}

const TYPE_LABELS: Record<CustomFieldType, string> = {
  text: 'Teks',
  number: 'Angka',
  date: 'Tanggal',
  dropdown: 'Pilihan (Dropdown)',
  boolean: 'Ya / Tidak',
};

export function CustomFieldsModal({
  open,
  fields,
  onClose,
  onCreate,
  onDelete,
}: CustomFieldsModalProps) {
  const { toast } = useUiFeedback();
  const [label, setLabel] = useState('');
  const [fieldKey, setFieldKey] = useState('');
  const [fieldType, setFieldType] = useState<CustomFieldType>('text');
  const [optionsText, setOptionsText] = useState('');
  const [saving, setSaving] = useState(false);

  if (!open) return null;

  const suggestKey = (txt: string) =>
    txt
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '_')
      .replace(/^_+|_+$/g, '')
      .slice(0, 40);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanKey = (fieldKey || suggestKey(label)).trim().toLowerCase();
    if (!cleanKey || !label.trim()) return;
    setSaving(true);
    try {
      const ok = await onCreate({
        fieldKey: cleanKey,
        label: label.trim(),
        fieldType,
        options:
          fieldType === 'dropdown'
            ? optionsText
                .split(/[,;\n]/)
                .map((s) => s.trim())
                .filter(Boolean)
            : [],
      });
      if (ok) {
        setLabel('');
        setFieldKey('');
        setOptionsText('');
        setFieldType('text');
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
      <div
        onClick={(e) => e.stopPropagation()}
        className="max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-2xl border border-slate-200 bg-white p-6 shadow-2xl"
      >
        <div className="flex items-center justify-between border-b border-slate-100 pb-3">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-accent text-accent-foreground">
              <SlidersHorizontal className="h-4 w-4" strokeWidth={1.75} />
            </div>
            <div>
              <h3 className="font-heading text-base font-bold text-slate-900">
                Custom Fields (Variabel Pesan)
              </h3>
              <p className="text-xs text-slate-500">
                Tambahkan kolom data khusus untuk profil kontak, filter segmen, dan personalisasi Broadcast.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100"
          >
            <X className="h-5 w-5" strokeWidth={1.75} />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="mt-4 rounded-xl border border-slate-200 bg-slate-50/70 p-4">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">Nama Kolom</label>
              <input
                required
                placeholder="Misal: Cabang Toko"
                value={label}
                onChange={(e) => {
                  const val = e.target.value;
                  setLabel(val);
                  if (!fieldKey) setFieldKey(suggestKey(val));
                }}
                className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                Kode Variabel Broadcast
              </label>
              <input
                required
                placeholder="cabang_toko"
                value={fieldKey}
                onChange={(e) =>
                  setFieldKey(
                    e.target.value
                      .toLowerCase()
                      .replace(/[^a-z0-9_]/g, ''),
                  )
                }
                className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 font-mono text-xs"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">Tipe Data</label>
              <select
                value={fieldType}
                onChange={(e) => setFieldType(e.target.value as CustomFieldType)}
                className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs"
              >
                {Object.entries(TYPE_LABELS).map(([k, v]) => (
                  <option key={k} value={k}>
                    {v}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {fieldType === 'dropdown' && (
            <div className="mt-3">
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                Daftar Pilihan (pisahkan dengan koma atau baris baru)
              </label>
              <input
                placeholder="Bandung, Jakarta, Surabaya"
                value={optionsText}
                onChange={(e) => setOptionsText(e.target.value)}
                className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs"
              />
            </div>
          )}

          <div className="mt-3 flex justify-end">
            <button
              type="submit"
              disabled={saving || !label.trim()}
              className="inline-flex items-center gap-1.5 rounded-lg bg-primary px-4 py-2 text-xs font-semibold text-primary-foreground hover:bg-primary-hover disabled:opacity-50"
            >
              <Plus className="h-3.5 w-3.5" strokeWidth={1.75} />
              {saving ? 'Menyimpan...' : 'Tambah Field'}
            </button>
          </div>
        </form>

        <div className="mt-4 space-y-2">
          {fields.length === 0 ? (
            <div className="rounded-xl border border-dashed border-slate-200 p-6 text-center text-xs text-slate-500">
              Belum ada custom field. Contoh yang sering dipakai: <strong>Tanggal Ulang Tahun</strong>,{' '}
              <strong>Cabang</strong>, atau <strong>Level Member</strong>.
            </div>
          ) : (
            fields.map((cf) => (
              <div
                key={cf.id}
                className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-white px-4 py-3 text-xs"
              >
                <div>
                  <div className="font-semibold text-slate-900">{cf.label}</div>
                  <div className="mt-0.5 text-[11px] text-slate-500">
                    Tipe: {TYPE_LABELS[cf.fieldType]}
                    {cf.fieldType === 'dropdown' && cf.options?.length > 0
                      ? ` • ${cf.options.join(', ')}`
                      : ''}
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      void navigator.clipboard.writeText(`{{${cf.fieldKey}}}`);
                      toast(`Variabel {{${cf.fieldKey}}} berhasil disalin!`, 'success');
                    }}
                    className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 font-mono text-[11px] text-slate-700 hover:bg-slate-100"
                  >
                    {`{{${cf.fieldKey}}}`}
                    <Copy className="h-3 w-3 text-slate-400" strokeWidth={1.75} />
                  </button>
                  <button
                    type="button"
                    onClick={() => void onDelete(cf.id, cf.label)}
                    className="rounded-lg p-1.5 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                  >
                    <Trash2 className="h-4 w-4" strokeWidth={1.75} />
                  </button>
                </div>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
