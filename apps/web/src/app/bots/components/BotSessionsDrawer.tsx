'use client';

import { useCallback, useEffect, useState } from 'react';
import { Loader2, RefreshCw, RotateCcw } from 'lucide-react';
import { DetailDrawer } from '@/components/shared/DetailDrawer';
import { useUiFeedback } from '@/components/UiFeedback';
import { fetchBotSessions, resetBotSession } from '../bots-api';
import type { BotSessionItem } from '../types';

interface BotSessionsDrawerProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

const STATUS_BADGE: Record<string, string> = {
  active: 'border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-900/60 dark:bg-emerald-950/40 dark:text-emerald-300',
  handover: 'border-amber-200 bg-amber-50 text-amber-700 dark:border-amber-900/60 dark:bg-amber-950/40 dark:text-amber-300',
  completed: 'border-sky-200 bg-sky-50 text-sky-700 dark:border-sky-900/60 dark:bg-sky-950/40 dark:text-sky-300',
  expired: 'border-border bg-muted text-muted-foreground',
  paused: 'border-amber-200 bg-amber-50 text-amber-700 dark:border-amber-900/60 dark:bg-amber-950/40 dark:text-amber-300',
  reset: 'border-rose-200 bg-rose-50 text-rose-700 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-300',
};

const STATUS_LABEL: Record<string, string> = {
  active: 'Aktif',
  handover: 'Dialihkan ke Admin',
  completed: 'Selesai',
  expired: 'Kedaluwarsa',
  paused: 'Dijeda',
  reset: 'Direset',
};

function formatDateTime(iso: string): string {
  try {
    return new Intl.DateTimeFormat('id-ID', {
      dateStyle: 'medium',
      timeStyle: 'short',
    }).format(new Date(iso));
  } catch {
    return iso;
  }
}

