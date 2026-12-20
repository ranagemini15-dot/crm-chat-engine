'use client';

import { useCallback, useEffect, useState } from 'react';
import {
  Download,
  FileSpreadsheet,
  FileText,
  Loader2,
  RefreshCw,
} from 'lucide-react';
import { DetailDrawer, StatusBadge } from '@/components/shared';
import { useUiFeedback } from '@/components/UiFeedback';
import {
  createReportExportJob,
  downloadExportJobFile,
  downloadStreamingCsv,
  fetchReportExportJobs,
} from '../actions';
import type {
  ReportExportFormat,
  ReportExportJob,
  ReportQueryParams,
  ReportType,
} from '../types';

const REPORT_TYPE_OPTIONS: Array<{ value: ReportType; label: string; desc: string }> = [
  { value: 'summary', label: 'Ringkasan & SLA', desc: 'KPI pesan, Bot vs Human FRT, ART, dan kepatuhan SLA' },
  { value: 'agent_scorecard', label: 'Agent Scorecard', desc: 'Kinerja lengkap seluruh agen, breach SLA & CSAT' },
  { value: 'sla_tickets', label: 'Detail Tiket SLA', desc: 'Daftar percakapan beserta waktu respons jam kerja' },
  { value: 'daily_trend', label: 'Tren Pesan Harian', desc: 'Volume pesan masuk & keluar per hari' },
  { value: 'business_funnel', label: 'Funnel & Broadcast', desc: 'Konversi CTWA, Commerce, SYSPRO & performa Broadcast' },
];

