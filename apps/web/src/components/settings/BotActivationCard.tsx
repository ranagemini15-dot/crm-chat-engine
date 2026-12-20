'use client';

import { Bot } from 'lucide-react';
import { useUiFeedback } from '@/components/UiFeedback';
import { apiFetch } from '@/lib/api';
import type { BotToggleItem } from './types';

interface BotActivationCardProps {
  bots: BotToggleItem[];
  onBotsChange: React.Dispatch<React.SetStateAction<BotToggleItem[]>>;
}

export function BotActivationCard({ bots, onBotsChange }: BotActivationCardProps) {
  const { toast } = useUiFeedback();

  const handleToggleBot = async (bot: BotToggleItem) => {
    try {
      await apiFetch(`/bots/${bot.botRole}`, {
        method: 'PATCH',
        body: JSON.stringify({ isActive: !bot.isActive }),
      });
      onBotsChange((prev) =>
        prev.map((b) => (b.botRole === bot.botRole ? { ...b, isActive: !b.isActive } : b)),
      );
      toast(
        `${bot.displayName || bot.botRole} ${!bot.isActive ? 'diaktifkan' : 'dinonaktifkan'}.`,
        'success',
      );
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Gagal mengubah status bot.', 'error');
    }
  };

  return (
    <div className="rounded-xl border border-border bg-card p-6 text-card-foreground shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
      <div className="flex items-center gap-2.5">
        <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-accent text-primary">
          <Bot className="h-5 w-5" strokeWidth={1.75} />
        </div>
        <h3 className="font-heading font-semibold text-foreground">
          Kontrol Cepat Status Bot AI
        </h3>
      </div>
      <p className="mt-2 text-xs text-muted-foreground">
        Aktifkan atau nonaktifkan bot dengan 1 klik. Jika nonaktif, chat tidak dibalas otomatis oleh bot tersebut.
      </p>
      <div className="mt-4 space-y-2.5">
        {bots.length === 0 ? (
          <p className="text-xs text-muted-foreground">Belum ada bot terdaftar.</p>
        ) : (
          bots.map((bot) => (
            <div
              key={bot.botRole}
              className="flex items-center justify-between rounded-xl border border-border bg-background/50 px-3.5 py-2.5"
            >
              <div>
                <div className="text-xs font-semibold text-foreground">
                  {bot.displayName || bot.botRole}
                </div>
                <div className="text-[11px] text-muted-foreground">{bot.botRole}</div>
              </div>
              <button
                type="button"
                onClick={() => void handleToggleBot(bot)}
                className={`rounded-full px-3 py-1 text-xs font-semibold transition ${
                  bot.isActive
                    ? 'bg-primary text-primary-foreground hover:bg-primary-hover'
                    : 'bg-muted text-muted-foreground hover:bg-muted/80'
                }`}
              >
                {bot.isActive ? 'Aktif' : 'Nonaktif'}
              </button>
            </div>
          ))
        )}
      </div>
    </div>
  );
}
