'use client';

import { useEffect, useState } from 'react';
import { CalendarDays, CheckSquare, Flag, Save, Trash2, X } from 'lucide-react';
import { useUiFeedback } from '@/components/UiFeedback';
import { apiFetch } from '@/lib/api';
import {
  MILESTONE_COLOR_CLASSES,
  type CalendarMilestoneTask,
  type CalendarOwnerOption,
} from './calendar-types';

interface CalendarMilestoneModalProps {
  open: boolean;
  editingItem?: CalendarMilestoneTask | null;
  defaultType?: 'milestone' | 'task';
  defaultDateKey?: string;
  owners: CalendarOwnerOption[];
  availableTags: string[];
  onClose: () => void;
  onSaved: () => void;
}

export function CalendarMilestoneModal({
  open,
  editingItem,
  defaultType = 'milestone',
  defaultDateKey,
  owners,
  availableTags,
  onClose,
  onSaved,
}: CalendarMilestoneModalProps) {
  const { confirmDialog, toast } = useUiFeedback();
  const [type, setType] = useState<'milestone' | 'task'>(defaultType);
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [campaignTag, setCampaignTag] = useState('');
  const [ownerUserId, setOwnerUserId] = useState('');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [status, setStatus] = useState<'pending' | 'in_progress' | 'done'>('pending');
  const [colorToken, setColorToken] = useState('primary');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    if (editingItem) {
      setType(editingItem.type);
      setTitle(editingItem.title);
      setDescription(editingItem.description || '');
      setCampaignTag(editingItem.campaignTag || '');
      setOwnerUserId(editingItem.ownerUserId || '');
      setStartDate(editingItem.startDate);
      setEndDate(editingItem.endDate);
      setStatus(editingItem.status);
      setColorToken(editingItem.colorToken || 'primary');
    } else {
      const today = defaultDateKey || new Date().toISOString().slice(0, 10);
      setType(defaultType);
      setTitle('');
      setDescription('');
      setCampaignTag('');
      setOwnerUserId('');
      setStartDate(today);
      setEndDate(today);
      setStatus('pending');
      setColorToken(defaultType === 'milestone' ? 'primary' : 'emerald');
    }
  }, [open, editingItem, defaultType, defaultDateKey]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) {
      toast('Judul milestone/task wajib diisi.', 'error');
      return;
    }
    if (endDate < startDate) {
      toast('Tanggal selesai tidak boleh lebih awal dari tanggal mulai.', 'error');
      return;
    }

    setSaving(true);
    try {
      const payload = {
        type,
        title: title.trim(),
        description: description.trim() || undefined,
        campaignTag: campaignTag.trim() || undefined,
        ownerUserId: ownerUserId || undefined,
        startDate,
        endDate,
        status,
        colorToken,
      };

      if (editingItem) {
        await apiFetch(`/broadcasts/calendar/items/${encodeURIComponent(editingItem.id)}`, {
          method: 'PATCH',
          body: JSON.stringify({
            ...payload,
            description: description.trim() || null,
            campaignTag: campaignTag.trim() || null,
            ownerUserId: ownerUserId || null,
          }),
        });
        toast(`${type === 'milestone' ? 'Milestone' : 'Task'} berhasil diperbarui.`, 'success');
      } else {
        await apiFetch('/broadcasts/calendar/items', {
          method: 'POST',
          body: JSON.stringify(payload),
        });
        toast(`${type === 'milestone' ? 'Milestone' : 'Task'} berhasil ditambahkan.`, 'success');
      }
      onSaved();
      onClose();
    } catch (err) {
      toast(
        err instanceof Error ? err.message : 'Gagal menyimpan item kalender.',
        'error',
      );
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    if (!editingItem) return;
    const ok = await confirmDialog({
      title: `Hapus ${editingItem.type === 'milestone' ? 'Milestone' : 'Task'}`,
      message: `Yakin ingin menghapus "${editingItem.title}" dari kalender promo?`,
      confirmLabel: 'Ya, Hapus',
      cancelLabel: 'Batal',
      danger: true,
    });
    if (!ok) return;

    setSaving(true);
    try {
      await apiFetch(`/broadcasts/calendar/items/${encodeURIComponent(editingItem.id)}`, {
        method: 'DELETE',
      });
      toast('Item kalender berhasil dihapus.', 'success');
      onSaved();
      onClose();
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Gagal menghapus item kalender.', 'error');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-[2px]"
      onClick={onClose}
    >
      <div
        className="w-full max-w-lg rounded-2xl border border-border bg-card p-6 text-card-foreground shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-border pb-3">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-accent text-primary">
              <CalendarDays className="h-5 w-5" strokeWidth={1.75} />
            </div>
            <div>
              <h3 className="font-heading text-sm font-semibold text-foreground">
                {editingItem ? 'Edit Item Kalender Promo' : 'Tambah Milestone / Task Persiapan'}
              </h3>
              <p className="text-xs text-muted-foreground">
                Tandai periode promo multi-hari atau daftar persiapan materi blast.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-muted-foreground transition hover:bg-muted hover:text-foreground"
            aria-label="Tutup modal"
          >
            <X className="h-4 w-4" strokeWidth={1.75} />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="mt-4 space-y-4 text-sm">
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => setType('milestone')}
              className={`flex items-center justify-center gap-2 rounded-lg border px-3 py-2 text-xs font-semibold transition ${
                type === 'milestone'
                  ? 'border-primary bg-accent text-primary'
                  : 'border-border bg-background text-muted-foreground hover:bg-muted'
              }`}
            >
              <Flag className="h-3.5 w-3.5" strokeWidth={1.75} />
              Milestone Multi-Hari
            </button>
            <button
              type="button"
              onClick={() => setType('task')}
              className={`flex items-center justify-center gap-2 rounded-lg border px-3 py-2 text-xs font-semibold transition ${
                type === 'task'
                  ? 'border-primary bg-accent text-primary'
                  : 'border-border bg-background text-muted-foreground hover:bg-muted'
              }`}
            >
              <CheckSquare className="h-3.5 w-3.5" strokeWidth={1.75} />
              Task Persiapan
            </button>
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium text-foreground">
              Judul {type === 'milestone' ? 'Milestone' : 'Task'}
            </label>
            <input
              required
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder={
                type === 'milestone'
                  ? 'Misal: Periode Promo Gajian 25–1'
                  : 'Misal: Siapkan banner & copy Flash Sale'
              }
              className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm text-foreground outline-none focus:border-primary focus:ring-2 focus:ring-primary/20"
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="mb-1 block text-xs font-medium text-foreground">
                Tanggal Mulai
              </label>
              <input
                type="date"
                required
                value={startDate}
                onChange={(e) => {
                  const val = e.target.value;
                  setStartDate(val);
                  if (endDate < val) setEndDate(val);
                }}
                className="w-full rounded-lg border border-border bg-background px-3 py-2 text-xs tabular-nums text-foreground outline-none focus:border-primary focus:ring-2 focus:ring-primary/20"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-foreground">
                Tanggal Selesai
              </label>
              <input
                type="date"
                required
                min={startDate}
                value={endDate}
                onChange={(e) => setEndDate(e.target.value)}
                className="w-full rounded-lg border border-border bg-background px-3 py-2 text-xs tabular-nums text-foreground outline-none focus:border-primary focus:ring-2 focus:ring-primary/20"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-medium text-foreground">
                Campaign Tag (Opsional)
              </label>
              <input
                list="calendar-campaign-tags"
                value={campaignTag}
                onChange={(e) => setCampaignTag(e.target.value)}
                placeholder="Misal: gajian-desember"
                className="w-full rounded-lg border border-border bg-background px-3 py-2 text-xs text-foreground outline-none focus:border-primary focus:ring-2 focus:ring-primary/20"
              />
              <datalist id="calendar-campaign-tags">
                {availableTags.map((tag) => (
                  <option key={tag} value={tag} />
                ))}
              </datalist>
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-foreground">
                PIC / Owner
              </label>
              <select
                value={ownerUserId}
                onChange={(e) => setOwnerUserId(e.target.value)}
                className="w-full rounded-lg border border-border bg-background px-3 py-2 text-xs text-foreground outline-none focus:border-primary focus:ring-2 focus:ring-primary/20"
              >
                <option value="">Otomatis (Saya)</option>
                {owners.map((u) => (
                  <option key={u.id} value={u.id}>
                    {u.fullName}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-medium text-foreground">Status</label>
              <select
                value={status}
                onChange={(e) =>
                  setStatus(e.target.value as 'pending' | 'in_progress' | 'done')
                }
                className="w-full rounded-lg border border-border bg-background px-3 py-2 text-xs text-foreground outline-none focus:border-primary focus:ring-2 focus:ring-primary/20"
              >
                <option value="pending">Belum Mulai</option>
                <option value="in_progress">Sedang Berjalan</option>
                <option value="done">Selesai</option>
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-foreground">
                Warna Label
              </label>
              <div className="flex flex-wrap items-center gap-1.5 pt-1">
                {Object.entries(MILESTONE_COLOR_CLASSES).map(([token, meta]) => (
                  <button
                    key={token}
                    type="button"
                    title={meta.label}
                    onClick={() => setColorToken(token)}
                    className={`h-6 w-6 rounded-full border transition ${meta.dot} ${
                      colorToken === token
                        ? 'scale-110 border-foreground ring-2 ring-primary/30'
                        : 'border-transparent opacity-70 hover:opacity-100'
                    }`}
                  />
                ))}
              </div>
            </div>
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium text-foreground">
              Catatan / Deskripsi (Opsional)
            </label>
            <textarea
              rows={2}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Detail brief, target promo, atau link aset..."
              className="w-full rounded-lg border border-border bg-background px-3 py-2 text-xs text-foreground outline-none focus:border-primary focus:ring-2 focus:ring-primary/20"
            />
          </div>

          <div className="flex items-center justify-between gap-2 border-t border-border pt-4">
            <div>
              {editingItem && (
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => void handleDelete()}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-semibold text-rose-700 transition hover:bg-rose-100 disabled:opacity-50"
                >
                  <Trash2 className="h-3.5 w-3.5" strokeWidth={1.75} />
                  Hapus
                </button>
              )}
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onClose}
                className="rounded-lg border border-border bg-background px-3.5 py-2 text-xs font-semibold text-foreground transition hover:bg-muted"
              >
                Batal
              </button>
              <button
                type="submit"
                disabled={saving}
                className="inline-flex items-center gap-1.5 rounded-lg bg-primary px-4 py-2 text-xs font-semibold text-primary-foreground transition hover:bg-primary-hover disabled:opacity-50"
              >
                <Save className="h-3.5 w-3.5" strokeWidth={1.75} />
                {saving ? 'Menyimpan...' : 'Simpan'}
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}
