'use client';

import { Loader2, Pencil, RefreshCw, ShieldCheck, Trash2, Zap } from 'lucide-react';
import { CopyableKeyChip, StatusBadge } from '@/components/shared';
import { ChannelBrandIcon } from './ChannelBrandIcon';
import type { ConnectorRow } from '../types';

export function ConnectedConnectorsSection({
  connectors,
  apiBase,
  togglingId,
  deletingId,
  testingId,
  onEdit,
  onToggleActive,
  onQuickTestTelegram,
  onDelete,
  onCopied,
}: {
  connectors: ConnectorRow[];
  apiBase: string;
  togglingId: string | null;
  deletingId: string | null;
  testingId: string | null;
  onEdit: (connector: ConnectorRow) => void;
  onToggleActive: (connector: ConnectorRow) => void;
  onQuickTestTelegram: (connector: ConnectorRow) => void;
  onDelete: (connector: ConnectorRow) => void;
  onCopied: (label: string) => void;
}) {
  if (connectors.length === 0) return null;

  return (
    <section className="rounded-xl border border-slate-200/80 bg-white shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
      <div className="flex flex-col gap-1 border-b border-slate-100 px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="font-heading text-sm font-semibold text-slate-900">
            Koneksi Saluran Terpasang
          </h2>
          <p className="text-xs text-slate-500">
            Aktifkan, nonaktifkan, uji koneksi, atau salin kode pasang widget langsung dari sini.
          </p>
        </div>
        <span className="inline-flex items-center rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-medium text-slate-700 tabular-nums">
          {connectors.length} koneksi
        </span>
      </div>

      <div className="divide-y divide-slate-100">
        {connectors.map((conn) => {
          const isWebChat = conn.channelType === 'web_chat';
          const isTelegram = conn.channelType === 'telegram';
          const isToggling = togglingId === conn.id;
          const isDeleting = deletingId === conn.id;
          const isTesting = testingId === conn.id;
          const embedCode =
            isWebChat && conn.publicKey
              ? `<script src="${apiBase}/widget/embed.js?key=${conn.publicKey}" async></script>`
              : null;
          const allowedOrigins = Array.isArray(conn.config?.allowedOrigins)
            ? (conn.config.allowedOrigins as string[])
            : [];

          return (
            <div
              key={conn.id}
              className="flex flex-col gap-4 px-5 py-4 transition-colors hover:bg-slate-50/80 lg:flex-row lg:items-center lg:justify-between"
            >
              <div className="flex min-w-0 items-start gap-3.5">
                <ChannelBrandIcon type={conn.channelType} size="md" />
                <div className="min-w-0 space-y-1.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="truncate text-sm font-semibold text-slate-900">
                      {conn.name}
                    </span>
                    <StatusBadge tone={conn.isActive ? 'emerald' : 'slate'} pulse={conn.isActive}>
                      {conn.isActive ? 'Aktif' : 'Nonaktif'}
                    </StatusBadge>
                    {isTelegram && conn.hasWebhookSecret ? (
                      <span className="inline-flex items-center gap-1 rounded-full bg-sky-50 px-2 py-0.5 text-[11px] font-medium text-sky-700 ring-1 ring-sky-600/15">
                        <ShieldCheck className="h-3 w-3" strokeWidth={1.75} />
                        Webhook Terlindungi
                      </span>
                    ) : null}
                  </div>

                  <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
                    {isWebChat && conn.publicKey ? (
                      <>
                        <CopyableKeyChip
                          value={conn.publicKey}
                          label="Kunci"
                          masked={false}
                          onCopied={() => onCopied('Kunci widget')}
                        />
                        {embedCode ? (
                          <CopyableKeyChip
                            value={embedCode}
                            label="Kode Pasang"
                            masked
                            onCopied={() => onCopied('Kode pasang widget')}
                          />
                        ) : null}
                        {allowedOrigins.length > 0 ? (
                          <span className="rounded-md bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-600 tabular-nums">
                            {allowedOrigins.length} domain dibatasi
                          </span>
                        ) : (
                          <span className="text-[11px] text-slate-400">Semua domain</span>
                        )}
                      </>
                    ) : null}

                    {isTelegram ? (
                      <span>
                        Token tersimpan aman ({String(conn.config?.botToken || '••••')})
                      </span>
                    ) : null}

                    {!isWebChat && !isTelegram ? (
                      <span>Tipe saluran: {conn.channelType}</span>
                    ) : null}
                  </div>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2 lg:shrink-0">
                <button
                  type="button"
                  role="switch"
                  aria-checked={conn.isActive}
                  disabled={isToggling}
                  onClick={() => onToggleActive(conn)}
                  title={conn.isActive ? 'Nonaktifkan saluran' : 'Aktifkan saluran'}
                  className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer items-center rounded-full border-2 border-transparent transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/30 disabled:cursor-not-allowed disabled:opacity-50 ${
                    conn.isActive ? 'bg-primary' : 'bg-slate-200'
                  }`}
                >
                  <span
                    className={`pointer-events-none inline-block h-5 w-5 rounded-full bg-white shadow transition-transform ${
                      conn.isActive ? 'translate-x-5' : 'translate-x-0'
                    }`}
                  />
                </button>

                {isTelegram ? (
                  <button
                    type="button"
                    disabled={isTesting}
                    onClick={() => onQuickTestTelegram(conn)}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 transition hover:bg-slate-50 disabled:opacity-50"
                  >
                    {isTesting ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" strokeWidth={1.75} />
                    ) : (
                      <Zap className="h-3.5 w-3.5" strokeWidth={1.75} />
                    )}
                    Tes Bot
                  </button>
                ) : null}

                {(isWebChat || isTelegram) ? (
                  <button
                    type="button"
                    onClick={() => onEdit(conn)}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 transition hover:bg-slate-50"
                  >
                    <Pencil className="h-3.5 w-3.5" strokeWidth={1.75} />
                    Atur
                  </button>
                ) : null}

                <button
                  type="button"
                  disabled={isDeleting}
                  onClick={() => onDelete(conn)}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-rose-200/80 bg-white px-3 py-1.5 text-xs font-medium text-rose-600 transition hover:bg-rose-50 disabled:opacity-50"
                >
                  {isDeleting ? (
                    <RefreshCw className="h-3.5 w-3.5 animate-spin" strokeWidth={1.75} />
                  ) : (
                    <Trash2 className="h-3.5 w-3.5" strokeWidth={1.75} />
                  )}
                  Hapus
                </button>
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
}
