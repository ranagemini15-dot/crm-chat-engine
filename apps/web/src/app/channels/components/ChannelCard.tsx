'use client';

import {
  AlertTriangle,
  Clock,
  Info,
  Loader2,
  Phone,
  Power,
  QrCode,
  RotateCw,
  Send,
  Settings2,
  ShieldCheck,
  Trash2,
  Users,
  Webhook,
} from 'lucide-react';
import { ChannelStatusPill } from '@/components/StatusPill';
import { CopyableKeyChip } from '@/components/shared';
import {
  formatPhonePreview,
  getDefaultWebhookDisplayUrl,
  getEffectiveStatus,
  getRoutingLabel,
  isChannelOnline,
  isWithinBusinessHours,
  type AgentOption,
  type ChannelItem,
} from '../types';

export interface ChannelCardProps {
  channel: ChannelItem;
  agents: AgentOption[];
  isBusy: boolean;
  onOpenQr: (channel: ChannelItem) => void;
  onOpenSettings: (channel: ChannelItem, initialTab?: 'general' | 'routing' | 'autoreply' | 'security') => void;
  onOpenTestMessage: (channel: ChannelItem) => void;
  onRestart: (channel: ChannelItem) => void;
  onDisconnect: (channel: ChannelItem) => void;
  onDelete: (channel: ChannelItem) => void;
  onSyncContacts: (channel: ChannelItem) => void;
  onCopyWebhook: (url: string, label: string) => void;
  onKeyCopied: () => void;
}

