'use client';

import { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Calendar,
  FileSpreadsheet,
  FileText,
  Image as ImageIcon,
  Pencil,
  Save,
  Send,
  ShieldCheck,
  Sparkles,
  Trash2,
  Upload,
  Users,
  X,
} from 'lucide-react';
import * as XLSX from 'xlsx';
import type { CtaAction, CtaFallbackMode, CtaType } from '@crm/shared';
import { StatusBadge } from '@/components/StatusBadge';
import { useUiFeedback } from '@/components/UiFeedback';
import { WhatsAppText } from '@/components/WhatsAppText';
import { ensureServerSessionSynced, getAuthToken } from '@/lib/api';
import { analyzeTargetAction, previewTargetsAction } from '../actions';
import {
  formatTargetSummary,
  formatTimezoneLabel,
  type ActionResult,
  type AiTargetAdvice,
  type AudienceOptions,
  type CampaignItem,
  type ChannelOption,
  type TargetAudienceFilter,
  type TargetMode,
} from '../types';

interface BroadcastWizardProps {
  channels: ChannelOption[];
  audienceOptions: AudienceOptions | null;
  timezone: string;
  editingCampaign?: CampaignItem | null;
  duplicateFrom?: CampaignItem | null;
  initialScheduledAt?: string | null;
  initialTimezone?: string | null;
  initialDraft?: {
    name?: string;
    segmentMode?: TargetMode;
    segmentTags?: string[];
    temperature?: 'hot' | 'warm' | 'cold';
    draftMessage?: string;
  } | null;
  onSuccess: (message: string) => void;
  onCancel?: () => void;
}

function toLocalDateTimeInput(iso?: string | null): string {
  const d = iso ? new Date(iso) : new Date(Date.now() + 60 * 60 * 1000);
  if (Number.isNaN(d.getTime())) {
    const fallback = new Date(Date.now() + 60 * 60 * 1000);
    fallback.setMinutes(fallback.getMinutes() - fallback.getTimezoneOffset());
    return fallback.toISOString().slice(0, 16);
  }
  const local = new Date(d.getTime());
  local.setMinutes(local.getMinutes() - local.getTimezoneOffset());
  return local.toISOString().slice(0, 16);
}

