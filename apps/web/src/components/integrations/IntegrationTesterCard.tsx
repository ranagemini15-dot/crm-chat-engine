'use client';

import { useEffect, useRef, useState } from 'react';
import {
  FileText,
  Image as ImageIcon,
  Link2,
  Loader2,
  MessageSquare,
  Send,
  Sparkles,
  Trash2,
  Upload,
} from 'lucide-react';
import { StatusBadge } from '@/components/shared';
import { useUiFeedback } from '@/components/UiFeedback';
import { API_BASE_URL, apiFetch } from '@/lib/api';
import type { ExternalLogsResponse } from './types';

type TesterMode = 'invoice' | 'image' | 'message';
type AttachmentSource = 'upload' | 'url';

interface UploadedFileState {
  base64: string;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  previewUrl?: string;
}

interface IntegrationTesterCardProps {
  selectedKey: string;
  selectedChannelName?: string;
  selectedChannelEngine?: string;
  selectedChannelStatus?: string;
  onSent: () => Promise<void>;
}

const MAX_UPLOAD_BYTES = 8 * 1024 * 1024; // 8 MB raw -> ~10.7 MB base64 (di bawah limit 15 MB)

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

/**
 * Generates a valid, lightweight PDF 1.4 POS receipt directly in browser memory
 * for instant Evolution API / Baileys PDF delivery testing.
 */
