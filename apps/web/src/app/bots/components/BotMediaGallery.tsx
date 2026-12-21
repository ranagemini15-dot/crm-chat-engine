'use client';

import { useEffect, useState } from 'react';
import { Eye, FileText, Image as ImageIcon, Plus, Trash2, Upload, X } from 'lucide-react';
import { EmptyState } from '@/components/EmptyState';
import { useUiFeedback } from '@/components/UiFeedback';
import { apiFetch } from '@/lib/api';
import type { BotConfigItem, BotMediaItem } from '../types';

interface BotMediaGalleryPanelProps {
  configs: BotConfigItem[];
  mediaItems: BotMediaItem[];
  scopeBotRole?: string;
  onChanged: () => Promise<void>;
  onNotice?: (message: string) => void;
}

export function BotMediaGalleryPanel({
  configs,
  mediaItems,
  scopeBotRole,
  onChanged,
  onNotice,
}: BotMediaGalleryPanelProps) {
  const { toast, confirmDialog } = useUiFeedback();
  const [showAddForm, setShowAddForm] = useState(false);
  const [mediaFile, setMediaFile] = useState<File | null>(null);
  const [mediaTitle, setMediaTitle] = useState('');
  const [mediaDesc, setMediaDesc] = useState('');
  const [mediaKeywords, setMediaKeywords] = useState('');
  const [mediaFallbackUrl, setMediaFallbackUrl] = useState('');
  const [mediaScope, setMediaScope] = useState<string>('all');
  const [mediaUploading, setMediaUploading] = useState(false);
  const [detailMediaItem, setDetailMediaItem] = useState<BotMediaItem | null>(null);

  useEffect(() => {
    setShowAddForm(false);
    setMediaScope('all');
  }, [scopeBotRole]);

  const visibleMedia = scopeBotRole
    ? mediaItems.filter((m) => m.botRole === scopeBotRole || m.botRole === 'all')
    : mediaItems;

  const handleUploadMedia = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!mediaFile || !mediaTitle.trim()) return;
    setMediaUploading(true);
    try {
      const form = new FormData();
      form.append('file', mediaFile);
      form.append('title', mediaTitle.trim());
      if (mediaDesc.trim()) form.append('description', mediaDesc.trim());
      if (mediaKeywords.trim()) form.append('keywords', mediaKeywords.trim());
      if (mediaFallbackUrl.trim()) form.append('fallbackUrl', mediaFallbackUrl.trim());
      form.append('botRole', mediaScope || 'all');
      await apiFetch('/bots/media/upload', { method: 'POST', body: form });
      setMediaFile(null);
      setMediaTitle('');
      setMediaDesc('');
      setMediaKeywords('');
      setMediaFallbackUrl('');
      setShowAddForm(false);
      toast('File berhasil disimpan ke Galeri Bot!', 'success');
      onNotice?.('File berhasil disimpan ke Galeri Bot!');
      await onChanged();
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Gagal mengunggah file galeri.', 'error');
    } finally {
      setMediaUploading(false);
    }
  };

  const handleToggleMediaActive = async (item: BotMediaItem) => {
    try {
      await apiFetch(`/bots/media/${item.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ isActive: !item.isActive }),
      });
      await onChanged();
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Gagal mengubah status file galeri.', 'error');
    }
  };

  const handleDeleteMedia = async (item: BotMediaItem) => {
    const ok = await confirmDialog({
      title: 'Hapus File Galeri?',
      message: `Hapus "${item.title}" dari galeri bot? File yang dihapus tidak bisa dikembalikan.`,
      confirmLabel: 'Ya, Hapus File',
      cancelLabel: 'Batal',
      danger: true,
    });
    if (!ok) return;

    try {
      await apiFetch(`/bots/media/${item.id}`, { method: 'DELETE' });
      toast('File galeri berhasil dihapus.', 'success');
      await onChanged();
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Gagal menghapus file galeri.', 'error');
    }
  };

  const handleRelearnMedia = async (id: string) => {
    toast('Sedang mempelajari ulang isi file/gambar dengan AI...', 'info');
    onNotice?.('Sedang mempelajari ulang isi file/gambar dengan AI...');
    try {
      await apiFetch(`/bots/media/${id}/relearn`, { method: 'POST' });
      toast('Isi file/gambar berhasil dipelajari ulang dan siap dijawab oleh bot!', 'success');
      onNotice?.('Isi file/gambar berhasil dipelajari ulang dan siap dijawab oleh bot!');
      await onChanged();
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Gagal mempelajari ulang file.', 'error');
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="text-sm font-semibold text-foreground">
            Galeri File &amp; Gambar (Kirim Otomatis via Chat)
          </div>
          <p className="text-xs text-muted-foreground">
            File bertanda{' '}
            <span className="font-semibold text-emerald-700 dark:text-emerald-400">
              Universal (Semua Bot)
            </span>{' '}
            bisa dipakai oleh seluruh bot. Nonaktifkan katalog lama (misal 2024) agar bot hanya
            membaca &amp; mengirim katalog aktif (misal 2026).
          </p>
        </div>
        <button
          type="button"
          onClick={() => {
            setMediaScope('all');
            setShowAddForm((prev) => !prev);
          }}
          className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-primary px-3 py-1.5 text-xs font-semibold text-primary-foreground transition hover:bg-primary-hover"
        >
          <Plus className="h-3.5 w-3.5" strokeWidth={1.75} />
          {showAddForm ? 'Tutup Form' : 'Tambah File / Gambar'}
        </button>
      </div>

      {showAddForm && (
        <form
          onSubmit={(e) => void handleUploadMedia(e)}
          className="space-y-3 rounded-xl border border-emerald-200 bg-emerald-50/40 p-4 dark:border-emerald-900/50 dark:bg-emerald-950/20"
        >
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div>
              <label className="mb-1 block text-xs font-semibold text-foreground">
                Judul File / Katalog
              </label>
              <input
                required
                placeholder="Contoh: Katalog Lengkap Quran Syaamil"
                value={mediaTitle}
                onChange={(e) => setMediaTitle(e.target.value)}
                className="w-full rounded-lg border border-border bg-background px-3 py-2 text-xs text-foreground focus:border-primary focus:outline-none"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-foreground">
                Berlaku Untuk Bot
              </label>
              <select
                value={mediaScope}
                onChange={(e) => setMediaScope(e.target.value)}
                className="w-full rounded-lg border border-border bg-background px-3 py-2 text-xs text-foreground focus:border-primary focus:outline-none"
              >
                <option value="all">Universal (Semua Bot)</option>
                {configs.map((b) => (
                  <option key={b.botRole} value={b.botRole}>
                    Khusus {b.displayName || b.botRole}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-foreground">
                Kata Kunci Pemicu (Opsional)
              </label>
              <input
                placeholder="Contoh: quran mina, katalog, gambar"
                value={mediaKeywords}
                onChange={(e) => setMediaKeywords(e.target.value)}
                className="w-full rounded-lg border border-border bg-background px-3 py-2 text-xs text-foreground focus:border-primary focus:outline-none"
              />
            </div>
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold text-foreground">
              Deskripsi Isi File (Agar Bot Paham Kapan Menawarkan File Ini)
            </label>
            <input
              placeholder="Contoh: Berisi foto, spesifikasi, dan harga lengkap Quran Mina serta seri Al-Quran lainnya"
              value={mediaDesc}
              onChange={(e) => setMediaDesc(e.target.value)}
              className="w-full rounded-lg border border-border bg-background px-3 py-2 text-xs text-foreground focus:border-primary focus:outline-none"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold text-foreground">
              Link Lengkap (Opsional — Disertakan Saat Mengirim File)
            </label>
            <input
              type="url"
              placeholder="https://katalog.tokoanda.com"
              value={mediaFallbackUrl}
              onChange={(e) => setMediaFallbackUrl(e.target.value)}
              className="w-full rounded-lg border border-border bg-background px-3 py-2 text-xs text-foreground focus:border-primary focus:outline-none"
            />
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <input
              required
              type="file"
              accept=".pdf,image/png,image/jpeg,image/webp"
              onChange={(e) => setMediaFile(e.target.files?.[0] ?? null)}
              className="flex-1 text-xs text-foreground"
            />
            <button
              type="submit"
              disabled={mediaUploading || !mediaFile || !mediaTitle.trim()}
              className="inline-flex items-center gap-1.5 rounded-lg bg-primary px-4 py-2 text-xs font-semibold text-primary-foreground transition hover:bg-primary-hover disabled:opacity-50"
            >
              <Upload className="h-3.5 w-3.5" strokeWidth={1.75} />
              {mediaUploading ? 'Mengunggah...' : 'Simpan ke Galeri'}
            </button>
          </div>
        </form>
      )}

      {visibleMedia.length === 0 ? (
        <EmptyState
          icon={ImageIcon}
          title="Galeri File & Gambar Masih Kosong"
          description="Unggah PDF katalog atau foto produk agar bot bisa mengirimkannya otomatis saat pelanggan meminta."
          actionLabel="+ Tambah File / Gambar"
          onAction={() => {
            setMediaScope('all');
            setShowAddForm(true);
          }}
        />
      ) : (
        <div className="grid grid-cols-1 gap-3.5 md:grid-cols-2">
          {visibleMedia.map((item) => (
            <div
              key={item.id}
              className="flex flex-col justify-between rounded-xl border border-border bg-card p-4 shadow-sm transition hover:border-primary/40"
            >
              <div>
                <div className="flex items-start justify-between gap-2">
                  <div className="flex min-w-0 items-center gap-2.5">
                    <div
                      className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl ${
                        item.mediaType === 'image'
                          ? 'bg-emerald-50 text-emerald-600 dark:bg-emerald-500/15 dark:text-emerald-400'
                          : 'bg-sky-50 text-sky-600 dark:bg-sky-500/15 dark:text-sky-400'
                      }`}
                    >
                      {item.mediaType === 'image' ? (
                        <ImageIcon className="h-4 w-4" strokeWidth={1.75} />
                      ) : (
                        <FileText className="h-4 w-4" strokeWidth={1.75} />
                      )}
                    </div>
                    <div className="min-w-0">
                      <h4 className="truncate text-sm font-semibold text-foreground">
                        {item.title}
                      </h4>
                      <div className="truncate text-[11px] text-muted-foreground">
                        {item.fileName}
                      </div>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => void handleToggleMediaActive(item)}
                    className={`shrink-0 rounded-full px-2.5 py-0.5 text-[11px] font-semibold transition ${
                      item.isActive
                        ? 'bg-emerald-50 text-emerald-700 ring-1 ring-emerald-600/15 dark:bg-emerald-500/15 dark:text-emerald-300'
                        : 'bg-muted text-muted-foreground'
                    }`}
                  >
                    {item.isActive ? 'Aktif' : 'Nonaktif'}
                  </button>
                </div>

                <div className="mt-3 flex flex-wrap items-center gap-1.5">
                  <span className="rounded-full bg-muted px-2 py-0.5 text-[10px] font-medium text-muted-foreground">
                    {item.mediaType === 'image' ? 'Gambar' : 'PDF'}
                  </span>
                  <span
                    className={`rounded-full px-2 py-0.5 text-[10px] font-medium ${
                      item.botRole === 'all'
                        ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300'
                        : 'bg-indigo-50 text-indigo-700 dark:bg-indigo-500/15 dark:text-indigo-300'
                    }`}
                  >
                    {item.botRole === 'all' ? 'Universal (Semua Bot)' : `Khusus ${item.botRole}`}
                  </span>
                  <span
                    className={`rounded-full px-2 py-0.5 text-[10px] font-medium ${
                      item.aiSummary
                        ? 'bg-sky-50 text-sky-700 dark:bg-sky-500/15 dark:text-sky-300'
                        : 'bg-amber-50 text-amber-700 dark:bg-amber-500/15 dark:text-amber-300'
                    }`}
                  >
                    {item.aiSummary ? '✓ Dipelajari AI' : 'Belum Dipelajari'}
                  </span>
                </div>

                {item.description && (
                  <p className="mt-2 line-clamp-2 text-[11px] text-muted-foreground">
                    {item.description}
                  </p>
                )}
              </div>

              <div className="mt-4 flex items-center justify-between gap-2 border-t border-border pt-3">
                <button
                  type="button"
                  onClick={() => setDetailMediaItem(item)}
                  className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg border border-sky-200 bg-sky-50 px-3 py-1.5 text-[11px] font-semibold text-sky-700 transition hover:bg-sky-100 dark:border-sky-900/60 dark:bg-sky-950/40 dark:text-sky-300"
                >
                  <Eye className="h-3.5 w-3.5" strokeWidth={1.75} />
                  Lihat Detail AI
                </button>
                <button
                  type="button"
                  onClick={() => void handleRelearnMedia(item.id)}
                  className="rounded-lg bg-muted px-2.5 py-1.5 text-[11px] font-medium text-foreground transition hover:bg-muted/80"
                >
                  Pelajari Ulang
                </button>
                <button
                  type="button"
                  onClick={() => void handleDeleteMedia(item)}
                  title="Hapus File"
                  className="rounded-lg p-1.5 text-muted-foreground transition hover:bg-rose-50 hover:text-rose-600 dark:hover:bg-rose-950/40"
                >
                  <Trash2 className="h-4 w-4" strokeWidth={1.75} />
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Sub-modal Detail Hasil Pembelajaran / Ekstrak AI */}
      {detailMediaItem && (
        <div className="fixed inset-0 z-[102] flex items-center justify-center bg-slate-900/60 p-4 backdrop-blur-[2px]">
          <div className="flex max-h-[88vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-border bg-card shadow-2xl">
            <div className="flex items-start justify-between gap-3 border-b border-border px-6 py-4">
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <h3 className="text-base font-bold text-foreground">{detailMediaItem.title}</h3>
                  <span className="rounded-full bg-muted px-2 py-0.5 text-[10px] font-semibold text-muted-foreground">
                    {detailMediaItem.mediaType === 'image' ? 'Gambar' : 'PDF'}
                  </span>
                  <span
                    className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                      detailMediaItem.isActive
                        ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300'
                        : 'bg-muted text-muted-foreground'
                    }`}
                  >
                    {detailMediaItem.isActive ? 'Aktif' : 'Nonaktif'}
                  </span>
                </div>
                <p className="mt-0.5 text-xs text-muted-foreground">
                  {detailMediaItem.fileName}
                  {detailMediaItem.fallbackUrl ? ` • Link: ${detailMediaItem.fallbackUrl}` : ''}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setDetailMediaItem(null)}
                className="rounded-xl p-1.5 text-muted-foreground transition hover:bg-muted"
              >
                <X className="h-5 w-5" strokeWidth={1.75} />
              </button>
            </div>

            <div className="flex-1 space-y-4 overflow-y-auto p-6 text-xs">
              {detailMediaItem.description && (
                <div className="rounded-xl border border-border bg-muted/40 px-4 py-3 text-foreground">
                  <span className="font-semibold">Keterangan: </span>
                  {detailMediaItem.description}
                </div>
              )}

              <div>
                <div className="mb-1.5 text-xs font-bold text-foreground">
                  Hasil Pembelajaran &amp; Ekstraksi AI:
                </div>
                {detailMediaItem.aiSummary ? (
                  <div className="whitespace-pre-wrap rounded-xl border border-emerald-200 bg-emerald-50/60 p-4 leading-relaxed text-emerald-950 dark:border-emerald-900/40 dark:bg-emerald-950/20 dark:text-emerald-100">
                    {detailMediaItem.aiSummary}
                  </div>
                ) : (
                  <div className="rounded-xl border border-dashed border-border p-6 text-center text-muted-foreground">
                    File ini belum memiliki ringkasan ekstraksi AI. Klik &quot;Pelajari Ulang&quot;
                    untuk mengekstrak isi dokumen secara multimodal.
                  </div>
                )}
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 border-t border-border px-6 py-3.5">
              <button
                type="button"
                onClick={() => {
                  void handleRelearnMedia(detailMediaItem.id);
                  setDetailMediaItem(null);
                }}
                className="rounded-xl border border-border bg-background px-4 py-2 text-xs font-semibold text-foreground transition hover:bg-muted"
              >
                Pelajari Ulang AI
              </button>
              <button
                type="button"
                onClick={() => setDetailMediaItem(null)}
                className="rounded-xl bg-primary px-4 py-2 text-xs font-semibold text-primary-foreground transition hover:bg-primary-hover"
              >
                Tutup
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

interface UniversalGalleryModalProps {
  open: boolean;
  onClose: () => void;
  configs: BotConfigItem[];
  mediaItems: BotMediaItem[];
  onChanged: () => Promise<void>;
  onNotice?: (message: string) => void;
}

export function UniversalGalleryModal({
  open,
  onClose,
  configs,
  mediaItems,
  onChanged,
  onNotice,
}: UniversalGalleryModalProps) {
  if (!open) return null;

  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-900/60 p-4 backdrop-blur-[2px]">
      <div className="flex max-h-[88vh] w-full max-w-3xl flex-col overflow-hidden rounded-2xl border border-border bg-card shadow-2xl">
        <div className="flex items-center justify-between border-b border-border px-6 py-4">
          <div>
            <h3 className="text-base font-bold text-foreground">
              Galeri Universal — Semua Bot
            </h3>
            <p className="text-xs text-muted-foreground">
              Kelola katalog PDF, brosur, dan foto produk yang dapat dikirim otomatis oleh semua bot.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl p-2 text-muted-foreground transition hover:bg-muted"
          >
            <X className="h-5 w-5" strokeWidth={1.75} />
          </button>
        </div>
        <div className="flex-1 overflow-y-auto p-6">
          <BotMediaGalleryPanel
            configs={configs}
            mediaItems={mediaItems}
            onChanged={onChanged}
            onNotice={onNotice}
          />
        </div>
      </div>
    </div>
  );
}
