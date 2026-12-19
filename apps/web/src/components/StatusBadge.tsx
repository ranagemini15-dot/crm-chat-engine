'use client';

import type { ReactNode } from 'react';

export type BadgeTone = 'emerald' | 'amber' | 'rose' | 'sky' | 'indigo' | 'slate';

const TONE_MAP: Record<BadgeTone, { pill: string; dot: string }> = {
  emerald: {
    pill: 'bg-emerald-50 text-emerald-700 ring-1 ring-emerald-600/15',
    dot: 'bg-emerald-500',
  },
  amber: {
    pill: 'bg-amber-50 text-amber-700 ring-1 ring-amber-600/15',
    dot: 'bg-amber-500',
  },
  rose: {
    pill: 'bg-rose-50 text-rose-700 ring-1 ring-rose-600/15',
    dot: 'bg-rose-500',
  },
  sky: {
    pill: 'bg-sky-50 text-sky-700 ring-1 ring-sky-600/15',
    dot: 'bg-sky-500',
  },
  indigo: {
    pill: 'bg-indigo-50 text-indigo-700 ring-1 ring-indigo-600/15',
    dot: 'bg-indigo-500',
  },
  slate: {
    pill: 'bg-slate-100 text-slate-700 ring-1 ring-slate-300/60',
    dot: 'bg-slate-400',
  },
};

export function StatusBadge({
  tone = 'slate',
  dot = true,
  pulse = false,
  children,
  className = '',
}: {
  tone?: BadgeTone;
  dot?: boolean;
  pulse?: boolean;
  children: ReactNode;
  className?: string;
}) {
  const styles = TONE_MAP[tone];
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-medium ${styles.pill} ${className}`}
    >
      {dot && (
        <span
          className={`h-1.5 w-1.5 shrink-0 rounded-full ${styles.dot} ${pulse ? 'animate-pulse' : ''}`}
        />
      )}
      {children}
    </span>
  );
}
