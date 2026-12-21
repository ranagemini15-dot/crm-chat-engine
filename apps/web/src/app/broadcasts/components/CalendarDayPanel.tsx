'use client';

import {
  AlertTriangle,
  CalendarPlus,
  CheckCircle2,
  Circle,
  Clock,
  Flag,
  MessageSquare,
  MousePointerClick,
  Pencil,
  Plus,
  Send,
  ShieldAlert,
} from 'lucide-react';
import { DetailDrawer } from '@/components/shared';
import {
  formatLongDateId,
  getMilestoneColor,
  getStatusMeta,
  getTzShortLabel,
  isCloudApiEngine,
  type CalendarCampaignItem,
  type CalendarMilestoneTask,
  type DailyLoadItem,
  type DisplayTimezone,
  type FrequencyWarningItem,
} from './calendar-types';

interface CalendarDayPanelProps {
  open: boolean;
  dateKey: string | null;
  displayTz: DisplayTimezone;
  campaigns: CalendarCampaignItem[];
  dailyLoad: DailyLoadItem[];
  frequencyWarnings: FrequencyWarningItem[];
  milestonesAndTasks: CalendarMilestoneTask[];
  onClose: () => void;
  onSelectCampaign: (campaign: CalendarCampaignItem) => void;
  onScheduleOnDate: (dateKey: string) => void;
  onAddMilestoneOrTask: (dateKey: string, type: 'milestone' | 'task') => void;
  onEditMilestoneOrTask: (item: CalendarMilestoneTask) => void;
  onToggleTaskStatus: (item: CalendarMilestoneTask) => void;
}

