'use client';

import { useEffect, useState } from 'react';
import * as XLSX from 'xlsx';
import {
  AlertCircle,
  CheckCircle2,
  Download,
  Loader2,
  Upload,
  X,
} from 'lucide-react';
import {
  enqueueImportJobAction,
  fetchImportJobDetailAction,
  importCsvTextAction,
} from '../actions';
import type {
  ContactCustomField,
  ContactGroupItem,
  ContactImportJob,
  ImportPreviewResult,
} from '../types';

interface BulkImportModalProps {
  open: boolean;
  groups: ContactGroupItem[];
  customFields: ContactCustomField[];
  defaultGroup?: string;
  onClose: () => void;
  onCompleted: () => void;
}

export function BulkImportModal({
  open,
  groups,
  customFields,
  defaultGroup,
  onClose,
  onCompleted,
}: BulkImportModalProps) {
  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [mode, setMode] = useState<'file' | 'csv'>('file');
  const [strategy, setStrategy] = useState<'update' | 'skip'>('update');
  const [targetGroup, setTargetGroup] = useState('');
  const [csvText, setCsvText] = useState(
    'phone,name,email,tags\n081234567890,Budi Santoso,budi@toko.id,VIP;Reseller',
  );
  const [uploading, setUploading] = useState(false);
  const [preview, setPreview] = useState<ImportPreviewResult | null>(null);
  const [mapping, setMapping] = useState<Record<string, string>>({});
  const [errorMsg, setErrorMsg] = useState('');
  const [activeJob, setActiveJob] = useState<ContactImportJob | null>(null);
  const [syncSummary, setSyncSummary] = useState<{
    created: number;
    updated: number;
    skipped: number;
    failed: number;
    errors: Array<{ rowNumber: number; rawPhone: string; reason: string }>;
  } | null>(null);

  useEffect(() => {
    if (!open) return;
    setStep(1);
    setErrorMsg('');
    setPreview(null);
    setMapping({});
    setActiveJob(null);
    setSyncSummary(null);
    setTargetGroup(defaultGroup && defaultGroup !== 'ALL' && defaultGroup !== '__NONE__' ? defaultGroup : '');
  }, [open, defaultGroup]);

  // Poll active background import job
  useEffect(() => {
    if (!activeJob || activeJob.status === 'completed' || activeJob.status === 'failed') {
      return;
    }
    const timer = setInterval(async () => {
      const res = await fetchImportJobDetailAction(activeJob.id);
      if (res.ok) {
        setActiveJob(res.data);
        if (res.data.status === 'completed') {
          onCompleted();
        }
      }
    }, 1500);
    return () => clearInterval(timer);
  }, [activeJob?.id, activeJob?.status]);

  if (!open) return null;

  const handleDownloadTemplate = () => {
    const sample: Record<string, string> = {
      phone: '081234567890',
      name: 'Budi Santoso',
      email: 'budi@toko.id',
      tags: 'Reseller;VIP',
      region: 'Jawa Barat',
      address: 'Jl. Soekarno Hatta No. 123',
    };
    for (const cf of customFields) {
      sample[cf.fieldKey] = cf.fieldType === 'number' ? '100' : cf.fieldType === 'date' ? '2026-01-15' : 'Contoh';
    }
    const ws = XLSX.utils.json_to_sheet([sample]);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Template_Kontak');
    XLSX.writeFile(wb, 'template-import-kontak-crm.xlsx');
  };

  const handleFileSelect = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setErrorMsg('');
    setUploading(true);
    try {
      const fd = new FormData();
      fd.append('file', file);
      const res = await fetch('/api/contacts/import?mode=preview', {
        method: 'POST',
        body: fd,
      });
      const json = (await res.json()) as ImportPreviewResult & { message?: string };
      if (!res.ok) {
        setErrorMsg(json.message || 'Gagal membaca pratinjau file.');
        return;
      }
      setPreview(json);
      setMapping(json.suggestedMapping ?? {});
      setStep(2);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal mengunggah file.');
    } finally {
      setUploading(false);
    }
  };

  const handleEnqueueJob = async () => {
    if (!preview) return;
    setErrorMsg('');
    setUploading(true);
    try {
      const res = await enqueueImportJobAction({
        uploadedFileId: preview.uploadedFileId,
        fileName: preview.fileName,
        duplicateStrategy: strategy,
        targetGroup: targetGroup.trim() || undefined,
        columnMapping: mapping,
      });
      if (!res.ok) {
        setErrorMsg(res.error);
        return;
      }
      setActiveJob(res.data);
      setStep(3);
    } finally {
      setUploading(false);
    }
  };

  const handleCsvSubmit = async () => {
    setErrorMsg('');
    setUploading(true);
    try {
      const res = await importCsvTextAction({
        csvContent: csvText,
        targetGroup: targetGroup.trim() || undefined,
        duplicateStrategy: strategy,
      });
      if (!res.ok) {
        setErrorMsg(res.error);
        return;
      }
      setSyncSummary(res.data);
      setStep(3);
      onCompleted();
    } finally {
      setUploading(false);
    }
  };

  const mappingFields = [
    { key: 'phone', label: 'Nomor WhatsApp (Wajib)' },
    { key: 'name', label: 'Nama Pelanggan' },
    { key: 'email', label: 'Email' },
    { key: 'tags', label: 'Grup / Tags (pisah ;)' },
    { key: 'region', label: 'Wilayah / Kota' },
    { key: 'address', label: 'Alamat Lengkap' },
    ...customFields.map((cf) => ({
      key: `customField:${cf.fieldKey}`,
      label: `Custom: ${cf.label}`,
    })),
  ];

  const progressPct =
    activeJob && activeJob.totalRows > 0
      ? Math.min(100, Math.round((activeJob.processedRows / activeJob.totalRows) * 100))
      : activeJob?.status === 'completed'
        ? 100
        : 10;

  return (
    <div
      onClick={onClose}
      className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-[2px]"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="max-h-[92vh] w-full max-w-2xl overflow-y-auto rounded-2xl border border-slate-200 bg-white p-6 shadow-2xl"
      >
        <div className="flex items-center justify-between border-b border-slate-100 pb-3">
          <div>
            <h3 className="font-heading text-lg font-bold text-slate-900">
              Import Kontak Skala Besar
            </h3>
            <p className="text-xs text-slate-500">
              Diproses di latar belakang (chunking 500 baris) agar aman untuk puluhan hingga ratusan ribu kontak.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleDownloadTemplate}
              className="inline-flex items-center gap-1 rounded-lg border border-emerald-200 bg-emerald-50 px-2.5 py-1.5 text-xs font-semibold text-emerald-700 hover:bg-emerald-100"
            >
              <Download className="h-3.5 w-3.5" strokeWidth={1.75} />
              Template Excel
            </button>
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg p-1 text-slate-400 hover:bg-slate-100"
            >
              <X className="h-5 w-5" strokeWidth={1.75} />
            </button>
          </div>
        </div>

        {/* Stepper */}
        <div className="mt-4 flex items-center gap-2 text-[11px] font-semibold">
          {[
            { num: 1, label: '1. Pilih File & Strategi' },
            { num: 2, label: '2. Petakan Kolom' },
            { num: 3, label: '3. Hasil Import' },
          ].map((s) => (
            <div
              key={s.num}
              className={`flex-1 rounded-lg px-3 py-1.5 text-center ${
                step === s.num
                  ? 'bg-primary text-primary-foreground'
                  : step > s.num
                    ? 'bg-emerald-50 text-emerald-700'
                    : 'bg-slate-100 text-slate-500'
              }`}
            >
              {s.label}
            </div>
          ))}
        </div>

        {errorMsg && (
          <div className="mt-3 flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs text-rose-700">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" strokeWidth={1.75} />
            <span>{errorMsg}</span>
          </div>
        )}

        {step === 1 && (
          <div className="mt-4 space-y-4 text-xs">
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => setMode('file')}
                className={`rounded-lg px-3.5 py-1.5 font-semibold ${
                  mode === 'file' ? 'bg-primary text-primary-foreground' : 'bg-slate-100 text-slate-600'
                }`}
              >
                Upload File .xlsx / .xls / .csv
              </button>
              <button
                type="button"
                onClick={() => setMode('csv')}
                className={`rounded-lg px-3.5 py-1.5 font-semibold ${
                  mode === 'csv' ? 'bg-primary text-primary-foreground' : 'bg-slate-100 text-slate-600'
                }`}
              >
                Tempel Teks CSV Cepat
              </button>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1 block font-semibold text-slate-700">
                  Jika Ditemukan Nomor Duplikat
                </label>
                <select
                  value={strategy}
                  onChange={(e) => setStrategy(e.target.value === 'skip' ? 'skip' : 'update')}
                  className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs"
                >
                  <option value="update">Perbarui &amp; Gabungkan Data (Aman untuk Opt-Out)</option>
                  <option value="skip">Lewati Nomor yang Sudah Ada (Skip)</option>
                </select>
              </div>
              <div>
                <label className="mb-1 block font-semibold text-slate-700">
                  Masukkan ke Grup Otomatis (Opsional)
                </label>
                <input
                  list="import-group-options"
                  value={targetGroup}
                  onChange={(e) => setTargetGroup(e.target.value)}
                  placeholder="Misal: Reseller Jatim"
                  className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs"
                />
                <datalist id="import-group-options">
                  {groups.map((g) => (
                    <option key={g.id} value={g.name} />
                  ))}
                </datalist>
              </div>
            </div>

            {mode === 'file' ? (
              <div className="rounded-xl border border-dashed border-slate-300 bg-slate-50/70 p-8 text-center">
                <label className="inline-flex cursor-pointer items-center gap-2 rounded-xl bg-white px-5 py-2.5 text-xs font-semibold text-slate-800 shadow-sm ring-1 ring-slate-200 hover:bg-slate-50">
                  {uploading ? (
                    <Loader2 className="h-4 w-4 animate-spin text-primary" strokeWidth={1.75} />
                  ) : (
                    <Upload className="h-4 w-4 text-primary" strokeWidth={1.75} />
                  )}
                  {uploading ? 'Membaca pratinjau...' : 'Pilih File Excel / CSV (Maks 25 MB)'}
                  <input
                    type="file"
                    accept=".xlsx,.xls,.csv,.txt"
                    disabled={uploading}
                    onChange={(e) => void handleFileSelect(e)}
                    className="hidden"
                  />
                </label>
                <p className="mt-2.5 text-[11px] text-slate-500">
                  Nomor awalan <span className="font-mono">08xxx</span> otomatis diubah ke standar internasional{' '}
                  <span className="font-mono">628xxx</span>.
                </p>
              </div>
            ) : (
              <div className="space-y-3">
                <textarea
                  rows={6}
                  value={csvText}
                  onChange={(e) => setCsvText(e.target.value)}
                  className="w-full rounded-xl border border-slate-200 p-3 font-mono text-xs"
                />
                <div className="flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={onClose}
                    className="rounded-xl border border-slate-200 px-4 py-2 font-semibold text-slate-700"
                  >
                    Batal
                  </button>
                  <button
                    type="button"
                    disabled={uploading || !csvText.trim()}
                    onClick={() => void handleCsvSubmit()}
                    className="rounded-xl bg-primary px-4 py-2 font-semibold text-primary-foreground hover:bg-primary-hover disabled:opacity-50"
                  >
                    {uploading ? 'Memproses...' : 'Import CSV Sekarang'}
                  </button>
                </div>
              </div>
            )}
          </div>
        )}

        {step === 2 && preview && (
          <div className="mt-4 space-y-4 text-xs">
            <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 px-4 py-2.5 text-emerald-800">
              File: <strong>{preview.fileName}</strong> &bull; Estimasi{' '}
              <strong className="tabular-nums">
                {preview.estimatedTotalRows.toLocaleString('id-ID')}
              </strong>{' '}
              baris terdeteksi.
            </div>

            <div className="space-y-2 rounded-xl border border-slate-200 p-4">
              <div className="mb-2 text-[11px] font-bold uppercase tracking-wider text-slate-500">
                Pemetaan Kolom File → CRM
              </div>
              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                {mappingFields.map((f) => (
                  <div key={f.key}>
                    <label className="mb-1 block text-[11px] font-semibold text-slate-700">
                      {f.label}
                    </label>
                    <select
                      value={mapping[f.key] ?? ''}
                      onChange={(e) =>
                        setMapping((prev) => ({ ...prev, [f.key]: e.target.value }))
                      }
                      className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs"
                    >
                      <option value="">-- Abaikan --</option>
                      {preview.headers.map((h) => (
                        <option key={h} value={h}>
                          {h}
                        </option>
                      ))}
                    </select>
                  </div>
                ))}
              </div>
            </div>

            <div className="flex justify-between gap-2">
              <button
                type="button"
                onClick={() => setStep(1)}
                className="rounded-xl border border-slate-200 px-4 py-2 font-semibold text-slate-700"
              >
                Kembali
              </button>
              <button
                type="button"
                disabled={uploading || !mapping.phone}
                onClick={() => void handleEnqueueJob()}
                className="inline-flex items-center gap-1.5 rounded-xl bg-primary px-5 py-2 font-semibold text-primary-foreground hover:bg-primary-hover disabled:opacity-50"
              >
                {uploading && <Loader2 className="h-3.5 w-3.5 animate-spin" strokeWidth={1.75} />}
                Mulai Import di Latar Belakang
              </button>
            </div>
          </div>
        )}

        {step === 3 && (
          <div className="mt-4 space-y-4 text-xs">
            {activeJob && (
              <>
                <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-4">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2 font-semibold text-slate-900">
                      {activeJob.status === 'completed' ? (
                        <CheckCircle2 className="h-4 w-4 text-emerald-600" strokeWidth={1.75} />
                      ) : activeJob.status === 'failed' ? (
                        <AlertCircle className="h-4 w-4 text-rose-600" strokeWidth={1.75} />
                      ) : (
                        <Loader2 className="h-4 w-4 animate-spin text-primary" strokeWidth={1.75} />
                      )}
                      <span>
                        {activeJob.status === 'completed'
                          ? 'Import Selesai'
                          : activeJob.status === 'failed'
                            ? 'Import Gagal'
                            : 'Sedang Memproses File...'}
                      </span>
                    </div>
                    <span className="tabular-nums text-slate-500">
                      {activeJob.processedRows.toLocaleString('id-ID')} /{' '}
                      {Math.max(activeJob.totalRows, activeJob.processedRows).toLocaleString('id-ID')}
                    </span>
                  </div>
                  <div className="mt-3 h-2 w-full overflow-hidden rounded-full bg-slate-200">
                    <div
                      className={`h-full transition-all ${
                        activeJob.status === 'failed' ? 'bg-rose-500' : 'bg-primary'
                      }`}
                      style={{ width: `${progressPct}%` }}
                    />
                  </div>
                  {activeJob.errorMessage && (
                    <p className="mt-2 text-[11px] text-rose-600">{activeJob.errorMessage}</p>
                  )}
                </div>

                <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                  <div className="rounded-xl border border-emerald-200 bg-emerald-50/60 p-3 text-center">
                    <div className="text-[11px] text-emerald-700">Berhasil Baru</div>
                    <div className="mt-1 text-lg font-bold tabular-nums text-emerald-800">
                      {activeJob.createdCount.toLocaleString('id-ID')}
                    </div>
                  </div>
                  <div className="rounded-xl border border-blue-200 bg-blue-50/60 p-3 text-center">
                    <div className="text-[11px] text-blue-700">Diperbarui</div>
                    <div className="mt-1 text-lg font-bold tabular-nums text-blue-800">
                      {activeJob.updatedCount.toLocaleString('id-ID')}
                    </div>
                  </div>
                  <div className="rounded-xl border border-amber-200 bg-amber-50/60 p-3 text-center">
                    <div className="text-[11px] text-amber-700">Dilewati</div>
                    <div className="mt-1 text-lg font-bold tabular-nums text-amber-800">
                      {activeJob.skippedCount.toLocaleString('id-ID')}
                    </div>
                  </div>
                  <div className="rounded-xl border border-rose-200 bg-rose-50/60 p-3 text-center">
                    <div className="text-[11px] text-rose-700">Gagal Validasi</div>
                    <div className="mt-1 text-lg font-bold tabular-nums text-rose-800">
                      {activeJob.failedCount.toLocaleString('id-ID')}
                    </div>
                  </div>
                </div>

                {activeJob.errorSamples?.length > 0 && (
                  <div className="rounded-xl border border-slate-200 p-3">
                    <div className="mb-2 flex items-center justify-between">
                      <span className="font-semibold text-slate-800">
                        Contoh Baris Gagal (Maks 200 sampel)
                      </span>
                      <a
                        href={`/api/contacts/export?jobId=${encodeURIComponent(activeJob.id)}`}
                        className="inline-flex items-center gap-1 rounded-lg bg-rose-50 px-2.5 py-1 text-[11px] font-semibold text-rose-700 hover:bg-rose-100"
                      >
                        <Download className="h-3 w-3" strokeWidth={1.75} />
                        Unduh Laporan Gagal CSV
                      </a>
                    </div>
                    <div className="max-h-40 divide-y divide-slate-100 overflow-y-auto text-[11px]">
                      {activeJob.errorSamples.slice(0, 20).map((err, i) => (
                        <div key={i} className="flex items-start justify-between gap-2 py-1.5">
                          <span className="font-mono text-slate-600">
                            Baris {err.rowNumber} ({err.rawPhone || '-'})
                          </span>
                          <span className="text-right text-rose-600">{err.reason}</span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </>
            )}

            {syncSummary && (
              <>
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                  <div className="rounded-xl border border-emerald-200 bg-emerald-50/60 p-3 text-center">
                    <div className="text-[11px] text-emerald-700">Baru</div>
                    <div className="mt-1 text-lg font-bold tabular-nums text-emerald-800">
                      {syncSummary.created}
                    </div>
                  </div>
                  <div className="rounded-xl border border-blue-200 bg-blue-50/60 p-3 text-center">
                    <div className="text-[11px] text-blue-700">Diperbarui</div>
                    <div className="mt-1 text-lg font-bold tabular-nums text-blue-800">
                      {syncSummary.updated}
                    </div>
                  </div>
                  <div className="rounded-xl border border-amber-200 bg-amber-50/60 p-3 text-center">
                    <div className="text-[11px] text-amber-700">Dilewati</div>
                    <div className="mt-1 text-lg font-bold tabular-nums text-amber-800">
                      {syncSummary.skipped}
                    </div>
                  </div>
                  <div className="rounded-xl border border-rose-200 bg-rose-50/60 p-3 text-center">
                    <div className="text-[11px] text-rose-700">Gagal</div>
                    <div className="mt-1 text-lg font-bold tabular-nums text-rose-800">
                      {syncSummary.failed}
                    </div>
                  </div>
                </div>
                {syncSummary.errors?.length > 0 && (
                  <div className="max-h-40 divide-y divide-slate-100 overflow-y-auto rounded-xl border border-slate-200 p-3 text-[11px]">
                    {syncSummary.errors.map((err, i) => (
                      <div key={i} className="flex justify-between gap-2 py-1">
                        <span className="font-mono text-slate-600">
                          Baris {err.rowNumber} ({err.rawPhone || '-'})
                        </span>
                        <span className="text-rose-600">{err.reason}</span>
                      </div>
                    ))}
                  </div>
                )}
              </>
            )}

            <div className="flex justify-end">
              <button
                type="button"
                onClick={onClose}
                className="rounded-xl bg-primary px-5 py-2 font-semibold text-primary-foreground hover:bg-primary-hover"
              >
                Tutup
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
