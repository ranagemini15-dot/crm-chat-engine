'use client';

import { useEffect, useState } from 'react';
import {
  CheckCircle2,
  Database,
  Eye,
  FileText,
  Globe,
  Loader2,
  Pencil,
  Plus,
  Send,
  ShieldCheck,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { EmptyState } from '@/components/EmptyState';
import { useUiFeedback } from '@/components/UiFeedback';
import { WhatsAppText } from '@/components/WhatsAppText';
import { apiFetch } from '@/lib/api';
import {
  TITLE_SUGGESTIONS,
  buildDbConnectionUrl,
  createDbDraftFromSource,
  createDefaultDbDraft,
} from '../constants';
import type {
  BotConfigItem,
  BotMediaItem,
  DbSourceDraftState,
  DbSourceItem,
  GroupedDocument,
  SandboxMeta,
} from '../types';
import { BotMediaGalleryPanel } from './BotMediaGallery';
import { DbSourceBuilder } from './DbSourceBuilder';

interface BotBrainModalProps {
  bot: BotConfigItem | null;
  onClose: () => void;
  configs: BotConfigItem[];
  documents: GroupedDocument[];
  dbSources: DbSourceItem[];
  mediaItems: BotMediaItem[];
  onChanged: () => Promise<void>;
  onNotice?: (message: string) => void;
}

interface SimMessageEntry {
  role: 'user' | 'model';
  text: string;
  attachments?: Array<{
    id: string;
    title: string;
    mediaType: string;
    fileName: string;
    fallbackUrl: string | null;
  }>;
  tokensUsed?: number;
  sandboxMeta?: SandboxMeta;
}

export function BotBrainModal({
  bot,
  onClose,
  configs,
  documents,
  dbSources,
  mediaItems,
  onChanged,
  onNotice,
}: BotBrainModalProps) {
  const { toast, confirmDialog } = useUiFeedback();
  const [brainTab, setBrainTab] = useState<'docs' | 'media' | 'db' | 'api' | 'test'>('docs');
  const [showAddDoc, setShowAddDoc] = useState(false);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [uploading, setUploading] = useState(false);
  const [uploadMsg, setUploadMsg] = useState('');
  const [viewingDoc, setViewingDoc] = useState<GroupedDocument | null>(null);

  const [showAddDb, setShowAddDb] = useState(false);
  const [showAddApi, setShowAddApi] = useState(false);
  const [editingDbSourceId, setEditingDbSourceId] = useState<string | null>(null);
  const [dbDraft, setDbDraft] = useState<DbSourceDraftState>(() => createDefaultDbDraft());
  const [dbSaving, setDbSaving] = useState(false);
  const [dbError, setDbError] = useState('');

  const [simMessage, setSimMessage] = useState('');
  const [simOutsideHours, setSimOutsideHours] = useState(false);
  const [simThread, setSimThread] = useState<SimMessageEntry[]>([]);
  const [simLoading, setSimLoading] = useState(false);

  useEffect(() => {
    setBrainTab('docs');
    setShowAddDoc(false);
    setShowAddDb(false);
    setShowAddApi(false);
    setEditingDbSourceId(null);
    setDbError('');
    setUploadMsg('');
    setSelectedFile(null);
    setViewingDoc(null);
    setSimThread([]);
    setSimMessage('');
    setSimOutsideHours(false);
  }, [bot?.botRole]);

  if (!bot) return null;

  const botDocs = documents.filter((d) => d.botRole === bot.botRole);
  const botDbSources = dbSources.filter(
    (s) => s.dbType !== 'rest_api' && (s.botRole === bot.botRole || s.botRole === 'all'),
  );
  const botApiSources = dbSources.filter(
    (s) => s.dbType === 'rest_api' && (s.botRole === bot.botRole || s.botRole === 'all'),
  );
  const botMediaCount = mediaItems.filter(
    (m) => m.botRole === bot.botRole || m.botRole === 'all',
  ).length;

  const openEditSource = (src: DbSourceItem) => {
    setEditingDbSourceId(src.id);
    setDbDraft(createDbDraftFromSource(src));
    setDbError('');
    if (src.dbType === 'rest_api') {
      setBrainTab('api');
      setShowAddApi(true);
      setShowAddDb(false);
      return;
    }
    setBrainTab('db');
    setShowAddDb(true);
    setShowAddApi(false);
  };

  const handleUploadDoc = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedFile) return;
    setUploading(true);
    setUploadMsg('');
    try {
      const form = new FormData();
      form.append('file', selectedFile);
      form.append('botRole', bot.botRole);
      const res = await apiFetch<{ sourceName: string; chunksCreated: number }>(
        '/knowledge/upload',
        { method: 'POST', body: form },
      );
      setSelectedFile(null);
      setShowAddDoc(false);
      const msg = `Dokumen "${res.sourceName}" (${res.chunksCreated} bagian) siap digunakan.`;
      setUploadMsg(msg);
      toast(msg, 'success');
      await onChanged();
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Gagal mengunggah dokumen.', 'error');
    } finally {
      setUploading(false);
    }
  };

  const handleDeleteDocument = async (doc: GroupedDocument) => {
    const ok = await confirmDialog({
      title: 'Hapus Dokumen?',
      message: `Hapus dokumen "${doc.sourceName}" (${doc.chunkCount} bagian) dari pengetahuan bot?`,
      confirmLabel: 'Ya, Hapus Dokumen',
      cancelLabel: 'Batal',
      danger: true,
    });
    if (!ok) return;

    try {
      for (const id of doc.chunkIds) {
        await apiFetch(`/knowledge/${id}`, { method: 'DELETE' });
      }
      toast(`Dokumen "${doc.sourceName}" berhasil dihapus.`, 'success');
      await onChanged();
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Gagal menghapus dokumen.', 'error');
    }
  };

  const handleSaveDbSource = async (e: React.FormEvent) => {
    e.preventDefault();
    setDbSaving(true);
    setDbError('');
    const titlePrefix = dbDraft.taskTitle.trim() || `Data ${bot.displayName || bot.botRole}`;
    const aliasInfo =
      dbDraft.dbAlias.trim() ||
      (dbDraft.dbType === 'rest_api'
        ? dbDraft.apiUrl.trim().replace(/^https?:\/\//i, '').slice(0, 45)
        : `${dbDraft.dbDatabase.trim()} (${dbDraft.dbHost.trim()}:${dbDraft.dbPort.trim()})`);
    const payload = {
      name: `${titlePrefix} — ${aliasInfo}`,
      dbType: dbDraft.dbType,
      connectionUrl:
        dbDraft.dbType === 'rest_api'
          ? buildDbConnectionUrl(dbDraft)
          : editingDbSourceId && !dbDraft.dbPassword
            ? undefined
            : buildDbConnectionUrl(dbDraft),
      customSql:
        dbDraft.dbType === 'rest_api'
          ? null
          : dbDraft.queryMode === 'sql'
            ? dbDraft.customSql
            : null,
      columnMappings:
        dbDraft.dbType === 'rest_api' || dbDraft.queryMode === 'sql'
          ? dbDraft.columnMappings.filter((m) => m.column.trim())
          : null,
      tableName:
        dbDraft.dbType !== 'rest_api' && dbDraft.queryMode === 'simple'
          ? dbDraft.dbTable
          : null,
      nameColumn:
        dbDraft.dbType !== 'rest_api' && dbDraft.queryMode === 'simple'
          ? dbDraft.dbNameCol
          : null,
      priceColumn:
        dbDraft.dbType !== 'rest_api' && dbDraft.queryMode === 'simple'
          ? dbDraft.dbPriceCol
          : null,
      stockColumn:
        dbDraft.dbType !== 'rest_api' && dbDraft.queryMode === 'simple'
          ? dbDraft.dbStockCol || null
          : null,
      descriptionColumn:
        dbDraft.dbType !== 'rest_api' && dbDraft.queryMode === 'simple'
          ? dbDraft.dbDescCol || null
          : null,
      botRole: bot.botRole,
    };

    try {
      if (editingDbSourceId) {
        await apiFetch(`/bots/db-sources/${editingDbSourceId}`, {
          method: 'PATCH',
          body: JSON.stringify(payload),
        });
        toast('Sumber data berhasil diperbarui.', 'success');
      } else {
        await apiFetch('/bots/db-sources', {
          method: 'POST',
          body: JSON.stringify(payload),
        });
        toast('Sumber data berhasil ditambahkan ke otak bot.', 'success');
      }
      setShowAddDb(false);
      setShowAddApi(false);
      setEditingDbSourceId(null);
      setDbDraft((prev) => ({ ...prev, dbPassword: '', apiAuthToken: '' }));
      await onChanged();
    } catch (err) {
      setDbError(err instanceof Error ? err.message : 'Gagal menyimpan koneksi database.');
    } finally {
      setDbSaving(false);
    }
  };

  const handleDeleteDbSource = async (src: DbSourceItem) => {
    const label = src.name.includes(' — ') ? src.name.split(' — ')[0] : src.name;
    const ok = await confirmDialog({
      title: 'Hapus Koneksi Data?',
      message: `Hapus koneksi "${label}" dari bot ini?`,
      confirmLabel: 'Ya, Hapus',
      cancelLabel: 'Batal',
      danger: true,
    });
    if (!ok) return;

    try {
      await apiFetch(`/bots/db-sources/${src.id}`, { method: 'DELETE' });
      toast(`Koneksi "${label}" berhasil dihapus.`, 'success');
      await onChanged();
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Gagal menghapus koneksi data.', 'error');
    }
  };

  const handleSimulateInBrain = async (e: React.FormEvent) => {
    e.preventDefault();
    const userMsg = simMessage.trim();
    if (!userMsg) return;
    const history = simThread.map((m) => ({ role: m.role, text: m.text }));
    setSimThread((prev) => [...prev, { role: 'user', text: userMsg }]);
    setSimMessage('');
    setSimLoading(true);
    try {
      const res = await apiFetch<{
        reply: string;
        attachments?: SimMessageEntry['attachments'];
        tokensUsed?: number;
        sandboxMeta?: SandboxMeta;
      }>(`/bots/${bot.botRole}/test-chat`, {
        method: 'POST',
        body: JSON.stringify({
          message: userMsg,
          history,
          simulateOutsideHours: simOutsideHours,
        }),
      });
      setSimThread((prev) => [
        ...prev,
        {
          role: 'model',
          text: res.reply,
          attachments: res.attachments,
          tokensUsed: res.tokensUsed,
          sandboxMeta: res.sandboxMeta,
        },
      ]);
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Simulasi bot gagal dijalankan.', 'error');
    } finally {
      setSimLoading(false);
    }
  };

  return (
    <>
      <div className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-900/60 p-4 backdrop-blur-[2px]">
        <div className="flex max-h-[90vh] w-full max-w-4xl flex-col overflow-hidden rounded-2xl border border-border bg-card shadow-2xl">
          <div className="flex items-center justify-between border-b border-border px-6 py-4">
            <div>
              <h2 className="text-lg font-bold text-foreground">
                Isi Otak — {bot.displayName || bot.botRole}
              </h2>
              <p className="text-xs text-muted-foreground">
                Lihat dokumen PDF, koneksi database, atau tambah pengetahuan baru untuk bot ini.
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

          <div className="flex flex-wrap gap-2 border-b border-border bg-muted/40 px-6 py-2.5 text-xs font-semibold">
            <button
              type="button"
              onClick={() => setBrainTab('docs')}
              className={`rounded-lg px-3.5 py-1.5 tabular-nums transition ${
                brainTab === 'docs'
                  ? 'bg-primary text-primary-foreground'
                  : 'text-muted-foreground hover:bg-muted hover:text-foreground'
              }`}
            >
              Dokumen PDF / TXT ({botDocs.length})
            </button>
            <button
              type="button"
              onClick={() => setBrainTab('media')}
              className={`rounded-lg px-3.5 py-1.5 tabular-nums transition ${
                brainTab === 'media'
                  ? 'bg-primary text-primary-foreground'
                  : 'text-muted-foreground hover:bg-muted hover:text-foreground'
              }`}
            >
              Library File &amp; Gambar ({botMediaCount})
            </button>
            <button
              type="button"
              onClick={() => setBrainTab('db')}
              className={`rounded-lg px-3.5 py-1.5 tabular-nums transition ${
                brainTab === 'db'
                  ? 'bg-primary text-primary-foreground'
                  : 'text-muted-foreground hover:bg-muted hover:text-foreground'
              }`}
            >
              Koneksi Database ({botDbSources.length})
            </button>
            <button
              type="button"
              onClick={() => setBrainTab('api')}
              className={`rounded-lg px-3.5 py-1.5 tabular-nums transition ${
                brainTab === 'api'
                  ? 'bg-primary text-primary-foreground'
                  : 'text-muted-foreground hover:bg-muted hover:text-foreground'
              }`}
            >
              Endpoint API ({botApiSources.length})
            </button>
            <button
              type="button"
              onClick={() => setBrainTab('test')}
              className={`rounded-lg px-3.5 py-1.5 transition ${
                brainTab === 'test'
                  ? 'bg-primary text-primary-foreground'
                  : 'text-muted-foreground hover:bg-muted hover:text-foreground'
              }`}
            >
              Simulasi Tes Chat
            </button>
          </div>

          <div className="flex-1 overflow-y-auto p-6">
            {brainTab === 'docs' && (
              <div className="space-y-4">
                <div className="flex items-center justify-between gap-2">
                  <div className="text-sm font-semibold text-foreground">
                    Daftar Dokumen yang Dipelajari
                  </div>
                  <button
                    type="button"
                    onClick={() => setShowAddDoc((prev) => !prev)}
                    className="inline-flex items-center gap-1 rounded-lg bg-primary px-3 py-1.5 text-xs font-semibold text-primary-foreground transition hover:bg-primary-hover"
                  >
                    <Plus className="h-3.5 w-3.5" strokeWidth={1.75} />
                    {showAddDoc ? 'Tutup Form' : 'Tambah Dokumen'}
                  </button>
                </div>

                {uploadMsg && (
                  <div className="flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-xs text-emerald-800 dark:border-emerald-900/50 dark:bg-emerald-950/30 dark:text-emerald-300">
                    <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" strokeWidth={1.75} />
                    <span>{uploadMsg}</span>
                  </div>
                )}

                {showAddDoc && (
                  <form
                    onSubmit={(e) => void handleUploadDoc(e)}
                    className="space-y-3 rounded-xl border border-emerald-200 bg-emerald-50/30 p-4 dark:border-emerald-900/50 dark:bg-emerald-950/20"
                  >
                    <label className="flex cursor-pointer flex-col items-center justify-center rounded-xl border-2 border-dashed border-border bg-card p-5 transition hover:border-primary">
                      <Upload className="h-6 w-6 text-muted-foreground" strokeWidth={1.75} />
                      <span className="mt-1.5 text-xs font-medium text-foreground">
                        {selectedFile
                          ? selectedFile.name
                          : 'Pilih file PDF, TXT, atau Markdown'}
                      </span>
                      <input
                        type="file"
                        accept=".pdf,.txt,.md"
                        onChange={(e) => setSelectedFile(e.target.files?.[0] ?? null)}
                        className="hidden"
                      />
                    </label>
                    <button
                      type="submit"
                      disabled={!selectedFile || uploading}
                      className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-primary py-2 text-xs font-semibold text-primary-foreground transition hover:bg-primary-hover disabled:opacity-50"
                    >
                      {uploading && <Loader2 className="h-4 w-4 animate-spin" strokeWidth={1.75} />}
                      {uploading ? 'Mempelajari Dokumen...' : 'Unggah & Tambahkan ke Otak Bot'}
                    </button>
                  </form>
                )}

                {botDocs.length === 0 ? (
                  <EmptyState
                    icon={FileText}
                    title="Belum Ada Dokumen"
                    description="Tambahkan dokumen PDF/TXT agar bot ini dapat menjawab pertanyaan dari dokumen."
                    actionLabel="+ Tambah Dokumen"
                    onAction={() => setShowAddDoc(true)}
                  />
                ) : (
                  <div className="divide-y divide-border rounded-xl border border-border bg-card">
                    {botDocs.map((doc) => (
                      <div
                        key={doc.key}
                        className="flex items-center justify-between gap-2 p-3.5 transition hover:bg-muted/40"
                      >
                        <button
                          type="button"
                          onClick={() => setViewingDoc(doc)}
                          className="flex min-w-0 items-center gap-2.5 text-left"
                        >
                          <FileText
                            className="h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400"
                            strokeWidth={1.75}
                          />
                          <div className="min-w-0">
                            <div className="truncate text-sm font-medium text-emerald-700 hover:underline dark:text-emerald-400">
                              {doc.sourceName}
                            </div>
                            <div className="text-xs text-muted-foreground tabular-nums">
                              {doc.chunkCount} bagian siap digunakan
                            </div>
                          </div>
                        </button>
                        <div className="flex shrink-0 items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => setViewingDoc(doc)}
                            className="inline-flex items-center gap-1 rounded-lg bg-muted px-2.5 py-1 text-xs font-medium text-foreground transition hover:bg-muted/80"
                          >
                            <Eye className="h-3.5 w-3.5" strokeWidth={1.75} /> Baca
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleDeleteDocument(doc)}
                            className="rounded-lg p-1.5 text-muted-foreground transition hover:bg-rose-50 hover:text-rose-600 dark:hover:bg-rose-950/40"
                            title="Hapus dokumen"
                          >
                            <Trash2 className="h-4 w-4" strokeWidth={1.75} />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {brainTab === 'db' && (
              <div className="space-y-4">
                <div className="flex items-center justify-between gap-2">
                  <div className="text-sm font-semibold text-foreground">
                    Koneksi Database &amp; Query Aktif
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setEditingDbSourceId(null);
                      setDbError('');
                      setDbDraft((prev) =>
                        prev.dbType === 'rest_api'
                          ? createDefaultDbDraft({ dbType: 'postgresql' })
                          : prev,
                      );
                      setShowAddDb((prev) => !prev);
                    }}
                    className="inline-flex items-center gap-1 rounded-lg bg-primary px-3 py-1.5 text-xs font-semibold text-primary-foreground transition hover:bg-primary-hover"
                  >
                    <Plus className="h-3.5 w-3.5" strokeWidth={1.75} />
                    {showAddDb ? 'Tutup Form' : 'Tambah Koneksi DB'}
                  </button>
                </div>

                {showAddDb && (
                  <form
                    onSubmit={(e) => void handleSaveDbSource(e)}
                    className="space-y-3 rounded-xl border border-border bg-card p-4"
                  >
                    <div>
                      <label className="mb-1 block text-xs font-semibold text-foreground">
                        Judul Tugas / Query
                      </label>
                      <input
                        required
                        placeholder="Contoh: Jawab Harga Produk"
                        value={dbDraft.taskTitle}
                        onChange={(e) =>
                          setDbDraft({ ...dbDraft, taskTitle: e.target.value })
                        }
                        className="w-full rounded-lg border border-border bg-background px-3 py-2 text-xs font-medium text-foreground focus:border-primary focus:outline-none"
                      />
                      <div className="mt-1.5 flex flex-wrap gap-1.5">
                        {TITLE_SUGGESTIONS.map((s) => (
                          <button
                            key={s}
                            type="button"
                            onClick={() => setDbDraft({ ...dbDraft, taskTitle: s })}
                            className="rounded-full bg-muted px-2.5 py-0.5 text-[11px] text-muted-foreground transition hover:bg-emerald-50 hover:text-emerald-700 dark:hover:bg-emerald-500/15 dark:hover:text-emerald-300"
                          >
                            {s}
                          </button>
                        ))}
                      </div>
                    </div>
                    <DbSourceBuilder
                      draft={dbDraft}
                      onChange={setDbDraft}
                      editingSourceId={editingDbSourceId}
                      errorMessage={dbError}
                      onErrorChange={setDbError}
                    />
                    <button
                      type="submit"
                      disabled={
                        (dbDraft.dbType === 'rest_api'
                          ? !dbDraft.apiUrl.trim()
                          : !dbDraft.dbDatabase || !dbDraft.dbHost) || dbSaving
                      }
                      className="w-full rounded-xl bg-primary py-2.5 text-xs font-semibold text-primary-foreground transition hover:bg-primary-hover disabled:opacity-50"
                    >
                      {dbSaving ? 'Menyimpan...' : 'Simpan & Tambahkan ke Otak Bot'}
                    </button>
                  </form>
                )}

                {botDbSources.length === 0 ? (
                  <EmptyState
                    icon={Database}
                    title="Belum Ada Koneksi Database"
                    description="Hubungkan bot ini ke database PostgreSQL, MySQL, atau MariaDB untuk menjawab data live."
                    actionLabel="+ Tambah Koneksi DB"
                    onAction={() => {
                      setEditingDbSourceId(null);
                      setDbDraft(createDefaultDbDraft({ dbType: 'postgresql' }));
                      setShowAddDb(true);
                    }}
                  />
                ) : (
                  <div className="space-y-2.5">
                    {botDbSources.map((src) => {
                      const [titlePart, subPart] = src.name.includes(' — ')
                        ? src.name.split(' — ')
                        : [src.name, null];
                      return (
                        <div
                          key={src.id}
                          className="flex items-center justify-between gap-2 rounded-xl border border-border bg-card p-4"
                        >
                          <div>
                            <div className="text-sm font-semibold text-foreground">{titlePart}</div>
                            <div className="mt-0.5 text-xs text-muted-foreground">
                              {subPart ? `${subPart} • ` : ''}
                              <span className="uppercase">{src.dbType}</span> &bull;{' '}
                              {src.customSql ? 'Custom SQL (JOIN)' : `Tabel: ${src.tableName}`}
                            </div>
                          </div>
                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => openEditSource(src)}
                              className="inline-flex items-center gap-1 rounded-lg bg-muted px-2.5 py-1 text-xs font-medium text-foreground transition hover:bg-muted/80"
                            >
                              <Pencil className="h-3.5 w-3.5" strokeWidth={1.75} /> Edit
                            </button>
                            <button
                              type="button"
                              onClick={() => void handleDeleteDbSource(src)}
                              className="rounded-lg p-1.5 text-muted-foreground transition hover:bg-rose-50 hover:text-rose-600 dark:hover:bg-rose-950/40"
                              title="Hapus koneksi DB"
                            >
                              <Trash2 className="h-4 w-4" strokeWidth={1.75} />
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            )}

            {brainTab === 'api' && (
              <div className="space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <div className="text-sm font-semibold text-foreground">
                      Koneksi Endpoint API (REST / JSON)
                    </div>
                    <p className="text-xs text-muted-foreground">
                      Hubungkan bot langsung ke endpoint API toko, ERP, atau sistem eksternal Anda.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setEditingDbSourceId(null);
                      setDbError('');
                      setDbDraft(createDefaultDbDraft({ dbType: 'rest_api', queryMode: 'sql' }));
                      setShowAddApi((prev) => !prev);
                    }}
                    className="inline-flex items-center gap-1 rounded-lg bg-primary px-3 py-1.5 text-xs font-semibold text-primary-foreground transition hover:bg-primary-hover"
                  >
                    <Plus className="h-3.5 w-3.5" strokeWidth={1.75} />
                    {showAddApi ? 'Tutup Form' : 'Tambah Endpoint API'}
                  </button>
                </div>

                {showAddApi && (
                  <form
                    onSubmit={(e) => void handleSaveDbSource(e)}
                    className="space-y-3 rounded-xl border border-border bg-card p-4"
                  >
                    <div>
                      <label className="mb-1 block text-xs font-semibold text-foreground">
                        Judul Tugas API
                      </label>
                      <input
                        required
                        placeholder="Contoh: Cek Harga Produk API atau Cek Status Kiriman"
                        value={dbDraft.taskTitle}
                        onChange={(e) =>
                          setDbDraft({ ...dbDraft, taskTitle: e.target.value })
                        }
                        className="w-full rounded-lg border border-border bg-background px-3 py-2 text-xs font-medium text-foreground focus:border-primary focus:outline-none"
                      />
                      <div className="mt-1.5 flex flex-wrap gap-1.5">
                        {TITLE_SUGGESTIONS.map((s) => (
                          <button
                            key={s}
                            type="button"
                            onClick={() => setDbDraft({ ...dbDraft, taskTitle: s })}
                            className="rounded-full bg-muted px-2.5 py-0.5 text-[11px] text-muted-foreground transition hover:bg-emerald-50 hover:text-emerald-700 dark:hover:bg-emerald-500/15 dark:hover:text-emerald-300"
                          >
                            {s}
                          </button>
                        ))}
                      </div>
                    </div>
                    <DbSourceBuilder
                      draft={dbDraft}
                      onChange={setDbDraft}
                      editingSourceId={editingDbSourceId}
                      errorMessage={dbError}
                      onErrorChange={setDbError}
                    />
                    <button
                      type="submit"
                      disabled={!dbDraft.apiUrl.trim() || dbSaving}
                      className="w-full rounded-xl bg-primary py-2.5 text-xs font-semibold text-primary-foreground transition hover:bg-primary-hover disabled:opacity-50"
                    >
                      {dbSaving ? 'Menyimpan...' : 'Simpan Endpoint API ke Otak Bot'}
                    </button>
                  </form>
                )}

                {botApiSources.length === 0 ? (
                  <EmptyState
                    icon={Globe}
                    title="Belum Ada Endpoint API"
                    description="Tambahkan URL Endpoint API (GET/POST JSON) agar bot bisa mengambil data produk, stok, atau status kiriman langsung dari API."
                    actionLabel="+ Tambah Endpoint API"
                    onAction={() => {
                      setEditingDbSourceId(null);
                      setDbDraft(createDefaultDbDraft({ dbType: 'rest_api', queryMode: 'sql' }));
                      setShowAddApi(true);
                    }}
                  />
                ) : (
                  <div className="space-y-2.5">
                    {botApiSources.map((src) => {
                      const [titlePart, subPart] = src.name.includes(' — ')
                        ? src.name.split(' — ')
                        : [src.name, null];
                      return (
                        <div
                          key={src.id}
                          className="flex items-center justify-between gap-2 rounded-xl border border-border bg-card p-4"
                        >
                          <div>
                            <div className="text-sm font-semibold text-foreground">{titlePart}</div>
                            <div className="mt-0.5 text-xs text-muted-foreground">
                              {subPart ? `${subPart} • ` : ''}
                              <span className="font-medium text-emerald-700 dark:text-emerald-400">
                                {src.connectionMeta?.apiMethod || 'GET'} JSON API
                              </span>
                            </div>
                          </div>
                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => openEditSource(src)}
                              className="inline-flex items-center gap-1 rounded-lg bg-muted px-2.5 py-1 text-xs font-medium text-foreground transition hover:bg-muted/80"
                            >
                              <Pencil className="h-3.5 w-3.5" strokeWidth={1.75} /> Edit
                            </button>
                            <button
                              type="button"
                              onClick={() => void handleDeleteDbSource(src)}
                              className="rounded-lg p-1.5 text-muted-foreground transition hover:bg-rose-50 hover:text-rose-600 dark:hover:bg-rose-950/40"
                              title="Hapus endpoint API"
                            >
                              <Trash2 className="h-4 w-4" strokeWidth={1.75} />
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            )}

            {brainTab === 'media' && (
              <BotMediaGalleryPanel
                configs={configs}
                mediaItems={mediaItems}
                scopeBotRole={bot.botRole}
                onChanged={onChanged}
                onNotice={onNotice}
              />
            )}

            {brainTab === 'test' && (
              <div className="space-y-4">
                {simThread.length > 0 && (
                  <div className="max-h-72 space-y-2.5 overflow-y-auto rounded-xl border border-border bg-muted/40 p-3.5">
                    {simThread.map((msg, idx) => (
                      <div
                        key={idx}
                        className={`flex ${msg.role === 'user' ? 'justify-end' : 'justify-start'}`}
                      >
                        <div
                          className={`max-w-[85%] rounded-xl px-3.5 py-2.5 text-xs leading-relaxed ${
                            msg.role === 'user'
                              ? 'bg-primary text-primary-foreground'
                              : 'border border-border bg-card text-foreground'
                          }`}
                        >
                          <WhatsAppText text={msg.text} />
                          {msg.attachments && msg.attachments.length > 0 && (
                            <div className="mt-2 space-y-1.5 border-t border-border pt-2">
                              {msg.attachments.map((att) => (
                                <div
                                  key={att.id}
                                  className="flex items-center gap-2 rounded-lg bg-emerald-50 px-2.5 py-1.5 text-[11px] font-medium text-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300"
                                >
                                  <FileText className="h-3.5 w-3.5 shrink-0" strokeWidth={1.75} />
                                  <span>
                                    [{att.mediaType === 'image' ? 'Gambar' : 'PDF'} Terkirim]{' '}
                                    {att.title} ({att.fileName})
                                  </span>
                                </div>
                              ))}
                            </div>
                          )}
                          {msg.role === 'model' && msg.sandboxMeta && (
                            <div className="mt-2 flex flex-wrap gap-1 border-t border-border pt-1.5 text-[10px] text-muted-foreground">
                              <span>
                                Rule:{' '}
                                <strong className="text-foreground">
                                  {msg.sandboxMeta.triggeredRule}
                                </strong>
                              </span>
                              <span className="tabular-nums">
                                • Token: {(msg.tokensUsed ?? 0).toLocaleString('id-ID')}
                              </span>
                              {msg.sandboxMeta.strictGroundingActive && (
                                <span className="inline-flex items-center gap-0.5 text-emerald-700 dark:text-emerald-300">
                                  • <ShieldCheck className="h-2.5 w-2.5" strokeWidth={1.75} />{' '}
                                  Strict
                                </span>
                              )}
                              {msg.sandboxMeta.wouldTriggerHandover && (
                                <span className="font-semibold text-rose-600 dark:text-rose-400">
                                  • Akan Handover
                                </span>
                              )}
                            </div>
                          )}
                        </div>
                      </div>
                    ))}
                    {simLoading && (
                      <div className="flex justify-start">
                        <div className="inline-flex items-center gap-1.5 rounded-xl border border-border bg-card px-3.5 py-2.5 text-xs text-muted-foreground">
                          <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-primary" />
                          <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-primary [animation-delay:120ms]" />
                          <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-primary [animation-delay:240ms]" />
                          <span className="ms-1 text-[11px]">
                            {bot.displayName || bot.botRole} sedang mengetik...
                          </span>
                        </div>
                      </div>
                    )}
                  </div>
                )}

                <label className="inline-flex cursor-pointer items-center gap-2 text-[11px] font-medium text-muted-foreground">
                  <input
                    type="checkbox"
                    checked={simOutsideHours}
                    onChange={(e) => setSimOutsideHours(e.target.checked)}
                    className="h-3.5 w-3.5 accent-primary"
                  />
                  Simulasi di luar jam kerja (uji pesan Out-of-Office)
                </label>
                <form onSubmit={(e) => void handleSimulateInBrain(e)} className="flex gap-2">
                  <input
                    value={simMessage}
                    onChange={(e) => setSimMessage(e.target.value)}
                    placeholder={`Chat dengan ${bot.displayName || bot.botRole} (mendukung percakapan berlanjut)...`}
                    className="flex-1 rounded-xl border border-border bg-background px-3.5 py-2.5 text-sm text-foreground outline-none focus:border-primary"
                  />
                  <button
                    type="submit"
                    disabled={simLoading}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground transition hover:bg-primary-hover disabled:opacity-50"
                  >
                    <Send className="h-4 w-4" strokeWidth={1.75} /> {simLoading ? '...' : 'Kirim'}
                  </button>
                  {simThread.length > 0 && (
                    <button
                      type="button"
                      onClick={() => setSimThread([])}
                      className="rounded-xl border border-border bg-background px-3 py-2 text-xs font-medium text-foreground transition hover:bg-muted"
                    >
                      Reset
                    </button>
                  )}
                </form>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Sub-modal Pembaca Isi Dokumen */}
      {viewingDoc && (
        <div className="fixed inset-0 z-[102] flex items-center justify-center bg-slate-900/60 p-4 backdrop-blur-[2px]">
          <div className="flex max-h-[85vh] w-full max-w-3xl flex-col rounded-2xl border border-border bg-card shadow-xl">
            <div className="flex items-center justify-between border-b border-border px-6 py-4">
              <div>
                <h3 className="text-base font-semibold text-foreground">
                  {viewingDoc.sourceName}
                </h3>
                <p className="mt-0.5 text-xs text-muted-foreground tabular-nums">
                  {viewingDoc.chunkCount} bagian pengetahuan
                </p>
              </div>
              <button
                type="button"
                onClick={() => setViewingDoc(null)}
                className="rounded-xl p-2 text-muted-foreground transition hover:bg-muted"
              >
                <X className="h-5 w-5" strokeWidth={1.75} />
              </button>
            </div>
            <div className="flex-1 space-y-4 overflow-y-auto bg-muted/40 p-6">
              {viewingDoc.chunks.map((chunk, idx) => (
                <div
                  key={chunk.id}
                  className="rounded-xl border border-border bg-card p-4 shadow-sm"
                >
                  <div className="mb-1.5 text-[11px] font-semibold uppercase tracking-wide text-emerald-700 tabular-nums dark:text-emerald-400">
                    Bagian #{idx + 1}
                  </div>
                  <p className="whitespace-pre-wrap text-sm leading-relaxed text-foreground">
                    {chunk.content}
                  </p>
                </div>
              ))}
            </div>
            <div className="flex justify-end border-t border-border px-6 py-3">
              <button
                type="button"
                onClick={() => setViewingDoc(null)}
                className="rounded-xl bg-primary px-4 py-2 text-sm font-medium text-primary-foreground transition hover:bg-primary-hover"
              >
                Tutup
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