export function ChannelCard({
  channel,
  agents,
  isBusy,
  onOpenQr,
  onOpenSettings,
  onOpenTestMessage,
  onRestart,
  onDisconnect,
  onDelete,
  onSyncContacts,
  onCopyWebhook,
  onKeyCopied,
}: ChannelCardProps) {
  const effectiveStatus = getEffectiveStatus(channel);
  const online = isChannelOnline(channel);
  const isCloud = channel.engineType === 'WHATSAPP_CLOUD';
  const routingLabel = getRoutingLabel(channel.routingConfig, agents);
  const openNow = isWithinBusinessHours(channel.businessHours);

  const delayText = channel.delayConfig
    ? `Jeda ${Math.round(channel.delayConfig.minDelayMs / 1000)}–${Math.round(channel.delayConfig.maxDelayMs / 1000)}d`
    : `Batas ${channel.warmupDailyLimit}/hari`;

  const webhookToCopy = channel.webhookForwardUrl || getDefaultWebhookDisplayUrl();
  const webhookLabel = channel.webhookForwardUrl ? 'Webhook Forward' : 'Webhook URL';

  const diagnostic = channel.diagnostic;
  const showDiagnostic =
    Boolean(diagnostic) &&
    (effectiveStatus === 'close' ||
      effectiveStatus === 'disconnected' ||
      effectiveStatus === 'rate_limited' ||
      diagnostic?.severity === 'warning' ||
      diagnostic?.severity === 'error');

  return (
    <div className="flex flex-col justify-between rounded-xl border border-slate-200/80 bg-white p-5 shadow-[0_1px_2px_rgba(15,23,42,0.04)] transition duration-200 hover:border-slate-300/90 hover:shadow-sm dark:border-neutral-800 dark:bg-neutral-900">
      <div className="space-y-3.5">
        {/* Header */}
        <div className="flex items-start justify-between gap-2.5">
          <div className="flex min-w-0 items-center gap-3">
            <div
              className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ring-1 ${
                online
                  ? 'bg-emerald-50 text-emerald-600 ring-emerald-600/15 dark:bg-emerald-500/10 dark:text-emerald-400'
                  : 'bg-slate-100 text-slate-500 ring-slate-200/80 dark:bg-neutral-800 dark:text-neutral-400 dark:ring-neutral-700'
              }`}
            >
              <Phone className="h-4 w-4" strokeWidth={1.75} />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-1.5">
                <h3 className="truncate font-heading text-sm font-bold text-slate-900 dark:text-white">
                  {channel.name}
                </h3>
              </div>
              <p className="truncate text-xs text-slate-500 tabular-nums dark:text-neutral-400">
                {formatPhonePreview(channel.phoneNumber)}
              </p>
            </div>
          </div>
          <ChannelStatusPill status={effectiveStatus} />
        </div>

        {/* Engine & Status Badges Row */}
        <div className="flex flex-wrap items-center gap-1.5">
          <span
            className={`inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[10px] font-semibold ring-1 ${
              isCloud
                ? 'bg-sky-50 text-sky-700 ring-sky-600/15 dark:bg-sky-950/40 dark:text-sky-300'
                : 'bg-slate-100 text-slate-700 ring-slate-300/60 dark:bg-neutral-800 dark:text-neutral-300'
            }`}
          >
            {isCloud ? 'Resmi Cloud API' : 'Personal (QR)'}
          </span>
          {channel.poolGroup && (
            <span className="inline-flex items-center rounded-md bg-slate-100 px-2 py-0.5 text-[10px] font-medium text-slate-600 dark:bg-neutral-800 dark:text-neutral-300">
              Grup: {channel.poolGroup}
            </span>
          )}
          <span className="inline-flex items-center gap-1 rounded-md bg-amber-50 px-2 py-0.5 text-[10px] font-medium text-amber-700 ring-1 ring-amber-600/15 tabular-nums dark:bg-amber-950/30 dark:text-amber-300">
            <ShieldCheck className="h-3 w-3" strokeWidth={1.75} />
            {delayText}
          </span>
        </div>

        {/* Human-friendly Diagnostic Banner */}
        {showDiagnostic && diagnostic && (
          <div
            className={`flex items-start gap-2 rounded-lg border px-3 py-2 text-[11px] leading-relaxed ${
              diagnostic.severity === 'error'
                ? 'border-rose-200 bg-rose-50/80 text-rose-800 dark:border-rose-900/60 dark:bg-rose-950/30 dark:text-rose-200'
                : diagnostic.severity === 'warning'
                  ? 'border-amber-200 bg-amber-50/80 text-amber-800 dark:border-amber-900/60 dark:bg-amber-950/30 dark:text-amber-200'
                  : 'border-sky-200 bg-sky-50/80 text-sky-800 dark:border-sky-900/60 dark:bg-sky-950/30 dark:text-sky-200'
            }`}
          >
            {diagnostic.severity === 'error' || diagnostic.severity === 'warning' ? (
              <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" strokeWidth={1.75} />
            ) : (
              <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" strokeWidth={1.75} />
            )}
            <div className="min-w-0">
              <p className="font-semibold">{diagnostic.summary}</p>
              <p className="opacity-85">{diagnostic.suggestion}</p>
            </div>
          </div>
        )}

        {/* Routing & Business Hours Summary */}
        <div className="grid grid-cols-2 gap-2 rounded-lg bg-slate-50/90 p-2.5 text-[11px] dark:bg-neutral-800/60">
          <div className="min-w-0">
            <span className="flex items-center gap-1 text-[10px] font-medium text-slate-400">
              <Users className="h-3 w-3" strokeWidth={1.75} />
              Penerima Default
            </span>
            <p className="mt-0.5 truncate font-semibold text-slate-700 dark:text-neutral-200">
              {routingLabel}
            </p>
          </div>
          <div className="min-w-0">
            <span className="flex items-center gap-1 text-[10px] font-medium text-slate-400">
              <Clock className="h-3 w-3" strokeWidth={1.75} />
              Jam Kerja
            </span>
            <p className="mt-0.5 truncate font-semibold text-slate-700 dark:text-neutral-200">
              {channel.businessHours?.enabled
                ? openNow
                  ? 'Buka Sekarang'
                  : 'Di Luar Jam'
                : '24 Jam (Selalu Aktif)'}
            </p>
          </div>
        </div>

        {/* Masked Number Key Copy Chip */}
        <div className="flex items-center justify-between gap-2">
          <CopyableKeyChip
            value={channel.numberKey}
            label="Kunci Nomor"
            masked
            onCopied={onKeyCopied}
            className="w-full justify-between"
          />
        </div>

        {/* Quick Actions Bar */}
        <div className="grid grid-cols-4 gap-1.5 pt-0.5">
          <button
            type="button"
            disabled={!online || isBusy}
            onClick={() => onOpenTestMessage(channel)}
            title={online ? 'Kirim pesan uji coba' : 'Hubungkan nomor terlebih dahulu'}
            className="inline-flex flex-col items-center justify-center gap-1 rounded-lg border border-slate-200/80 bg-white px-2 py-2 text-[10px] font-semibold text-slate-600 transition hover:bg-slate-50 hover:text-slate-900 disabled:cursor-not-allowed disabled:opacity-45 dark:border-neutral-700 dark:bg-neutral-800/80 dark:text-neutral-300 dark:hover:bg-neutral-800"
          >
            <Send className="h-3.5 w-3.5" strokeWidth={1.75} />
            Tes
          </button>
          <button
            type="button"
            disabled={isBusy}
            onClick={() => onRestart(channel)}
            title="Segarkan ulang koneksi sesi"
            className="inline-flex flex-col items-center justify-center gap-1 rounded-lg border border-slate-200/80 bg-white px-2 py-2 text-[10px] font-semibold text-slate-600 transition hover:bg-slate-50 hover:text-slate-900 disabled:cursor-not-allowed disabled:opacity-45 dark:border-neutral-700 dark:bg-neutral-800/80 dark:text-neutral-300 dark:hover:bg-neutral-800"
          >
            {isBusy ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" strokeWidth={1.75} />
            ) : (
              <RotateCw className="h-3.5 w-3.5" strokeWidth={1.75} />
            )}
            Restart
          </button>
          <button
            type="button"
            onClick={() => onCopyWebhook(webhookToCopy, webhookLabel)}
            title={`Salin ${webhookLabel}`}
            className="inline-flex flex-col items-center justify-center gap-1 rounded-lg border border-slate-200/80 bg-white px-2 py-2 text-[10px] font-semibold text-slate-600 transition hover:bg-slate-50 hover:text-slate-900 dark:border-neutral-700 dark:bg-neutral-800/80 dark:text-neutral-300 dark:hover:bg-neutral-800"
          >
            <Webhook className="h-3.5 w-3.5" strokeWidth={1.75} />
            Webhook
          </button>
          <button
            type="button"
            onClick={() => onOpenSettings(channel, 'general')}
            title="Buka pengaturan nomor"
            className="inline-flex flex-col items-center justify-center gap-1 rounded-lg border border-slate-200/80 bg-white px-2 py-2 text-[10px] font-semibold text-slate-600 transition hover:bg-slate-50 hover:text-slate-900 dark:border-neutral-700 dark:bg-neutral-800/80 dark:text-neutral-300 dark:hover:bg-neutral-800"
          >
            <Settings2 className="h-3.5 w-3.5" strokeWidth={1.75} />
            Atur
          </button>
        </div>
      </div>

      {/* Footer CTA */}
      <div className="mt-4 flex items-center gap-2 border-t border-slate-100 pt-3.5 dark:border-neutral-800">
        {online ? (
          <>
            <button
              type="button"
              disabled={isBusy}
              onClick={() => onSyncContacts(channel)}
              className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg border border-emerald-200 bg-emerald-50/70 px-3 py-2 text-xs font-semibold text-emerald-700 transition hover:bg-emerald-100 disabled:opacity-50 dark:border-emerald-900/50 dark:bg-emerald-950/30 dark:text-emerald-300"
            >
              <Users className="h-3.5 w-3.5" strokeWidth={1.75} />
              Sync Kontak
            </button>
            <button
              type="button"
              disabled={isBusy}
              onClick={() => onDisconnect(channel)}
              className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 transition hover:border-rose-200 hover:bg-rose-50 hover:text-rose-700 disabled:opacity-50 dark:border-neutral-700 dark:bg-neutral-800 dark:text-neutral-200"
            >
              <Power className="h-3.5 w-3.5 text-rose-500" strokeWidth={1.75} />
              Putus
            </button>
          </>
        ) : !isCloud ? (
          <button
            type="button"
            disabled={isBusy}
            onClick={() => onOpenQr(channel)}
            className="inline-flex flex-1 items-center justify-center gap-2 rounded-lg bg-primary px-4 py-2 text-xs font-semibold text-primary-foreground shadow-sm transition hover:bg-primary-hover disabled:opacity-50"
          >
            <QrCode className="h-4 w-4" strokeWidth={1.75} />
            Scan QR / Tautkan
          </button>
        ) : (
          <button
            type="button"
            onClick={() => onOpenSettings(channel, 'general')}
            className="inline-flex flex-1 items-center justify-center gap-2 rounded-lg bg-primary px-4 py-2 text-xs font-semibold text-primary-foreground shadow-sm transition hover:bg-primary-hover"
          >
            <Settings2 className="h-4 w-4" strokeWidth={1.75} />
            Pengaturan Cloud API
          </button>
        )}

        <button
          type="button"
          disabled={isBusy}
          onClick={() => onDelete(channel)}
          title="Hapus Nomor"
          aria-label={`Hapus nomor ${channel.name}`}
          className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-slate-200 text-slate-400 transition hover:border-rose-200 hover:bg-rose-50 hover:text-rose-600 disabled:opacity-50 dark:border-neutral-700 dark:hover:bg-rose-950/30"
        >
          <Trash2 className="h-4 w-4" strokeWidth={1.75} />
        </button>
      </div>
    </div>
  );
}