export function CalendarDayPanel({
  open,
  dateKey,
  displayTz,
  campaigns,
  dailyLoad,
  frequencyWarnings,
  milestonesAndTasks,
  onClose,
  onSelectCampaign,
  onScheduleOnDate,
  onAddMilestoneOrTask,
  onEditMilestoneOrTask,
  onToggleTaskStatus,
}: CalendarDayPanelProps) {
  if (!dateKey) return null;

  const dayCampaigns = [...campaigns]
    .filter((c) => c.dateKey === dateKey)
    .sort((a, b) => a.effectiveAt.localeCompare(b.effectiveAt));

  const dayLoads = dailyLoad.filter((l) => l.dateKey === dateKey);
  const dayWarnings = frequencyWarnings.filter((w) => w.affectedDates.includes(dateKey));
  const dayItems = milestonesAndTasks.filter(
    (m) => m.startDate <= dateKey && m.endDate >= dateKey,
  );

  const totalTargets = dayCampaigns.reduce((acc, c) => acc + c.totalTargets, 0);
  const totalSent = dayCampaigns.reduce((acc, c) => acc + c.sentCount, 0);
  const totalClicks = dayCampaigns.reduce((acc, c) => acc + c.ctaClicksCount, 0);
  const totalReplies = dayCampaigns.reduce((acc, c) => acc + c.repliedCount, 0);

  return (
    <DetailDrawer
      open={open}
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
      title={formatLongDateId(dateKey)}
      description={`Agenda pengiriman & persiapan materi • Zona waktu ${getTzShortLabel(displayTz)}`}
      className="max-w-lg"
      footer={
        <div className="flex flex-wrap items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => onAddMilestoneOrTask(dateKey, 'task')}
            className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-background px-3 py-2 text-xs font-semibold text-foreground transition hover:bg-muted"
          >
            <Plus className="h-3.5 w-3.5" strokeWidth={1.75} />
            Tambah Task
          </button>
          <button
            type="button"
            onClick={() => onScheduleOnDate(dateKey)}
            className="inline-flex items-center gap-1.5 rounded-lg bg-primary px-3.5 py-2 text-xs font-semibold text-primary-foreground transition hover:bg-primary-hover"
          >
            <CalendarPlus className="h-3.5 w-3.5" strokeWidth={1.75} />
            Jadwalkan Promo Tanggal Ini
          </button>
        </div>
      }
    >
      <div className="space-y-5">
        {/* Ringkasan KPI Harian */}
        <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
          <div className="rounded-xl border border-border bg-muted/30 p-3">
            <div className="flex items-center gap-1 text-[11px] text-muted-foreground">
              <Send className="h-3 w-3" strokeWidth={1.75} />
              Target
            </div>
            <p className="mt-1 font-heading text-lg font-bold tabular-nums text-foreground">
              {totalTargets.toLocaleString('id-ID')}
            </p>
          </div>
          <div className="rounded-xl border border-border bg-muted/30 p-3">
            <div className="flex items-center gap-1 text-[11px] text-muted-foreground">
              <CheckCircle2 className="h-3 w-3 text-emerald-600" strokeWidth={1.75} />
              Terkirim
            </div>
            <p className="mt-1 font-heading text-lg font-bold tabular-nums text-emerald-700">
              {totalSent.toLocaleString('id-ID')}
            </p>
          </div>
          <div className="rounded-xl border border-border bg-muted/30 p-3">
            <div className="flex items-center gap-1 text-[11px] text-muted-foreground">
              <MousePointerClick className="h-3 w-3 text-sky-600" strokeWidth={1.75} />
              Klik CTA
            </div>
            <p className="mt-1 font-heading text-lg font-bold tabular-nums text-sky-700">
              {totalClicks.toLocaleString('id-ID')}
            </p>
          </div>
          <div className="rounded-xl border border-border bg-muted/30 p-3">
            <div className="flex items-center gap-1 text-[11px] text-muted-foreground">
              <MessageSquare className="h-3 w-3 text-primary" strokeWidth={1.75} />
              Balasan
            </div>
            <p className="mt-1 font-heading text-lg font-bold tabular-nums text-foreground">
              {totalReplies.toLocaleString('id-ID')}
            </p>
          </div>
        </div>

        {/* Peringatan Warm-up & Frequency Cap */}
        {(dayLoads.some((l) => l.level !== 'ok') || dayWarnings.length > 0) && (
          <div className="space-y-2">
            {dayLoads
              .filter((l) => l.level !== 'ok')
              .map((l) => (
                <div
                  key={`${l.dateKey}-${l.channelId}`}
                  className={`flex items-start gap-2.5 rounded-xl border p-3 text-xs ${
                    l.level === 'exceeded'
                      ? 'border-rose-200 bg-rose-50 text-rose-800'
                      : 'border-amber-200 bg-amber-50 text-amber-800'
                  }`}
                >
                  <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" strokeWidth={1.75} />
                  <div>
                    <p className="font-semibold">
                      Batas Aman Harian {l.level === 'exceeded' ? 'Terlampaui' : 'Mendekati Penuh'}:{' '}
                      {l.channelName}
                    </p>
                    <p className="mt-0.5 tabular-nums opacity-90">
                      {l.totalTargets.toLocaleString('id-ID')} /{' '}
                      {l.warmupDailyLimit.toLocaleString('id-ID')} target ({l.ratioPct}%)
                    </p>
                  </div>
                </div>
              ))}
            {dayWarnings.map((w, idx) => (
              <div
                key={`${w.tag}-${idx}`}
                className={`flex items-start gap-2.5 rounded-xl border p-3 text-xs ${
                  w.severity === 'danger'
                    ? 'border-rose-200 bg-rose-50 text-rose-800'
                    : 'border-amber-200 bg-amber-50 text-amber-800'
                }`}
              >
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" strokeWidth={1.75} />
                <div>
                  <p className="font-semibold">Peringatan Anti-Spam (Frequency Cap)</p>
                  <p className="mt-0.5 opacity-90">{w.message}</p>
                </div>
              </div>
            ))}
          </div>
        )}

        {/* Antrean Pengiriman Jam-per-Jam */}
        <div>
          <div className="mb-2.5 flex items-center justify-between">
            <h4 className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
              <Clock className="h-3.5 w-3.5" strokeWidth={1.75} />
              Antrean Pengiriman ({dayCampaigns.length})
            </h4>
            <span className="text-[11px] font-medium text-muted-foreground">
              {getTzShortLabel(displayTz)}
            </span>
          </div>

          {dayCampaigns.length === 0 ? (
            <div className="rounded-xl border border-dashed border-border bg-muted/20 p-5 text-center text-xs text-muted-foreground">
              Belum ada promo broadcast yang dijadwalkan pada tanggal ini.
            </div>
          ) : (
            <div className="space-y-2">
              {dayCampaigns.map((camp) => {
                const st = getStatusMeta(camp.status);
                const cloud = isCloudApiEngine(camp.channel?.engineType);
                const pct =
                  camp.totalTargets > 0
                    ? Math.min(100, Math.round((camp.sentCount / camp.totalTargets) * 100))
                    : 0;
                return (
                  <button
                    key={camp.id}
                    type="button"
                    onClick={() => onSelectCampaign(camp)}
                    className="w-full rounded-xl border border-border bg-card p-3 text-left transition hover:border-primary/40 hover:bg-muted/30"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="rounded-md bg-muted px-1.5 py-0.5 text-[11px] font-semibold tabular-nums text-foreground">
                            {camp.timeHHmm} {getTzShortLabel(displayTz)}
                          </span>
                          <span
                            className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-medium ${st.badgeClass}`}
                          >
                            <span className={`h-1.5 w-1.5 rounded-full ${st.dotClass}`} />
                            {st.label}
                          </span>
                          {camp.channel && (
                            <span
                              className={`rounded-full px-2 py-0.5 text-[10px] font-medium ${
                                cloud
                                  ? 'bg-sky-50 text-sky-700 ring-1 ring-sky-600/15'
                                  : 'bg-muted text-muted-foreground ring-1 ring-border'
                              }`}
                            >
                              {cloud ? 'Cloud API' : 'Baileys'}
                            </span>
                          )}
                        </div>
                        <p className="mt-1.5 truncate text-sm font-semibold text-foreground">
                          {camp.name}
                        </p>
                        <div className="mt-1 flex flex-wrap items-center gap-2 text-[11px] text-muted-foreground">
                          <span className="tabular-nums">
                            {camp.sentCount}/{camp.totalTargets} terkirim
                          </span>
                          {camp.ctaClicksCount > 0 && (
                            <span className="tabular-nums text-sky-700">
                              • {camp.ctaClicksCount} klik CTA
                            </span>
                          )}
                          {camp.campaignTag && (
                            <span className="rounded bg-accent px-1.5 py-0.5 text-[10px] font-medium text-primary">
                              #{camp.campaignTag}
                            </span>
                          )}
                        </div>
                      </div>
                    </div>
                    <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-muted">
                      <div
                        className="h-full rounded-full bg-primary transition-all"
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {/* Milestone & Task Persiapan */}
        <div>
          <div className="mb-2.5 flex items-center justify-between">
            <h4 className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
              <Flag className="h-3.5 w-3.5" strokeWidth={1.75} />
              Milestone &amp; Task ({dayItems.length})
            </h4>
            <button
              type="button"
              onClick={() => onAddMilestoneOrTask(dateKey, 'milestone')}
              className="text-[11px] font-semibold text-primary hover:underline"
            >
              + Milestone
            </button>
          </div>

          {dayItems.length === 0 ? (
            <div className="rounded-xl border border-dashed border-border bg-muted/20 p-4 text-center text-xs text-muted-foreground">
              Belum ada milestone atau task persiapan pada hari ini.
            </div>
          ) : (
            <div className="space-y-2">
              {dayItems.map((item) => {
                const color = getMilestoneColor(item.colorToken);
                const isDone = item.status === 'done';
                return (
                  <div
                    key={item.id}
                    className="flex items-start gap-2.5 rounded-xl border border-border bg-card p-3"
                  >
                    <button
                      type="button"
                      onClick={() => onToggleTaskStatus(item)}
                      className="mt-0.5 shrink-0 text-muted-foreground transition hover:text-primary"
                      title={isDone ? 'Tandai belum selesai' : 'Tandai selesai'}
                    >
                      {isDone ? (
                        <CheckCircle2 className="h-4 w-4 text-emerald-600" strokeWidth={1.75} />
                      ) : (
                        <Circle className="h-4 w-4" strokeWidth={1.75} />
                      )}
                    </button>
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span
                          className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${color.bar}`}
                        >
                          {item.type === 'milestone' ? 'Milestone' : 'Task'}
                        </span>
                        {item.campaignTag && (
                          <span className="text-[10px] font-medium text-muted-foreground">
                            #{item.campaignTag}
                          </span>
                        )}
                      </div>
                      <p
                        className={`mt-1 text-xs font-semibold ${
                          isDone ? 'text-muted-foreground line-through' : 'text-foreground'
                        }`}
                      >
                        {item.title}
                      </p>
                      {item.description && (
                        <p className="mt-0.5 text-[11px] text-muted-foreground">
                          {item.description}
                        </p>
                      )}
                      <p className="mt-1 text-[10px] tabular-nums text-muted-foreground">
                        {item.startDate === item.endDate
                          ? item.startDate
                          : `${item.startDate} s.d. ${item.endDate}`}
                        {item.ownerName ? ` • PIC: ${item.ownerName}` : ''}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => onEditMilestoneOrTask(item)}
                      className="rounded-lg p-1.5 text-muted-foreground transition hover:bg-muted hover:text-foreground"
                      title="Edit item"
                    >
                      <Pencil className="h-3.5 w-3.5" strokeWidth={1.75} />
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </DetailDrawer>
  );
}
