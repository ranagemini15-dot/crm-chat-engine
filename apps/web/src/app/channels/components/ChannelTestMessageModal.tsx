'use client';

import { useEffect, useState, type FormEvent } from 'react';
import { CheckCircle2, Loader2, Send, X } from 'lucide-react';
import { sendTestMessageAction } from '../actions';
import type { ChannelItem, TestMessageResult } from '../types';

export interface ChannelTestMessageModalProps {
  channel: ChannelItem | null;
  onClose: () => void;
}

export function ChannelTestMessageModal({
  channel,
  onClose,
}: ChannelTestMessageModalProps) {
  const [phone, setPhone] = useState('');
  const [message, setMessage] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<TestMessageResult | null>(null);

  useEffect(() => {
    if (!channel) return;
    setPhone('');
    setMessage(
      `Halo! Ini pesan uji coba dari nomor "${channel.name}" untuk memastikan koneksi WhatsApp CRM berjalan normal.`,
    );
    setError(null);
    setResult(null);
  }, [channel]);

  useEffect(() => {
    if (!channel) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !sending) onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [channel, sending, onClose]);

  if (!channel) return null;

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setResult(null);
    setSending(true);
    try {
      const res = await sendTestMessageAction(channel.id, { phone, message });
      if (!res.ok || !res.data) {
        setError(res.error || 'Gagal mengirim pesan uji coba.');
        return;
      }
      setResult(res.data);
    } finally {
      setSending(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="test-msg-title"
      onClick={() => {
        if (!sending) onClose();
      }}
    >
      <form
        onSubmit={(e) => void handleSubmit(e)}
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-2xl dark:border-neutral-800 dark:bg-neutral-900"
      >
        <div className="flex items-start justify-between gap-3">
          <div>
            <h3
              id="test-msg-title"
              className="font-heading text-base font-bold text-slate-900 dark:text-white"
            >
              Kirim Pesan Uji Coba
            </h3>
            <p className="mt-0.5 text-xs text-slate-500 dark:text-neutral-400">
              Pengirim: <span className="font-semibold text-slate-700 dark:text-neutral-200">{channel.name}</span>
            </p>
          </div>
          <button
            type="button"
            disabled={sending}
            onClick={onClose}
            aria-label="Tutup"
            className="rounded-lg p-1 text-slate-400 transition hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-neutral-800"
          >
            <X className="h-4 w-4" strokeWidth={1.75} />
          </button>
        </div>

        <div className="mt-4 space-y-3">
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-700 dark:text-neutral-300">
              Nomor WhatsApp Tujuan
            </label>
            <input
              required
              autoFocus
              type="tel"
              placeholder="Contoh: 628123456789"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 tabular-nums focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/20 dark:border-neutral-700 dark:bg-neutral-950 dark:text-white"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-700 dark:text-neutral-300">
              Isi Pesan Uji Coba
            </label>
            <textarea
              rows={3}
              value={message}
              onChange={(e) => setMessage(e.target.value)}
              className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/20 dark:border-neutral-700 dark:bg-neutral-950 dark:text-white"
            />
          </div>

          {error && (
            <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700 dark:border-rose-900/50 dark:bg-rose-950/30 dark:text-rose-200">
              {error}
            </div>
          )}

          {result && (
            <div className="flex items-start gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2.5 text-xs text-emerald-800 dark:border-emerald-900/50 dark:bg-emerald-950/30 dark:text-emerald-200">
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" strokeWidth={1.75} />
              <div>
                <p className="font-semibold">Pesan uji coba berhasil dikirim!</p>
                <p className="mt-0.5 tabular-nums opacity-85">
                  Tujuan: +{result.phone} • Waktu kirim: {result.latencyMs} ms
                </p>
              </div>
            </div>
          )}
        </div>

        <div className="mt-5 flex justify-end gap-2">
          <button
            type="button"
            disabled={sending}
            onClick={onClose}
            className="rounded-lg border border-slate-200 px-4 py-2 text-xs font-semibold text-slate-700 transition hover:bg-slate-50 dark:border-neutral-700 dark:text-neutral-200 dark:hover:bg-neutral-800"
          >
            Tutup
          </button>
          <button
            type="submit"
            disabled={sending || !phone.trim()}
            className="inline-flex items-center gap-1.5 rounded-lg bg-primary px-4 py-2 text-xs font-semibold text-primary-foreground shadow-sm transition hover:bg-primary-hover disabled:opacity-50"
          >
            {sending ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" strokeWidth={1.75} />
            ) : (
              <Send className="h-3.5 w-3.5" strokeWidth={1.75} />
            )}
            {sending ? 'Mengirim...' : 'Kirim Pesan Tes'}
          </button>
        </div>
      </form>
    </div>
  );
}
