'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Calendar as CalendarIcon,
  CalendarPlus,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Circle,
  Flag,
  GripVertical,
  Plus,
  RefreshCw,
  ShieldAlert,
  User,
} from 'lucide-react';
import { EmptyState, SectionSkeleton } from '@/components/shared';
import { useUiFeedback } from '@/components/UiFeedback';
import { apiFetch } from '@/lib/api';
import { CalendarCampaignDrawer } from './CalendarCampaignDrawer';
import { CalendarDayPanel } from './CalendarDayPanel';
import { CalendarMilestoneModal } from './CalendarMilestoneModal';
import {
  INDONESIA_TIMEZONES,
  addDaysToDateKey,
  addMonthsToDateKey,
  buildIsoFromDateKeyAndTime,
  formatDateKeyInTz,
  formatLongDateId,
  formatMonthTitleId,
  getMilestoneColor,
  getMonthGridBounds,
  getStatusMeta,
  getTzShortLabel,
  getWeekBounds,
  isCloudApiEngine,
  type CalendarCampaignItem,
  type CalendarMilestoneTask,
  type CalendarResponse,
  type DisplayTimezone,
} from './calendar-types';

const WEEKDAY_LABELS = ['Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab', 'Min'];

interface BroadcastCalendarViewProps {
  mode: 'calendar' | 'chronological';
  defaultTimezone?: string;
  refreshSignal: number;
  onScheduleOnDate: (isoDateTime: string, tz: DisplayTimezone) => void;
  onEditCampaign: (campaignId: string) => void;
  onOpenReport: (campaignId: string) => void;
  onRetryFailed: (campaignId: string, name: string, failedCount: number) => void;
}

function normalizeDisplayTz(tz?: string): DisplayTimezone {
  if (tz === 'Asia/Makassar' || tz === 'Asia/Jayapura' || tz === 'Asia/Jakarta') {
    return tz;
  }
  return 'Asia/Jakarta';
}

