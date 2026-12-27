'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { Check, CheckCircle2, Copy, Loader2, QrCode, RefreshCw, Smartphone, X } from 'lucide-react';
import { checkChannelHealthAction, getChannelQrAction } from '../actions';
import type { ChannelItem, QrPayload } from '../types';

const DEFAULT_EXPIRY_SECONDS = 45;
const MAX_AUTO_REFRESH = 3;

export interface ChannelQrModalProps {
  channel: ChannelItem | null;
  realtimeConnected?: boolean;
  onClose: () => void;
  onConnected: () => void;
  onCopySuccess?: (msg: string) => void;
}

export function ChannelQrModal({
  channel,
  realtimeConnected = false,
  onClose,
  onConnected,
  onCopySuccess,
}: ChannelQrModalProps) {
  const [tab, setTab] = useState<'qr' | 'pairing'>('qr');
  const [qrData, setQrData] = useState<QrPayload | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [secondsLeft, setSecondsLeft] = useState(DEFAULT_EXPIRY_SECONDS);
  const [maxSeconds, setMaxSeconds] = useState(DEFAULT_EXPIRY_SECONDS);
  const [autoRefreshCount, setAutoRefreshCount] = useState(0);
  const [expiredPaused, setExpiredPaused] = useState(false);
  const [connected, setConnected] = useState(false);
  const [copiedCode, setCopiedCode] = useState(false);

  const requestIdRef = useRef(0);
  const isOpenRef = useRef(false);
  const connectedHandledRef = useRef(false);
  const closeTimerRef = useRef<number | null>(null);
  const onCloseRef = useRef(onClose);
  const onConnectedRef = useRef(onConnected);

  onCloseRef.current = onClose;
  onConnectedRef.current = onConnected;

  const channelId = channel?.id ?? null;

  const markConnected = useCallback(() => {
    if (connectedHandledRef.current || !isOpenRef.current) return;
    connectedHandledRef.current = true;
    setConnected(true);
    setError(null);
    onConnectedRef.current();
    if (closeTimerRef.current !== null) {
      window.clearTimeout(closeTimerRef.current);
    }
    closeTimerRef.current = window.setTimeout(() => {
      closeTimerRef.current = null;
      if (isOpenRef.current) onCloseRef.current();
    }, 1200);
  }, []);

  const fetchQr = useCallback(
    async (channelId: string, isManual = false) => {
      const reqId = ++requestIdRef.current;
      setLoading(true);
      setError(null);
      if (isManual) {
        setAutoRefreshCount(0);
        setExpiredPaused(false);
      }

      const res = await getChannelQrAction(channelId);
      if (!isOpenRef.current || reqId !== requestIdRef.current) return;
      setLoading(false);

      if (!res.ok || !res.data) {
        setError(
          res.error || 'Gagal memuat kode QR. Silakan coba lagi beberapa saat.',
        );
        return;
      }

      if (res.data.alreadyConnected) {
        markConnected();
        return;
      }

      const expiry = res.data.expiresInSeconds && res.data.expiresInSeconds > 0
        ? res.data.expiresInSeconds
        : DEFAULT_EXPIRY_SECONDS;
      setQrData(res.data);
      setMaxSeconds(expiry);
      setSecondsLeft(expiry);
      setExpiredPaused(false);
    },
    [markConnected],
  );

  // Open/close lifecycle (keyed strictly on channelId so parent re-renders never reset connected state)
  useEffect(() => {
    if (!channelId) {
      isOpenRef.current = false;
      requestIdRef.current += 1;
      if (closeTimerRef.current !== null) {
        window.clearTimeout(closeTimerRef.current);
        closeTimerRef.current = null;
      }
      return;
    }

    isOpenRef.current = true;
    connectedHandledRef.current = false;
    setTab('qr');
    setQrData(null);
    setError(null);
    setConnected(false);
    setAutoRefreshCount(0);
    setExpiredPaused(false);
    setCopiedCode(false);
    void fetchQr(channelId, true);

    return () => {
      isOpenRef.current = false;
      requestIdRef.current += 1;
      if (closeTimerRef.current !== null) {
        window.clearTimeout(closeTimerRef.current);
        closeTimerRef.current = null;
      }
    };
  }, [channelId, fetchQr]);

  // Realtime socket signal from parent
  useEffect(() => {
    if (channelId && realtimeConnected) {
      markConnected();
    }
  }, [channelId, realtimeConnected, markConnected]);

  // Escape key close
  useEffect(() => {
    if (!channelId) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onCloseRef.current();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [channelId]);

  // Countdown timer + auto-refresh (max 3 cycles)
  useEffect(() => {
    if (!channelId || connected || loading || expiredPaused || !qrData) return;

    const timer = window.setInterval(() => {
      setSecondsLeft((prev) => {
        if (prev > 1) return prev - 1;

        if (autoRefreshCount < MAX_AUTO_REFRESH) {
          setAutoRefreshCount((c) => c + 1);
          void fetchQr(channelId, false);
        } else {
          setExpiredPaused(true);
        }
        return 0;
      });
    }, 1000);

    return () => window.clearInterval(timer);
  }, [channelId, connected, loading, expiredPaused, qrData, autoRefreshCount, fetchQr]);

  // Lightweight status polling every 3s while modal is open
  useEffect(() => {
    if (!channelId || connected) return;

    const poll = window.setInterval(() => {
      if (!isOpenRef.current || connectedHandledRef.current) return;
      void checkChannelHealthAction(channelId).then((res) => {
        if (!isOpenRef.current || connectedHandledRef.current) return;
        const status = res.data?.channel.effectiveStatus ?? res.data?.channel.status;
        if (res.ok && (status === 'open' || status === 'connected')) {
          markConnected();
        }
      });
    }, 3000);

    return () => window.clearInterval(poll);
  }, [channelId, connected, markConnected]);

  if (!channel) return null;

  const progressPct = maxSeconds > 0 ? Math.max(0, Math.min(100, (secondsLeft / maxSeconds) * 100)) : 0;

  const handleCopyPairing = async () => {
    if (!qrData?.pairingCode) return;
    try {
      await navigator.clipboard.writeText(qrData.pairingCode);
      setCopiedCode(true);
      onCopySuccess?.('Kode tautan berhasil disalin!');
      window.setTimeout(() => setCopiedCode(false), 2000);
    } catch {
      // ignore clipboard errors
    }
  };

  return (
    <div
      className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="qr-modal-title"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-sm rounded-2xl border border-slate-200 bg-white p-6 shadow-2xl dark:border-neutral-800 dark:bg-neutral-900"
      >
        {/* Header */}
        <div className="flex items-start justify-between gap-2">
          <div>
            <h3
              id="qr-modal-title"
              className="font-heading text-base font-bold text-slate-900 dark:text-white"
            >
              Tautkan WhatsApp — {channel.name}
            </h3>
            <p className="mt-0.5 text-xs text-slate-500 dark:text-neutral-400">
              Buka WhatsApp di HP &rarr; Perangkat Tertaut &rarr; Tautkan Perangkat.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup"
            className="rounded-lg p-1 text-slate-400 transition hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-neutral-800"
          >
            <X className="h-4 w-4" strokeWidth={1.75} />
          </button>
        </div>

        {/* Connected success state */}
        {connected ? (
          <div className="my-8 flex flex-col items-center text-center">
            <div className="flex h-16 w-16 items-center justify-center rounded-full bg-emerald-50 text-emerald-600 ring-8 ring-emerald-50/70 dark:bg-emerald-950/50">
              <CheckCircle2 className="h-9 w-9" strokeWidth={1.75} />
            </div>
            <h4 className="mt-4 font-heading text-base font-bold text-slate-900 dark:text-white">
              Nomor Berhasil Terhubung!
            </h4>
            <p className="mt-1 text-xs text-slate-500 dark:text-neutral-400">
              Menutup jendela ini secara otomatis...
            </p>
          </div>
        ) : (
          <>
            {/* Tabs */}
            <div className="mt-4 grid grid-cols-2 gap-1 rounded-lg bg-slate-100 p-1 dark:bg-neutral-800">
              <button
                type="button"
                onClick={() => setTab('qr')}
                className={`inline-flex items-center justify-center gap-1.5 rounded-md py-1.5 text-xs font-semibold transition ${
                  tab === 'qr'
                    ? 'bg-white text-slate-900 shadow-sm dark:bg-neutral-900 dark:text-white'
                    : 'text-slate-500 hover:text-slate-800 dark:text-neutral-400'
                }`}
              >
                <QrCode className="h-3.5 w-3.5" strokeWidth={1.75} />
                Scan QR Code
              </button>
              <button
                type="button"
                onClick={() => setTab('pairing')}
                className={`inline-flex items-center justify-center gap-1.5 rounded-md py-1.5 text-xs font-semibold transition ${
                  tab === 'pairing'
                    ? 'bg-white text-slate-900 shadow-sm dark:bg-neutral-900 dark:text-white'
                    : 'text-slate-500 hover:text-slate-800 dark:text-neutral-400'
                }`}
              >
                <Smartphone className="h-3.5 w-3.5" strokeWidth={1.75} />
                Kode 8 Digit
              </button>
            </div>

            {/* Body */}
            <div className="mt-4 flex min-h-[248px] flex-col items-center justify-center rounded-xl border border-slate-200/80 bg-slate-50/70 p-4 text-center dark:border-neutral-800 dark:bg-neutral-950/60">
              {loading ? (
                <div className="flex flex-col items-center gap-2 text-slate-500">
                  <Loader2 className="h-7 w-7 animate-spin text-primary" strokeWidth={1.75} />
                  <p className="text-xs font-medium">Menyiapkan kode tautan...</p>
                </div>
              ) : error ? (
                <div className="space-y-3">
                  <p className="text-xs leading-relaxed text-rose-700 dark:text-rose-300">
                    {error}
                  </p>
                  <button
                    type="button"
                    onClick={() => void fetchQr(channel.id, true)}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-primary px-3.5 py-2 text-xs font-semibold text-primary-foreground transition hover:bg-primary-hover"
                  >
                    <RefreshCw className="h-3.5 w-3.5" strokeWidth={1.75} />
                    Coba Lagi
                  </button>
                </div>
              ) : expiredPaused ? (
                <div className="space-y-3">
                  <p className="text-xs font-medium text-slate-600 dark:text-neutral-300">
                    Kode QR sudah kedaluwarsa setelah beberapa kali pembaruan otomatis.
                  </p>
                  <button
                    type="button"
                    onClick={() => void fetchQr(channel.id, true)}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-primary px-4 py-2 text-xs font-semibold text-primary-foreground transition hover:bg-primary-hover"
                  >
                    <RefreshCw className="h-3.5 w-3.5" strokeWidth={1.75} />
                    Buat QR Baru
                  </button>
                </div>
              ) : tab === 'qr' ? (
                qrData?.base64 ? (
                  <img
                    src={qrData.base64}
                    alt="QR Code WhatsApp"
                    className="h-52 w-52 rounded-lg border border-slate-200 bg-white p-2 shadow-sm"
                  />
                ) : (
                  <p className="text-xs text-slate-500">
                    Kode QR belum tersedia dari gateway. Coba tekan Muat Ulang.
                  </p>
                )
              ) : qrData?.pairingCode ? (
                <div className="space-y-3">
                  <p className="text-xs text-slate-500 dark:text-neutral-400">
                    Pilih <strong>Tautkan dengan nomor telepon</strong> di WhatsApp HP Anda, lalu masukkan kode:
                  </p>
                  <div className="flex items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white px-4 py-3 font-mono text-xl font-bold tracking-[0.2em] text-slate-900 tabular-nums dark:border-neutral-700 dark:bg-neutral-900 dark:text-white">
                    <span>{qrData.pairingCode}</span>
                    <button
                      type="button"
                      onClick={() => void handleCopyPairing()}
                      title="Salin kode"
                      className="rounded-md p-1 text-slate-400 transition hover:bg-slate-100 hover:text-primary"
                    >
                      {copiedCode ? (
                        <Check className="h-4 w-4 text-emerald-600" strokeWidth={1.75} />
                      ) : (
                        <Copy className="h-4 w-4" strokeWidth={1.75} />
                      )}
                    </button>
                  </div>
                </div>
              ) : (
                <p className="text-xs text-slate-500 dark:text-neutral-400">
                  Kode 8 digit tidak tersedia pada sesi ini. Silakan gunakan tab <strong>Scan QR Code</strong>.
                </p>
              )}
            </div>

            {/* Countdown Progress Bar */}
            {!loading && !error && !expiredPaused && qrData && (
              <div className="mt-3 space-y-1.5">
                <div className="flex items-center justify-between text-[11px] text-slate-500">
                  <span>Memeriksa koneksi otomatis...</span>
                  <span className="font-semibold text-slate-700 tabular-nums dark:text-neutral-300">
                    Segarkan dalam {secondsLeft}d
                  </span>
                </div>
                <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-neutral-800">
                  <div
                    className="h-full rounded-full bg-primary transition-all duration-1000 ease-linear"
                    style={{ width: `${progressPct}%` }}
                  />
                </div>
              </div>
            )}

            {/* Footer Actions */}
            <div className="mt-5 flex items-center gap-2">
              <button
                type="button"
                disabled={loading}
                onClick={() => void fetchQr(channel.id, true)}
                className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg border border-slate-200 px-3 py-2 text-xs font-semibold text-slate-700 transition hover:bg-slate-50 disabled:opacity-50 dark:border-neutral-700 dark:text-neutral-200 dark:hover:bg-neutral-800"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} strokeWidth={1.75} />
                Muat Ulang
              </button>
              <button
                type="button"
                onClick={onClose}
                className="flex-1 rounded-lg bg-primary px-3 py-2 text-xs font-semibold text-primary-foreground transition hover:bg-primary-hover"
              >
                Tutup
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
