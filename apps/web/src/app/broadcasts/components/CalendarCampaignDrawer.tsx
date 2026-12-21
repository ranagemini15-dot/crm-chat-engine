'use client';

import { useCallback, useEffect, useState } from 'react';
import {
  BarChart3,
  CalendarClock,
  CheckCircle2,
  Clock,
  FileText,
  History,
  MessageSquare,
  MousePointerClick,
  Pencil,
  RefreshCw,
  Send,
  Sparkles,
  User,
} from 'lucide-react';
import { DetailDrawer } from '@/components/shared';
import { useUiFeedback } from '@/components/UiFeedback';
import { WhatsAppText } from '@/components/WhatsAppText';
import { apiFetch } from '@/lib/api';
import {
  INDONESIA_TIMEZONES,
  buildIsoFromDateKeyAndTime,
  formatDateKeyInTz,
  formatDateTimeInTz,
  formatTimeInTz,
  getStatusMeta,
  getTzShortLabel,
  isCloudApiEngine,
  type CalendarCampaignItem,
  type DisplayTimezone,
  type RescheduleLogItem,
} from './calendar-types';

interface CalendarCampaignDrawerProps {
  campaign: CalendarCampaignItem | null;
  displayTz: DisplayTimezone;
  onClose: () => void;
  onEditCampaign: (campaignId: string) => void;
  onOpenReport: (campaignId: string) => void;
  onRetryFailed: (campaign: CalendarCampaignItem) => void;
  onRescheduled: () => void;
}

