'use client';

import { useEffect, useState } from 'react';
import { Filter, Loader2, Plus, Trash2, X } from 'lucide-react';
import { previewSegmentAction } from '../actions';
import type {
  ContactCustomField,
  ContactSegment,
  SegmentOperator,
  SegmentRule,
} from '../types';

interface SegmentBuilderModalProps {
  open: boolean;
  editingSegment: ContactSegment | null;
  customFields: ContactCustomField[];
  onClose: () => void;
  onSave: (payload: {
    id?: string;
    name: string;
    description: string | null;
    matchMode: 'all' | 'any';
    rules: SegmentRule[];
  }) => Promise<boolean>;
}

const OPERATOR_OPTIONS: Array<{ value: SegmentOperator; label: string }> = [
  { value: 'eq', label: 'Sama dengan' },
  { value: 'neq', label: 'Tidak sama dengan' },
  { value: 'contains', label: 'Mengandung' },
  { value: 'not_contains', label: 'Tidak mengandung' },
  { value: 'gte', label: 'Lebih besar / sama (≥)' },
  { value: 'lte', label: 'Lebih kecil / sama (≤)' },
  { value: 'is_empty', label: 'Kosong' },
  { value: 'not_empty', label: 'Terisi' },
];

export function SegmentBuilderModal({
  open,
  editingSegment,
  customFields,
  onClose,
  onSave,
}: SegmentBuilderModalProps) {
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [matchMode, setMatchMode] = useState<'all' | 'any'>('all');
  const [rules, setRules] = useState<SegmentRule[]>([
    { field: 'optInBroadcast', operator: 'eq', value: 'true' },
  ]);
  const [previewCount, setPreviewCount] = useState<number | null>(null);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    if (editingSegment) {
      setName(editingSegment.name);
      setDescription(editingSegment.description ?? '');
      setMatchMode(editingSegment.matchMode === 'any' ? 'any' : 'all');
      setRules(
        editingSegment.rules?.length > 0
          ? editingSegment.rules
          : [{ field: 'tag', operator: 'eq', value: '' }],
      );
      setPreviewCount(editingSegment.estimatedCount ?? null);
    } else {
      setName('');
      setDescription('');
      setMatchMode('all');
      setRules([{ field: 'optInBroadcast', operator: 'eq', value: 'true' }]);
      setPreviewCount(null);
    }
  }, [open, editingSegment]);

  if (!open) return null;

  const fieldOptions = [
    { value: 'tag', label: 'Grup / Tag' },
    { value: 'optInBroadcast', label: 'Izin Broadcast (Opt-In)' },
    { value: 'isActive', label: 'Status Aktif' },
    { value: 'region', label: 'Wilayah / Kota' },
    { value: 'customerType', label: 'Tipe Kontak (institution/person)' },
    { value: 'leadScore', label: 'Lead Score' },
    { value: 'lastActivityDays', label: 'Aktivitas Terakhir (Hari lalu)' },
    { value: 'createdDaysAgo', label: 'Ditambahkan (Hari lalu)' },
    ...customFields.map((cf) => ({
      value: `customField:${cf.fieldKey}`,
      label: `Custom: ${cf.label}`,
    })),
  ];

  const handlePreview = async () => {
    setPreviewLoading(true);
    try {
      const res = await previewSegmentAction({ matchMode, rules });
      if (res.ok) setPreviewCount(res.data.count);
    } finally {
      setPreviewLoading(false);
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    setSaving(true);
    try {
      const ok = await onSave({
        id: editingSegment?.id,
        name: name.trim(),
        description: description.trim() || null,
        matchMode,
        rules,
      });
      if (ok) onClose();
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
        className="max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-2xl border border-slate-200 bg-white p-6 shadow-2xl"
      >
        <div className="flex items-center justify-between border-b border-slate-100 pb-3">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-accent text-accent-foreground">
              <Filter className="h-4 w-4" strokeWidth={1.75} />
            </div>
            <div>
              <h3 className="font-heading text-base font-bold text-slate-900">
                {editingSegment ? 'Edit Segmen Dinamis' : 'Buat Segmen Dinamis'}
              </h3>
              <p className="text-xs text-slate-500">
                Anggota segmen otomatis diperbarui sesuai kriteria filter yang Anda simpan.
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

        <div className="mt-4 space-y-3 text-xs">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block font-semibold text-slate-700">Nama Segmen</label>
              <input
                required
                placeholder="Misal: Pelanggan VIP Aktif"
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs"
              />
            </div>
            <div>
              <label className="mb-1 block font-semibold text-slate-700">Logika Pencocokan</label>
              <select
                value={matchMode}
                onChange={(e) => setMatchMode(e.target.value === 'any' ? 'any' : 'all')}
                className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs"
              >
                <option value="all">Cocokkan SEMUA aturan (DAN)</option>
                <option value="any">Cocokkan SALAH SATU aturan (ATAU)</option>
              </select>
            </div>
          </div>

          <div>
            <label className="mb-1 block font-semibold text-slate-700">Deskripsi (Opsional)</label>
            <input
              placeholder="Catatan tujuan segmen ini..."
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs"
            />
          </div>

          <div className="space-y-2 rounded-xl border border-slate-200 bg-slate-50/70 p-3.5">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                Aturan Filter
              </span>
              <button
                type="button"
                onClick={() =>
                  setRules((prev) => [...prev, { field: 'tag', operator: 'eq', value: '' }])
                }
                className="inline-flex items-center gap-1 rounded-lg bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 ring-1 ring-slate-200 hover:bg-slate-50"
              >
                <Plus className="h-3 w-3" strokeWidth={1.75} />
                Tambah Aturan
              </button>
            </div>

            {rules.map((rule, idx) => (
              <div key={idx} className="grid grid-cols-12 items-center gap-2">
                <select
                  value={rule.field}
                  onChange={(e) =>
                    setRules((prev) =>
                      prev.map((r, i) => (i === idx ? { ...r, field: e.target.value } : r)),
                    )
                  }
                  className="col-span-4 rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-xs"
                >
                  {fieldOptions.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
                <select
                  value={rule.operator}
                  onChange={(e) =>
                    setRules((prev) =>
                      prev.map((r, i) =>
                        i === idx ? { ...r, operator: e.target.value as SegmentOperator } : r,
                      ),
                    )
                  }
                  className="col-span-3 rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-xs"
                >
                  {OPERATOR_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
                <div className="col-span-4">
                  {rule.operator === 'is_empty' || rule.operator === 'not_empty' ? (
                    <span className="text-[11px] text-slate-400">(tidak perlu nilai)</span>
                  ) : rule.field === 'optInBroadcast' || rule.field === 'isActive' ? (
                    <select
                      value={String(rule.value ?? 'true')}
                      onChange={(e) =>
                        setRules((prev) =>
                          prev.map((r, i) => (i === idx ? { ...r, value: e.target.value } : r)),
                        )
                      }
                      className="w-full rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-xs"
                    >
                      <option value="true">Ya / Aktif</option>
                      <option value="false">Tidak / Nonaktif</option>
                    </select>
                  ) : (
                    <input
                      value={String(rule.value ?? '')}
                      onChange={(e) =>
                        setRules((prev) =>
                          prev.map((r, i) => (i === idx ? { ...r, value: e.target.value } : r)),
                        )
                      }
                      placeholder={
                        rule.field === 'lastActivityDays' ? 'Contoh: 30 (hari)' : 'Nilai filter...'
                      }
                      className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs"
                    />
                  )}
                </div>
                <button
                  type="button"
                  disabled={rules.length === 1}
                  onClick={() => setRules((prev) => prev.filter((_, i) => i !== idx))}
                  className="col-span-1 flex justify-center rounded p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-600 disabled:opacity-30"
                >
                  <Trash2 className="h-3.5 w-3.5" strokeWidth={1.75} />
                </button>
              </div>
            ))}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-white px-4 py-3">
            <div className="text-xs text-slate-600">
              Estimasi jumlah kontak cocok:{' '}
              <strong className="tabular-nums text-slate-900">
                {previewCount === null ? '-' : `${previewCount.toLocaleString('id-ID')} kontak`}
              </strong>
            </div>
            <button
              type="button"
              disabled={previewLoading}
              onClick={() => void handlePreview()}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100 disabled:opacity-50"
            >
              {previewLoading && <Loader2 className="h-3.5 w-3.5 animate-spin" strokeWidth={1.75} />}
              Hitung Estimasi
            </button>
          </div>
        </div>

        <div className="mt-5 flex justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl border border-slate-200 px-4 py-2 text-xs font-semibold text-slate-700"
          >
            Batal
          </button>
          <button
            type="submit"
            disabled={saving || !name.trim()}
            className="rounded-xl bg-primary px-4 py-2 text-xs font-semibold text-primary-foreground hover:bg-primary-hover disabled:opacity-50"
          >
            {saving ? 'Menyimpan...' : 'Simpan Segmen'}
          </button>
        </div>
      </form>
    </div>
  );
}
