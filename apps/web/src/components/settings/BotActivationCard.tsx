'use client';

import { useState } from 'react';
import { Bot } from 'lucide-react';
import { StatusBadge } from '@/components/shared';
import { useUiFeedback } from '@/components/UiFeedback';
import { apiFetch } from '@/lib/api';
import type { BotToggleItem } from './types';

interface BotActivationCardProps {
  bots: BotToggleItem[];
  onBotsChange: React.Dispatch<React.SetStateAction<BotToggleItem[]>>;
}

const BOT_ROLE_LABELS: Record<string, string> = {
  bot_sales: 'Bot Penjualan (Sales)',
  bot_cs: 'Bot Customer Service (CS)',
  bot_marketing: 'Bot Marketing & Promo',
};

function getFriendlyBotRole(role: string): string {
  return BOT_ROLE_LABELS[role] ?? role;
}

export function BotActivationCard({ bots, onBotsChange }: BotActivationCardProps) {
  const { toast } = useUiFeedback();
  const [togglingRole, setTogglingRole] = useState<string | null>(null);

  const handleToggleBot = async (bot: BotToggleItem) => {
    setTogglingRole(bot.botRole);
    try {
      await apiFetch(`/bots/${bot.botRole}`, {
        method: 'PATCH',
        body: JSON.stringify({ isActive: !bot.isActive }),
      });
      onBotsChange((prev) =>
        prev.map((b) => (b.botRole === bot.botRole ? { ...b, isActive: !b.isActive } : b)),
      );
      toast(
        `${bot.displayName || getFriendlyBotRole(bot.botRole)} ${!bot.isActive ? 'diaktifkan' : 'dinonaktifkan'}.`,
        'success',
      );
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Gagal mengubah status bot.', 'error');
    } finally {
      setTogglingRole(null);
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
          <p className="rounded-lg border border-dashed border-border p-4 text-center text-xs text-muted-foreground">
            Belum ada bot terdaftar.
          </p>
        ) : (
          bots.map((bot) => {
            const busy = togglingRole === bot.botRole;
            return (
              <div
                key={bot.botRole}
                className="flex items-center justify-between gap-3 rounded-xl border border-border bg-background/50 px-3.5 py-2.5"
              >
                <div className="min-w-0">
                  <div className="truncate text-xs font-semibold text-foreground">
                    {bot.displayName || getFriendlyBotRole(bot.botRole)}
                  </div>
                  <div className="text-[11px] text-muted-foreground">
                    {getFriendlyBotRole(bot.botRole)}
                  </div>
                </div>
                <div className="flex shrink-0 items-center gap-2">
                  <StatusBadge
                    tone={bot.isActive ? 'emerald' : 'slate'}
                    className="py-0 text-[10px]"
                  >
                    {bot.isActive ? 'Aktif' : 'Nonaktif'}
                  </StatusBadge>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void handleToggleBot(bot)}
                    className={`rounded-lg px-3 py-1 text-xs font-semibold transition disabled:opacity-50 ${
                      bot.isActive
                        ? 'border border-border bg-background text-muted-foreground hover:bg-muted'
                        : 'bg-primary text-primary-foreground hover:bg-primary-hover'
                    }`}
                  >
                    {busy ? '...' : bot.isActive ? 'Matikan' : 'Aktifkan'}
                  </button>
                </div>
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}
