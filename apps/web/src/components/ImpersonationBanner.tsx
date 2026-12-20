'use client';

import * as React from 'react';
import { ArrowLeft, ShieldAlert } from 'lucide-react';
import {
  endImpersonationSession,
  getImpersonationMeta,
  type ImpersonationMeta,
} from '@/lib/api';

function formatCountdown(remainingMs: number): string {
  const totalSec = Math.max(0, Math.floor(remainingMs / 1000));
  const mm = String(Math.floor(totalSec / 60)).padStart(2, '0');
  const ss = String(totalSec % 60).padStart(2, '0');
  return `${mm}:${ss}`;
}

export function ImpersonationBanner() {
  const [meta, setMeta] = React.useState<ImpersonationMeta | null>(null);
  const [remainingMs, setRemainingMs] = React.useState<number>(0);

  React.useEffect(() => {
    const current = getImpersonationMeta();
    if (!current) return;
    setMeta(current);

    const endMs = new Date(current.expiresAt).getTime();
    const tick = () => {
      const left = endMs - Date.now();
      if (left <= 0) {
        if (endImpersonationSession()) {
          window.location.href = '/super-admin';
        }
        return;
      }
      setRemainingMs(left);
    };

    tick();
    const id = window.setInterval(tick, 1000);
    return () => window.clearInterval(id);
  }, []);

  if (!meta) return null;

  return (
    <div className="border-b border-amber-500/30 bg-amber-500/10 px-4 py-2 text-xs text-amber-800 dark:text-amber-200 sm:px-6">
      <div className="mx-auto flex max-w-[1440px] flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <ShieldAlert className="h-4 w-4 shrink-0" strokeWidth={1.75} />
          <span className="font-semibold">Mode Support Impersonation:</span>
          <span>
            Masuk sebagai <strong>{meta.targetName}</strong> ({meta.targetEmail}) di{' '}
            <strong>{meta.tenantName}</strong>{' '}
            <span className="font-mono text-[11px] opacity-80">({meta.tenantShortId})</span>
          </span>
          <span className="rounded-md border border-amber-500/30 bg-amber-500/10 px-1.5 py-0.5 font-mono text-[11px] font-semibold tabular-nums">
            Sisa {formatCountdown(remainingMs)}
          </span>
          <span className="hidden opacity-80 md:inline">• Alasan: {meta.reason}</span>
        </div>

        <button
          type="button"
          onClick={() => {
            if (endImpersonationSession()) {
              window.location.href = '/super-admin';
            }
          }}
          className="inline-flex items-center gap-1.5 rounded-lg border border-amber-500/40 bg-card px-2.5 py-1 text-[11px] font-semibold text-foreground transition-colors hover:bg-muted"
        >
          <ArrowLeft className="h-3.5 w-3.5" strokeWidth={1.75} />
          Kembali ke Super Admin
        </button>
      </div>
    </div>
  );
}
