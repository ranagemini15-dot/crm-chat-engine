'use client';

import { Calendar, Clock, Download, RefreshCw, Settings2 } from 'lucide-react';
import { StatusBadge } from '@/components/shared';
import type { ReportFilterOptions, ReportOverview } from '../types';

export function ReportsFilterBar({
  preset,
  onPresetChange,
  customFrom,
  customTo,
  onCustomFromChange,
  onCustomToChange,
  channelId,
  onChannelChange,
  supervisorId,
  onSupervisorChange,
  filters,
  overview,
  refreshing,
  onRefresh,
  onOpenSlaConfig,
  onOpenExport,
}: {
  preset: '7' | '30' | '90' | 'custom';
  onPresetChange: (p: '7' | '30' | '90' | 'custom') => void;
  customFrom: string;
  customTo: string;
  onCustomFromChange: (val: string) => void;
  onCustomToChange: (val: string) => void;
  channelId: string;
  onChannelChange: (val: string) => void;
  supervisorId: string;
  onSupervisorChange: (val: string) => void;
  filters: ReportFilterOptions | null;
  overview: ReportOverview | null;
  refreshing: boolean;
  onRefresh: () => void;
  onOpenSlaConfig: () => void;
  onOpenExport: () => void;
}) {
  const canEditSla = Boolean(overview?.accessScope.canEditSla ?? filters?.accessScope.canEditSla);
  const showTeamFilter =
    (overview?.accessScope.scope ?? filters?.accessScope.scope) === 'tenant' &&
    (filters?.supervisors.length ?? 0) > 0;

  return (
    <div className="space-y-3 rounded-xl border border-slate-200/80 bg-white p-4 shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-lg border border-slate-200/80 bg-slate-50 p-0.5">
            {(
              [
                { id: '7', label: '7 Hari' },
                { id: '30', label: '30 Hari' },
                { id: '90', label: '90 Hari' },
                { id: 'custom', label: 'Kustom' },
              ] as const
            ).map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => onPresetChange(item.id)}
                className={`rounded-md px-3 py-1.5 text-xs font-semibold transition ${
                  preset === item.id
                    ? 'bg-primary text-primary-foreground shadow-sm'
                    : 'text-slate-600 hover:bg-white hover:text-slate-900'
                }`}
              >
                {item.label}
              </button>
            ))}
          </div>

          {preset === 'custom' && (
            <div className="flex items-center gap-1.5 rounded-lg border border-slate-200/80 bg-white px-2 py-1">
              <Calendar className="h-3.5 w-3.5 text-slate-400" strokeWidth={1.75} />
              <input
                type="date"
                value={customFrom}
                onChange={(e) => onCustomFromChange(e.target.value)}
                className="text-xs font-medium text-slate-700 focus:outline-none"
                aria-label="Tanggal mulai"
              />
              <span className="text-xs text-slate-400">–</span>
              <input
                type="date"
                value={customTo}
                onChange={(e) => onCustomToChange(e.target.value)}
                className="text-xs font-medium text-slate-700 focus:outline-none"
                aria-label="Tanggal selesai"
              />
            </div>
          )}

          <select
            value={channelId}
            onChange={(e) => onChannelChange(e.target.value)}
            aria-label="Filter nomor WhatsApp"
            className="h-8 rounded-lg border border-slate-200/80 bg-white px-2.5 text-xs font-semibold text-slate-700 focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/20"
          >
            <option value="">Semua Nomor WA</option>
            {(filters?.channels ?? []).map((ch) => (
              <option key={ch.id} value={ch.id}>
                {ch.name}
                {ch.phoneNumber ? ` (${ch.phoneNumber})` : ''}
              </option>
            ))}
          </select>

          {showTeamFilter && (
            <select
              value={supervisorId}
              onChange={(e) => onSupervisorChange(e.target.value)}
              aria-label="Filter tim supervisor"
              className="h-8 rounded-lg border border-slate-200/80 bg-white px-2.5 text-xs font-semibold text-slate-700 focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/20"
            >
              <option value="">Semua Tim</option>
              {(filters?.supervisors ?? []).map((spv) => (
                <option key={spv.id} value={spv.id}>
                  Tim {spv.fullName} ({spv.teamSize} org)
                </option>
              ))}
            </select>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={onRefresh}
            disabled={refreshing}
            className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-slate-200/80 bg-white px-3 text-xs font-semibold text-slate-700 transition hover:bg-slate-50 disabled:opacity-50"
          >
            <RefreshCw
              className={`h-3.5 w-3.5 ${refreshing ? 'animate-spin' : ''}`}
              strokeWidth={1.75}
            />
            Segarkan
          </button>

          {canEditSla && (
            <button
              type="button"
              onClick={onOpenSlaConfig}
              className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-slate-200/80 bg-white px-3 text-xs font-semibold text-slate-700 transition hover:bg-slate-50"
            >
              <Settings2 className="h-3.5 w-3.5" strokeWidth={1.75} />
              Jam Kerja & SLA
            </button>
          )}

          <button
            type="button"
            onClick={onOpenExport}
            className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-primary px-3.5 text-xs font-semibold text-primary-foreground transition hover:bg-primary-hover"
          >
            <Download className="h-3.5 w-3.5" strokeWidth={1.75} />
            Export Laporan
          </button>
        </div>
      </div>

      {overview && (
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-2.5 text-[11px] text-slate-500">
          <div className="flex flex-wrap items-center gap-2">
            <StatusBadge
              tone={overview.businessHoursMeta.mode === 'business_hours' ? 'emerald' : 'sky'}
              dot
            >
              <Clock className="mr-0.5 h-3 w-3" strokeWidth={1.75} />
              {overview.businessHoursMeta.mode === 'business_hours'
                ? `Jam Kerja: ${overview.businessHoursMeta.scheduleSummary}`
                : 'Mode SLA: 24/7 Non-Stop'}
            </StatusBadge>
            {overview.businessHoursMeta.holidaysCount > 0 && (
              <span className="tabular-nums">
                • {overview.businessHoursMeta.holidaysCount} hari libur aktif
              </span>
            )}
            <span className="tabular-nums">
              • Periode: {overview.dateRange.from} s/d {overview.dateRange.to}
            </span>
          </div>
          <div className="flex items-center gap-2 tabular-nums">
            <span>
              {overview.meta.cached ? 'Dimuat cepat dari cache' : 'Data terbaru'} •{' '}
              {new Date(overview.meta.generatedAt).toLocaleTimeString('id-ID', {
                hour: '2-digit',
                minute: '2-digit',
              })}
            </span>
          </div>
        </div>
      )}
    </div>
  );
}
