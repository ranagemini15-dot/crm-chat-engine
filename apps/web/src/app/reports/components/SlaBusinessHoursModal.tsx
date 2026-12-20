'use client';

import { useEffect, useState } from 'react';
import { CalendarOff, Clock, Plus, Trash2, X } from 'lucide-react';
import { SectionSkeleton } from '@/components/shared';
import { useUiFeedback } from '@/components/UiFeedback';
import { fetchSlaConfig, saveSlaConfig } from '../actions';
import type { SlaDayKey, TenantSlaConfigDto } from '../types';

const DAY_LIST: Array<{ key: SlaDayKey; label: string }> = [
  { key: 'mon', label: 'Senin' },
  { key: 'tue', label: 'Selasa' },
  { key: 'wed', label: 'Rabu' },
  { key: 'thu', label: 'Kamis' },
  { key: 'fri', label: 'Jumat' },
  { key: 'sat', label: 'Sabtu' },
  { key: 'sun', label: 'Minggu' },
];

const ID_HOLIDAYS_PRESET_2026 = [
  '2026-01-01',
  '2026-03-20',
  '2026-03-21',
  '2026-05-01',
  '2026-05-14',
  '2026-06-01',
  '2026-08-17',
  '2026-12-25',
];

export function SlaBusinessHoursModal({
  open,
  onClose,
  onSaved,
}: {
  open: boolean;
  onClose: () => void;
  onSaved: () => void;
}) {
  const { toast, alertDialog } = useUiFeedback();
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [config, setConfig] = useState<TenantSlaConfigDto | null>(null);
  const [newHoliday, setNewHoliday] = useState('');

  useEffect(() => {
    if (!open) return;
    setLoading(true);
    fetchSlaConfig()
      .then((res) => setConfig(res))
      .catch((err) => {
        toast(err instanceof Error ? err.message : 'Gagal memuat pengaturan SLA.', 'error');
        onClose();
      })
      .finally(() => setLoading(false));
  }, [open, onClose, toast]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  function applyPreset(preset: 'office' | 'retail' | 'daily' | '24_7') {
    if (!config) return;
    if (preset === '24_7') {
      setConfig({ ...config, mode: '24_7' });
      return;
    }
    const schedule = { ...config.schedule };
    for (const d of DAY_LIST) {
      if (preset === 'office') {
        const isWeekday = !['sat', 'sun'].includes(d.key);
        schedule[d.key] = { active: isWeekday, start: '08:00', end: '17:00' };
      } else if (preset === 'retail') {
        schedule[d.key] = {
          active: d.key !== 'sun',
          start: '09:00',
          end: d.key === 'sat' ? '15:00' : '21:00',
        };
      } else {
        schedule[d.key] = { active: true, start: '08:00', end: '20:00' };
      }
    }
    setConfig({ ...config, mode: 'business_hours', schedule });
  }

  function addHoliday() {
    if (!config || !newHoliday.trim()) return;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(newHoliday.trim())) {
      void alertDialog({
        title: 'Tanggal Tidak Valid',
        message: 'Pilih tanggal hari libur yang valid dengan format YYYY-MM-DD.',
        variant: 'warning',
      });
      return;
    }
    if (config.holidays.includes(newHoliday.trim())) {
      setNewHoliday('');
      return;
    }
    setConfig({
      ...config,
      holidays: [...config.holidays, newHoliday.trim()].sort(),
    });
    setNewHoliday('');
  }

  function addNationalPreset() {
    if (!config) return;
    const merged = Array.from(new Set([...config.holidays, ...ID_HOLIDAYS_PRESET_2026])).sort();
    setConfig({ ...config, holidays: merged });
    toast('Daftar hari libur nasional ditambahkan.', 'success');
  }

  async function handleSave() {
    if (!config) return;
    for (const d of DAY_LIST) {
      const s = config.schedule[d.key];
      if (s.active && s.end <= s.start) {
        void alertDialog({
          title: 'Jam Operasional Belum Valid',
          message: `Jam tutup hari ${d.label} harus lebih besar dari jam buka.`,
          variant: 'warning',
        });
        return;
      }
    }
    setSaving(true);
    try {
      await saveSlaConfig({
        mode: config.mode,
        timezone: config.timezone,
        frtTargetMinutes: config.frtTargetMinutes,
        artTargetMinutes: config.artTargetMinutes,
        resolutionTargetMinutes: config.resolutionTargetMinutes,
        schedule: config.schedule,
        holidays: config.holidays,
      });
      toast('Pengaturan jam kerja & target SLA berhasil disimpan.', 'success');
      onSaved();
      onClose();
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Gagal menyimpan pengaturan SLA.', 'error');
    } finally {
      setSaving(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-label="Pengaturan Jam Kerja dan SLA"
    >
      <div className="flex max-h-[90vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl">
        <div className="flex items-start justify-between gap-4 border-b border-slate-200 px-6 py-4">
          <div className="flex items-start gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-accent text-accent-foreground">
              <Clock className="h-5 w-5" strokeWidth={1.75} />
            </div>
            <div>
              <h2 className="font-heading text-base font-semibold text-slate-900">
                Pengaturan Jam Kerja & Target SLA
              </h2>
              <p className="text-xs text-slate-500">
                Pesan di luar jam operasional atau saat hari libur tidak mengurangi skor SLA agen.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 hover:text-slate-900"
            aria-label="Tutup modal"
          >
            <X className="h-4 w-4" strokeWidth={1.75} />
          </button>
        </div>

        <div className="flex-1 space-y-5 overflow-y-auto px-6 py-5">
          {loading || !config ? (
            <SectionSkeleton variant="list" rows={5} />
          ) : (
            <>
              {/* Mode & Presets */}
              <div className="space-y-2.5">
                <label className="text-xs font-semibold text-slate-700">
                  Mode Perhitungan SLA
                </label>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => setConfig({ ...config, mode: 'business_hours' })}
                    className={`rounded-lg border px-3 py-2 text-xs font-semibold transition ${
                      config.mode === 'business_hours'
                        ? 'border-primary bg-primary text-primary-foreground'
                        : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    Ikuti Jam Kerja (Direkomendasikan)
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfig({ ...config, mode: '24_7' })}
                    className={`rounded-lg border px-3 py-2 text-xs font-semibold transition ${
                      config.mode === '24_7'
                        ? 'border-primary bg-primary text-primary-foreground'
                        : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    24/7 Non-Stop
                  </button>
                </div>

                <div className="flex flex-wrap items-center gap-1.5 pt-1 text-[11px]">
                  <span className="text-slate-500">Preset cepat:</span>
                  <button
                    type="button"
                    onClick={() => applyPreset('office')}
                    className="rounded-md border border-slate-200 bg-slate-50 px-2 py-1 font-medium text-slate-700 hover:bg-slate-100"
                  >
                    Kantor (Sen–Jum 08–17)
                  </button>
                  <button
                    type="button"
                    onClick={() => applyPreset('retail')}
                    className="rounded-md border border-slate-200 bg-slate-50 px-2 py-1 font-medium text-slate-700 hover:bg-slate-100"
                  >
                    Toko/Retail (Sen–Sab)
                  </button>
                  <button
                    type="button"
                    onClick={() => applyPreset('daily')}
                    className="rounded-md border border-slate-200 bg-slate-50 px-2 py-1 font-medium text-slate-700 hover:bg-slate-100"
                  >
                    7 Hari (08–20)
                  </button>
                </div>
              </div>

              {/* Targets + Timezone */}
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
                <div>
                  <label className="text-[11px] font-semibold text-slate-600">Zona Waktu</label>
                  <select
                    value={config.timezone}
                    onChange={(e) => setConfig({ ...config, timezone: e.target.value })}
                    className="mt-1 h-9 w-full rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-medium text-slate-800 focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/20"
                  >
                    <option value="Asia/Jakarta">WIB (Asia/Jakarta)</option>
                    <option value="Asia/Makassar">WITA (Asia/Makassar)</option>
                    <option value="Asia/Jayapura">WIT (Asia/Jayapura)</option>
                  </select>
                </div>
                <div>
                  <label className="text-[11px] font-semibold text-slate-600">
                    Target FRT (menit)
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={1440}
                    value={config.frtTargetMinutes}
                    onChange={(e) =>
                      setConfig({
                        ...config,
                        frtTargetMinutes: Math.max(1, Number(e.target.value) || 15),
                      })
                    }
                    className="mt-1 h-9 w-full rounded-lg border border-slate-200 px-2.5 text-xs font-semibold text-slate-800 tabular-nums focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/20"
                  />
                </div>
                <div>
                  <label className="text-[11px] font-semibold text-slate-600">
                    Target ART (menit)
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={1440}
                    value={config.artTargetMinutes}
                    onChange={(e) =>
                      setConfig({
                        ...config,
                        artTargetMinutes: Math.max(1, Number(e.target.value) || 10),
                      })
                    }
                    className="mt-1 h-9 w-full rounded-lg border border-slate-200 px-2.5 text-xs font-semibold text-slate-800 tabular-nums focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/20"
                  />
                </div>
                <div>
                  <label className="text-[11px] font-semibold text-slate-600">
                    Target Selesai (menit)
                  </label>
                  <input
                    type="number"
                    min={5}
                    max={10080}
                    value={config.resolutionTargetMinutes}
                    onChange={(e) =>
                      setConfig({
                        ...config,
                        resolutionTargetMinutes: Math.max(5, Number(e.target.value) || 240),
                      })
                    }
                    className="mt-1 h-9 w-full rounded-lg border border-slate-200 px-2.5 text-xs font-semibold text-slate-800 tabular-nums focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/20"
                  />
                </div>
              </div>

              {/* Per-day schedule */}
              {config.mode === 'business_hours' && (
                <div className="space-y-2">
                  <div className="text-xs font-semibold text-slate-700">Jadwal Jam Operasional</div>
                  <div className="divide-y divide-slate-100 rounded-xl border border-slate-200/80">
                    {DAY_LIST.map((d) => {
                      const row = config.schedule[d.key];
                      return (
                        <div
                          key={d.key}
                          className="flex flex-wrap items-center justify-between gap-3 px-4 py-2.5"
                        >
                          <label className="flex min-w-[120px] items-center gap-2 text-xs font-semibold text-slate-800">
                            <input
                              type="checkbox"
                              checked={row.active}
                              onChange={(e) =>
                                setConfig({
                                  ...config,
                                  schedule: {
                                    ...config.schedule,
                                    [d.key]: { ...row, active: e.target.checked },
                                  },
                                })
                              }
                              className="h-4 w-4 rounded border-slate-300 text-primary focus:ring-primary/30"
                            />
                            {d.label}
                          </label>
                          {row.active ? (
                            <div className="flex items-center gap-2 text-xs">
                              <input
                                type="time"
                                value={row.start}
                                onChange={(e) =>
                                  setConfig({
                                    ...config,
                                    schedule: {
                                      ...config.schedule,
                                      [d.key]: { ...row, start: e.target.value },
                                    },
                                  })
                                }
                                className="h-8 rounded-md border border-slate-200 px-2 text-xs tabular-nums"
                              />
                              <span className="text-slate-400">s/d</span>
                              <input
                                type="time"
                                value={row.end}
                                onChange={(e) =>
                                  setConfig({
                                    ...config,
                                    schedule: {
                                      ...config.schedule,
                                      [d.key]: { ...row, end: e.target.value },
                                    },
                                  })
                                }
                                className="h-8 rounded-md border border-slate-200 px-2 text-xs tabular-nums"
                              />
                            </div>
                          ) : (
                            <span className="text-xs text-slate-400">Tutup / Libur</span>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Holidays */}
              {config.mode === 'business_hours' && (
                <div className="space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-700">
                      <CalendarOff className="h-3.5 w-3.5 text-slate-500" strokeWidth={1.75} />
                      Daftar Hari Libur ({config.holidays.length})
                    </span>
                    <button
                      type="button"
                      onClick={addNationalPreset}
                      className="text-[11px] font-semibold text-primary hover:underline"
                    >
                      + Tambah Libur Nasional 2026
                    </button>
                  </div>

                  <div className="flex items-center gap-2">
                    <input
                      type="date"
                      value={newHoliday}
                      onChange={(e) => setNewHoliday(e.target.value)}
                      className="h-9 flex-1 rounded-lg border border-slate-200 px-3 text-xs tabular-nums focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/20"
                    />
                    <button
                      type="button"
                      onClick={addHoliday}
                      className="inline-flex h-9 items-center gap-1 rounded-lg border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                    >
                      <Plus className="h-3.5 w-3.5" strokeWidth={1.75} />
                      Tambah
                    </button>
                  </div>

                  {config.holidays.length > 0 && (
                    <div className="flex flex-wrap gap-1.5">
                      {config.holidays.map((h) => (
                        <span
                          key={h}
                          className="inline-flex items-center gap-1 rounded-full border border-slate-200 bg-slate-50 px-2.5 py-1 text-[11px] font-medium text-slate-700 tabular-nums"
                        >
                          {h}
                          <button
                            type="button"
                            onClick={() =>
                              setConfig({
                                ...config,
                                holidays: config.holidays.filter((x) => x !== h),
                              })
                            }
                            aria-label={`Hapus tanggal libur ${h}`}
                            className="text-slate-400 hover:text-rose-600"
                          >
                            <Trash2 className="h-3 w-3" strokeWidth={1.75} />
                          </button>
                        </span>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </>
          )}
        </div>

        <div className="flex items-center justify-end gap-2 border-t border-slate-200 bg-slate-50 px-6 py-3.5">
          <button
            type="button"
            onClick={onClose}
            className="h-9 rounded-lg border border-slate-200 bg-white px-4 text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            Batal
          </button>
          <button
            type="button"
            onClick={handleSave}
            disabled={loading || saving || !config}
            className="h-9 rounded-lg bg-primary px-4 text-xs font-semibold text-primary-foreground transition hover:bg-primary-hover disabled:opacity-50"
          >
            {saving ? 'Menyimpan...' : 'Simpan Pengaturan'}
          </button>
        </div>
      </div>
    </div>
  );
}