export function CalendarCampaignDrawer({
  campaign,
  displayTz,
  onClose,
  onEditCampaign,
  onOpenReport,
  onRetryFailed,
  onRescheduled,
}: CalendarCampaignDrawerProps) {
  const { toast } = useUiFeedback();
  const [logs, setLogs] = useState<RescheduleLogItem[]>([]);
  const [logsLoading, setLogsLoading] = useState(false);

  const [showRescheduleForm, setShowRescheduleForm] = useState(false);
  const [rsDate, setRsDate] = useState('');
  const [rsTime, setRsTime] = useState('09:00');
  const [rsTz, setRsTz] = useState<DisplayTimezone>('Asia/Jakarta');
  const [rsReason, setRsReason] = useState('');
  const [savingReschedule, setSavingReschedule] = useState(false);

  const loadLogs = useCallback(async (campaignId: string) => {
    setLogsLoading(true);
    try {
      const res = await apiFetch<RescheduleLogItem[]>(
        `/broadcasts/${encodeURIComponent(campaignId)}/reschedule-logs`,
      );
      setLogs(Array.isArray(res) ? res : []);
    } catch {
      setLogs([]);
    } finally {
      setLogsLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!campaign) return;
    setShowRescheduleForm(false);
    const targetTz = campaign.recipientTimezone || displayTz;
    setRsTz(targetTz);
    const baseIso = campaign.scheduledAt || campaign.effectiveAt;
    setRsDate(formatDateKeyInTz(baseIso, targetTz));
    setRsTime(campaign.scheduledAt ? formatTimeInTz(baseIso, targetTz) : '09:00');
    setRsReason('');
    void loadLogs(campaign.id);
  }, [campaign, displayTz, loadLogs]);

  if (!campaign) return null;

  const st = getStatusMeta(campaign.status);
  const cloud = isCloudApiEngine(campaign.channel?.engineType);
  const canReschedule = campaign.status === 'draft' || campaign.status === 'scheduled';
  const canEdit =
    campaign.status === 'draft' ||
    campaign.status === 'scheduled' ||
    campaign.status === 'paused';
  const canRetry =
    campaign.status === 'completed_with_errors' ||
    campaign.status === 'failed' ||
    campaign.failedCount > 0;

  const hasSpintax = /\{[^{}|]+\|[^{}]+\}/.test(campaign.templateContent || '');
  const ctas = campaign.ctaPayload?.ctas ?? [];
  const hasMedia = Boolean(campaign.ctaPayload?.media?.fileName || campaign.ctaPayload?.media?.base64);
  const progressPct =
    campaign.totalTargets > 0
      ? Math.min(100, Math.round((campaign.sentCount / campaign.totalTargets) * 100))
      : 0;

  const handleSubmitReschedule = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!rsDate || !rsTime) {
      toast('Tanggal dan jam jadwal baru wajib diisi.', 'error');
      return;
    }
    const iso = buildIsoFromDateKeyAndTime(rsDate, rsTime, rsTz);
    if (campaign.status === 'scheduled' && new Date(iso).getTime() <= Date.now()) {
      toast('Jadwal baru harus berada di waktu mendatang.', 'error');
      return;
    }

    setSavingReschedule(true);
    try {
      await apiFetch(`/broadcasts/${encodeURIComponent(campaign.id)}/reschedule`, {
        method: 'PATCH',
        body: JSON.stringify({
          scheduledAt: iso,
          recipientTimezone: rsTz,
          reason: rsReason.trim() || undefined,
        }),
      });
      toast('Jadwal kampanye berhasil diperbarui.', 'success');
      setShowRescheduleForm(false);
      setRsReason('');
      await loadLogs(campaign.id);
      onRescheduled();
    } catch (err) {
      toast(
        err instanceof Error ? err.message : 'Gagal mengubah jadwal kampanye.',
        'error',
      );
    } finally {
      setSavingReschedule(false);
    }
  };

  return (
    <DetailDrawer
      open={Boolean(campaign)}
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
      title={campaign.name}
      description={`Detail promo broadcast • Zona tampil ${getTzShortLabel(displayTz)}`}
      className="max-w-lg"
      footer={
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            {canEdit && (
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onEditCampaign(campaign.id);
                }}
                className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-background px-3 py-2 text-xs font-semibold text-foreground transition hover:bg-muted"
              >
                <Pencil className="h-3.5 w-3.5" strokeWidth={1.75} />
                Edit
              </button>
            )}
            {canReschedule && (
              <button
                type="button"
                onClick={() => setShowRescheduleForm((v) => !v)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-background px-3 py-2 text-xs font-semibold text-foreground transition hover:bg-muted"
              >
                <CalendarClock className="h-3.5 w-3.5" strokeWidth={1.75} />
                Ubah Jadwal
              </button>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {canRetry && (
              <button
                type="button"
                onClick={() => onRetryFailed(campaign)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs font-semibold text-amber-800 transition hover:bg-amber-100"
              >
                <RefreshCw className="h-3.5 w-3.5" strokeWidth={1.75} />
                Kirim Ulang Gagal
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                onClose();
                onOpenReport(campaign.id);
              }}
              className="inline-flex items-center gap-1.5 rounded-lg bg-primary px-3.5 py-2 text-xs font-semibold text-primary-foreground transition hover:bg-primary-hover"
            >
              <BarChart3 className="h-3.5 w-3.5" strokeWidth={1.75} />
              Laporan Lengkap
            </button>
          </div>
        </div>
      }
    >
      <div className="space-y-5">
        {/* Status & Metadata Badges */}
        <div className="flex flex-wrap items-center gap-2">
          <span
            className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-medium ${st.badgeClass}`}
          >
            <span className={`h-1.5 w-1.5 rounded-full ${st.dotClass}`} />
            {st.label}
          </span>
          {campaign.channel && (
            <span
              className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-medium ${
                cloud
                  ? 'bg-sky-50 text-sky-700 ring-1 ring-sky-600/15'
                  : 'bg-muted text-muted-foreground ring-1 ring-border'
              }`}
            >
              {cloud ? 'Cloud API' : 'Baileys'} • {campaign.channel.name}
            </span>
          )}
          <span className="inline-flex items-center gap-1 rounded-full bg-muted px-2.5 py-1 text-xs font-medium text-muted-foreground">
            <Clock className="h-3 w-3" strokeWidth={1.75} />
            {formatDateTimeInTz(campaign.effectiveAt, displayTz)}
          </span>
          {campaign.campaignTag && (
            <span className="rounded-full bg-accent px-2.5 py-1 text-xs font-medium text-primary">
              #{campaign.campaignTag}
            </span>
          )}
          {campaign.owner && (
            <span className="inline-flex items-center gap-1 rounded-full border border-border px-2.5 py-1 text-xs text-muted-foreground">
              <User className="h-3 w-3" strokeWidth={1.75} />
              {campaign.owner.fullName}
            </span>
          )}
        </div>

        {/* Inline Reschedule Form */}
        {showRescheduleForm && canReschedule && (
          <form
            onSubmit={handleSubmitReschedule}
            className="space-y-3 rounded-xl border border-primary/30 bg-accent/30 p-4"
          >
            <p className="text-xs font-semibold text-foreground">Ubah Jadwal Kirim</p>
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
              <div>
                <label className="mb-1 block text-[11px] font-medium text-foreground">
                  Tanggal
                </label>
                <input
                  type="date"
                  required
                  value={rsDate}
                  onChange={(e) => setRsDate(e.target.value)}
                  className="w-full rounded-lg border border-border bg-background px-2.5 py-1.5 text-xs tabular-nums text-foreground outline-none focus:border-primary"
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] font-medium text-foreground">Jam</label>
                <input
                  type="time"
                  required
                  value={rsTime}
                  onChange={(e) => setRsTime(e.target.value)}
                  className="w-full rounded-lg border border-border bg-background px-2.5 py-1.5 text-xs tabular-nums text-foreground outline-none focus:border-primary"
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] font-medium text-foreground">
                  Zona Waktu
                </label>
                <select
                  value={rsTz}
                  onChange={(e) => setRsTz(e.target.value as DisplayTimezone)}
                  className="w-full rounded-lg border border-border bg-background px-2 py-1.5 text-xs text-foreground outline-none focus:border-primary"
                >
                  {INDONESIA_TIMEZONES.map((z) => (
                    <option key={z.value} value={z.value}>
                      {z.shortLabel} ({z.offset})
                    </option>
                  ))}
                </select>
              </div>
            </div>
            <div>
              <label className="mb-1 block text-[11px] font-medium text-foreground">
                Alasan Perubahan (Opsional)
              </label>
              <input
                value={rsReason}
                onChange={(e) => setRsReason(e.target.value)}
                placeholder="Misal: Menghindari bentrok promo gajian"
                className="w-full rounded-lg border border-border bg-background px-3 py-1.5 text-xs text-foreground outline-none focus:border-primary"
              />
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowRescheduleForm(false)}
                className="rounded-lg border border-border bg-background px-3 py-1.5 text-xs font-medium text-foreground hover:bg-muted"
              >
                Batal
              </button>
              <button
                type="submit"
                disabled={savingReschedule}
                className="rounded-lg bg-primary px-3 py-1.5 text-xs font-semibold text-primary-foreground hover:bg-primary-hover disabled:opacity-50"
              >
                {savingReschedule ? 'Menyimpan...' : 'Simpan Jadwal'}
              </button>
            </div>
          </form>
        )}

        {/* Progres Pengiriman */}
        <div className="rounded-xl border border-border bg-muted/30 p-4">
          <div className="flex items-center justify-between text-xs">
            <span className="font-semibold text-foreground">Progres Pengiriman</span>
            <span className="font-semibold tabular-nums text-foreground">
              {campaign.sentCount.toLocaleString('id-ID')} /{' '}
              {campaign.totalTargets.toLocaleString('id-ID')} ({progressPct}%)
            </span>
          </div>
          <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-muted">
            <div
              className="h-full rounded-full bg-primary transition-all"
              style={{ width: `${progressPct}%` }}
            />
          </div>
          <div className="mt-3 grid grid-cols-3 gap-2 text-xs">
            <div className="rounded-lg border border-border bg-card p-2">
              <div className="flex items-center gap-1 text-[10px] text-muted-foreground">
                <CheckCircle2 className="h-3 w-3 text-emerald-600" strokeWidth={1.75} />
                Gagal
              </div>
              <p className="mt-0.5 font-semibold tabular-nums text-rose-600">
                {campaign.failedCount.toLocaleString('id-ID')}
              </p>
            </div>
            <div className="rounded-lg border border-border bg-card p-2">
              <div className="flex items-center gap-1 text-[10px] text-muted-foreground">
                <MousePointerClick className="h-3 w-3 text-sky-600" strokeWidth={1.75} />
                Klik CTA
              </div>
              <p className="mt-0.5 font-semibold tabular-nums text-sky-700">
                {campaign.ctaClicksCount.toLocaleString('id-ID')}
              </p>
            </div>
            <div className="rounded-lg border border-border bg-card p-2">
              <div className="flex items-center gap-1 text-[10px] text-muted-foreground">
                <MessageSquare className="h-3 w-3 text-primary" strokeWidth={1.75} />
                Balasan
              </div>
              <p className="mt-0.5 font-semibold tabular-nums text-foreground">
                {campaign.repliedCount.toLocaleString('id-ID')}
              </p>
            </div>
          </div>
          <p className="mt-2.5 text-[11px] text-muted-foreground">
            Zona Waktu Penerima: <strong>{getTzShortLabel(campaign.recipientTimezone)}</strong> (
            {campaign.recipientTimezone})
          </p>
        </div>

        {/* Pratinjau Pesan, CTA & Spintax */}
        <div className="rounded-xl border border-border bg-card p-4">
          <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
            <h4 className="flex items-center gap-1.5 text-xs font-semibold text-foreground">
              <Send className="h-3.5 w-3.5 text-primary" strokeWidth={1.75} />
              Pratinjau Pesan WhatsApp
            </h4>
            <div className="flex items-center gap-1.5">
              {hasSpintax && (
                <span className="inline-flex items-center gap-1 rounded-full bg-violet-50 px-2 py-0.5 text-[10px] font-medium text-violet-700 ring-1 ring-violet-600/15">
                  <Sparkles className="h-2.5 w-2.5" strokeWidth={1.75} />
                  Spintax Aktif
                </span>
              )}
              {ctas.length > 0 && (
                <span className="rounded-full bg-sky-50 px-2 py-0.5 text-[10px] font-medium text-sky-700 ring-1 ring-sky-600/15 tabular-nums">
                  {ctas.length} Tombol CTA
                </span>
              )}
              {hasMedia && (
                <span className="inline-flex items-center gap-1 rounded-full bg-muted px-2 py-0.5 text-[10px] font-medium text-muted-foreground">
                  <FileText className="h-2.5 w-2.5" strokeWidth={1.75} />
                  Media
                </span>
              )}
            </div>
          </div>

          <div className="rounded-xl border border-border bg-muted/30 p-3 text-xs leading-relaxed text-foreground">
            <WhatsAppText text={campaign.templateContent || '-'} />
            {ctas.length > 0 && (
              <div className="mt-3 space-y-1.5 border-t border-border pt-2">
                {ctas.map((cta, idx) => (
                  <div
                    key={idx}
                    className="rounded-lg border border-border bg-card px-2.5 py-1.5 text-center text-[11px] font-medium text-primary"
                  >
                    {cta.label || `Tombol ${idx + 1}`}
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Riwayat Reschedule */}
        <div>
          <h4 className="mb-2.5 flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
            <History className="h-3.5 w-3.5" strokeWidth={1.75} />
            Riwayat Perubahan Jadwal ({logs.length})
          </h4>
          {logsLoading ? (
            <div className="rounded-xl border border-border bg-muted/20 p-3 text-xs text-muted-foreground">
              Memuat riwayat reschedule...
            </div>
          ) : logs.length === 0 ? (
            <div className="rounded-xl border border-dashed border-border bg-muted/20 p-4 text-center text-xs text-muted-foreground">
              Belum ada riwayat perubahan jadwal untuk kampanye ini.
            </div>
          ) : (
            <div className="space-y-2">
              {logs.map((log) => (
                <div
                  key={log.id}
                  className="rounded-xl border border-border bg-card p-3 text-xs"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-semibold text-foreground">{log.changedByName}</span>
                    <span className="text-[10px] tabular-nums text-muted-foreground">
                      {formatDateTimeInTz(log.createdAt, displayTz)}
                    </span>
                  </div>
                  <p className="mt-1 tabular-nums text-muted-foreground">
                    {log.previousScheduledAt
                      ? formatDateTimeInTz(log.previousScheduledAt, displayTz)
                      : 'Belum terjadwal (Draft)'}{' '}
                    → <strong className="text-foreground">{formatDateTimeInTz(log.newScheduledAt, displayTz)}</strong>
                  </p>
                  {log.reason && (
                    <p className="mt-1 rounded-md bg-muted/50 px-2 py-1 text-[11px] text-foreground">
                      Alasan: {log.reason}
                    </p>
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
