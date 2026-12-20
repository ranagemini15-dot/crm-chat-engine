'use client';

import { useState } from 'react';
import { FileText, MessageSquare, Send } from 'lucide-react';
import { StatusBadge } from '@/components/shared';
import { useUiFeedback } from '@/components/UiFeedback';
import { API_BASE_URL } from '@/lib/api';

interface IntegrationTesterCardProps {
  selectedKey: string;
  selectedChannelName?: string;
  onSent: () => Promise<void>;
}

export function IntegrationTesterCard({
  selectedKey,
  selectedChannelName,
  onSent,
}: IntegrationTesterCardProps) {
  const { alertDialog, toast } = useUiFeedback();
  const [mode, setMode] = useState<'invoice' | 'message'>('invoice');
  const [phone, setPhone] = useState('');
  const [invoiceNumber, setInvoiceNumber] = useState('INV-2026-001');
  const [mediaUrl, setMediaUrl] = useState('');
  const [message, setMessage] = useState('');
  const [sending, setSending] = useState(false);
  const [lastResult, setLastResult] = useState<{
    logId: string;
    status: string;
    deduplicated?: boolean;
  } | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedKey) {
      await alertDialog({
        title: 'Nomor Pengirim Belum Dipilih',
        message: 'Pilih nomor WhatsApp pengirim terlebih dahulu pada bagian Kredensial di atas.',
        variant: 'warning',
      });
      return;
    }

    if (mode === 'message' && !message.trim() && !mediaUrl.trim()) {
      toast('Isi pesan teks atau URL lampiran terlebih dahulu.', 'error');
      return;
    }

    setSending(true);
    setLastResult(null);
    try {
      const endpoint = mode === 'invoice' ? '/external/send-invoice' : '/external/send-message';
      const body =
        mode === 'invoice'
          ? {
              phone: phone.trim(),
              invoiceNumber: invoiceNumber.trim(),
              pdfUrl: mediaUrl.trim() || undefined,
              message: message.trim() || undefined,
            }
          : {
              phone: phone.trim(),
              message: message.trim() || undefined,
              mediaUrl: mediaUrl.trim() || undefined,
            };

      const res = await fetch(`${API_BASE_URL}${endpoint}`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Number-Key': selectedKey,
          'Idempotency-Key':
            mode === 'invoice'
              ? `${invoiceNumber.trim()}-${Date.now()}`
              : `TEST-MSG-${Date.now()}`,
        },
        body: JSON.stringify(body),
      });

      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        logId?: string;
        status?: string;
        deduplicated?: boolean;
        message?: string | string[];
      };

      if (!res.ok) {
        const msg = Array.isArray(data.message)
          ? data.message.join(', ')
          : data.message || 'Gagal mengirim permintaan uji coba.';
        throw new Error(msg);
      }

      setLastResult({
        logId: data.logId ?? '-',
        status: data.status ?? 'queued',
        deduplicated: data.deduplicated,
      });
      toast('Permintaan uji kirim berhasil masuk ke antrean prioritas tinggi!', 'success');
      await onSent();
    } catch (err) {
      await alertDialog({
        title: 'Gagal Uji Kirim API',
        message:
          err instanceof Error
            ? err.message
            : 'Periksa kembali format nomor WhatsApp, URL lampiran, atau status koneksi nomor pengirim.',
        variant: 'warning',
      });
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
      <form
        onSubmit={(e) => void handleSubmit(e)}
        className="rounded-xl border border-border bg-card p-6 shadow-[0_1px_2px_rgba(15,23,42,0.04)] lg:col-span-7"
      >
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border pb-4">
          <div>
            <h3 className="font-heading font-semibold text-foreground">
              Simulator Uji Kirim Transaksional
            </h3>
            <p className="mt-0.5 text-xs text-muted-foreground">
              Uji pengiriman nota atau pesan langsung melalui{' '}
              <span className="font-semibold text-foreground">
                {selectedChannelName || 'nomor terpilih'}
              </span>
              .
            </p>
          </div>
          <div className="flex gap-1.5">
            <button
              type="button"
              onClick={() => {
                setMode('invoice');
                setLastResult(null);
              }}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                mode === 'invoice'
                  ? 'bg-primary text-primary-foreground'
                  : 'border border-border bg-background text-muted-foreground hover:bg-muted'
              }`}
            >
              <FileText className="h-3.5 w-3.5" strokeWidth={1.75} />
              Nota / Invoice
            </button>
            <button
              type="button"
              onClick={() => {
                setMode('message');
                setLastResult(null);
              }}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                mode === 'message'
                  ? 'bg-primary text-primary-foreground'
                  : 'border border-border bg-background text-muted-foreground hover:bg-muted'
              }`}
            >
              <MessageSquare className="h-3.5 w-3.5" strokeWidth={1.75} />
              Pesan / Media
            </button>
          </div>
        </div>

        <div className="mt-5 space-y-4 text-sm">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-medium text-foreground">
                Nomor WhatsApp Tujuan
              </label>
              <input
                required
                placeholder="628123456789"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm tabular-nums text-foreground outline-none focus:border-primary focus:ring-2 focus:ring-primary/20"
              />
            </div>

            {mode === 'invoice' ? (
              <div>
                <label className="mb-1 block text-xs font-medium text-foreground">
                  Nomor Invoice / Nota
                </label>
                <input
                  required
                  placeholder="INV-2026-001"
                  value={invoiceNumber}
                  onChange={(e) => setInvoiceNumber(e.target.value)}
                  className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm text-foreground outline-none focus:border-primary focus:ring-2 focus:ring-primary/20"
                />
              </div>
            ) : (
              <div>
                <label className="mb-1 block text-xs font-medium text-foreground">
                  URL Media / PDF (Opsional)
                </label>
                <input
                  placeholder="https://contoh.com/lampiran.pdf"
                  value={mediaUrl}
                  onChange={(e) => setMediaUrl(e.target.value)}
                  className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm text-foreground outline-none focus:border-primary focus:ring-2 focus:ring-primary/20"
                />
              </div>
            )}
          </div>

          {mode === 'invoice' && (
            <div>
              <label className="mb-1 block text-xs font-medium text-foreground">
                URL File PDF Nota (Opsional)
              </label>
              <input
                placeholder="https://pos.perusahaan.com/nota-001.pdf"
                value={mediaUrl}
                onChange={(e) => setMediaUrl(e.target.value)}
                className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm text-foreground outline-none focus:border-primary focus:ring-2 focus:ring-primary/20"
              />
            </div>
          )}

          <div>
            <label className="mb-1 block text-xs font-medium text-foreground">
              {mode === 'invoice' ? 'Pesan Pengantar (Opsional)' : 'Isi Pesan WhatsApp'}
            </label>
            <textarea
              rows={3}
              required={mode === 'message' && !mediaUrl.trim()}
              placeholder={
                mode === 'invoice'
                  ? 'Kosongkan untuk memakai pesan nota bawaan...'
                  : 'Tulis pesan notifikasi yang ingin diuji...'
              }
              value={message}
              onChange={(e) => setMessage(e.target.value)}
              className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm text-foreground outline-none focus:border-primary focus:ring-2 focus:ring-primary/20"
            />
          </div>

          <button
            type="submit"
            disabled={!selectedKey || sending}
            className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-primary py-2.5 text-sm font-semibold text-primary-foreground transition hover:bg-primary-hover disabled:opacity-50"
          >
            <Send className="h-4 w-4" strokeWidth={1.75} />
            {sending
              ? 'Mengirim ke Antrean...'
              : mode === 'invoice'
                ? 'Kirim Nota Percobaan'
                : 'Kirim Pesan Percobaan'}
          </button>
        </div>
      </form>

      <div className="space-y-4 rounded-xl border border-border bg-card p-6 shadow-[0_1px_2px_rgba(15,23,42,0.04)] lg:col-span-5">
        <h3 className="font-heading text-sm font-semibold text-foreground">
          Hasil Uji Kirim Terakhir
        </h3>
        {lastResult ? (
          <div className="space-y-3 rounded-xl border border-border bg-muted/40 p-4 text-xs">
            <div className="flex items-center justify-between gap-2">
              <span className="text-muted-foreground">Status Antrean</span>
              <StatusBadge tone="emerald">{lastResult.status}</StatusBadge>
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="text-muted-foreground">ID Log</span>
              <span className="font-mono font-semibold text-foreground">{lastResult.logId}</span>
            </div>
            <p className="text-muted-foreground">
              Permintaan sudah masuk ke antrean transaksional prioritas tinggi. Pantau status pengiriman finalnya pada tab{' '}
              <span className="font-semibold text-foreground">Log Pengiriman API</span>.
            </p>
          </div>
        ) : (
          <p className="rounded-xl border border-dashed border-border p-5 text-center text-xs text-muted-foreground">
            Belum ada hasil uji kirim pada sesi ini. Isi formulir di samping lalu klik tombol kirim.
          </p>
        )}

        <div className="rounded-xl border border-border bg-accent/40 p-4 text-xs text-foreground">
          <div className="font-semibold">Tips Integrasi Aman</div>
          <ul className="mt-2 list-disc space-y-1 pl-4 text-muted-foreground">
            <li>
              Selalu kirim header <code className="font-mono text-foreground">Idempotency-Key</code>{' '}
              (misal nomor transaksi) agar nota tidak terkirim ganda saat kasir retry.
            </li>
            <li>Nomor berawalan <code className="font-mono text-foreground">08xx</code> otomatis dinormalisasi ke <code className="font-mono text-foreground">628xx</code>.</li>
            <li>Gunakan URL file PDF yang dapat diakses publik tanpa halaman login.</li>
          </ul>
        </div>
      </div>
    </div>
  );
}
