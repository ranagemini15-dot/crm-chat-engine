'use client';

import { useEffect, useState } from 'react';
import { Loader2, Upload, X } from 'lucide-react';
import { apiFetch } from '@/lib/api';
import {
  PERSONA_PRESETS,
  buildDbConnectionUrl,
  createDefaultDbDraft,
} from '../constants';
import type { ChannelOption, DbSourceDraftState } from '../types';
import { DbSourceBuilder } from './DbSourceBuilder';

interface BotCreateWizardModalProps {
  open: boolean;
  onClose: () => void;
  channels: ChannelOption[];
  onCreated: (displayName: string) => Promise<void>;
}

export function BotCreateWizardModal({
  open,
  onClose,
  channels,
  onCreated,
}: BotCreateWizardModalProps) {
  const [wizardStep, setWizardStep] = useState(1);
  const [wizName, setWizName] = useState('');
  const [wizChannelIds, setWizChannelIds] = useState<string[]>([]);
  const [wizPrompt, setWizPrompt] = useState('');
  const [wizFiles, setWizFiles] = useState<File[]>([]);
  const [wizUseDb, setWizUseDb] = useState<'no' | 'yes'>('no');
  const [dbDraft, setDbDraft] = useState<DbSourceDraftState>(() => createDefaultDbDraft());
  const [dbError, setDbError] = useState('');
  const [wizSaving, setWizSaving] = useState(false);
  const [wizError, setWizError] = useState('');

  useEffect(() => {
    if (!open) return;
    setWizardStep(1);
    setWizName('');
    setWizChannelIds([]);
    setWizPrompt('');
    setWizFiles([]);
    setWizUseDb('no');
    setDbDraft(createDefaultDbDraft());
    setDbError('');
    setWizError('');
  }, [open]);

  if (!open) return null;

  const handleCreateBotWizard = async () => {
    setWizSaving(true);
    setWizError('');
    try {
      const createdBot = await apiFetch<{ botRole: string; displayName: string }>('/bots', {
        method: 'POST',
        body: JSON.stringify({
          displayName: wizName.trim(),
          channelId: wizChannelIds[0] || undefined,
          channelIds: wizChannelIds,
          systemPrompt:
            wizPrompt.trim() ||
            `Anda adalah asisten AI ${wizName.trim()} yang ramah, akurat, dan membantu.`,
        }),
      });

      for (const file of wizFiles) {
        const form = new FormData();
        form.append('file', file);
        form.append('botRole', createdBot.botRole);
        await apiFetch('/knowledge/upload', { method: 'POST', body: form });
      }

      if (
        wizUseDb === 'yes' &&
        (dbDraft.dbType === 'rest_api' ? dbDraft.apiUrl.trim() : dbDraft.dbDatabase.trim())
      ) {
        const titlePrefix = dbDraft.taskTitle.trim() || `Data ${wizName.trim()}`;
        const aliasInfo =
          dbDraft.dbAlias.trim() ||
          (dbDraft.dbType === 'rest_api'
            ? dbDraft.apiUrl.trim().replace(/^https?:\/\//i, '').slice(0, 45)
            : `${dbDraft.dbDatabase.trim()} (${dbDraft.dbHost.trim()}:${dbDraft.dbPort.trim()})`);
        await apiFetch('/bots/db-sources', {
          method: 'POST',
          body: JSON.stringify({
            name: `${titlePrefix} — ${aliasInfo}`,
            dbType: dbDraft.dbType,
            connectionUrl: buildDbConnectionUrl(dbDraft),
            customSql:
              dbDraft.dbType === 'rest_api'
                ? undefined
                : dbDraft.queryMode === 'sql'
                  ? dbDraft.customSql
                  : undefined,
            columnMappings:
              dbDraft.dbType === 'rest_api' || dbDraft.queryMode === 'sql'
                ? dbDraft.columnMappings.filter((m) => m.column.trim())
                : undefined,
            tableName:
              dbDraft.dbType !== 'rest_api' && dbDraft.queryMode === 'simple'
                ? dbDraft.dbTable
                : undefined,
            nameColumn:
              dbDraft.dbType !== 'rest_api' && dbDraft.queryMode === 'simple'
                ? dbDraft.dbNameCol
                : undefined,
            priceColumn:
              dbDraft.dbType !== 'rest_api' && dbDraft.queryMode === 'simple'
                ? dbDraft.dbPriceCol
                : undefined,
            stockColumn:
              dbDraft.dbType !== 'rest_api' && dbDraft.queryMode === 'simple'
                ? dbDraft.dbStockCol || undefined
                : undefined,
            descriptionColumn:
              dbDraft.dbType !== 'rest_api' && dbDraft.queryMode === 'simple'
                ? dbDraft.dbDescCol || undefined
                : undefined,
            botRole: createdBot.botRole,
          }),
        });
      }

      onClose();
      await onCreated(createdBot.displayName);
    } catch (err) {
      setWizError(err instanceof Error ? err.message : 'Gagal membuat bot.');
    } finally {
      setWizSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-900/60 p-4 backdrop-blur-[2px]">
      <div className="flex max-h-[90vh] w-full max-w-4xl flex-col overflow-hidden rounded-2xl border border-border bg-card shadow-2xl">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-6 py-4">
          <div>
            <h2 className="text-lg font-bold text-foreground">Buat Bot Baru</h2>
            <p className="text-xs text-muted-foreground">
              Buat asisten AI khusus dalam 4 langkah mudah.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <div className="hidden flex-wrap gap-1.5 text-xs font-medium sm:flex">
              {[
                '1. Nama & Nomor WA',
                '2. Unggah Dokumen',
                '3. Koneksi Database',
                '4. Simpan Bot',
              ].map((label, idx) => (
                <button
                  key={label}
                  type="button"
                  onClick={() => setWizardStep(idx + 1)}
                  className={`rounded-full px-3 py-1.5 transition ${
                    wizardStep === idx + 1
                      ? 'bg-primary text-primary-foreground'
                      : 'bg-muted text-muted-foreground hover:text-foreground'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
            <button
              type="button"
              onClick={onClose}
              className="rounded-xl p-2 text-muted-foreground transition hover:bg-muted"
            >
              <X className="h-5 w-5" strokeWidth={1.75} />
            </button>
          </div>
        </div>

        <div className="flex-1 overflow-y-auto p-6">
          {wizardStep === 1 && (
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              <div>
                <label className="mb-1 block text-xs font-semibold text-foreground">
                  Nama Bot
                </label>
                <input
                  required
                  placeholder="Misal: HRD, Admin Gudang, Finance"
                  value={wizName}
                  onChange={(e) => setWizName(e.target.value)}
                  className="w-full rounded-xl border border-border bg-background px-3.5 py-2.5 text-sm text-foreground outline-none focus:border-primary"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-foreground">
                  Koneksi Nomor WhatsApp (Bisa Pilih Lebih dari 1)
                </label>
                <div className="max-h-36 space-y-1.5 overflow-y-auto rounded-xl border border-border bg-background p-2.5">
                  {channels.length === 0 ? (
                    <p className="text-xs text-muted-foreground">
                      Belum ada nomor WA terdaftar (mengikuti Router Utama).
                    </p>
                  ) : (
                    channels.map((ch) => {
                      const checked = wizChannelIds.includes(ch.id);
                      return (
                        <label
                          key={ch.id}
                          className="flex cursor-pointer items-center gap-2 rounded-lg px-2 py-1 text-xs text-foreground hover:bg-muted/60"
                        >
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() =>
                              setWizChannelIds((prev) =>
                                checked
                                  ? prev.filter((id) => id !== ch.id)
                                  : [...prev, ch.id],
                              )
                            }
                            className="h-3.5 w-3.5 rounded border-border accent-primary"
                          />
                          <span className="font-medium">{ch.name}</span>
                          {ch.phoneNumber && (
                            <span className="text-muted-foreground tabular-nums">
                              ({ch.phoneNumber})
                            </span>
                          )}
                        </label>
                      );
                    })
                  )}
                </div>
                <p className="mt-1 text-[11px] text-muted-foreground">
                  Kosongkan jika mengikuti Router Utama, atau centang nomor WA khusus untuk bot ini.
                </p>
              </div>
              <div className="md:col-span-2">
                <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2">
                  <label className="block text-xs font-semibold text-foreground">
                    Karakter, Behavior &amp; Aturan Bot (Persona)
                  </label>
                  <div className="flex flex-wrap gap-1">
                    {PERSONA_PRESETS.map((preset) => (
                      <button
                        key={preset.label}
                        type="button"
                        onClick={() => setWizPrompt(preset.prompt)}
                        className="rounded-full bg-emerald-50 px-2.5 py-0.5 text-[11px] font-medium text-emerald-700 transition hover:bg-emerald-100 dark:bg-emerald-500/15 dark:text-emerald-300"
                      >
                        + {preset.label}
                      </button>
                    ))}
                  </div>
                </div>
                <textarea
                  rows={4}
                  placeholder="Contoh: Anda adalah seorang muslimah usia 20-30 tahun yang taat, bermartabat, dan Sales profesional. Gunakan bahasa yang santun, hangat, dan solutif..."
                  value={wizPrompt}
                  onChange={(e) => setWizPrompt(e.target.value)}
                  className="w-full rounded-xl border border-border bg-background p-3 text-sm text-foreground outline-none focus:border-primary"
                />
              </div>
            </div>
          )}

          {wizardStep === 2 && (
            <div className="space-y-4">
              <div className="text-sm font-semibold text-foreground">
                Unggah Dokumen Pengetahuan untuk Bot &ldquo;{wizName || 'Baru'}&rdquo; (Opsional)
              </div>
              <label className="flex cursor-pointer flex-col items-center justify-center rounded-2xl border-2 border-dashed border-border bg-muted/20 p-6 transition hover:border-primary">
                <Upload className="h-7 w-7 text-muted-foreground" strokeWidth={1.75} />
                <span className="mt-2 text-xs font-medium text-foreground">
                  Pilih satu atau beberapa file PDF/TXT
                </span>
                <input
                  type="file"
                  multiple
                  accept=".pdf,.txt,.md"
                  onChange={(e) => {
                    const list = Array.from(e.target.files ?? []);
                    setWizFiles((prev) => [...prev, ...list]);
                  }}
                  className="hidden"
                />
              </label>
              {wizFiles.length > 0 && (
                <div className="space-y-1.5">
                  {wizFiles.map((f, idx) => (
                    <div
                      key={`${f.name}-${idx}`}
                      className="flex items-center justify-between rounded-xl border border-emerald-200/70 bg-emerald-50/70 px-3 py-2 text-xs text-emerald-900 dark:border-emerald-900/50 dark:bg-emerald-950/30 dark:text-emerald-200"
                    >
                      <span className="font-medium">{f.name}</span>
                      <button
                        type="button"
                        onClick={() => setWizFiles((prev) => prev.filter((_, i) => i !== idx))}
                        className="text-rose-600 hover:underline dark:text-rose-400"
                      >
                        Hapus
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {wizardStep === 3 && (
            <div className="space-y-4">
              <div className="rounded-xl border border-border bg-muted/40 p-4">
                <div className="text-sm font-semibold text-foreground">
                  Apakah bot ini akan diintegrasikan dengan koneksi database?
                </div>
                <div className="mt-3 flex flex-wrap gap-3">
                  <button
                    type="button"
                    onClick={() => setWizUseDb('no')}
                    className={`rounded-xl px-4 py-2 text-xs font-semibold transition ${
                      wizUseDb === 'no'
                        ? 'bg-primary text-primary-foreground'
                        : 'border border-border bg-card text-foreground hover:bg-muted'
                    }`}
                  >
                    Tidak, Cukup Dokumen Saja
                  </button>
                  <button
                    type="button"
                    onClick={() => setWizUseDb('yes')}
                    className={`rounded-xl px-4 py-2 text-xs font-semibold transition ${
                      wizUseDb === 'yes'
                        ? 'bg-primary text-primary-foreground'
                        : 'border border-border bg-card text-foreground hover:bg-muted'
                    }`}
                  >
                    Ya, Hubungkan ke Database
                  </button>
                </div>
              </div>

              {wizUseDb === 'yes' && (
                <div className="space-y-3">
                  <div>
                    <label className="mb-1 block text-xs font-semibold text-foreground">
                      Judul Tugas Database
                    </label>
                    <input
                      placeholder="Misal: Nama Karyawan"
                      value={dbDraft.taskTitle}
                      onChange={(e) => setDbDraft({ ...dbDraft, taskTitle: e.target.value })}
                      className="w-full rounded-xl border border-border bg-background px-3 py-2 text-xs font-medium text-foreground focus:border-primary focus:outline-none"
                    />
                  </div>
                  <DbSourceBuilder
                    draft={dbDraft}
                    onChange={setDbDraft}
                    errorMessage={dbError}
                    onErrorChange={setDbError}
                  />
                </div>
              )}
            </div>
          )}

          {wizardStep === 4 && (
            <div className="space-y-4">
              <div className="space-y-2 rounded-2xl border border-border bg-muted/40 p-4 text-sm text-foreground">
                <div>
                  <strong>Nama Bot:</strong> {wizName || '-'}
                </div>
                <div>
                  <strong>Koneksi Nomor WA:</strong>{' '}
                  {wizChannelIds.length > 0
                    ? wizChannelIds
                        .map((id) => channels.find((c) => c.id === id)?.name)
                        .filter(Boolean)
                        .join(', ')
                    : 'Otomatis (Router Utama)'}
                </div>
                <div className="tabular-nums">
                  <strong>Dokumen Pengetahuan:</strong> {wizFiles.length} file siap dipelajari
                </div>
                <div>
                  <strong>Integrasi Database:</strong>{' '}
                  {wizUseDb === 'yes'
                    ? `Ya (${dbDraft.taskTitle} — ${
                        dbDraft.dbType === 'rest_api' ? dbDraft.apiUrl : dbDraft.dbDatabase
                      })`
                    : 'Tidak'}
                </div>
              </div>
              {wizError && (
                <div className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs text-rose-700 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-300">
                  {wizError}
                </div>
              )}
              <button
                type="button"
                onClick={() => void handleCreateBotWizard()}
                disabled={!wizName.trim() || wizSaving}
                className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-primary py-3 text-sm font-semibold text-primary-foreground transition hover:bg-primary-hover disabled:opacity-50"
              >
                {wizSaving && <Loader2 className="h-4 w-4 animate-spin" strokeWidth={1.75} />}
                {wizSaving ? 'Membuat Bot & Mempelajari Data...' : 'Simpan & Aktifkan Bot'}
              </button>
            </div>
          )}
        </div>

        <div className="flex justify-between border-t border-border bg-muted/40 px-6 py-4">
          <button
            type="button"
            disabled={wizardStep === 1}
            onClick={() => setWizardStep((s) => Math.max(1, s - 1))}
            className="rounded-xl border border-border bg-card px-4 py-2 text-xs font-medium text-foreground transition hover:bg-muted disabled:opacity-40"
          >
            Sebelumnya
          </button>
          {wizardStep < 4 && (
            <button
              type="button"
              onClick={() => setWizardStep((s) => Math.min(4, s + 1))}
              className="rounded-xl bg-primary px-4 py-2 text-xs font-semibold text-primary-foreground transition hover:bg-primary-hover"
            >
              Lanjut
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
