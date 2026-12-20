'use client';

import { useEffect, useMemo, useState } from 'react';
import { Clock, Save } from 'lucide-react';
import { useUiFeedback } from '@/components/UiFeedback';
import { apiFetch } from '@/lib/api';
import type { SettingsResponse } from './types';

interface BusinessHoursCardProps {
  initialTimezone?: string;
  initialHours?: SettingsResponse['businessHours'];
  onSaved?: (res: SettingsResponse) => void;
}

function tzShortLabel(tz: string): string {
  switch (tz) {
    case 'Asia/Makassar':
      return 'WITA';
    case 'Asia/Jayapura':
      return 'WIT';
    case 'Asia/Jakarta':
    default:
      return 'WIB';
  }
}

function padHour(hour: number): string {
  return `${String(hour).padStart(2, '0')}:00`;
}

export function BusinessHoursCard({
  initialTimezone,
  initialHours,
  onSaved,
}: BusinessHoursCardProps) {
  const { toast } = useUiFeedback();
  const [timezone, setTimezone] = useState('Asia/Jakarta');
  const [startHour, setStartHour] = useState(8);
  const [endHour, setEndHour] = useState(20);
  const [followUpDelayHours, setFollowUpDelayHours] = useState(4);
  const [savedSnapshot, setSavedSnapshot] = useState({
    timezone: 'Asia/Jakarta',
    startHour: 8,
    endHour: 20,
    followUpDelayHours: 4,
  });
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    const next = {
      timezone: initialTimezone || 'Asia/Jakarta',
      startHour: initialHours?.startHour ?? 8,
      endHour: initialHours?.endHour ?? 20,
      followUpDelayHours: initialHours?.followUpDelayHours ?? 4,
    };
    setTimezone(next.timezone);
    setStartHour(next.startHour);
    setEndHour(next.endHour);
    setFollowUpDelayHours(next.followUpDelayHours);
    setSavedSnapshot(next);
  }, [initialTimezone, initialHours]);

  const hasUnsavedChanges = useMemo(
    () =>
      timezone !== savedSnapshot.timezone ||
      startHour !== savedSnapshot.startHour ||
      endHour !== savedSnapshot.endHour ||
      followUpDelayHours !== savedSnapshot.followUpDelayHours,
    [timezone, startHour, endHour, followUpDelayHours, savedSnapshot],
  );

  const handleNumberChange = (
    raw: string,
    min: number,
    max: number,
    setter: (v: number) => void,
  ) => {
    if (raw === '') return;
    const parsed = Number(raw);
    if (Number.isNaN(parsed)) return;
    setter(Math.min(max, Math.max(min, Math.trunc(parsed))));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (endHour <= startHour) {
      toast('Jam selesai operasional harus lebih besar dari jam mulai.', 'error');
      return;
    }
    setSaving(true);
    try {
      const res = await apiFetch<SettingsResponse>('/settings', {
        method: 'PATCH',
        body: JSON.stringify({
          timezone,
          businessHours: { startHour, endHour, followUpDelayHours },
        }),
      });
      setSavedSnapshot({
        timezone: res.timezone ?? timezone,
        startHour: res.businessHours?.startHour ?? startHour,
        endHour: res.businessHours?.endHour ?? endHour,
        followUpDelayHours: res.businessHours?.followUpDelayHours ?? followUpDelayHours,
      });
      let existingTenant: Record<string, unknown> = {};
      try {
        existingTenant = JSON.parse(localStorage.getItem('crm_tenant') || '{}') as Record<
          string,
          unknown
        >;
      } catch {
        existingTenant = {};
      }
      localStorage.setItem(
        'crm_tenant',
        JSON.stringify({
          ...existingTenant,
          timezone: res.timezone ?? timezone,
        }),
      );
      window.dispatchEvent(new Event('crm-tenant-updated'));
      onSaved?.(res);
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
      className="rounded-xl border border-border bg-card p-6 text-card-foreground shadow-[0_1px_2px_rgba(15,23,42,0.04)] lg:col-span-2"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-accent text-primary">
            <Clock className="h-5 w-5" strokeWidth={1.75} />
          </div>
          <div>
            <h3 className="font-heading font-semibold text-foreground">
              Jam Kerja Bot &amp; Jeda Follow-Up Otomatis
            </h3>
            <p className="text-xs text-muted-foreground">
              Di luar jam kerja, bot tidak akan mengganggu pelanggan dengan pesan follow-up dan
              otomatis menjadwalkannya ke pagi hari berikutnya.
            </p>
          </div>
        </div>
        <span className="inline-flex items-center gap-1.5 rounded-full bg-accent px-3 py-1 text-xs font-medium tabular-nums text-accent-foreground">
          <Clock className="h-3.5 w-3.5 text-primary" strokeWidth={1.75} />
          Aktif pukul {padHour(startHour)} – {padHour(endHour)} {tzShortLabel(timezone)} &bull; Jeda
          follow-up {followUpDelayHours} jam
        </span>
      </div>

      <div className="mt-5 grid grid-cols-1 gap-4 text-sm sm:grid-cols-12">
        <div className="sm:col-span-6">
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

        <div className="sm:col-span-2">
          <label className="mb-1 block text-xs font-medium text-foreground">
            Jam Mulai (0–23)
          </label>
          <input
            type="number"
            min={0}
            max={23}
            value={startHour}
            onChange={(e) => handleNumberChange(e.target.value, 0, 23, setStartHour)}
            className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm tabular-nums text-foreground outline-none focus:border-primary focus:ring-2 focus:ring-primary/20"
          />
        </div>
        <div className="sm:col-span-2">
          <label className="mb-1 block text-xs font-medium text-foreground">
            Jam Selesai (1–24)
          </label>
          <input
            type="number"
            min={1}
            max={24}
            value={endHour}
            onChange={(e) => handleNumberChange(e.target.value, 1, 24, setEndHour)}
            className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm tabular-nums text-foreground outline-none focus:border-primary focus:ring-2 focus:ring-primary/20"
          />
        </div>
        <div className="sm:col-span-2">
          <label className="mb-1 block text-xs font-medium text-foreground">
            Follow-Up (Jam)
          </label>
          <input
            type="number"
            min={1}
            max={72}
            value={followUpDelayHours}
            onChange={(e) => handleNumberChange(e.target.value, 1, 72, setFollowUpDelayHours)}
            className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm tabular-nums text-foreground outline-none focus:border-primary focus:ring-2 focus:ring-primary/20"
          />
        </div>

        <div className="flex flex-wrap items-center justify-end gap-3 sm:col-span-12">
          {hasUnsavedChanges && (
            <span className="inline-flex items-center gap-1.5 rounded-full bg-amber-50 px-2.5 py-1 text-[11px] font-medium text-amber-700 ring-1 ring-amber-600/15">
              <span className="h-1.5 w-1.5 rounded-full bg-amber-500" />
              Perubahan belum disimpan
            </span>
          )}
          <button
            type="submit"
            disabled={saving}
            className="inline-flex items-center justify-center gap-2 rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground transition hover:bg-primary-hover disabled:opacity-50"
          >
            <Save className="h-4 w-4" strokeWidth={1.75} />
            {saving ? 'Menyimpan...' : 'Simpan Jam Kerja'}
          </button>
        </div>
      </div>
    </form>
  );
}