function makeIdempotencyKey(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `bc_${crypto.randomUUID()}`;
  }
  return `bc_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
}

const ANTI_BAN_PRESETS = [
  {
    id: 'safe',
    label: 'Sangat Aman',
    desc: '20–50 dtk / pesan',
    minSec: 20,
    maxSec: 50,
    pauseEvery: 40,
    pauseSec: 90,
  },
  {
    id: 'balanced',
    label: 'Seimbang',
    desc: '15–45 dtk / pesan',
    minSec: 15,
    maxSec: 45,
    pauseEvery: 50,
    pauseSec: 60,
  },
  {
    id: 'cloud',
    label: 'Cepat (Cloud API)',
    desc: '3–8 dtk / pesan',
    minSec: 3,
    maxSec: 8,
    pauseEvery: 100,
    pauseSec: 30,
  },
] as const;

export function BroadcastWizard({
  channels,
  audienceOptions,
  timezone,
  editingCampaign,
  duplicateFrom,
  initialScheduledAt,
  initialTimezone,
  initialDraft,
  onSuccess,
  onCancel,
}: BroadcastWizardProps) {
  const { alertDialog, confirmDialog, toast } = useUiFeedback();

  const sourceCampaign = editingCampaign ?? duplicateFrom ?? null;
  const sourceFilter = sourceCampaign?.ctaPayload?.targetFilter;
  const sourceMedia = sourceCampaign?.ctaPayload?.media;
  const isEditMode = Boolean(editingCampaign);
  const canEditTargets =
    !editingCampaign ||
    editingCampaign.status === 'draft' ||
    (editingCampaign.status === 'scheduled' && editingCampaign.sentCount === 0);

  const [step, setStep] = useState(1);
  const [name, setName] = useState(
    editingCampaign
      ? editingCampaign.name
      : duplicateFrom
        ? `Salinan - ${duplicateFrom.name}`
        : (initialDraft?.name ?? ''),
  );
  const [targetMode, setTargetMode] = useState<TargetMode>(
    sourceFilter?.mode ??
      initialDraft?.segmentMode ??
      (initialDraft?.segmentTags?.length
        ? 'tags'
        : initialDraft?.temperature
          ? 'lead_temperature'
          : 'all'),
  );
  const [selectedTags, setSelectedTags] = useState<string[]>(
    sourceFilter?.tags ?? initialDraft?.segmentTags ?? [],
  );
  const [temperature, setTemperature] = useState<'hot' | 'warm' | 'cold'>(
    sourceFilter?.temperature ?? initialDraft?.temperature ?? 'hot',
  );
  const [dealStage, setDealStage] = useState<
    'all_deals' | 'new' | 'qualified' | 'negotiation' | 'won' | 'lost'
  >(sourceFilter?.dealStage ?? 'all_deals');
  const [excelTargets, setExcelTargets] = useState<Array<{ phone: string; name?: string }>>(
    sourceFilter?.customTargets ?? [],
  );
  const [excelFileName, setExcelFileName] = useState('');

  const [targetPreviewCount, setTargetPreviewCount] = useState<number | null>(null);
  const [excludedOptOutCount, setExcludedOptOutCount] = useState<number>(0);
  const [aiAnalyzing, setAiAnalyzing] = useState(false);
  const [aiTargetAdvice, setAiTargetAdvice] = useState<AiTargetAdvice | null>(null);

  const [channelId, setChannelId] = useState(
    sourceCampaign?.channelId || channels[0]?.id || '',
  );
  const [message, setMessage] = useState(
    sourceCampaign?.templateContent ??
      initialDraft?.draftMessage ??
      '{Halo|Hai|Selamat pagi} {{name|Kak}}, ada promo spesial minggu ini untuk {{company|bisnis Anda}}!',
  );
  const [ctas, setCtas] = useState<CtaAction[]>(sourceCampaign?.ctaPayload?.ctas ?? []);
  const [media, setMedia] = useState<{
    base64: string;
    mimeType: string;
    fileName: string;
    previewUrl: string;
    isPdf: boolean;
  } | null>(() => {
    if (!sourceMedia?.base64 || !sourceMedia?.mimeType) return null;
    const isPdf = sourceMedia.mimeType === 'application/pdf';
    return {
      base64: sourceMedia.base64,
      mimeType: sourceMedia.mimeType,
      fileName: sourceMedia.fileName || (isPdf ? 'dokumen.pdf' : 'gambar.jpg'),
      previewUrl: `data:${sourceMedia.mimeType};base64,${sourceMedia.base64}`,
      isPdf,
    };
  });
  const hadOriginalMedia = Boolean(sourceMedia?.fileName || sourceMedia?.base64);
  const [fallbackMode, setFallbackMode] = useState<CtaFallbackMode>(
    sourceCampaign?.ctaPayload?.mode ?? 'NUMBERED_TEXT',
  );

  const [scheduleMode, setScheduleMode] = useState<'now' | 'scheduled'>(
    (editingCampaign?.status === 'scheduled' && editingCampaign.scheduledAt) ||
      Boolean(initialScheduledAt)
      ? 'scheduled'
      : 'now',
  );
  const [scheduledAtInput, setScheduledAtInput] = useState(() =>
    toLocalDateTimeInput(editingCampaign?.scheduledAt ?? initialScheduledAt),
  );
  const [campaignTag, setCampaignTag] = useState<string>(
    sourceCampaign?.campaignTag ?? '',
  );
  const [recipientTimezone, setRecipientTimezone] = useState<string>(
    sourceCampaign?.recipientTimezone ||
      initialTimezone ||
      timezone ||
      'Asia/Jakarta',
  );

  const [minDelaySec, setMinDelaySec] = useState(
    sourceCampaign?.throttleConfig?.minDelayMs !== undefined
      ? Math.round(sourceCampaign.throttleConfig.minDelayMs / 1000)
      : 15,
  );
  const [maxDelaySec, setMaxDelaySec] = useState(
    sourceCampaign?.throttleConfig?.maxDelayMs !== undefined
      ? Math.round(sourceCampaign.throttleConfig.maxDelayMs / 1000)
      : 45,
  );
  const [batchPauseEvery, setBatchPauseEvery] = useState(
    sourceCampaign?.throttleConfig?.batchPauseEvery ?? 50,
  );
  const [batchPauseSec, setBatchPauseSec] = useState(
    sourceCampaign?.throttleConfig?.batchPauseMs !== undefined
      ? Math.round(sourceCampaign.throttleConfig.batchPauseMs / 1000)
      : 60,
  );
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!channelId && channels.length > 0) {
      setChannelId(channels[0].id);
    }
  }, [channelId, channels]);

  const targetFilter = useMemo<TargetAudienceFilter>(
    () => ({
      mode: targetMode,
      ...(targetMode === 'tags' ? { tags: selectedTags } : {}),
      ...(targetMode === 'lead_temperature' ? { temperature } : {}),
      ...(targetMode === 'deal_stage' ? { dealStage } : {}),
      ...(targetMode === 'excel' ? { customTargets: excelTargets } : {}),
    }),
    [targetMode, selectedTags, temperature, dealStage, excelTargets],
  );

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const res = await previewTargetsAction(targetFilter);
      if (cancelled) return;
      if (res.ok) {
        setTargetPreviewCount(res.data.count);
        setExcludedOptOutCount(res.data.excludedOptOutCount ?? 0);
      } else {
        setTargetPreviewCount(null);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [targetFilter]);

  const selectedChannel = channels.find((c) => c.id === channelId);
  const isBaileysSelected = selectedChannel?.engineType === 'WHATSAPP_BAILEYS';

  const handleExcelTargetUpload = async (file: File) => {
    try {
      const buf = await file.arrayBuffer();
      const wb = XLSX.read(buf, { type: 'array' });
      const sheet = wb.Sheets[wb.SheetNames[0]];
      const rows = XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet);
      if (rows.length > 5000) {
        await alertDialog({
          title: 'File Excel Terlalu Besar',
          message: 'Maksimal 5.000 baris nomor per kampanye broadcast agar pengiriman tetap aman dan stabil.',
          variant: 'warning',
        });
        return;
      }

      const parsed: Array<{ phone: string; name?: string }> = [];
      for (const r of rows) {
        const rawPhone = String(
          r.phone ?? r.Phone ?? r.nomor ?? r.Nomor ?? r.whatsapp ?? r.WhatsApp ?? r.hp ?? '',
        ).trim();
        const clean = rawPhone.replace(/\D/g, '').replace(/^0/, '62');
        if (clean.length < 8) continue;
        const rawName = String(r.name ?? r.Name ?? r.nama ?? r.Nama ?? '').trim();
        parsed.push({ phone: clean, ...(rawName ? { name: rawName } : {}) });
      }
      setExcelTargets(parsed);
      setExcelFileName(file.name);
      toast(`${parsed.length} nomor valid berhasil dibaca dari Excel.`, 'success');
    } catch {
      await alertDialog({
        title: 'Gagal Membaca File Excel',
        message: 'Pastikan format file adalah .xlsx, .xls, atau .csv yang valid.',
        variant: 'error',
      });
    }
  };

  const handleMediaFile = async (file: File) => {
    const isPdf = file.type === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf');
    const isImage = ['image/png', 'image/jpeg', 'image/webp'].includes(file.type);

    if (!isImage && !isPdf) {
      await alertDialog({
        title: 'Format File Tidak Didukung',
        message: 'Lampiran broadcast mendukung gambar (PNG, JPG, WEBP) atau dokumen PDF.',
        variant: 'warning',
      });
      return;
    }

    const maxBytes = isPdf ? 10 * 1024 * 1024 : 5 * 1024 * 1024;
    if (file.size > maxBytes) {
      await alertDialog({
        title: 'Ukuran File Melebihi Batas',
        message: isPdf
          ? 'Ukuran dokumen PDF maksimal 10 MB.'
          : 'Ukuran gambar maksimal 5 MB agar pengiriman WhatsApp tetap cepat.',
        variant: 'warning',
      });
      return;
    }

    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = typeof reader.result === 'string' ? reader.result : '';
      const base64 = dataUrl.includes(',') ? dataUrl.split(',')[1] : dataUrl;
      if (!base64) return;
      setMedia({
        base64,
        mimeType: isPdf ? 'application/pdf' : file.type,
        fileName: file.name || (isPdf ? `dokumen-${Date.now()}.pdf` : `ads-${Date.now()}.png`),
        previewUrl: dataUrl,
        isPdf,
      });
    };
    reader.readAsDataURL(file);
  };

  const handlePasteImage = (e: React.ClipboardEvent<HTMLTextAreaElement>) => {
    const items = e.clipboardData?.items;
    if (!items) return;
    for (const item of Array.from(items)) {
      if (item.type.startsWith('image/')) {
        const file = item.getAsFile();
        if (file) {
          e.preventDefault();
          void handleMediaFile(file);
          return;
        }
      }
    }
  };

  const addCta = (type: CtaType) => {
    setCtas((prev) => [
      ...prev,
      {
        id: `act_${prev.length + 1}`,
        type,
        label:
          type === 'cta_url'
            ? 'Lihat Promo'
            : type === 'cta_copy'
              ? 'Salin Kode'
              : type === 'cta_call'
                ? 'Hubungi Kami'
                : 'Saya Tertarik',
        url: type === 'cta_url' ? 'https://tokoanda.com/promo' : undefined,
        copyCode: type === 'cta_copy' ? 'PROMO20' : undefined,
        phoneNumber: type === 'cta_call' ? '628123456789' : undefined,
      },
    ]);
  };

  const handleAnalyzeWithAi = async () => {
    setAiAnalyzing(true);
    try {
      const res = await analyzeTargetAction({ campaignName: name, targetFilter });
      if (!res.ok) {
        await alertDialog({ title: 'Analisa AI Gagal', message: res.error, variant: 'error' });
        return;
      }
      setAiTargetAdvice(res.data);
    } finally {
      setAiAnalyzing(false);
    }
  };

  const handleSaveEditCampaign = async (launchAfterSave: boolean) => {
    if (!editingCampaign) return;
    if (!name.trim()) {
      await alertDialog({
        title: 'Nama Kampanye Kosong',
        message: 'Silakan isi nama kampanye di Langkah 1.',
        variant: 'warning',
      });
      setStep(1);
      return;
    }

    if (canEditTargets && (targetPreviewCount ?? 0) === 0) {
      await alertDialog({
        title: 'Target Penerima Kosong',
        message:
          'Tidak ada kontak aktif (opt-in) yang cocok dengan segmen target yang dipilih. Silakan ubah pilihan target di Langkah 1.',
        variant: 'warning',
      });
      return;
    }

    if (scheduleMode === 'scheduled') {
      const dt = new Date(scheduledAtInput);
      if (Number.isNaN(dt.getTime()) || dt.getTime() <= Date.now()) {
        await alertDialog({
          title: 'Jadwal Tidak Valid',
          message: 'Tanggal & jam publish broadcast harus berada di masa mendatang.',
          variant: 'warning',
        });
        return;
      }
    }

    if (launchAfterSave) {
      const estCount = targetPreviewCount ?? editingCampaign.totalTargets ?? 0;
      const confirmed = await confirmDialog({
        title:
          scheduleMode === 'scheduled'
            ? 'Simpan & Jadwalkan Broadcast'
            : 'Simpan & Kirim Broadcast',
        message:
          `Perubahan pada "${name.trim()}" akan disimpan dan langsung ${
            scheduleMode === 'scheduled'
              ? `dijadwalkan pada ${new Date(scheduledAtInput).toLocaleString('id-ID')} ${formatTimezoneLabel(timezone)}`
              : 'dikirim ke antrean'
          } (${estCount} kontak).`,
        confirmLabel: scheduleMode === 'scheduled' ? 'Ya, Jadwalkan' : 'Ya, Kirim Sekarang',
        cancelLabel: 'Periksa Lagi',
        danger: false,
      });
      if (!confirmed) return;
    }

    setSubmitting(true);
    try {
      const idempotencyKey = makeIdempotencyKey();
      const sendPatch = async () => {
        const res = await fetch(`/api/broadcasts/${encodeURIComponent(editingCampaign.id)}`, {
          method: 'PATCH',
          headers: {
            'Content-Type': 'application/json',
            'Idempotency-Key': idempotencyKey,
          },
          body: JSON.stringify({
            name: name.trim(),
            channelId: channelId || undefined,
            templateContent: message,
            ctas,
            ctaFallbackMode: fallbackMode,
            ...(canEditTargets ? { targetFilter } : {}),
            ...(media
              ? {
                  media: {
                    base64: media.base64,
                    mimeType: media.mimeType,
                    fileName: media.fileName,
                  },
                }
              : hadOriginalMedia
                ? { clearMedia: true }
                : {}),
            scheduledAt:
              scheduleMode === 'scheduled' && scheduledAtInput
                ? new Date(scheduledAtInput).toISOString()
                : editingCampaign.status === 'scheduled'
                  ? ''
                  : undefined,
            timezone: recipientTimezone,
            campaignTag: campaignTag.trim(),
            recipientTimezone,
            throttleConfig: {
              minDelayMs: Math.max(0, minDelaySec) * 1000,
              maxDelayMs: Math.max(minDelaySec, maxDelaySec) * 1000,
              batchPauseEvery: Math.max(1, batchPauseEvery),
              batchPauseMs: Math.max(0, batchPauseSec) * 1000,
            },
            launchAfterSave,
            idempotencyKey,
          }),
        });
        return (await res.json().catch(() => ({}))) as ActionResult<{
          campaign?: CampaignItem;
          launch?: { queuedTargets?: number } | null;
        }>;
      };

      let result = await sendPatch();
      if (!result.ok && result.unauthorized && getAuthToken()) {
        await ensureServerSessionSynced();
        result = await sendPatch();
      }

      if (!result.ok) {
        await alertDialog({
          title: 'Gagal Menyimpan Perubahan',
          message: result.error || 'Terjadi kendala saat memperbarui kampanye.',
          variant: 'error',
        });
        return;
      }

      onSuccess(
        launchAfterSave
          ? `Perubahan disimpan & kampanye "${name.trim()}" masuk antrean (${result.data?.launch?.queuedTargets ?? targetPreviewCount ?? 0} kontak).`
          : `Perubahan kampanye "${name.trim()}" berhasil disimpan.`,
      );
    } finally {
      setSubmitting(false);
    }
  };

  const handleLaunchCampaign = async () => {
    const targetSummary = formatTargetSummary(targetFilter);
    const estCount = targetPreviewCount ?? 0;

    if (!name.trim()) {
      await alertDialog({
        title: 'Nama Kampanye Kosong',
        message: 'Silakan isi nama kampanye di Langkah 1.',
        variant: 'warning',
      });
      setStep(1);
      return;
    }

    if (estCount === 0) {
      await alertDialog({
        title: 'Target Penerima Kosong',
        message:
          'Tidak ada kontak aktif (opt-in) yang cocok dengan segmen target yang dipilih. Silakan ubah pilihan target di Langkah 1.',
        variant: 'warning',
      });
      return;
    }

    if (scheduleMode === 'scheduled') {
      const dt = new Date(scheduledAtInput);
      if (Number.isNaN(dt.getTime()) || dt.getTime() <= Date.now()) {
        await alertDialog({
          title: 'Jadwal Tidak Valid',
          message: 'Tanggal & jam publish broadcast harus berada di masa mendatang.',
          variant: 'warning',
        });
        return;
      }
    }

    const confirmed = await confirmDialog({
      title: scheduleMode === 'scheduled' ? 'Konfirmasi Jadwal Broadcast' : 'Konfirmasi Kirim Broadcast',
      message:
        `Kampanye "${name.trim()}" akan dikirim melalui ${selectedChannel?.name || 'Channel Aktif'} ke segmen "${targetSummary}" (${estCount} kontak).` +
        (excludedOptOutCount > 0
          ? ` Sebanyak ${excludedOptOutCount} kontak opt-out/blacklist otomatis dikecualikan.`
          : '') +
        (scheduleMode === 'scheduled' && scheduledAtInput
          ? ` Dijadwalkan pada ${new Date(scheduledAtInput).toLocaleString('id-ID')} ${formatTimezoneLabel(timezone)}.`
          : ' Pengiriman akan langsung berjalan di latar belakang secara aman.'),
      confirmLabel: scheduleMode === 'scheduled' ? 'Ya, Jadwalkan' : 'Ya, Kirim Sekarang',
      cancelLabel: 'Periksa Lagi',
      danger: false,
    });
    if (!confirmed) return;

    setSubmitting(true);
    try {
      const idempotencyKey = makeIdempotencyKey();
      const sendLaunch = async () => {
        const res = await fetch('/api/broadcasts/launch', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'Idempotency-Key': idempotencyKey,
          },
          body: JSON.stringify({
            name: name.trim(),
            channelId: channelId || undefined,
            templateContent: message,
            ctas,
            ctaFallbackMode: fallbackMode,
            targetFilter,
            media: media
              ? { base64: media.base64, mimeType: media.mimeType, fileName: media.fileName }
              : undefined,
            scheduledAt:
              scheduleMode === 'scheduled' && scheduledAtInput
                ? new Date(scheduledAtInput).toISOString()
                : undefined,
            timezone: recipientTimezone,
            campaignTag: campaignTag.trim() || undefined,
            recipientTimezone,
            idempotencyKey,
            throttleConfig: {
              minDelayMs: Math.max(0, minDelaySec) * 1000,
              maxDelayMs: Math.max(minDelaySec, maxDelaySec) * 1000,
              batchPauseEvery: Math.max(1, batchPauseEvery),
              batchPauseMs: Math.max(0, batchPauseSec) * 1000,
            },
          }),
        });
        return (await res.json().catch(() => ({}))) as ActionResult<{ queuedTargets?: number }>;
      };

      let result = await sendLaunch();
      if (!result.ok && result.unauthorized && getAuthToken()) {
        await ensureServerSessionSynced();
        result = await sendLaunch();
      }

      if (!result.ok) {
        await alertDialog({
          title: 'Gagal Memulai Broadcast',
          message: result.error || 'Terjadi kendala saat memasukkan broadcast ke antrean.',
          variant: 'error',
        });
        return;
      }

      const queued = result.data?.queuedTargets ?? estCount;
      onSuccess(
        scheduleMode === 'scheduled' && scheduledAtInput
          ? `Kampanye dijadwalkan untuk ${new Date(scheduledAtInput).toLocaleString('id-ID')} ${formatTimezoneLabel(timezone)} (${queued} kontak).`
          : `Kampanye berhasil masuk antrean untuk ${queued} kontak.`,
      );
    } finally {
      setSubmitting(false);
    }
  };

  const previewText = useMemo(() => {
    const withVars = message.replace(
      /\{\{\s*([a-zA-Z0-9_.]+)(?:\s*\|\s*([^}]+?))?\s*\}\}/g,
      (_match, key: string, fallback?: string) => {
        if (key === 'name') return 'Budi';
        if (key === 'company') return 'PT Contoh Sukses';
        if (key === 'phone') return '628123456789';
        return fallback?.trim() || key;
      },
    );
    return withVars.replace(/\{([^{}|]+)\|[^}]+\}/g, '$1');
  }, [message]);

  return (
    <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
      {/* Left: 4-Step Wizard */}
      <div className="rounded-xl border border-slate-200/80 bg-white p-6 shadow-[0_1px_2px_rgba(15,23,42,0.04)] lg:col-span-7">
        {editingCampaign && (
          <div className="mb-4 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-200 bg-amber-50/80 px-4 py-2.5 text-xs text-amber-900">
            <div className="flex items-center gap-2">
              <Pencil className="h-3.5 w-3.5 shrink-0" strokeWidth={1.75} />
              <span>
                <strong>Mode Edit Kampanye:</strong> {editingCampaign.name}
                {editingCampaign.status === 'paused' &&
                  ' (Perubahan pesan, pengirim, dan jeda berlaku untuk sisa penerima saat dilanjutkan.)'}
                {editingCampaign.status === 'scheduled' &&
                  ' (Perubahan jadwal & target otomatis memperbarui antrean terjadwal.)'}
              </span>
            </div>
            {onCancel && (
              <button
                type="button"
                onClick={onCancel}
                className="font-semibold text-amber-800 underline-offset-2 hover:underline"
              >
                Batal Edit
              </button>
            )}
          </div>
        )}
        {!editingCampaign && duplicateFrom && (
          <div className="mb-4 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-blue-200 bg-blue-50/80 px-4 py-2.5 text-xs text-blue-900">
            <span>
              <strong>Duplikat dari:</strong> {duplicateFrom.name} — Anda bebas mengubah target, pesan, dan jadwal sebagai kampanye baru.
            </span>
            {onCancel && (
              <button
                type="button"
                onClick={onCancel}
                className="font-semibold text-blue-800 underline-offset-2 hover:underline"
              >
                Tutup
              </button>
            )}
          </div>
        )}
        <div className="mb-6 flex flex-wrap items-center gap-2 text-xs font-medium">
          {[
            '1. Target',
            '2. Pengirim',
            '3. Pesan & CTA',
            '4. Jadwal & Anti-Ban',
          ].map((label, idx) => (
            <button
              key={label}
              type="button"
              onClick={() => setStep(idx + 1)}
              className={`rounded-full px-3 py-1.5 transition ${
                step === idx + 1
                  ? 'bg-primary text-primary-foreground'
                  : 'bg-slate-100 text-slate-600 hover:bg-slate-200/70'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        {step === 1 && (
          <div className="space-y-4">
            <h3 className="font-heading text-base font-semibold text-slate-900">
              Langkah 1: Nama Kampanye &amp; Target Penerima
            </h3>
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700">
                Nama Kampanye
              </label>
              <input
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Misal: Promo Akhir Bulan"
                className="w-full rounded-lg border border-slate-200 px-3.5 py-2.5 text-sm outline-none transition focus:border-primary focus:ring-2 focus:ring-primary/20"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                Campaign Tag Kalender (Opsional)
              </label>
              <input
                value={campaignTag}
                onChange={(e) => setCampaignTag(e.target.value)}
                placeholder="Misal: gajian-desember, flash-sale"
                maxLength={80}
                className="w-full rounded-lg border border-slate-200 px-3.5 py-2 text-sm outline-none transition focus:border-primary focus:ring-2 focus:ring-primary/20"
              />
            </div>

            <div>
              <label className="mb-2 block text-xs font-semibold text-slate-700">
                Pilih Segmen Target Kontak
              </label>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                {[
                  {
                    id: 'all',
                    title: 'Seluruh Kontak Aktif',
                    desc: `${audienceOptions?.totalOptIn ?? 0} kontak Opt-In`,
                  },
                  {
                    id: 'tags',
                    title: 'Grup / Tag Tertentu',
                    desc: 'Filter berdasarkan label kontak',
                  },
                  {
                    id: 'lead_temperature',
                    title: 'Suhu Customer (Hot / Warm / Cold)',
                    desc: 'Sesuai Lead Score interaksi',
                  },
                  {
                    id: 'deal_stage',
                    title: 'Prospek Pipeline Sales',
                    desc: 'Kirim ke tahap prospek tertentu',
                  },
                  {
                    id: 'excel',
                    title: 'Upload File Excel (.xlsx / .csv)',
                    desc: 'Maks. 5.000 nomor (opt-out tetap disaring)',
                  },
                ].map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setTargetMode(opt.id as TargetMode)}
                    className={`rounded-xl border p-3 text-left transition ${
                      targetMode === opt.id
                        ? 'border-primary bg-accent/60 ring-1 ring-primary'
                        : 'border-slate-200 bg-white hover:bg-slate-50'
                    }`}
                  >
                    <div className="text-xs font-semibold text-slate-900">{opt.title}</div>
                    <div className="text-[11px] text-slate-500">{opt.desc}</div>
                  </button>
                ))}
              </div>
            </div>

            {/* Pintasan Segmen Peluang Partner SYSPRO */}
            <div className="rounded-xl border border-sky-200/80 bg-sky-50/40 p-3.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-semibold text-slate-800">
                  Berdasarkan Peluang Penawaran (SYSPRO)
                </span>
                <span className="text-[11px] font-medium text-sky-700">
                  Otomatis kecualikan Tahan Kredit (Aging &gt;60 Hari)
                </span>
              </div>
              <div className="mt-2 flex flex-wrap gap-1.5">
                {[
                  { tag: 'offer:restock', label: 'Waktunya Restock' },
                  { tag: 'offer:cross_sell', label: 'Peluang Cross-Sell' },
                  { tag: 'offer:win_back', label: 'Win-Back Pelanggan Pasif' },
                  { tag: 'offer:substitution', label: 'Substitusi Produk' },
                ].map((seg) => {
                  const active = targetMode === 'tags' && selectedTags.includes(seg.tag);
                  return (
                    <button
                      key={seg.tag}
                      type="button"
                      onClick={() => {
                        setTargetMode('tags');
                        setSelectedTags((prev) =>
                          active
                            ? prev.filter((x) => x !== seg.tag)
                            : [...prev.filter((x) => !x.startsWith('offer:')), seg.tag],
                        );
                      }}
                      className={`rounded-full px-3 py-1 text-xs font-semibold transition ${
                        active
                          ? 'bg-primary text-primary-foreground'
                          : 'border border-primary/30 bg-white text-primary hover:bg-accent'
                      }`}
                    >
                      {seg.label}
                    </button>
                  );
                })}
              </div>
            </div>

            {targetMode === 'tags' && (
              <div className="rounded-xl border border-slate-200 bg-slate-50/60 p-3.5">
                <div className="mb-2 text-xs font-semibold text-slate-700">
                  Pilih Grup / Tag Kontak:
                </div>
                {audienceOptions && audienceOptions.tags.length > 0 ? (
                  <div className="flex flex-wrap gap-1.5">
                    {audienceOptions.tags.map((t) => {
                      const active = selectedTags.includes(t.name);
                      return (
                        <button
                          key={t.name}
                          type="button"
                          onClick={() =>
                            setSelectedTags((prev) =>
                              active ? prev.filter((x) => x !== t.name) : [...prev, t.name],
                            )
                          }
                          className={`rounded-full px-3 py-1 text-xs font-medium transition ${
                            active
                              ? 'bg-primary text-primary-foreground'
                              : 'border border-slate-200 bg-white text-slate-700 hover:bg-slate-100'
                          }`}
                        >
                          {t.name} (<span className="tabular-nums">{t.count}</span>)
                        </button>
                      );
                    })}
                  </div>
                ) : (
                  <p className="text-xs text-slate-500">
                    Belum ada tag/grup pada kontak. Anda bisa menambahkannya di menu Kontak &amp; Sales.
                  </p>
                )}
              </div>
            )}

            {targetMode === 'lead_temperature' && (
              <div className="grid grid-cols-3 gap-2">
                {[
                  {
                    id: 'hot',
                    label: 'Hot Customer',
                    sub: `Skor >= 60 (${audienceOptions?.temperatures.hot ?? 0})`,
                  },
                  {
                    id: 'warm',
                    label: 'Warm',
                    sub: `Skor 20–59 (${audienceOptions?.temperatures.warm ?? 0})`,
                  },
                  {
                    id: 'cold',
                    label: 'Cold / Baru',
                    sub: `Skor < 20 (${audienceOptions?.temperatures.cold ?? 0})`,
                  },
                ].map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => setTemperature(t.id as 'hot' | 'warm' | 'cold')}
                    className={`rounded-xl border p-2.5 text-left text-xs transition ${
                      temperature === t.id
                        ? 'border-primary bg-accent text-accent-foreground'
                        : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    <div className="font-semibold">{t.label}</div>
                    <div className="text-[11px] text-slate-500 tabular-nums">{t.sub}</div>
                  </button>
                ))}
              </div>
            )}

            {targetMode === 'deal_stage' && (
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  Tahap Prospek di Sales Pipeline
                </label>
                <select
                  value={dealStage}
                  onChange={(e) => setDealStage(e.target.value as typeof dealStage)}
                  className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 outline-none focus:border-primary"
                >
                  <option value="all_deals">
                    Semua Prospek di Pipeline ({audienceOptions?.dealStages?.all_deals ?? 0})
                  </option>
                  <option value="new">Baru / New ({audienceOptions?.dealStages?.new ?? 0})</option>
                  <option value="qualified">
                    Qualified ({audienceOptions?.dealStages?.qualified ?? 0})
                  </option>
                  <option value="negotiation">
                    Negosiasi ({audienceOptions?.dealStages?.negotiation ?? 0})
                  </option>
                  <option value="won">
                    Sudah Closing / Won ({audienceOptions?.dealStages?.won ?? 0})
                  </option>
                </select>
              </div>
            )}

            {targetMode === 'excel' && (
              <div className="rounded-xl border border-dashed border-primary/40 bg-accent/40 p-3.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-xs font-semibold text-slate-800">
                    <FileSpreadsheet className="h-4 w-4 text-primary" strokeWidth={1.75} />
                    <span>
                      {excelFileName
                        ? `${excelFileName} (${excelTargets.length} nomor terbaca)`
                        : 'Pilih File Excel (.xlsx / .csv) berisi kolom nomor & nama'}
                    </span>
                  </div>
                  <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg bg-primary px-3 py-1.5 text-xs font-semibold text-primary-foreground hover:bg-primary-hover">
                    <Upload className="h-3.5 w-3.5" strokeWidth={1.75} />
                    Pilih File Excel
                    <input
                      type="file"
                      accept=".xlsx,.xls,.csv"
                      onChange={(e) => {
                        const f = e.target.files?.[0];
                        if (f) void handleExcelTargetUpload(f);
                        e.target.value = '';
                      }}
                      className="hidden"
                    />
                  </label>
                </div>
              </div>
            )}

            {/* Audience Estimate + Opt-Out Guard Summary */}
            <div className="space-y-1.5 rounded-xl border border-primary/25 bg-accent/40 px-4 py-3 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 font-medium text-slate-800">
                  <Users className="h-4 w-4 text-primary" strokeWidth={1.75} />
                  Estimasi Target Penerima:
                </span>
                <div className="flex items-center gap-2.5">
                  <span className="font-heading text-sm font-bold text-primary tabular-nums">
                    {targetPreviewCount ?? 0} Kontak Siap Kirim
                  </span>
                  <button
                    type="button"
                    disabled={aiAnalyzing}
                    onClick={() => void handleAnalyzeWithAi()}
                    className="inline-flex items-center gap-1 rounded-lg bg-indigo-600 px-2.5 py-1.5 text-[11px] font-semibold text-white transition hover:bg-indigo-700 disabled:opacity-50"
                  >
                    <Sparkles className="h-3.5 w-3.5" strokeWidth={1.75} />
                    {aiAnalyzing ? 'Menganalisa...' : 'Analisa & Saran AI'}
                  </button>
                </div>
              </div>
              {excludedOptOutCount > 0 && (
                <div className="flex items-center gap-1.5 text-[11px] font-medium text-emerald-700">
                  <ShieldCheck className="h-3.5 w-3.5 shrink-0" strokeWidth={1.75} />
                  <span className="tabular-nums">
                    {excludedOptOutCount} kontak Opt-Out / Unsubscribed / Blacklist otomatis
                    dikecualikan sebelum antrean dibuat.
                  </span>
                </div>
              )}
            </div>

            {aiTargetAdvice && (
              <div className="space-y-2.5 rounded-xl border border-indigo-200 bg-indigo-50/50 p-4 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 font-heading font-bold text-indigo-950">
                    <Sparkles className="h-4 w-4 text-indigo-600" strokeWidth={1.75} />
                    Saran Analisa AI Target Campaign
                  </span>
                  <StatusBadge
                    tone={
                      aiTargetAdvice.fitScore >= 75
                        ? 'emerald'
                        : aiTargetAdvice.fitScore >= 50
                          ? 'amber'
                          : 'rose'
                    }
                    className="tabular-nums"
                  >
                    Skor Kecocokan: {aiTargetAdvice.fitScore}%
                  </StatusBadge>
                </div>
                <p className="leading-relaxed text-slate-700">{aiTargetAdvice.analysis}</p>
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  <div className="rounded-lg border border-indigo-100 bg-white p-2.5">
                    <div className="text-[10px] font-semibold uppercase text-indigo-600">
                      Saran Sudut Pesan &amp; CTA
                    </div>
                    <div className="mt-0.5 text-slate-700">{aiTargetAdvice.suggestedAngle}</div>
                  </div>
                  <div className="rounded-lg border border-indigo-100 bg-white p-2.5">
                    <div className="text-[10px] font-semibold uppercase text-indigo-600">
                      Rekomendasi Jam Kirim
                    </div>
                    <div className="mt-0.5 font-medium text-slate-800">
                      {aiTargetAdvice.bestSendTime}
                    </div>
                  </div>
                </div>
                <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                  <span className="text-[11px] font-medium text-indigo-900">
                    Rekomendasi Segmen: <strong>{aiTargetAdvice.recommendedLabel}</strong>
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      setTargetMode(aiTargetAdvice.recommendedMode);
                      if (
                        aiTargetAdvice.recommendedMode === 'lead_temperature' &&
                        aiTargetAdvice.recommendedTemperature
                      ) {
                        setTemperature(aiTargetAdvice.recommendedTemperature);
                      }
                      if (
                        aiTargetAdvice.recommendedMode === 'tags' &&
                        aiTargetAdvice.recommendedTag
                      ) {
                        setSelectedTags([aiTargetAdvice.recommendedTag]);
                      }
                      if (
                        aiTargetAdvice.recommendedMode === 'deal_stage' &&
                        aiTargetAdvice.recommendedDealStage
                      ) {
                        setDealStage(aiTargetAdvice.recommendedDealStage);
                      }
                    }}
                    className="rounded-lg bg-primary px-3 py-1 text-[11px] font-semibold text-primary-foreground hover:bg-primary-hover"
                  >
                    Terapkan Rekomendasi
                  </button>
                </div>
              </div>
            )}
          </div>
        )}

        {step === 2 && (
          <div className="space-y-4">
            <h3 className="font-heading text-base font-semibold text-slate-900">
              Langkah 2: Pilih Nomor Pengirim
            </h3>
            <select
              value={channelId}
              onChange={(e) => setChannelId(e.target.value)}
              className="w-full rounded-lg border border-slate-200 bg-white px-3.5 py-2.5 text-sm outline-none focus:border-primary"
            >
              {channels.map((ch) => (
                <option key={ch.id} value={ch.id}>
                  {ch.name} (
                  {ch.engineType === 'WHATSAPP_CLOUD' ? 'Cloud API Resmi' : 'Personal QR'})
                  {ch.warmupDailyLimit ? ` • Limit ${ch.warmupDailyLimit}/hari` : ''}
                </option>
              ))}
            </select>
            {isBaileysSelected && (
              <div className="flex items-start gap-2.5 rounded-xl border border-amber-200 bg-amber-50 p-3.5 text-xs text-amber-800">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" strokeWidth={1.75} />
                <span>
                  Anda memilih nomor <strong>Personal (Scan QR)</strong>. Sistem otomatis
                  menerapkan <strong>Jeda Pengiriman Aman</strong> (minimal 10 detik antar-pesan)
                  dan batas kuota harian agar nomor aman dari risiko blokir.
                </span>
              </div>
            )}
          </div>
        )}

        {step === 3 && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="font-heading text-base font-semibold text-slate-900">
                Langkah 3: Pesan, Variabel &amp; Tombol CTA
              </h3>
              <div className="flex flex-wrap gap-1.5">
                <button
                  type="button"
                  onClick={() => setMessage((m) => `{Halo|Hai|Selamat pagi} ${m}`)}
                  className="inline-flex items-center gap-1 rounded-lg bg-indigo-50 px-2.5 py-1 text-[11px] font-medium text-indigo-700 hover:bg-indigo-100"
                >
                  <Sparkles className="h-3 w-3" strokeWidth={1.75} /> Spintax
                </button>
                <button
                  type="button"
                  onClick={() => setMessage((m) => `${m} {{name|Kak}}`)}
                  className="rounded-lg border border-slate-200 bg-white px-2 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-50"
                >
                  + Nama
                </button>
                <button
                  type="button"
                  onClick={() => setMessage((m) => `${m} {{company|Perusahaan Anda}}`)}
                  className="rounded-lg border border-slate-200 bg-white px-2 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-50"
                >
                  + Perusahaan
                </button>
              </div>
            </div>

            {/* Media Upload (Image or PDF) */}
            <div className="rounded-xl border border-dashed border-slate-200 bg-slate-50/60 p-3.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-xs font-semibold text-slate-700">
                  <ImageIcon className="h-4 w-4 text-primary" strokeWidth={1.75} />
                  <span>Lampiran Gambar atau Dokumen PDF (Opsional)</span>
                </div>
                <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 transition hover:bg-slate-50">
                  <Upload className="h-3.5 w-3.5" strokeWidth={1.75} />
                  {media ? 'Ganti Lampiran' : 'Upload Media'}
                  <input
                    type="file"
                    accept="image/png,image/jpeg,image/webp,application/pdf"
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      if (f) void handleMediaFile(f);
                      e.target.value = '';
                    }}
                    className="hidden"
                  />
                </label>
              </div>
              {media ? (
                <div className="mt-3 flex items-center gap-3 rounded-lg border border-slate-200 bg-white p-2">
                  {media.isPdf ? (
                    <div className="flex h-12 w-12 items-center justify-center rounded-md bg-rose-50 text-rose-600">
                      <FileText className="h-6 w-6" strokeWidth={1.75} />
                    </div>
                  ) : (
                    <img
                      src={media.previewUrl}
                      alt={media.fileName}
                      className="h-12 w-12 rounded-md object-cover"
                    />
                  )}
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-xs font-semibold text-slate-800">
                      {media.fileName}
                    </div>
                    <div className="text-[11px] text-emerald-700">
                      Siap dikirim bersama teks &amp; tombol CTA
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setMedia(null)}
                    title="Hapus Lampiran"
                    className="rounded-lg p-1.5 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                  >
                    <X className="h-4 w-4" strokeWidth={1.75} />
                  </button>
                </div>
              ) : (
                <p className="mt-1.5 text-[11px] text-slate-500">
                  Gambar PNG/JPG/WEBP (maks. 5 MB) atau PDF (maks. 10 MB). Anda juga dapat menekan{' '}
                  <kbd className="rounded bg-white px-1 py-0.5 font-mono text-[10px] ring-1 ring-slate-200">
                    Ctrl+V
                  </kbd>{' '}
                  langsung di kolom pesan untuk menempel gambar.
                </p>
              )}
            </div>

            <div>
              <textarea
                rows={4}
                value={message}
                onChange={(e) => setMessage(e.target.value)}
                onPaste={handlePasteImage}
                className="w-full rounded-lg border border-slate-200 p-3 text-sm outline-none transition focus:border-primary focus:ring-2 focus:ring-primary/20"
              />
              <p className="mt-1 text-[11px] text-slate-500">
                Gunakan fallback otomatis seperti <code>{'{{name|Kak}}'}</code> atau{' '}
                <code>{'{{company|Perusahaan Anda}}'}</code> agar kalimat tetap rapi jika data
                kontak kosong.
              </p>
            </div>

            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => addCta('cta_url')}
                className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium hover:bg-slate-50"
              >
                + Tombol Link URL
              </button>
              <button
                type="button"
                onClick={() => addCta('quick_reply')}
                className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium hover:bg-slate-50"
              >
                + Balasan Cepat
              </button>
              <button
                type="button"
                onClick={() => addCta('cta_copy')}
                className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium hover:bg-slate-50"
              >
                + Salin Kode Promo
              </button>
              <button
                type="button"
                onClick={() => addCta('cta_call')}
                className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium hover:bg-slate-50"
              >
                + Tombol Telepon
              </button>
            </div>

            {ctas.length > 0 && (
              <div className="space-y-2">
                {ctas.map((c, idx) => (
                  <div
                    key={c.id}
                    className="flex flex-wrap items-center gap-2 rounded-xl bg-slate-50 p-2.5 text-xs"
                  >
                    <span className="rounded bg-white px-2 py-0.5 font-semibold text-slate-700 ring-1 ring-slate-200">
                      {c.type}
                    </span>
                    <input
                      value={c.label}
                      placeholder="Teks Tombol"
                      onChange={(e) => {
                        const next = [...ctas];
                        next[idx] = { ...c, label: e.target.value };
                        setCtas(next);
                      }}
                      className="min-w-[120px] flex-1 rounded-lg border border-slate-200 bg-white px-2 py-1 outline-none focus:border-primary"
                    />
                    {c.type === 'cta_url' && (
                      <input
                        value={c.url ?? ''}
                        onChange={(e) => {
                          const next = [...ctas];
                          next[idx] = { ...c, url: e.target.value };
                          setCtas(next);
                        }}
                        placeholder="https://..."
                        className="min-w-[160px] flex-1 rounded-lg border border-slate-200 bg-white px-2 py-1 outline-none focus:border-primary"
                      />
                    )}
                    {c.type === 'cta_copy' && (
                      <input
                        value={c.copyCode ?? ''}
                        onChange={(e) => {
                          const next = [...ctas];
                          next[idx] = { ...c, copyCode: e.target.value };
                          setCtas(next);
                        }}
                        placeholder="Kode Promo"
                        className="min-w-[140px] flex-1 rounded-lg border border-slate-200 bg-white px-2 py-1 outline-none focus:border-primary"
                      />
                    )}
                    {c.type === 'cta_call' && (
                      <input
                        value={c.phoneNumber ?? ''}
                        onChange={(e) => {
                          const next = [...ctas];
                          next[idx] = { ...c, phoneNumber: e.target.value };
                          setCtas(next);
                        }}
                        placeholder="628123..."
                        className="min-w-[140px] flex-1 rounded-lg border border-slate-200 bg-white px-2 py-1 outline-none focus:border-primary"
                      />
                    )}
                    <button
                      type="button"
                      onClick={() => setCtas((prev) => prev.filter((_, i) => i !== idx))}
                      title="Hapus Tombol CTA"
                      className="rounded-lg p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                    >
                      <Trash2 className="h-3.5 w-3.5" strokeWidth={1.75} />
                    </button>
                  </div>
                ))}

                {isBaileysSelected && (
                  <div className="flex items-center gap-2 text-xs text-slate-600">
                    <span>Mode Fallback Balasan Cepat (Personal QR):</span>
                    <select
                      value={fallbackMode}
                      onChange={(e) => setFallbackMode(e.target.value as CtaFallbackMode)}
                      className="rounded-lg border border-slate-200 bg-white px-2 py-1 outline-none focus:border-primary"
                    >
                      <option value="NUMBERED_TEXT">Balasan Angka (1, 2, 3)</option>
                      <option value="POLL">Polling WhatsApp</option>
                    </select>
                  </div>
                )}
              </div>
            )}
          </div>
        )}

        {step === 4 && (
          <div className="space-y-5">
            <h3 className="font-heading text-base font-semibold text-slate-900">
              Langkah 4: Waktu Mulai, Jeda Aman &amp; Kirim
            </h3>

            <div>
              <div className="mb-2 flex items-center justify-between">
                <label className="text-xs font-semibold text-slate-700">
                  Waktu Mulai Pengiriman
                </label>
                <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-[10px] font-semibold text-slate-600">
                  Zona Waktu: {formatTimezoneLabel(timezone)}
                </span>
              </div>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <button
                  type="button"
                  onClick={() => setScheduleMode('now')}
                  className={`flex items-start gap-2.5 rounded-xl border p-3.5 text-left transition ${
                    scheduleMode === 'now'
                      ? 'border-primary bg-accent/60 ring-1 ring-primary'
                      : 'border-slate-200 bg-white hover:bg-slate-50'
                  }`}
                >
                  <span
                    className={`mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-full border ${
                      scheduleMode === 'now'
                        ? 'border-primary bg-primary'
                        : 'border-slate-300'
                    }`}
                  >
                    {scheduleMode === 'now' && (
                      <span className="h-1.5 w-1.5 rounded-full bg-white" />
                    )}
                  </span>
                  <div>
                    <div className="text-xs font-semibold text-slate-900">Sekarang</div>
                    <div className="text-[11px] text-slate-500">
                      Masuk antrean latar belakang
                    </div>
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => setScheduleMode('scheduled')}
                  className={`flex items-start gap-2.5 rounded-xl border p-3.5 text-left transition ${
                    scheduleMode === 'scheduled'
                      ? 'border-primary bg-accent/60 ring-1 ring-primary'
                      : 'border-slate-200 bg-white hover:bg-slate-50'
                  }`}
                >
                  <span
                    className={`mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-full border ${
                      scheduleMode === 'scheduled'
                        ? 'border-primary bg-primary'
                        : 'border-slate-300'
                    }`}
                  >
                    {scheduleMode === 'scheduled' && (
                      <span className="h-1.5 w-1.5 rounded-full bg-white" />
                    )}
                  </span>
                  <div>
                    <div className="text-xs font-semibold text-slate-900">Jadwalkan</div>
                    <div className="text-[11px] text-slate-500">Atur tanggal &amp; jam</div>
                  </div>
                </button>
              </div>

              {scheduleMode === 'scheduled' && (
                <div className="mt-3 space-y-3 rounded-xl border border-primary/25 bg-accent/30 p-3.5">
                  <div>
                    <label className="mb-1.5 block text-xs font-semibold text-slate-800">
                      Tanggal &amp; Jam Publish Broadcast ({formatTimezoneLabel(recipientTimezone)})
                    </label>
                    <input
                      type="datetime-local"
                      value={scheduledAtInput}
                      onChange={(e) => setScheduledAtInput(e.target.value)}
                      className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-800 outline-none focus:border-primary"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-semibold text-slate-800">
                      Zona Waktu Penerima
                    </label>
                    <select
                      value={recipientTimezone}
                      onChange={(e) => setRecipientTimezone(e.target.value)}
                      className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-800 outline-none focus:border-primary"
                    >
                      <option value="Asia/Jakarta">WIB — Asia/Jakarta (GMT+07:00)</option>
                      <option value="Asia/Makassar">WITA — Asia/Makassar (GMT+08:00)</option>
                      <option value="Asia/Jayapura">WIT — Asia/Jayapura (GMT+09:00)</option>
                    </select>
                  </div>
                </div>
              )}
            </div>

            {/* Anti-Ban Throttle Presets */}
            <div className="space-y-3 rounded-xl border border-slate-200 bg-slate-50/70 p-4">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-800">
                <ShieldCheck className="h-4 w-4 text-emerald-600" strokeWidth={1.75} />
                Jeda Pengiriman Aman (Anti-Ban)
              </div>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                {ANTI_BAN_PRESETS.map((preset) => {
                  const active =
                    minDelaySec === preset.minSec && maxDelaySec === preset.maxSec;
                  return (
                    <button
                      key={preset.id}
                      type="button"
                      onClick={() => {
                        setMinDelaySec(preset.minSec);
                        setMaxDelaySec(preset.maxSec);
                        setBatchPauseEvery(preset.pauseEvery);
                        setBatchPauseSec(preset.pauseSec);
                      }}
                      className={`rounded-lg border px-3 py-2 text-left text-xs transition ${
                        active
                          ? 'border-primary bg-accent text-accent-foreground'
                          : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                      }`}
                    >
                      <div className="font-semibold">{preset.label}</div>
                      <div className="text-[10px] text-slate-500 tabular-nums">
                        {preset.desc}
                      </div>
                    </button>
                  );
                })}
              </div>

              <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                <div>
                  <label className="mb-1 block text-[11px] font-medium text-slate-600">
                    Jeda Min (dtk)
                  </label>
                  <input
                    type="number"
                    min={0}
                    value={minDelaySec}
                    onChange={(e) => setMinDelaySec(Number(e.target.value))}
                    className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs tabular-nums outline-none focus:border-primary"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[11px] font-medium text-slate-600">
                    Jeda Maks (dtk)
                  </label>
                  <input
                    type="number"
                    min={0}
                    value={maxDelaySec}
                    onChange={(e) => setMaxDelaySec(Number(e.target.value))}
                    className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs tabular-nums outline-none focus:border-primary"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[11px] font-medium text-slate-600">
                    Istirahat Tiap (pesan)
                  </label>
                  <input
                    type="number"
                    min={1}
                    value={batchPauseEvery}
                    onChange={(e) => setBatchPauseEvery(Number(e.target.value))}
                    className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs tabular-nums outline-none focus:border-primary"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[11px] font-medium text-slate-600">
                    Durasi Istirahat (dtk)
                  </label>
                  <input
                    type="number"
                    min={0}
                    value={batchPauseSec}
                    onChange={(e) => setBatchPauseSec(Number(e.target.value))}
                    className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs tabular-nums outline-none focus:border-primary"
                  />
                </div>
              </div>
            </div>

            {isEditMode ? (
              <div className="flex flex-col gap-2 sm:flex-row">
                <button
                  type="button"
                  onClick={() => void handleSaveEditCampaign(false)}
                  disabled={
                    submitting ||
                    !name.trim() ||
                    (scheduleMode === 'scheduled' && !scheduledAtInput)
                  }
                  className="inline-flex flex-1 items-center justify-center gap-2 rounded-lg bg-primary py-3 text-sm font-semibold text-primary-foreground transition hover:bg-primary-hover disabled:opacity-50"
                >
                  <Save className="h-4 w-4" strokeWidth={1.75} />
                  {submitting ? 'Menyimpan...' : 'Simpan Perubahan'}
                </button>
                {editingCampaign?.status === 'draft' && (
                  <button
                    type="button"
                    onClick={() => void handleSaveEditCampaign(true)}
                    disabled={
                      submitting ||
                      !name.trim() ||
                      (scheduleMode === 'scheduled' && !scheduledAtInput)
                    }
                    className="inline-flex flex-1 items-center justify-center gap-2 rounded-lg border border-primary/30 bg-accent py-3 text-sm font-semibold text-accent-foreground transition hover:opacity-90 disabled:opacity-50"
                  >
                    {scheduleMode === 'scheduled' ? (
                      <Calendar className="h-4 w-4" strokeWidth={1.75} />
                    ) : (
                      <Send className="h-4 w-4" strokeWidth={1.75} />
                    )}
                    {scheduleMode === 'scheduled' ? 'Simpan & Jadwalkan' : 'Simpan & Kirim'}
                  </button>
                )}
              </div>
            ) : (
              <button
                type="button"
                onClick={() => void handleLaunchCampaign()}
                disabled={
                  submitting ||
                  !name.trim() ||
                  (scheduleMode === 'scheduled' && !scheduledAtInput)
                }
                className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-primary py-3 text-sm font-semibold text-primary-foreground transition hover:bg-primary-hover disabled:opacity-50"
              >
                {scheduleMode === 'scheduled' ? (
                  <Calendar className="h-4 w-4" strokeWidth={1.75} />
                ) : (
                  <Send className="h-4 w-4" strokeWidth={1.75} />
                )}
                {submitting
                  ? 'Memproses Antrean...'
                  : scheduleMode === 'scheduled'
                    ? 'Jadwalkan Publish Broadcast'
                    : 'Mulai Broadcast Sekarang'}
              </button>
            )}
          </div>
        )}

        <div className="mt-6 flex justify-between border-t border-slate-100 pt-4">
          <button
            type="button"
            disabled={step === 1}
            onClick={() => setStep((s) => Math.max(1, s - 1))}
            className="rounded-lg border border-slate-200 px-4 py-2 text-xs font-medium text-slate-600 hover:bg-slate-50 disabled:opacity-40"
          >
            Sebelumnya
          </button>
          {step < 4 && (
            <button
              type="button"
              onClick={() => setStep((s) => Math.min(4, s + 1))}
              className="rounded-lg bg-primary px-4 py-2 text-xs font-semibold text-primary-foreground hover:bg-primary-hover"
            >
              Lanjut
            </button>
          )}
        </div>
      </div>

      {/* Right: Sticky Live WhatsApp Preview */}
      <div className="lg:col-span-5">
        <div className="sticky top-20 rounded-xl border border-slate-200/80 bg-white p-6 shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
          <h3 className="font-heading text-sm font-semibold text-slate-900">
            Pratinjau WhatsApp (
            {isBaileysSelected ? 'Format Fallback Personal QR' : 'Native Cloud API'})
          </h3>
          <p className="mt-0.5 text-[11px] text-slate-500">
            Contoh data: Nama = Budi, Perusahaan = PT Contoh Sukses
          </p>
          <div className="mt-4 rounded-2xl bg-[#ECE5DD] p-4">
            <div className="max-w-xs overflow-hidden rounded-2xl bg-white p-2.5 text-sm text-slate-800 shadow-sm">
              {media &&
                (media.isPdf ? (
                  <div className="mb-2.5 flex items-center gap-2 rounded-xl bg-slate-100 p-2.5 text-xs text-slate-700">
                    <FileText className="h-5 w-5 shrink-0 text-rose-600" strokeWidth={1.75} />
                    <span className="truncate font-medium">{media.fileName}</span>
                  </div>
                ) : (
                  <img
                    src={media.previewUrl}
                    alt={media.fileName}
                    className="mb-2.5 max-h-48 w-full rounded-xl object-cover"
                  />
                ))}
              <div className="px-1">
                <WhatsAppText text={previewText} />
              </div>
              {ctas.length > 0 && (
                <div className="mt-3 space-y-1.5 border-t border-slate-100 pt-2">
                  {ctas.map((c, idx) =>
                    isBaileysSelected ? (
                      <div key={c.id} className="text-xs text-slate-700">
                        {c.type === 'cta_url' && `Link ${c.label}: https://go.../c/...`}
                        {c.type === 'cta_copy' && `Kode ${c.label}: \`${c.copyCode}\``}
                        {c.type === 'cta_call' && `Telp ${c.label}: wa.me/${c.phoneNumber}`}
                        {c.type === 'quick_reply' && `${idx + 1}. ${c.label}`}
                      </div>
                    ) : (
                      <div
                        key={c.id}
                        className="rounded-lg bg-slate-50 py-1.5 text-center text-xs font-semibold text-primary"
                      >
                        {c.label}
                      </div>
                    ),
                  )}
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
