'use client';

import type { LucideIcon } from 'lucide-react';
import { TrendingDown, TrendingUp } from 'lucide-react';

export function StatCard({
  label,
  value,
  subtext,
  icon: Icon,
  trend,
  accent = 'emerald',
}: {
  label: string;
  value: string | number;
  subtext?: string;
  icon: LucideIcon;
  trend?: { value: string; positive?: boolean };
  accent?: 'emerald' | 'sky' | 'amber' | 'rose' | 'indigo';
}) {
  const iconTone: Record<NonNullable<typeof accent>, string> = {
    emerald: 'bg-emerald-50 text-emerald-600 ring-emerald-600/10',
    sky: 'bg-sky-50 text-sky-600 ring-sky-600/10',
    amber: 'bg-amber-50 text-amber-600 ring-amber-600/10',
    rose: 'bg-rose-50 text-rose-600 ring-rose-600/10',
    indigo: 'bg-indigo-50 text-indigo-600 ring-indigo-600/10',
  };

  const barTone: Record<NonNullable<typeof accent>, string> = {
    emerald: 'bg-emerald-600',
    sky: 'bg-sky-500',
    amber: 'bg-amber-500',
    rose: 'bg-rose-500',
    indigo: 'bg-indigo-500',
  };

  return (
    <div className="rounded-xl border border-slate-200/80 bg-white p-5 shadow-[0_1px_2px_rgba(15,23,42,0.04)] transition-colors hover:border-slate-300/80">
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <span className={`h-4 w-1 rounded-r-full ${barTone[accent]}`} />
          <span className="text-xs font-semibold text-slate-600">{label}</span>
        </div>
        <span
          className={`inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg ring-1 ${iconTone[accent]}`}
        >
          <Icon className="h-4 w-4" strokeWidth={1.75} />
        </span>
      </div>
      <div className="mt-3 flex items-baseline justify-between gap-2">
        <span className="font-heading text-2xl font-bold tracking-tight text-slate-900 tabular-nums">
          {value}
        </span>
        {trend && (
          <span
            className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-semibold tabular-nums ${
              trend.positive !== false
                ? 'bg-emerald-50 text-emerald-700'
                : 'bg-rose-50 text-rose-700'
            }`}
          >
            {trend.positive !== false ? (
              <TrendingUp className="h-3 w-3" strokeWidth={1.75} />
            ) : (
              <TrendingDown className="h-3 w-3" strokeWidth={1.75} />
            )}
            {trend.value}
          </span>
        )}
      </div>
      {subtext && <p className="mt-1.5 text-xs text-slate-500">{subtext}</p>}
    </div>
  );
}