export function ExportCenterDrawer({
  open,
  onOpenChange,
  queryParams,
  canViewBusiness,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  queryParams: ReportQueryParams;
  canViewBusiness: boolean;
}) {
  const { toast } = useUiFeedback();
  const [reportType, setReportType] = useState<ReportType>('summary');
  const [format, setFormat] = useState<ReportExportFormat>('xlsx');
  const [streaming, setStreaming] = useState(false);
  const [enqueueing, setEnqueueing] = useState(false);
  const [jobs, setJobs] = useState<ReportExportJob[]>([]);
  const [jobsLoading, setJobsLoading] = useState(false);

  const visibleTypes = REPORT_TYPE_OPTIONS.filter(
    (opt) => opt.value !== 'business_funnel' || canViewBusiness,
  );

  const loadJobs = useCallback(async () => {
    setJobsLoading(true);
    try {
      const list = await fetchReportExportJobs();
      setJobs(list);
    } catch {
      // silent fallback
    } finally {
      setJobsLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!open) return;
    void loadJobs();
  }, [open, loadJobs]);

  // Light polling only while drawer is open and a job is still queued/processing
  useEffect(() => {
    if (!open) return;
    const hasPending = jobs.some((j) => j.status === 'queued' || j.status === 'processing');
    if (!hasPending) return;
    const timer = window.setInterval(() => {
      void loadJobs();
    }, 3000);
    return () => window.clearInterval(timer);
  }, [open, jobs, loadJobs]);

  async function handleStreamCsv() {
    setStreaming(true);
    try {
      await downloadStreamingCsv(reportType, queryParams);
      toast('Laporan CSV berhasil diunduh.', 'success');
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Gagal mengunduh CSV.', 'error');
    } finally {
      setStreaming(false);
    }
  }

  async function handleEnqueueJob() {
    setEnqueueing(true);
    try {
      await createReportExportJob({
        reportType,
        format,
        filters: queryParams,
      });
      toast(
        'Proses export dimulai di latar belakang. File akan siap di daftar riwayat di bawah.',
        'success',
      );
      await loadJobs();
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Gagal membuat tugas export.', 'error');
    } finally {
      setEnqueueing(false);
    }
  }

  async function handleDownloadJob(job: ReportExportJob) {
    try {
      await downloadExportJobFile(
        job.id,
        job.fileName || `laporan-${job.reportType}.${job.format}`,
      );
      toast('File berhasil diunduh.', 'success');
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Gagal mengunduh file export.', 'error');
    }
  }

  return (
    <DetailDrawer
      open={open}
      onOpenChange={onOpenChange}
      title="Pusat Export Laporan"
      description="Unduh laporan ringan secara instan atau proses Excel/PDF besar di latar belakang."
      className="sm:max-w-lg"
    >
      <div className="space-y-6">
        {/* Report Type selector */}
        <div className="space-y-2">
          <label className="text-xs font-semibold text-slate-700">Pilih Jenis Laporan</label>
          <div className="space-y-1.5">
            {visibleTypes.map((opt) => (
              <button
                key={opt.value}
                type="button"
                onClick={() => setReportType(opt.value)}
                className={`w-full rounded-xl border p-3 text-left transition ${
                  reportType === opt.value
                    ? 'border-primary bg-accent/40 ring-1 ring-primary/20'
                    : 'border-slate-200/80 bg-white hover:bg-slate-50'
                }`}
              >
                <div className="text-xs font-semibold text-slate-900">{opt.label}</div>
                <div className="mt-0.5 text-[11px] text-slate-500">{opt.desc}</div>
              </button>
            ))}
          </div>
        </div>

        {/* Quick Streaming CSV */}
        <div className="rounded-xl border border-slate-200/80 bg-slate-50/60 p-4">
          <div className="flex items-start justify-between gap-3">
            <div>
              <div className="text-xs font-semibold text-slate-900">
                Unduh Cepat (CSV Streaming)
              </div>
              <p className="mt-0.5 text-[11px] text-slate-500">
                Langsung mengalirkan data ke file CSV UTF-8 agar kompatibel dengan Microsoft Excel.
              </p>
            </div>
            <button
              type="button"
              onClick={handleStreamCsv}
              disabled={streaming}
              className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700 transition hover:border-primary hover:text-primary disabled:opacity-50"
            >
              {streaming ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" strokeWidth={1.75} />
              ) : (
                <Download className="h-3.5 w-3.5" strokeWidth={1.75} />
              )}
              Unduh CSV
            </button>
          </div>
        </div>

        {/* Background Export (XLSX / PDF / Large CSV) */}
        <div className="space-y-3 rounded-xl border border-slate-200/80 bg-white p-4">
          <div>
            <div className="text-xs font-semibold text-slate-900">
              Export Latar Belakang (Multi-Sheet Excel / PDF)
            </div>
            <p className="mt-0.5 text-[11px] text-slate-500">
              Diproses oleh background worker sehingga aman untuk ribuan baris tanpa membebani server.
            </p>
          </div>

          <div className="grid grid-cols-3 gap-2">
            {(
              [
                { id: 'xlsx', label: 'Excel (.xlsx)', icon: FileSpreadsheet },
                { id: 'pdf', label: 'PDF Ringkas', icon: FileText },
                { id: 'csv', label: 'CSV Besar', icon: Download },
              ] as const
            ).map((f) => {
              const Icon = f.icon;
              return (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => setFormat(f.id)}
                  className={`flex flex-col items-center gap-1 rounded-lg border py-2.5 text-[11px] font-semibold transition ${
                    format === f.id
                      ? 'border-primary bg-primary text-primary-foreground'
                      : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100'
                  }`}
                >
                  <Icon className="h-4 w-4" strokeWidth={1.75} />
                  {f.label}
                </button>
              );
            })}
          </div>

          <button
            type="button"
            onClick={handleEnqueueJob}
            disabled={enqueueing}
            className="inline-flex h-9 w-full items-center justify-center gap-1.5 rounded-lg bg-primary text-xs font-semibold text-primary-foreground transition hover:bg-primary-hover disabled:opacity-50"
          >
            {enqueueing ? (
              <Loader2 className="h-4 w-4 animate-spin" strokeWidth={1.75} />
            ) : (
              <Download className="h-4 w-4" strokeWidth={1.75} />
            )}
            Buat File {format.toUpperCase()}
          </button>
        </div>

        {/* History */}
        <div className="space-y-2.5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-700">Riwayat Export</span>
            <button
              type="button"
              onClick={loadJobs}
              className="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-500 hover:text-slate-800"
            >
              <RefreshCw
                className={`h-3 w-3 ${jobsLoading ? 'animate-spin' : ''}`}
                strokeWidth={1.75}
              />
              Muat ulang
            </button>
          </div>

          {jobs.length === 0 ? (
            <p className="rounded-lg border border-dashed border-slate-200 p-4 text-center text-xs text-slate-500">
              Belum ada riwayat export latar belakang.
            </p>
          ) : (
            <div className="space-y-2">
              {jobs.map((job) => (
                <div
                  key={job.id}
                  className="flex items-center justify-between gap-3 rounded-lg border border-slate-200/80 bg-white p-3"
                >
                  <div className="min-w-0">
                    <div className="truncate text-xs font-semibold text-slate-900">
                      {job.fileName || `${job.reportType}.${job.format}`}
                    </div>
                    <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[11px] text-slate-500 tabular-nums">
                      <StatusBadge
                        tone={
                          job.status === 'completed'
                            ? 'emerald'
                            : job.status === 'failed'
                              ? 'rose'
                              : 'amber'
                        }
                        dot
                        pulse={job.status === 'processing' || job.status === 'queued'}
                      >
                        {job.status === 'completed'
                          ? 'Siap'
                          : job.status === 'failed'
                            ? 'Gagal'
                            : job.status === 'processing'
                              ? 'Diproses'
                              : 'Antre'}
                      </StatusBadge>
                      <span>• {job.format.toUpperCase()}</span>
                      {job.status === 'completed' && <span>• {job.rowCount} baris</span>}
                    </div>
                    {job.errorMessage && (
                      <div className="mt-1 text-[11px] text-rose-600">{job.errorMessage}</div>
                    )}
                  </div>
                  {job.status === 'completed' && job.hasFile && (
                    <button
                      type="button"
                      onClick={() => handleDownloadJob(job)}
                      className="inline-flex h-8 shrink-0 items-center gap-1 rounded-lg bg-primary px-2.5 text-[11px] font-semibold text-primary-foreground hover:bg-primary-hover"
                    >
                      <Download className="h-3.5 w-3.5" strokeWidth={1.75} />
                      Unduh
                    </button>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </DetailDrawer>
  );
}