function buildSamplePosReceiptBase64(invoiceNumber: string): {
  base64: string;
  sizeBytes: number;
  fileName: string;
} {
  const safe = (s: string) =>
    s
      .replace(/[^\x20-\x7E]/g, ' ')
      .replace(/\\/g, '\\\\')
      .replace(/\(/g, '\\(')
      .replace(/\)/g, '\\)');

  const lines = [
    'NOTA TRANSAKSI POS (UJI COBA)',
    `No. Invoice : ${invoiceNumber || 'INV-2026-001'}`,
    `Tanggal     : ${new Date().toISOString().slice(0, 19).replace('T', ' ')}`,
    '------------------------------------------',
    '1. Paket Produk A          2 x Rp 50.000',
    '   Subtotal                   Rp 100.000',
    '2. Ongkos Kirim               Rp  15.000',
    '------------------------------------------',
    'TOTAL BAYAR                   Rp 115.000',
    'Status: LUNAS',
    '',
    'Terima kasih telah berbelanja!',
    'Dokumen ini dibuat otomatis untuk uji kirim',
    'PDF melalui Evolution API / WhatsApp.',
  ];

  const streamOps = ['BT', '48 760 Td', '16 TL', '/F1 12 Tf'];
  lines.forEach((line, idx) => {
    if (idx === 1) streamOps.push('/F1 10 Tf');
    streamOps.push(`(${safe(line)}) Tj`);
    streamOps.push('T*');
  });
  streamOps.push('ET');
  const stream = streamOps.join('\n');

  const objs = [
    '1 0 obj << /Type /Catalog /Pages 2 0 R >> endobj',
    '2 0 obj << /Type /Pages /Kids [3 0 R] /Count 1 >> endobj',
    '3 0 obj << /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >> endobj',
    '4 0 obj << /Type /Font /Subtype /Type1 /BaseFont /Courier >> endobj',
    `5 0 obj << /Length ${stream.length} >> stream\n${stream}\nendstream endobj`,
  ];

  let pdf = '%PDF-1.4\n';
  const offsets: number[] = [0];
  for (const obj of objs) {
    offsets.push(pdf.length);
    pdf += `${obj}\n`;
  }
  const xrefPos = pdf.length;
  pdf += `xref\n0 ${objs.length + 1}\n`;
  pdf += '0000000000 65535 f \n';
  for (let i = 1; i < offsets.length; i++) {
    pdf += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`;
  }
  pdf += `trailer << /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${xrefPos}\n%%EOF\n`;

  const base64 = btoa(pdf);
  const safeName = `${(invoiceNumber || 'INV-2026-001').replace(/[^a-zA-Z0-9_-]/g, '_')}.pdf`;
  return { base64, sizeBytes: pdf.length, fileName: safeName };
}

export function IntegrationTesterCard({
  selectedKey,
  selectedChannelName,
  selectedChannelEngine,
  selectedChannelStatus,
  onSent,
}: IntegrationTesterCardProps) {
  const { alertDialog, toast } = useUiFeedback();
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [mode, setMode] = useState<TesterMode>('invoice');
  const [source, setSource] = useState<AttachmentSource>('upload');
  const [phone, setPhone] = useState('');
  const [invoiceNumber, setInvoiceNumber] = useState('INV-2026-001');
  const [mediaUrl, setMediaUrl] = useState('');
  const [customFileName, setCustomFileName] = useState('');
  const [uploadedFile, setUploadedFile] = useState<UploadedFileState | null>(null);
  const [message, setMessage] = useState('');
  const [sending, setSending] = useState(false);

  const [lastResult, setLastResult] = useState<{
    logId: string;
    status: string;
    errorMessage?: string | null;
    messageId?: string | null;
    deduplicated?: boolean;
  } | null>(null);
  const [polling, setPolling] = useState(false);

  // Poll final delivery status when queued
  useEffect(() => {
    if (!lastResult || lastResult.status !== 'queued' || lastResult.logId === '-') {
      setPolling(false);
      return;
    }

    let cancelled = false;
    let attempts = 0;
    setPolling(true);

    const interval = window.setInterval(async () => {
      attempts++;
      try {
        const res = await apiFetch<ExternalLogsResponse>('/external/logs');
        const found = res.items?.find((item) => item.id === lastResult.logId);
        if (!cancelled && found) {
          const respMsgId =
            found.responsePayload && typeof found.responsePayload.messageId === 'string'
              ? found.responsePayload.messageId
              : null;
          setLastResult((prev) =>
            prev
              ? {
                  ...prev,
                  status: found.status,
                  errorMessage: found.errorMessage,
                  messageId: respMsgId,
                }
              : prev,
          );
          if (found.status !== 'queued') {
            window.clearInterval(interval);
            setPolling(false);
            await onSent();
            return;
          }
        }
      } catch {
        // ignore transient polling error
      }
      if (attempts >= 6) {
        window.clearInterval(interval);
        if (!cancelled) setPolling(false);
      }
    }, 2000);

    return () => {
      cancelled = true;
      window.clearInterval(interval);
    };
  }, [lastResult?.logId, lastResult?.status, onSent]);

  const clearAttachment = () => {
    setUploadedFile(null);
    setMediaUrl('');
    setCustomFileName('');
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  const handleModeSwitch = (nextMode: TesterMode) => {
    setMode(nextMode);
    setLastResult(null);
    if (nextMode === 'image' && uploadedFile && !uploadedFile.mimeType.startsWith('image/')) {
      clearAttachment();
    } else if (nextMode === 'invoice' && uploadedFile && uploadedFile.mimeType !== 'application/pdf') {
      clearAttachment();
    }
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    if (file.size > MAX_UPLOAD_BYTES) {
      void alertDialog({
        title: 'Ukuran File Terlalu Besar',
        message: 'Ukuran maksimal file uji kirim adalah 8 MB agar pengiriman Base64 tetap cepat dan stabil.',
        variant: 'warning',
      });
      e.target.value = '';
      return;
    }

    if (mode === 'invoice' && file.type !== 'application/pdf' && !file.name.toLowerCase().endsWith('.pdf')) {
      toast('Mode Nota POS hanya menerima file PDF.', 'error');
      e.target.value = '';
      return;
    }

    if (mode === 'image' && !file.type.startsWith('image/')) {
      toast('Mode Gambar hanya menerima file PNG, JPG, atau WebP.', 'error');
      e.target.value = '';
      return;
    }

    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = String(reader.result || '');
      const match = /^data:([^;]+);base64,([\s\S]+)$/i.exec(dataUrl);
      const mimeType = file.type || match?.[1] || (file.name.toLowerCase().endsWith('.pdf') ? 'application/pdf' : 'application/octet-stream');
      const base64 = match?.[2] || dataUrl;
      setUploadedFile({
        base64,
        fileName: file.name,
        mimeType,
        sizeBytes: file.size,
        previewUrl: mimeType.startsWith('image/') ? dataUrl : undefined,
      });
      setCustomFileName(file.name);
      setSource('upload');
    };
    reader.readAsDataURL(file);
  };

  const handleUseSamplePdf = () => {
    const sample = buildSamplePosReceiptBase64(invoiceNumber.trim() || 'INV-2026-001');
    setSource('upload');
    setUploadedFile({
      base64: sample.base64,
      fileName: sample.fileName,
      mimeType: 'application/pdf',
      sizeBytes: sample.sizeBytes,
    });
    setCustomFileName(sample.fileName);
    if (!message.trim()) {
      setMessage(`Berikut contoh Nota POS *${invoiceNumber.trim() || 'INV-2026-001'}* (uji kirim PDF).`);
    }
    toast(`Contoh Nota PDF "${sample.fileName}" siap dikirim!`, 'success');
  };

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

    const hasUpload = source === 'upload' && Boolean(uploadedFile);
    const hasUrl = source === 'url' && Boolean(mediaUrl.trim());

    if (mode === 'image' && !hasUpload && !hasUrl) {
      toast('Upload file gambar atau masukkan URL gambar terlebih dahulu.', 'error');
      return;
    }

    if (mode === 'message' && !message.trim() && !hasUpload && !hasUrl) {
      toast('Isi pesan teks atau lampirkan file/URL terlebih dahulu.', 'error');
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
              message: message.trim() || undefined,
              ...(hasUpload
                ? {
                    pdfBase64: uploadedFile!.base64,
                    fileName: customFileName.trim() || uploadedFile!.fileName,
                  }
                : hasUrl
                  ? {
                      pdfUrl: mediaUrl.trim(),
                      fileName: customFileName.trim() || undefined,
                    }
                  : {}),
            }
          : {
              phone: phone.trim(),
              message: message.trim() || undefined,
              ...(hasUpload
                ? {
                    mediaBase64: uploadedFile!.base64,
                    mimeType: uploadedFile!.mimeType,
                    fileName: customFileName.trim() || uploadedFile!.fileName,
                  }
                : hasUrl
                  ? {
                      mediaUrl: mediaUrl.trim(),
                      mimeType: mode === 'image' ? 'image/jpeg' : undefined,
                      fileName: customFileName.trim() || undefined,
                    }
                  : {}),
            };

      const res = await fetch(`${API_BASE_URL}${endpoint}`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Number-Key': selectedKey,
          'Idempotency-Key':
            mode === 'invoice'
              ? `${invoiceNumber.trim()}-${Date.now()}`
              : `TEST-${mode.toUpperCase()}-${Date.now()}`,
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
      toast('Uji kirim masuk ke antrean transaksional. Mengecek status pengiriman...', 'success');
      await onSent();
    } catch (err) {
      await alertDialog({
        title: 'Gagal Uji Kirim API',
        message:
          err instanceof Error
            ? err.message
            : 'Periksa kembali format nomor WhatsApp, file/URL lampiran, atau status koneksi nomor pengirim.',
        variant: 'warning',
      });
    } finally {
      setSending(false);
    }
  };

  const isConnected = selectedChannelStatus === 'open' || selectedChannelStatus === 'connected';
  const isCloudApi = selectedChannelEngine === 'WHATSAPP_CLOUD';

  return (
    <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
      <form
        onSubmit={(e) => void handleSubmit(e)}
        className="rounded-xl border border-border bg-card p-6 shadow-[0_1px_2px_rgba(15,23,42,0.04)] lg:col-span-7"
      >
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border pb-4">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="font-heading font-semibold text-foreground">
                Alat Uji Kirim Evolution API (PDF & Gambar)
              </h3>
              {selectedChannelEngine && (
                <StatusBadge tone={isCloudApi ? 'sky' : 'slate'} dot={false}>
                  {isCloudApi ? 'Cloud API' : 'Evolution / Baileys'}
                </StatusBadge>
              )}
              {selectedChannelStatus && (
                <StatusBadge tone={isConnected ? 'emerald' : 'rose'} dot>
                  {isConnected ? 'Terhubung' : 'Terputus'}
                </StatusBadge>
              )}
            </div>
            <p className="mt-0.5 text-xs text-muted-foreground">
              Uji pengiriman nota PDF kasir POS, gambar, atau pesan melalui{' '}
              <span className="font-semibold text-foreground">
                {selectedChannelName || 'nomor terpilih'}
              </span>
              .
            </p>
          </div>

          <div className="flex flex-wrap gap-1.5">
            {(
              [
                { id: 'invoice', label: 'Nota PDF (POS)', icon: FileText },
                { id: 'image', label: 'Gambar', icon: ImageIcon },
                { id: 'message', label: 'Pesan / File', icon: MessageSquare },
              ] as const
            ).map((tab) => {
              const Icon = tab.icon;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => handleModeSwitch(tab.id)}
                  className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                    mode === tab.id
                      ? 'bg-primary text-primary-foreground'
                      : 'border border-border bg-background text-muted-foreground hover:bg-muted'
                  }`}
                >
                  <Icon className="h-3.5 w-3.5" strokeWidth={1.75} />
                  {tab.label}
                </button>
              );
            })}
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
                  Nama File Lampiran (Opsional)
                </label>
                <input
                  placeholder={mode === 'image' ? 'promo.jpg' : 'dokumen.pdf'}
                  value={customFileName}
                  onChange={(e) => setCustomFileName(e.target.value)}
                  className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm text-foreground outline-none focus:border-primary focus:ring-2 focus:ring-primary/20"
                />
              </div>
            )}
          </div>

          {/* Attachment Source Selector */}
          <div className="space-y-3 rounded-xl border border-border bg-muted/30 p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-semibold text-foreground">
                {mode === 'invoice'
                  ? 'Lampiran Nota PDF'
                  : mode === 'image'
                    ? 'Lampiran Gambar (PNG/JPG/WebP)'
                    : 'Lampiran Opsional (PDF / Gambar)'}
              </span>
              <div className="inline-flex rounded-lg border border-border bg-background p-0.5 text-[11px]">
                <button
                  type="button"
                  onClick={() => setSource('upload')}
                  className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 font-semibold transition ${
                    source === 'upload'
                      ? 'bg-primary text-primary-foreground'
                      : 'text-muted-foreground hover:text-foreground'
                  }`}
                >
                  <Upload className="h-3 w-3" strokeWidth={1.75} />
                  Upload File
                </button>
                <button
                  type="button"
                  onClick={() => setSource('url')}
                  className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 font-semibold transition ${
                    source === 'url'
                      ? 'bg-primary text-primary-foreground'
                      : 'text-muted-foreground hover:text-foreground'
                  }`}
                >
                  <Link2 className="h-3 w-3" strokeWidth={1.75} />
                  URL Publik
                </button>
              </div>
            </div>

            {source === 'upload' ? (
              <div className="space-y-2.5">
                <div className="flex flex-wrap items-center gap-2">
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept={
                      mode === 'invoice'
                        ? '.pdf,application/pdf'
                        : mode === 'image'
                          ? 'image/png,image/jpeg,image/webp'
                          : '.pdf,application/pdf,image/png,image/jpeg,image/webp'
                    }
                    onChange={handleFileChange}
                    className="block max-w-full flex-1 text-xs text-muted-foreground file:mr-3 file:rounded-lg file:border-0 file:bg-primary/10 file:px-3 file:py-1.5 file:text-xs file:font-semibold file:text-primary hover:file:bg-primary/15"
                  />
                  {mode === 'invoice' && (
                    <button
                      type="button"
                      onClick={handleUseSamplePdf}
                      className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-border bg-card px-2.5 py-1.5 text-xs font-semibold text-foreground transition hover:border-primary hover:text-primary"
                    >
                      <Sparkles className="h-3.5 w-3.5 text-primary" strokeWidth={1.75} />
                      Pakai Contoh Nota PDF
                    </button>
                  )}
                </div>

                {uploadedFile && (
                  <div className="flex items-center justify-between gap-3 rounded-lg border border-border bg-card p-3">
                    <div className="flex min-w-0 items-center gap-3">
                      {uploadedFile.previewUrl ? (
                        <img
                          src={uploadedFile.previewUrl}
                          alt={uploadedFile.fileName}
                          className="h-12 w-12 shrink-0 rounded-md border border-border object-cover"
                        />
                      ) : (
                        <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-rose-50 text-rose-600">
                          <FileText className="h-5 w-5" strokeWidth={1.75} />
                        </div>
                      )}
                      <div className="min-w-0 text-xs">
                        <div className="truncate font-semibold text-foreground">
                          {uploadedFile.fileName}
                        </div>
                        <div className="text-muted-foreground tabular-nums">
                          {uploadedFile.mimeType} • {formatBytes(uploadedFile.sizeBytes)}
                        </div>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={clearAttachment}
                      className="rounded-lg p-1.5 text-muted-foreground hover:bg-rose-50 hover:text-rose-600"
                      aria-label="Hapus lampiran"
                    >
                      <Trash2 className="h-4 w-4" strokeWidth={1.75} />
                    </button>
                  </div>
                )}

                <p className="text-[11px] text-muted-foreground">
                  Maksimal 8 MB. File otomatis dikonversi ke Base64 murni (tanpa prefix data URI) agar aman dibaca Evolution API.
                </p>
              </div>
            ) : (
              <input
                placeholder={
                  mode === 'invoice'
                    ? 'https://pos.perusahaan.com/nota-001.pdf'
                    : mode === 'image'
                      ? 'https://contoh.com/gambar-promo.jpg'
                      : 'https://contoh.com/lampiran.pdf'
                }
                value={mediaUrl}
                onChange={(e) => setMediaUrl(e.target.value)}
                className="w-full rounded-lg border border-border bg-card px-3 py-2 text-sm text-foreground outline-none focus:border-primary focus:ring-2 focus:ring-primary/20"
              />
            )}
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium text-foreground">
              {mode === 'invoice'
                ? 'Pesan Pengantar / Caption (Opsional)'
                : mode === 'image'
                  ? 'Caption Gambar (Opsional)'
                  : 'Isi Pesan WhatsApp'}
            </label>
            <textarea
              rows={3}
              required={mode === 'message' && !uploadedFile && !mediaUrl.trim()}
              placeholder={
                mode === 'invoice'
                  ? 'Kosongkan untuk memakai pesan nota bawaan...'
                  : mode === 'image'
                    ? 'Tulis caption gambar (opsional)...'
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
            {sending ? (
              <Loader2 className="h-4 w-4 animate-spin" strokeWidth={1.75} />
            ) : (
              <Send className="h-4 w-4" strokeWidth={1.75} />
            )}
            {sending
              ? 'Mengirim ke Antrean...'
              : mode === 'invoice'
                ? 'Uji Kirim Nota PDF POS'
                : mode === 'image'
                  ? 'Uji Kirim Gambar'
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
              <span className="text-muted-foreground">Status Pengiriman</span>
              <StatusBadge
                tone={
                  lastResult.status === 'sent'
                    ? 'emerald'
                    : lastResult.status === 'failed'
                      ? 'rose'
                      : 'amber'
                }
                dot
                pulse={polling || lastResult.status === 'queued'}
              >
                {lastResult.status === 'sent'
                  ? 'Terkirim'
                  : lastResult.status === 'failed'
                    ? 'Gagal'
                    : 'Dalam Antrean'}
              </StatusBadge>
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="text-muted-foreground">ID Log</span>
              <span className="font-mono font-semibold text-foreground">{lastResult.logId}</span>
            </div>
            {lastResult.messageId && (
              <div className="flex items-center justify-between gap-2">
                <span className="text-muted-foreground">WA Message ID</span>
                <span className="truncate font-mono text-[11px] text-foreground">
                  {lastResult.messageId}
                </span>
              </div>
            )}
            {lastResult.errorMessage && (
              <div className="rounded-lg border border-rose-200 bg-rose-50 p-2.5 text-rose-700">
                {lastResult.errorMessage}
              </div>
            )}
            <p className="text-muted-foreground">
              {lastResult.status === 'queued'
                ? 'Sedang diproses oleh antrean transaksional prioritas tinggi...'
                : 'Hasil lengkap tersimpan pada tab Log Pengiriman API.'}
            </p>
          </div>
        ) : (
          <p className="rounded-xl border border-dashed border-border p-5 text-center text-xs text-muted-foreground">
            Belum ada hasil uji kirim pada sesi ini. Pilih mode Nota PDF atau Gambar lalu klik tombol uji kirim.
          </p>
        )}

        <div className="rounded-xl border border-border bg-accent/40 p-4 text-xs text-foreground">
          <div className="font-semibold">Dukungan Nota PDF POS (Evolution API)</div>
          <ul className="mt-2 list-disc space-y-1 pl-4 text-muted-foreground">
            <li>
              Endpoint <code className="font-mono text-foreground">POST /api/v1/external/send-invoice</code>{' '}
              mendukung <code className="font-mono text-foreground">pdfBase64</code> maupun{' '}
              <code className="font-mono text-foreground">pdfUrl</code> hingga ~10 MB (limit JSON 15 MB).
            </li>
            <li>
              Prefix <code className="font-mono text-foreground">data:application/pdf;base64,</code>{' '}
              otomatis dibersihkan agar file PDF tidak korup di Evolution API / Baileys.
            </li>
            <li>
              Selalu kirim <code className="font-mono text-foreground">Idempotency-Key</code> agar
              nota POS tidak terkirim ganda saat kasir retry.
            </li>
          </ul>
        </div>
      </div>
    </div>
  );
}