export function BotSessionsDrawer({ open, onOpenChange }: BotSessionsDrawerProps) {
  const { toast, confirmDialog } = useUiFeedback();
  const [statusFilter, setStatusFilter] = useState('active');
  const [sessions, setSessions] = useState<BotSessionItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [resettingId, setResettingId] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const data = await fetchBotSessions(statusFilter, 50);
      setSessions(data);
    } catch (err) {
      toast(
        err instanceof Error ? err.message : 'Gagal memuat daftar sesi bot.',
        'info',
      );
    } finally {
      setLoading(false);
    }
  }, [statusFilter, toast]);

  useEffect(() => {
    if (open) {
      void load();
    }
  }, [open, load]);

  const handleReset = async (s: BotSessionItem) => {
    const ok = await confirmDialog(
      'Reset sesi ini? Alur formulir dan variabel sementara pada percakapan tersebut akan dihentikan agar pelanggan mulai dari awal.',
    );
    if (!ok) return;

    setResettingId(s.id);
    try {
      await resetBotSession(s.id);
      toast('Sesi bot berhasil direset.', 'success');
      await load();
    } catch (err) {
      toast(
        err instanceof Error ? err.message : 'Gagal mereset sesi bot.',
        'info',
      );
    } finally {
      setResettingId(null);
    }
  };

  return (
    <DetailDrawer
      open={open}
      onOpenChange={onOpenChange}
      title="Sesi Percakapan Bot"
      description="Pantau langkah alur aktif, pemakaian token AI per sesi, dan reset sesi yang tersangkut."
      className="sm:max-w-xl"
    >
      <div className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="h-9 rounded-lg border border-border bg-background px-3 text-xs font-medium text-foreground focus:border-primary focus:outline-none"
          >
            <option value="active">Status: Aktif</option>
            <option value="paused">Status: Dijeda (Takeover Admin)</option>
            <option value="handover">Status: Dialihkan ke Admin</option>
            <option value="completed">Status: Selesai</option>
            <option value="expired">Status: Kedaluwarsa</option>
            <option value="reset">Status: Direset</option>
            <option value="all">Semua Status</option>
          </select>

          <button
            type="button"
            onClick={() => void load()}
            disabled={loading}
            className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-border bg-card px-3 text-xs font-medium text-foreground hover:bg-muted disabled:opacity-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} strokeWidth={1.75} />
            Muat Ulang
          </button>
        </div>

        {loading && sessions.length === 0 ? (
          <div className="flex items-center justify-center py-12 text-xs text-muted-foreground">
            <Loader2 className="mr-2 h-4 w-4 animate-spin" />
            Memuat sesi percakapan...
          </div>
        ) : sessions.length === 0 ? (
          <div className="rounded-xl border border-dashed border-border bg-muted/30 px-4 py-10 text-center text-xs text-muted-foreground">
            Tidak ada sesi percakapan untuk filter status ini.
          </div>
        ) : (
          <div className="space-y-3">
            {sessions.map((s) => {
              const varEntries = Object.entries(s.collectedVariables ?? {});
              const badgeCls = STATUS_BADGE[s.status] ?? STATUS_BADGE.expired;
              return (
                <div
                  key={s.id}
                  className="rounded-xl border border-border bg-background p-3.5 space-y-2.5"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-xs font-semibold text-foreground">
                          {s.botRole || 'Asisten Bot'}
                        </span>
                        <span className={`rounded-full border px-2 py-0.5 text-[10px] font-semibold ${badgeCls}`}>
                          {STATUS_LABEL[s.status] ?? s.status}
                        </span>
                        {s.flowId && (
                          <span className="rounded-full bg-primary/10 px-2 py-0.5 text-[10px] font-semibold text-primary">
                            Flow Langkah {Number(s.currentNode ?? '0') + 1}
                          </span>
                        )}
                      </div>
                      <p className="mt-1 text-[11px] text-muted-foreground tabular-nums">
                        Interaksi terakhir: {formatDateTime(s.lastInteractionAt)} • Kedaluwarsa: {formatDateTime(s.expiresAt)}
                      </p>
                    </div>

                    {(s.status === 'active' || s.status === 'paused' || s.status === 'handover') && (
                      <button
                        type="button"
                        disabled={resettingId === s.id}
                        onClick={() => void handleReset(s)}
                        className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-rose-200 bg-rose-50 px-2.5 py-1 text-[11px] font-semibold text-rose-700 hover:bg-rose-100 disabled:opacity-50 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-300"
                      >
                        {resettingId === s.id ? (
                          <Loader2 className="h-3 w-3 animate-spin" />
                        ) : (
                          <RotateCcw className="h-3 w-3" strokeWidth={1.75} />
                        )}
                        Reset
                      </button>
                    )}
                  </div>

                  <div className="grid grid-cols-3 gap-2 rounded-lg bg-muted/50 p-2 text-center">
                    <div>
                      <div className="text-[10px] text-muted-foreground">Langkah</div>
                      <div className="text-xs font-semibold text-foreground tabular-nums">
                        {s.stepCount}
                      </div>
                    </div>
                    <div>
                      <div className="text-[10px] text-muted-foreground">Retry Salah</div>
                      <div className="text-xs font-semibold text-foreground tabular-nums">
                        {s.retryCount}
                      </div>
                    </div>
                    <div>
                      <div className="text-[10px] text-muted-foreground">Token AI</div>
                      <div className="text-xs font-semibold text-foreground tabular-nums">
                        {s.tokensUsed.toLocaleString('id-ID')}
                      </div>
                    </div>
                  </div>

                  {varEntries.length > 0 && (
                    <div className="space-y-1 border-t border-border pt-2">
                      <div className="text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">
                        Jawaban Sementara Terkumpul
                      </div>
                      <div className="flex flex-wrap gap-1.5">
                        {varEntries.slice(0, 8).map(([k, v]) => (
                          <span
                            key={k}
                            className="rounded-md border border-border bg-card px-2 py-0.5 text-[11px] text-foreground"
                          >
                            <span className="font-medium text-muted-foreground">{k}:</span>{' '}
                            {String(v ?? '').slice(0, 40)}
                          </span>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </DetailDrawer>
  );
}
