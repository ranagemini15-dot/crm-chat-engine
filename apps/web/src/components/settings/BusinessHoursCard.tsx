'use client';

import { useEffect, useState } from 'react';
import { Clock, Save } from 'lucide-react';
import { useUiFeedback } from '@/components/UiFeedback';
import { apiFetch } from '@/lib/api';
import type { SettingsResponse } from './types';

interface BusinessHoursCardProps {
  initialTimezone?: string;
  initialHours?: SettingsResponse['businessHours'];
}

export function BusinessHoursCard({ initialTimezone, initialHours }: BusinessHoursCardProps) {
  const { toast } = useUiFeedback();
  const [timezone, setTimezone] = useState('Asia/Jakarta');
  const [startHour, setStartHour] = useState(8);
  const [endHour, setEndHour] = useState(20);
  const [followUpDelayHours, setFollowUpDelayHours] = useState(4);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (initialTimezone) setTimezone(initialTimezone);
    if (initialHours) {
      setStartHour(initialHours.startHour ?? 8);
      setEndHour(initialHours.endHour ?? 20);
      setFollowUpDelayHours(initialHours.followUpDelayHours ?? 4);
    }
  }, [initialTimezone, initialHours]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (endHour <= startHour) {
      toast('Jam selesai operasional harus lebih besar dari jam mulai.', 'error');
      return;
    }
    setSaving(true);
    try {
      await apiFetch<SettingsResponse>('/settings', {
        method: 'PATCH',
        body: JSON.stringify({
          timezone,
          businessHours: { startHour, endHour, followUpDelayHours },
        }),
      });
      toast('Jam kerja & zona waktu berhasil disimpan.', 'success');
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Gagal menyimpan jam kerja.', 'error');
    } finally {
      setSaving(false);
    }
  };

  return (
    <form
      onSubmit={handleSubmit}
      className="rounded-xl border border-border bg-card p-6 text-card-foreground shadow-[0_1px_2px_rgba(15,23,42,0.04)]"
    >
      <div className="flex items-center gap-2.5">
        <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-accent text-primary">
          <Clock className="h-5 w-5" strokeWidth={1.75} />
        </div>
        <h3 className="font-heading font-semibold text-foreground">
          Jam Kerja Bot &amp; Jeda Follow-Up Otomatis
        </h3>
      </div>
      <p className="mt-2 text-xs text-muted-foreground">
        Di luar jam kerja, bot tidak akan mengganggu pelanggan dengan pesan follow-up dan
        otomatis menjadwalkannya ke pagi hari berikutnya.
      </p>

      <div className="mt-4 space-y-3.5 text-sm">
        <div>
          <label className="mb-1 block text-xs font-medium text-foreground">Zona Waktu</label>
          <select
            value={timezone}
            onChange={(e) => setTimezone(e.target.value)}
            className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm text-foreground outline-none focus:border-primary focus:ring-2 focus:ring-primary/20"
          >
            <option value="Asia/Jakarta">Asia/Jakarta (GMT+07:00 WIB)</option>
            <option value="Asia/Makassar">Asia/Makassar (GMT+08:00 WITA)</option>
            <option value="Asia/Jayapura">Asia/Jayapura (GMT+09:00 WIT)</option>
          </select>
        </div>

        <div className="grid grid-cols-3 gap-3">
          <div>
            <label className="mb-1 block text-xs font-medium text-foreground">
              Jam Mulai (0–23)
            </label>
            <input
              type="number"
              min={0}
              max={23}
              value={startHour}
              onChange={(e) => setStartHour(Number(e.target.value))}
              className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm tabular-nums text-foreground outline-none focus:border-primary focus:ring-2 focus:ring-primary/20"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-foreground">
              Jam Selesai (1–24)
            </label>
            <input
              type="number"
              min={1}
              max={24}
              value={endHour}
              onChange={(e) => setEndHour(Number(e.target.value))}
              className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm tabular-nums text-foreground outline-none focus:border-primary focus:ring-2 focus:ring-primary/20"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-foreground">
              Follow-Up (Jam)
            </label>
            <input
              type="number"
              min={1}
              max={72}
              value={followUpDelayHours}
              onChange={(e) => setFollowUpDelayHours(Number(e.target.value))}
              className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm tabular-nums text-foreground outline-none focus:border-primary focus:ring-2 focus:ring-primary/20"
            />
          </div>
        </div>

        <button
          type="submit"
          disabled={saving}
          className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-primary py-2.5 text-xs font-semibold text-primary-foreground transition hover:bg-primary-hover disabled:opacity-50"
        >
          <Save className="h-4 w-4" strokeWidth={1.75} />
          {saving ? 'Menyimpan...' : 'Simpan Jam Kerja'}
        </button>
      </div>
    </form>
  );
}