export function BroadcastCalendarView({
  mode,
  defaultTimezone,
  refreshSignal,
  onScheduleOnDate,
  onEditCampaign,
  onOpenReport,
  onRetryFailed,
}: BroadcastCalendarViewProps) {
  const { toast } = useUiFeedback();

  const [displayTz, setDisplayTz] = useState<DisplayTimezone>(() =>
    normalizeDisplayTz(defaultTimezone),
  );
  const [granularity, setGranularity] = useState<'month' | 'week'>('month');
  const [anchorDateKey, setAnchorDateKey] = useState<string>(() =>
    formatDateKeyInTz(new Date(), normalizeDisplayTz(defaultTimezone)),
  );

  // Filters
  const [filterChannelId, setFilterChannelId] = useState('');
  const [filterStatus, setFilterStatus] = useState('');
  const [filterCampaignTag, setFilterCampaignTag] = useState('');
  const [filterOwnerId, setFilterOwnerId] = useState('');

  const [data, setData] = useState<CalendarResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Interactions
  const [dragCampaignId, setDragCampaignId] = useState<string | null>(null);
  const [dragOverDateKey, setDragOverDateKey] = useState<string | null>(null);
  const [quickAddDateKey, setQuickAddDateKey] = useState<string | null>(null);

  const [selectedDayKey, setSelectedDayKey] = useState<string | null>(null);
  const [selectedCampaign, setSelectedCampaign] = useState<CalendarCampaignItem | null>(null);

  const [milestoneModalOpen, setMilestoneModalOpen] = useState(false);
  const [milestoneModalType, setMilestoneModalType] = useState<'milestone' | 'task'>('milestone');
  const [milestoneModalDateKey, setMilestoneModalDateKey] = useState<string | undefined>(undefined);
  const [editingMilestone, setEditingMilestone] = useState<CalendarMilestoneTask | null>(null);

  const todayKey = useMemo(() => formatDateKeyInTz(new Date(), displayTz), [displayTz]);

  const bounds = useMemo(() => {
    if (mode === 'calendar' && granularity === 'week') {
      const wb = getWeekBounds(anchorDateKey);
      return { from: wb.from, to: wb.to, weeks: [wb.days], monthIndex: -1, year: -1 };
    }
    return getMonthGridBounds(anchorDateKey);
  }, [mode, granularity, anchorDateKey]);

  const loadCalendar = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams({
        from: bounds.from,
        to: bounds.to,
        tz: displayTz,
      });
      if (filterChannelId) params.set('channelId', filterChannelId);
      if (filterStatus) params.set('status', filterStatus);
      if (filterCampaignTag) params.set('campaignTag', filterCampaignTag);
      if (filterOwnerId) params.set('ownerId', filterOwnerId);

      const res = await apiFetch<CalendarResponse>(`/broadcasts/calendar?${params.toString()}`);
      setData(res);
      setSelectedCampaign((prev) =>
        prev ? res.campaigns.find((c) => c.id === prev.id) ?? null : null,
      );
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Gagal memuat kalender promo broadcast.',
      );
    } finally {
      setLoading(false);
    }
  }, [bounds.from, bounds.to, displayTz, filterChannelId, filterStatus, filterCampaignTag, filterOwnerId]);

  useEffect(() => {
    void loadCalendar();
  }, [loadCalendar, refreshSignal]);

  const campaignsByDate = useMemo(() => {
    const map = new Map<string, CalendarCampaignItem[]>();
    for (const c of data?.campaigns ?? []) {
      const list = map.get(c.dateKey) ?? [];
      list.push(c);
      map.set(c.dateKey, list);
    }
    return map;
  }, [data?.campaigns]);

  const tasksByDate = useMemo(() => {
    const map = new Map<string, CalendarMilestoneTask[]>();
    for (const item of data?.milestonesAndTasks ?? []) {
      if (item.type !== 'task') continue;
      let cursor = item.startDate < bounds.from ? bounds.from : item.startDate;
      const end = item.endDate > bounds.to ? bounds.to : item.endDate;
      while (cursor <= end) {
        const list = map.get(cursor) ?? [];
        list.push(item);
        map.set(cursor, list);
        cursor = addDaysToDateKey(cursor, 1);
      }
    }
    return map;
  }, [data?.milestonesAndTasks, bounds.from, bounds.to]);

  const dailyLoadByDate = useMemo(() => {
    const map = new Map<string, { level: 'ok' | 'warning' | 'exceeded'; summary: string }>();
    for (const l of data?.dailyLoad ?? []) {
      if (l.level === 'ok') continue;
      const existing = map.get(l.dateKey);
      const snippet = `${l.channelName}: ${l.totalTargets}/${l.warmupDailyLimit} (${l.ratioPct}%)`;
      if (!existing) {
        map.set(l.dateKey, { level: l.level, summary: snippet });
      } else {
        const nextLevel =
          existing.level === 'exceeded' || l.level === 'exceeded' ? 'exceeded' : 'warning';
        map.set(l.dateKey, { level: nextLevel, summary: `${existing.summary}; ${snippet}` });
      }
    }
    return map;
  }, [data?.dailyLoad]);

  const warningsByDate = useMemo(() => {
    const map = new Map<string, { severity: 'warning' | 'danger'; messages: string[] }>();
    for (const w of data?.frequencyWarnings ?? []) {
      for (const dk of w.affectedDates) {
        const prev = map.get(dk);
        if (!prev) {
          map.set(dk, { severity: w.severity, messages: [w.message] });
        } else {
          map.set(dk, {
            severity: prev.severity === 'danger' || w.severity === 'danger' ? 'danger' : 'warning',
            messages: [...prev.messages, w.message],
          });
        }
      }
    }
    return map;
  }, [data?.frequencyWarnings]);

  const handleNavigate = (dir: -1 | 0 | 1) => {
    if (dir === 0) {
      setAnchorDateKey(formatDateKeyInTz(new Date(), displayTz));
      return;
    }
    if (mode === 'calendar' && granularity === 'week') {
      setAnchorDateKey((prev) => addDaysToDateKey(prev, dir * 7));
    } else {
      setAnchorDateKey((prev) => addMonthsToDateKey(prev, dir));
    }
  };

  const handleQuickSchedule = (dateKey: string) => {
    setQuickAddDateKey(null);
    const defaultIso = buildIsoFromDateKeyAndTime(dateKey, '09:00', displayTz);
    onScheduleOnDate(defaultIso, displayTz);
  };

  const openMilestoneModal = (
    itemType: 'milestone' | 'task',
    dateKey?: string,
    editing?: CalendarMilestoneTask | null,
  ) => {
    setQuickAddDateKey(null);
    setEditingMilestone(editing ?? null);
    setMilestoneModalType(itemType);
    setMilestoneModalDateKey(dateKey ?? todayKey);
    setMilestoneModalOpen(true);
  };

  const handleToggleTaskStatus = async (item: CalendarMilestoneTask) => {
    const nextStatus = item.status === 'done' ? 'pending' : 'done';
    try {
      await apiFetch(`/broadcasts/calendar/items/${encodeURIComponent(item.id)}`, {
        method: 'PATCH',
        body: JSON.stringify({ status: nextStatus }),
      });
      toast(
        nextStatus === 'done' ? `Task "${item.title}" selesai.` : `Task "${item.title}" dibuka kembali.`,
        'success',
      );
      await loadCalendar();
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Gagal memperbarui status task.', 'error');
    }
  };

  const handleDropCampaignOnDate = async (targetDateKey: string, campaignId: string) => {
    setDragCampaignId(null);
    setDragOverDateKey(null);
    const camp = data?.campaigns.find((c) => c.id === campaignId);
    if (!camp) return;
    if (camp.status !== 'draft' && camp.status !== 'scheduled') return;
    if (camp.dateKey === targetDateKey) return;

    const preferredTime = camp.scheduledAt ? camp.timeHHmm : '09:00';
    let targetIso = buildIsoFromDateKeyAndTime(targetDateKey, preferredTime, displayTz);

    // If dropping scheduled campaign onto today and time already passed, bump to next hour
    if (camp.status === 'scheduled' && new Date(targetIso).getTime() <= Date.now()) {
      const bumped = new Date(Date.now() + 60 * 60 * 1000);
      bumped.setMinutes(0, 0, 0);
      const bumpedDateKey = formatDateKeyInTz(bumped, displayTz);
      if (bumpedDateKey !== targetDateKey) {
        toast('Waktu pada tanggal tersebut sudah terlewati. Pilih tanggal lain atau ubah jam di panel detail.', 'error');
        return;
      }
      targetIso = bumped.toISOString();
    }

    try {
      await apiFetch(`/broadcasts/${encodeURIComponent(camp.id)}/reschedule`, {
        method: 'PATCH',
        body: JSON.stringify({
          scheduledAt: targetIso,
          recipientTimezone: displayTz,
          reason: 'Dipindahkan melalui drag-and-drop kalender promo',
        }),
      });
      toast(
        `"${camp.name}" berhasil dijadwalkan ulang ke ${targetDateKey} (${getTzShortLabel(displayTz)}).`,
        'success',
      );
      await loadCalendar();
    } catch (err) {
      toast(
        err instanceof Error ? err.message : 'Gagal memindahkan jadwal kampanye.',
        'error',
      );
    }
  };

  const periodTitle = useMemo(() => {
    if (mode === 'calendar' && granularity === 'week') {
      return `${bounds.from} s.d. ${bounds.to}`;
    }
    return formatMonthTitleId(anchorDateKey);
  }, [mode, granularity, bounds.from, bounds.to, anchorDateKey]);

  const milestones = useMemo(
    () => (data?.milestonesAndTasks ?? []).filter((m) => m.type === 'milestone'),
    [data?.milestonesAndTasks],
  );

  // Chronological grouped agenda entries
  const agendaDates = useMemo(() => {
    const keys = new Set<string>();
    for (const c of data?.campaigns ?? []) keys.add(c.dateKey);
    for (const item of data?.milestonesAndTasks ?? []) {
      let cur = item.startDate < bounds.from ? bounds.from : item.startDate;
      const end = item.endDate > bounds.to ? bounds.to : item.endDate;
      while (cur <= end) {
        keys.add(cur);
        cur = addDaysToDateKey(cur, 1);
      }
    }
    return Array.from(keys).sort((a, b) => a.localeCompare(b));
  }, [data?.campaigns, data?.milestonesAndTasks, bounds.from, bounds.to]);

  const hasWarmupAlerts = (data?.dailyLoad ?? []).some((l) => l.level !== 'ok');
  const freqCount = data?.frequencyWarnings.length ?? 0;

  return (
    <div className="space-y-4">
      {/* Toolbar & Filters */}
      <div className="space-y-3 rounded-xl border border-border bg-card p-4 shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
        <div className="flex flex-wrap items-center justify-between gap-3">
          {/* Navigation + Title */}
          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex items-center overflow-hidden rounded-lg border border-border bg-background">
              <button
                type="button"
                onClick={() => handleNavigate(-1)}
                className="p-2 text-muted-foreground transition hover:bg-muted hover:text-foreground"
                title="Sebelumnya"
              >
                <ChevronLeft className="h-4 w-4" strokeWidth={1.75} />
              </button>
              <button
                type="button"
                onClick={() => handleNavigate(0)}
                className="border-x border-border px-3 py-1.5 text-xs font-semibold text-foreground transition hover:bg-muted"
              >
                Hari Ini
              </button>
              <button
                type="button"
                onClick={() => handleNavigate(1)}
                className="p-2 text-muted-foreground transition hover:bg-muted hover:text-foreground"
                title="Berikutnya"
              >
                <ChevronRight className="h-4 w-4" strokeWidth={1.75} />
              </button>
            </div>

            <h3 className="font-heading text-base font-semibold capitalize text-foreground">
              {periodTitle}
            </h3>

            {mode === 'calendar' && (
              <div className="ml-1 inline-flex rounded-lg border border-border bg-muted/40 p-0.5 text-xs">
                <button
                  type="button"
                  onClick={() => setGranularity('month')}
                  className={`rounded-md px-2.5 py-1 font-medium transition ${
                    granularity === 'month'
                      ? 'bg-card text-foreground shadow-sm'
                      : 'text-muted-foreground hover:text-foreground'
                  }`}
                >
                  Bulan
                </button>
                <button
                  type="button"
                  onClick={() => setGranularity('week')}
                  className={`rounded-md px-2.5 py-1 font-medium transition ${
                    granularity === 'week'
                      ? 'bg-card text-foreground shadow-sm'
                      : 'text-muted-foreground hover:text-foreground'
                  }`}
                >
                  Minggu
                </button>
              </div>
            )}
          </div>

          {/* Timezone Switcher + Actions */}
          <div className="flex flex-wrap items-center gap-2">
            <div
              className="inline-flex rounded-lg border border-border bg-muted/40 p-0.5 text-[11px] font-semibold"
              role="group"
              aria-label="Zona waktu tampilan"
            >
              {INDONESIA_TIMEZONES.map((z) => (
                <button
                  key={z.value}
                  type="button"
                  onClick={() => setDisplayTz(z.value)}
                  className={`rounded-md px-2.5 py-1 transition ${
                    displayTz === z.value
                      ? 'bg-primary text-primary-foreground shadow-sm'
                      : 'text-muted-foreground hover:text-foreground'
                  }`}
                  title={z.label}
                >
                  {z.shortLabel}
                </button>
              ))}
            </div>

            <button
              type="button"
              onClick={() => openMilestoneModal('milestone', todayKey)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-background px-3 py-1.5 text-xs font-semibold text-foreground transition hover:bg-muted"
            >
              <Flag className="h-3.5 w-3.5 text-primary" strokeWidth={1.75} />
              + Milestone / Task
            </button>

            <button
              type="button"
              onClick={() => handleQuickSchedule(todayKey)}
              className="inline-flex items-center gap-1.5 rounded-lg bg-primary px-3 py-1.5 text-xs font-semibold text-primary-foreground transition hover:bg-primary-hover"
            >
              <CalendarPlus className="h-3.5 w-3.5" strokeWidth={1.75} />
              + Jadwalkan Promo
            </button>
          </div>
        </div>

        {/* Filter Row */}
        <div className="flex flex-wrap items-center gap-2 border-t border-border pt-3 text-xs">
          <select
            value={filterChannelId}
            onChange={(e) => setFilterChannelId(e.target.value)}
            className="rounded-lg border border-border bg-background px-2.5 py-1.5 text-xs text-foreground outline-none focus:border-primary"
          >
            <option value="">Semua Nomor (Cloud API &amp; Baileys)</option>
            {(data?.channels ?? []).map((ch) => (
              <option key={ch.id} value={ch.id}>
                {ch.name} ({isCloudApiEngine(ch.engineType) ? 'Cloud API' : 'Baileys'})
              </option>
            ))}
          </select>

          <select
            value={filterStatus}
            onChange={(e) => setFilterStatus(e.target.value)}
            className="rounded-lg border border-border bg-background px-2.5 py-1.5 text-xs text-foreground outline-none focus:border-primary"
          >
            <option value="">Semua Status</option>
            <option value="draft">Draft</option>
            <option value="scheduled">Terjadwal</option>
            <option value="running">Berjalan</option>
            <option value="paused">Dijeda</option>
            <option value="completed">Selesai</option>
            <option value="completed_with_errors">Sebagian Gagal</option>
            <option value="failed">Gagal</option>
          </select>

          <select
            value={filterCampaignTag}
            onChange={(e) => setFilterCampaignTag(e.target.value)}
            className="rounded-lg border border-border bg-background px-2.5 py-1.5 text-xs text-foreground outline-none focus:border-primary"
          >
            <option value="">Semua Campaign Tag</option>
            {(data?.availableTags ?? []).map((tag) => (
              <option key={tag} value={tag}>
                #{tag}
              </option>
            ))}
          </select>

          <select
            value={filterOwnerId}
            onChange={(e) => setFilterOwnerId(e.target.value)}
            className="rounded-lg border border-border bg-background px-2.5 py-1.5 text-xs text-foreground outline-none focus:border-primary"
          >
            <option value="">Semua Owner / Sales</option>
            {(data?.owners ?? []).map((u) => (
              <option key={u.id} value={u.id}>
                {u.fullName}
              </option>
            ))}
          </select>

          {(filterChannelId || filterStatus || filterCampaignTag || filterOwnerId) && (
            <button
              type="button"
              onClick={() => {
                setFilterChannelId('');
                setFilterStatus('');
                setFilterCampaignTag('');
                setFilterOwnerId('');
              }}
              className="text-xs font-medium text-primary hover:underline"
            >
              Reset Filter
            </button>
          )}

          <button
            type="button"
            onClick={() => void loadCalendar()}
            className="ml-auto inline-flex items-center gap-1 rounded-lg border border-border bg-background px-2.5 py-1.5 text-xs font-medium text-muted-foreground transition hover:bg-muted hover:text-foreground"
            title="Muat ulang data kalender"
          >
            <RefreshCw className="h-3.5 w-3.5" strokeWidth={1.75} />
            Refresh
          </button>
        </div>
      </div>

      {/* Guardrail Alerts Strip */}
      {(freqCount > 0 || hasWarmupAlerts) && (
        <div className="flex flex-col gap-2 rounded-xl border border-amber-200 bg-amber-50/80 p-3.5 text-xs text-amber-900">
          {freqCount > 0 && (
            <div className="flex flex-wrap items-start gap-2">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" strokeWidth={1.75} />
              <div className="flex-1">
                <p className="font-semibold">
                  Peringatan Frequency Cap Anti-Spam ({freqCount} segmen terdeteksi)
                </p>
                <ul className="mt-1 space-y-0.5 text-[11px]">
                  {data!.frequencyWarnings.slice(0, 3).map((w, idx) => (
                    <li key={idx}>• {w.message}</li>
                  ))}
                  {freqCount > 3 && (
                    <li className="font-medium">
                      • +{freqCount - 3} peringatan segmen lainnya — klik tanggal bertanda peringatan untuk detail.
                    </li>
                  )}
                </ul>
              </div>
            </div>
          )}
          {hasWarmupAlerts && (
            <div className="flex items-start gap-2">
              <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-rose-600" strokeWidth={1.75} />
              <p className="text-[11px]">
                <strong>Batas Aman Harian (Warm-up):</strong> Beberapa tanggal mendekati atau melebihi kapasitas harian nomor pengirim. Periksa badge peringatan pada tanggal terkait.
              </p>
            </div>
          )}
        </div>
      )}

      {/* Body States */}
      {loading ? (
        <SectionSkeleton variant="cards" rows={2} />
      ) : error ? (
        <div className="rounded-xl border border-rose-200 bg-rose-50 p-6 text-rose-800">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h4 className="text-sm font-semibold">Gagal Memuat Kalender Promo</h4>
              <p className="mt-0.5 text-xs text-rose-700">{error}</p>
            </div>
            <button
              type="button"
              onClick={() => void loadCalendar()}
              className="inline-flex items-center gap-1.5 rounded-lg bg-primary px-3.5 py-2 text-xs font-semibold text-primary-foreground hover:bg-primary-hover"
            >
              <RefreshCw className="h-3.5 w-3.5" strokeWidth={1.75} />
              Coba Lagi
            </button>
          </div>
        </div>
      ) : mode === 'chronological' ? (
        /* Chronological Agenda List */
        agendaDates.length === 0 ? (
          <div className="rounded-xl border border-border bg-card p-6">
            <EmptyState
              icon={CalendarIcon}
              title="Belum ada jadwal promo pada periode ini"
              description="Tambahkan kampanye broadcast terjadwal, milestone periode promo, atau task persiapan materi."
              actionLabel="Jadwalkan Promo"
              onAction={() => handleQuickSchedule(todayKey)}
            />
          </div>
        ) : (
          <div className="space-y-4">
            {agendaDates.map((dateKey) => {
              const dayCampaigns = campaignsByDate.get(dateKey) ?? [];
              const dayMilestones = (data?.milestonesAndTasks ?? []).filter(
                (m) => m.startDate <= dateKey && m.endDate >= dateKey,
              );
              const loadWarn = dailyLoadByDate.get(dateKey);
              const freqWarn = warningsByDate.get(dateKey);
              const isToday = dateKey === todayKey;

              return (
                <div
                  key={dateKey}
                  className={`rounded-xl border bg-card p-4 shadow-[0_1px_2px_rgba(15,23,42,0.04)] ${
                    isToday ? 'border-primary/40 ring-1 ring-primary/15' : 'border-border'
                  }`}
                >
                  <div className="mb-3 flex flex-wrap items-center justify-between gap-2 border-b border-border pb-2.5">
                    <button
                      type="button"
                      onClick={() => setSelectedDayKey(dateKey)}
                      className="flex items-center gap-2 text-left hover:underline"
                    >
                      <span className="font-heading text-sm font-semibold text-foreground">
                        {formatLongDateId(dateKey)}
                      </span>
                      {isToday && (
                        <span className="rounded-full bg-primary px-2 py-0.5 text-[10px] font-semibold text-primary-foreground">
                          Hari Ini
                        </span>
                      )}
                    </button>
                    <div className="flex flex-wrap items-center gap-1.5">
                      {loadWarn && (
                        <span
                          title={loadWarn.summary}
                          className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                            loadWarn.level === 'exceeded'
                              ? 'bg-rose-50 text-rose-700 ring-1 ring-rose-600/15'
                              : 'bg-amber-50 text-amber-700 ring-1 ring-amber-600/15'
                          }`}
                        >
                          <ShieldAlert className="h-3 w-3" strokeWidth={1.75} />
                          Batas Harian
                        </span>
                      )}
                      {freqWarn && (
                        <span
                          title={freqWarn.messages.join(' | ')}
                          className="inline-flex items-center gap-1 rounded-full bg-amber-50 px-2 py-0.5 text-[10px] font-semibold text-amber-700 ring-1 ring-amber-600/15"
                        >
                          <AlertTriangle className="h-3 w-3" strokeWidth={1.75} />
                          Anti-Spam
                        </span>
                      )}
                      <button
                        type="button"
                        onClick={() => setSelectedDayKey(dateKey)}
                        className="rounded-md border border-border bg-background px-2 py-1 text-[11px] font-medium text-foreground hover:bg-muted"
                      >
                        Buka Panel Hari
                      </button>
                    </div>
                  </div>

                  <div className="space-y-2">
                    {dayMilestones.map((m) => {
                      const col = getMilestoneColor(m.colorToken);
                      return (
                        <div
                          key={m.id}
                          className={`flex flex-wrap items-center justify-between gap-2 rounded-lg px-3 py-1.5 text-xs ${col.bar}`}
                        >
                          <div className="flex items-center gap-2">
                            {m.type === 'task' ? (
                              <button
                                type="button"
                                onClick={() => void handleToggleTaskStatus(m)}
                                title="Ubah status task"
                              >
                                {m.status === 'done' ? (
                                  <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" strokeWidth={1.75} />
                                ) : (
                                  <Circle className="h-3.5 w-3.5" strokeWidth={1.75} />
                                )}
                              </button>
                            ) : (
                              <Flag className="h-3.5 w-3.5" strokeWidth={1.75} />
                            )}
                            <span
                              className={`font-semibold ${
                                m.status === 'done' ? 'line-through opacity-75' : ''
                              }`}
                            >
                              {m.title}
                            </span>
                            {m.campaignTag && (
                              <span className="text-[10px] opacity-80">#{m.campaignTag}</span>
                            )}
                          </div>
                          <button
                            type="button"
                            onClick={() => openMilestoneModal(m.type, m.startDate, m)}
                            className="text-[11px] font-medium underline-offset-2 hover:underline"
                          >
                            Edit
                          </button>
                        </div>
                      );
                    })}

                    {dayCampaigns.map((c) => {
                      const st = getStatusMeta(c.status);
                      const cloud = isCloudApiEngine(c.channel?.engineType);
                      return (
                        <button
                          key={c.id}
                          type="button"
                          onClick={() => setSelectedCampaign(c)}
                          className="flex w-full flex-wrap items-center justify-between gap-3 rounded-lg border border-border bg-background p-3 text-left transition hover:border-primary/40 hover:bg-muted/30"
                        >
                          <div className="flex min-w-0 items-center gap-3">
                            <span className="w-16 shrink-0 rounded-md bg-muted px-2 py-1 text-center text-xs font-semibold tabular-nums text-foreground">
                              {c.timeHHmm}
                            </span>
                            <div className="min-w-0">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <span className={`h-2 w-2 rounded-full ${st.dotClass}`} />
                                <span className="truncate text-sm font-semibold text-foreground">
                                  {c.name}
                                </span>
                                {c.campaignTag && (
                                  <span className="rounded bg-accent px-1.5 py-0.5 text-[10px] font-medium text-primary">
                                    #{c.campaignTag}
                                  </span>
                                )}
                              </div>
                              <div className="mt-0.5 flex flex-wrap items-center gap-2 text-[11px] text-muted-foreground">
                                <span>{st.label}</span>
                                {c.channel && (
                                  <span>
                                    • {cloud ? 'Cloud API' : 'Baileys'} ({c.channel.name})
                                  </span>
                                )}
                                {c.owner && (
                                  <span className="inline-flex items-center gap-0.5">
                                    • <User className="h-3 w-3" strokeWidth={1.75} />
                                    {c.owner.fullName}
                                  </span>
                                )}
                              </div>
                            </div>
                          </div>
                          <div className="text-right">
                            <p className="text-xs font-semibold tabular-nums text-foreground">
                              {c.sentCount}/{c.totalTargets}
                            </p>
                            <p className="text-[10px] tabular-nums text-muted-foreground">
                              {c.ctaClicksCount} klik CTA
                            </p>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </div>
        )
      ) : (
        /* Calendar Grid (Month & Week) with Multi-Day Milestone Banners */
        <div className="overflow-x-auto rounded-xl border border-border bg-card shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
          <div className="min-w-[840px]">
            {/* Weekday header */}
            <div className="grid grid-cols-7 border-b border-border bg-muted/40">
              {WEEKDAY_LABELS.map((dayLabel) => (
                <div
                  key={dayLabel}
                  className="border-r border-border px-2.5 py-2 text-center text-xs font-semibold text-muted-foreground last:border-r-0"
                >
                  {dayLabel}
                </div>
              ))}
            </div>

            {/* Weeks */}
            {bounds.weeks.map((weekDays, wIdx) => {
              const weekStart = weekDays[0];
              const weekEnd = weekDays[6];
              const weekMilestones = milestones.filter(
                (m) => m.startDate <= weekEnd && m.endDate >= weekStart,
              );

              return (
                <div key={wIdx} className="border-b border-border last:border-b-0">
                  {/* Horizontal Multi-Day Milestone Banners */}
                  {weekMilestones.length > 0 && (
                    <div className="space-y-1 border-b border-border/60 bg-muted/15 px-1 py-1">
                      {weekMilestones.slice(0, 3).map((ms) => {
                        const clampedStart = ms.startDate < weekStart ? weekStart : ms.startDate;
                        const clampedEnd = ms.endDate > weekEnd ? weekEnd : ms.endDate;
                        const startCol = weekDays.indexOf(clampedStart) + 1;
                        const endCol = weekDays.indexOf(clampedEnd) + 1;
                        const span = Math.max(1, endCol - startCol + 1);
                        const col = getMilestoneColor(ms.colorToken);

                        return (
                          <div key={ms.id} className="grid grid-cols-7 gap-1">
                            <button
                              type="button"
                              onClick={() => openMilestoneModal('milestone', ms.startDate, ms)}
                              style={{ gridColumn: `${startCol} / span ${span}` }}
                              className={`flex items-center gap-1.5 truncate rounded-md px-2 py-0.5 text-left text-[11px] font-semibold transition hover:opacity-90 ${col.bar}`}
                              title={`${ms.title} (${ms.startDate} s.d. ${ms.endDate})`}
                            >
                              <Flag className="h-3 w-3 shrink-0" strokeWidth={1.75} />
                              <span className="truncate">{ms.title}</span>
                              {ms.campaignTag && (
                                <span className="hidden truncate text-[10px] opacity-75 sm:inline">
                                  #{ms.campaignTag}
                                </span>
                              )}
                            </button>
                          </div>
                        );
                      })}
                    </div>
                  )}

                  {/* 7 Day Cells */}
                  <div className="grid grid-cols-7">
                    {weekDays.map((dateKey) => {
                      const [, mStr, dStr] = dateKey.split('-');
                      const isOtherMonth =
                        granularity === 'month' &&
                        bounds.monthIndex >= 0 &&
                        Number(mStr) - 1 !== bounds.monthIndex;
                      const isToday = dateKey === todayKey;
                      const isDropTarget = dragOverDateKey === dateKey;
                      const dayCampaigns = campaignsByDate.get(dateKey) ?? [];
                      const dayTasks = tasksByDate.get(dateKey) ?? [];
                      const loadWarn = dailyLoadByDate.get(dateKey);
                      const freqWarn = warningsByDate.get(dateKey);
                      const maxVisible = granularity === 'week' ? 8 : 3;

                      return (
                        <div
                          key={dateKey}
                          onDragOver={(e) => {
                            if (!dragCampaignId) return;
                            e.preventDefault();
                            if (dragOverDateKey !== dateKey) setDragOverDateKey(dateKey);
                          }}
                          onDragLeave={() => {
                            if (dragOverDateKey === dateKey) setDragOverDateKey(null);
                          }}
                          onDrop={(e) => {
                            e.preventDefault();
                            const cid =
                              e.dataTransfer.getData('text/plain') || dragCampaignId || '';
                            if (cid) void handleDropCampaignOnDate(dateKey, cid);
                          }}
                          className={`group relative flex flex-col border-r border-border p-1.5 transition last:border-r-0 ${
                            granularity === 'week' ? 'min-h-[260px]' : 'min-h-[128px]'
                          } ${
                            isDropTarget
                              ? 'bg-primary/10 ring-2 ring-inset ring-primary'
                              : isOtherMonth
                                ? 'bg-muted/30'
                                : 'bg-card'
                          }`}
                        >
                          {/* Date Header */}
                          <div className="mb-1 flex items-center justify-between gap-1">
                            <button
                              type="button"
                              onClick={() => setSelectedDayKey(dateKey)}
                              className={`inline-flex h-6 min-w-[24px] items-center justify-center rounded-full px-1 text-xs font-semibold tabular-nums transition ${
                                isToday
                                  ? 'bg-primary text-primary-foreground'
                                  : isOtherMonth
                                    ? 'text-muted-foreground/70 hover:bg-muted'
                                    : 'text-foreground hover:bg-muted'
                              }`}
                              title="Buka panel detail tanggal"
                            >
                              {Number(dStr)}
                            </button>

                            <div className="flex items-center gap-0.5">
                              {loadWarn && (
                                <span
                                  title={`Batas Harian: ${loadWarn.summary}`}
                                  className={`rounded p-0.5 ${
                                    loadWarn.level === 'exceeded'
                                      ? 'text-rose-600'
                                      : 'text-amber-600'
                                  }`}
                                >
                                  <ShieldAlert className="h-3.5 w-3.5" strokeWidth={1.75} />
                                </span>
                              )}
                              {freqWarn && (
                                <span
                                  title={freqWarn.messages.join(' | ')}
                                  className={`rounded p-0.5 ${
                                    freqWarn.severity === 'danger'
                                      ? 'text-rose-600'
                                      : 'text-amber-600'
                                  }`}
                                >
                                  <AlertTriangle className="h-3.5 w-3.5" strokeWidth={1.75} />
                                </span>
                              )}
                              <div className="relative">
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    setQuickAddDateKey((prev) =>
                                      prev === dateKey ? null : dateKey,
                                    );
                                  }}
                                  className="rounded p-0.5 text-muted-foreground opacity-0 transition hover:bg-muted hover:text-foreground group-hover:opacity-100 focus:opacity-100"
                                  title="Tambah promo / task pada tanggal ini"
                                >
                                  <Plus className="h-3.5 w-3.5" strokeWidth={1.75} />
                                </button>
                                {quickAddDateKey === dateKey && (
                                  <div
                                    className="absolute right-0 top-6 z-30 w-44 rounded-lg border border-border bg-card p-1 shadow-xl"
                                    onClick={(e) => e.stopPropagation()}
                                  >
                                    <button
                                      type="button"
                                      onClick={() => handleQuickSchedule(dateKey)}
                                      className="flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-left text-xs font-medium text-foreground hover:bg-muted"
                                    >
                                      <CalendarPlus className="h-3.5 w-3.5 text-primary" strokeWidth={1.75} />
                                      Jadwalkan Promo
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => openMilestoneModal('task', dateKey)}
                                      className="flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-left text-xs font-medium text-foreground hover:bg-muted"
                                    >
                                      <Plus className="h-3.5 w-3.5 text-emerald-600" strokeWidth={1.75} />
                                      Tambah Task
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => openMilestoneModal('milestone', dateKey)}
                                      className="flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-left text-xs font-medium text-foreground hover:bg-muted"
                                    >
                                      <Flag className="h-3.5 w-3.5 text-sky-600" strokeWidth={1.75} />
                                      Tambah Milestone
                                    </button>
                                  </div>
                                )}
                              </div>
                            </div>
                          </div>

                          {/* Events */}
                          <div className="flex-1 space-y-1">
                            {dayCampaigns.slice(0, maxVisible).map((camp) => {
                              const st = getStatusMeta(camp.status);
                              const cloud = isCloudApiEngine(camp.channel?.engineType);
                              const draggable =
                                camp.status === 'draft' || camp.status === 'scheduled';
                              return (
                                <button
                                  key={camp.id}
                                  type="button"
                                  draggable={draggable}
                                  onDragStart={(e) => {
                                    if (!draggable) return;
                                    setDragCampaignId(camp.id);
                                    e.dataTransfer.setData('text/plain', camp.id);
                                    e.dataTransfer.effectAllowed = 'move';
                                  }}
                                  onDragEnd={() => {
                                    setDragCampaignId(null);
                                    setDragOverDateKey(null);
                                  }}
                                  onClick={() => setSelectedCampaign(camp)}
                                  className={`w-full rounded-lg border border-border bg-background/90 p-1.5 text-left transition hover:border-primary/50 hover:bg-accent/40 ${
                                    draggable ? 'cursor-grab active:cursor-grabbing' : ''
                                  } ${dragCampaignId === camp.id ? 'opacity-50' : ''}`}
                                >
                                  <div className="flex items-center justify-between gap-1">
                                    <div className="flex min-w-0 items-center gap-1">
                                      {draggable && (
                                        <GripVertical className="h-2.5 w-2.5 shrink-0 text-muted-foreground/60" strokeWidth={1.75} />
                                      )}
                                      <span className={`h-1.5 w-1.5 shrink-0 rounded-full ${st.dotClass}`} />
                                      <span className="text-[10px] font-semibold tabular-nums text-muted-foreground">
                                        {camp.timeHHmm}
                                      </span>
                                    </div>
                                    <span
                                      className={`shrink-0 rounded px-1 py-0.2 text-[9px] font-semibold ${
                                        cloud
                                          ? 'bg-sky-50 text-sky-700'
                                          : 'bg-muted text-muted-foreground'
                                      }`}
                                    >
                                      {cloud ? 'Cloud' : 'QR'}
                                    </span>
                                  </div>
                                  <p className="mt-0.5 truncate text-[11px] font-semibold text-foreground">
                                    {camp.name}
                                  </p>
                                  <div className="mt-0.5 flex items-center justify-between text-[10px] tabular-nums text-muted-foreground">
                                    <span>
                                      {camp.sentCount}/{camp.totalTargets}
                                    </span>
                                    {camp.campaignTag && (
                                      <span className="max-w-[68px] truncate text-primary">
                                        #{camp.campaignTag}
                                      </span>
                                    )}
                                  </div>
                                </button>
                              );
                            })}

                            {/* Compact Tasks */}
                            {dayTasks.slice(0, granularity === 'week' ? 4 : 1).map((task) => {
                              const col = getMilestoneColor(task.colorToken);
                              return (
                                <button
                                  key={task.id}
                                  type="button"
                                  onClick={() => openMilestoneModal('task', task.startDate, task)}
                                  className={`flex w-full items-center gap-1 truncate rounded-md px-1.5 py-0.5 text-left text-[10px] font-medium ${col.bar} ${
                                    task.status === 'done' ? 'line-through opacity-60' : ''
                                  }`}
                                >
                                  {task.status === 'done' ? (
                                    <CheckCircle2 className="h-2.5 w-2.5 shrink-0" strokeWidth={1.75} />
                                  ) : (
                                    <Circle className="h-2.5 w-2.5 shrink-0" strokeWidth={1.75} />
                                  )}
                                  <span className="truncate">{task.title}</span>
                                </button>
                              );
                            })}

                            {dayCampaigns.length > maxVisible && (
                              <button
                                type="button"
                                onClick={() => setSelectedDayKey(dateKey)}
                                className="w-full rounded-md bg-muted/60 px-1.5 py-0.5 text-center text-[10px] font-semibold tabular-nums text-muted-foreground hover:bg-muted hover:text-foreground"
                              >
                                +{dayCampaigns.length - maxVisible} lainnya
                              </button>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Day Detail Panel */}
      <CalendarDayPanel
        open={Boolean(selectedDayKey)}
        dateKey={selectedDayKey}
        displayTz={displayTz}
        campaigns={data?.campaigns ?? []}
        dailyLoad={data?.dailyLoad ?? []}
        frequencyWarnings={data?.frequencyWarnings ?? []}
        milestonesAndTasks={data?.milestonesAndTasks ?? []}
        onClose={() => setSelectedDayKey(null)}
        onSelectCampaign={(camp) => {
          setSelectedDayKey(null);
          setSelectedCampaign(camp);
        }}
        onScheduleOnDate={(dk) => {
          setSelectedDayKey(null);
          handleQuickSchedule(dk);
        }}
        onAddMilestoneOrTask={(dk, type) => {
          openMilestoneModal(type, dk);
        }}
        onEditMilestoneOrTask={(item) => {
          openMilestoneModal(item.type, item.startDate, item);
        }}
        onToggleTaskStatus={(item) => void handleToggleTaskStatus(item)}
      />

      {/* Campaign Detail Drawer */}
      <CalendarCampaignDrawer
        campaign={selectedCampaign}
        displayTz={displayTz}
        onClose={() => setSelectedCampaign(null)}
        onEditCampaign={(id) => onEditCampaign(id)}
        onOpenReport={(id) => onOpenReport(id)}
        onRetryFailed={(camp) => onRetryFailed(camp.id, camp.name, camp.failedCount)}
        onRescheduled={() => void loadCalendar()}
      />

      {/* Milestone / Task Modal */}
      <CalendarMilestoneModal
        open={milestoneModalOpen}
        editingItem={editingMilestone}
        defaultType={milestoneModalType}
        defaultDateKey={milestoneModalDateKey}
        owners={data?.owners ?? []}
        availableTags={data?.availableTags ?? []}
        onClose={() => {
          setMilestoneModalOpen(false);
          setEditingMilestone(null);
        }}
        onSaved={() => void loadCalendar()}
      />
    </div>
  );
}
