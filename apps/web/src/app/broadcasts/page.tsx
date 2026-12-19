'use client';

import { useEffect, useState } from 'react';
import {
  AlertTriangle,
  BarChart3,
  Calendar,
  FileSpreadsheet,
  Image as ImageIcon,
  Plus,
  RefreshCw,
  Send,
  Sparkles,
  Trash2,
  Upload,
  Users,
  X,
} from 'lucide-react';
import * as XLSX from 'xlsx';
import type { CtaAction, CtaFallbackMode, CtaType } from '@crm/shared';
import { AppShell } from '@/components/AppShell';
import { StatusBadge } from '@/components/StatusBadge';
import { CampaignStatusBadge } from '@/components/StatusPill';
import { useUiFeedback } from '@/components/UiFeedback';
import { WhatsAppText } from '@/components/WhatsAppText';
import { apiFetch } from '@/lib/api';

type TargetMode = 'all' | 'tags' | 'lead_temperature' | 'deal_stage' | 'excel';

interface TargetAudienceFilter {
  mode: TargetMode;
  tags?: string[];
  temperature?: 'hot' | 'warm' | 'cold';
  dealStage?: 'all_deals' | 'new' | 'qualified' | 'negotiation' | 'won' | 'lost';
  customTargets?: Array<{ phone: string; name?: string }>;
}

interface AudienceOptions {
  totalOptIn: number;
  temperatures: { hot: number; warm: number; cold: number };
  tags: Array<{ name: string; count: number }>;
  dealStages: Record<string, number>;
}

interface CampaignReportData {
  campaign: {
    id: string;
    name: string;
    status: string;
    scheduledAt?: string | null;
    createdAt: string;
    targetFilter: TargetAudienceFilter;
  };
  metrics: {
    totalTargets: number;
    sentCount: number;
    failedCount: number;
    pendingCount: number;
    ctaClicksCount: number;
    repliedCount: number;
    deliveryRatePct: number;
    ctaClickRatePct: number;
    replyRatePct: number;
  };
  effectiveness: {
    verdict: 'sangat_tepat' | 'cukup_efektif' | 'perlu_evaluasi' | 'berjalan';
    verdictLabel: string;
    recommendation: string;
  };
  logs: Array<{
    id: string;
    phone: string;
    status: string;
    errorReason: string | null;
    ctaClickedAt: string | null;
    repliedAt: string | null;
    sentAt: string | null;
  }>;
}

interface CampaignItem {
  id: string;
  name: string;
  status: string;
  totalTargets: number;
  sentCount: number;
  failedCount: number;
  ctaPayload?: { ctas?: CtaAction[]; media?: { fileName?: string } } | null;
  scheduledAt?: string | null;
  createdAt?: string;
}

interface ChannelOption {
  id: string;
  name: string;
  engineType: string;
  status: string;
}

export default function BroadcastsPage() {
  const { confirmDialog, alertDialog } = useUiFeedback();
  const [campaigns, setCampaigns] = useState<CampaignItem[]>([]);
  const [channels, setChannels] = useState<ChannelOption[]>([]);
  const [audienceOptions, setAudienceOptions] = useState<AudienceOptions | null>(null);
  const [showWizard, setShowWizard] = useState(false);
  const [step, setStep] = useState(1);

  // Target Segmentation state
  const [targetMode, setTargetMode] = useState<TargetMode>('all');
  const [selectedTags, setSelectedTags] = useState<string[]>([]);
  const [temperature, setTemperature] = useState<'hot' | 'warm' | 'cold'>('hot');
  const [dealStage, setDealStage] = useState<'all_deals' | 'new' | 'qualified' | 'negotiation' | 'won' | 'lost'>('all_deals');
  const [excelTargets, setExcelTargets] = useState<Array<{ phone: string; name?: string }>>([]);
  const [excelFileName, setExcelFileName] = useState('');
  const [targetPreviewCount, setTargetPreviewCount] = useState<number | null>(null);
  const [aiAnalyzing, setAiAnalyzing] = useState(false);
  const [aiTargetAdvice, setAiTargetAdvice] = useState<{
    fitScore: number;
    recommendedMode: TargetMode;
    recommendedTemperature?: 'hot' | 'warm' | 'cold';
    recommendedTag?: string;
    recommendedDealStage?: 'all_deals' | 'new' | 'qualified' | 'negotiation' | 'won' | 'lost';
    recommendedLabel: string;
    analysis: string;
    suggestedAngle: string;
    bestSendTime: string;
  } | null>(null);

  // Report modal state
  const [reportData, setReportData] = useState<CampaignReportData | null>(null);
  const [reportLoading, setReportLoading] = useState(false);

  // Wizard state
  const [name, setName] = useState('');
  const [channelId, setChannelId] = useState('');
  const [message, setMessage] = useState(
    '{Halo|Hai|Selamat pagi} {{name}}, ada promo spesial minggu ini untuk Anda!',
  );
  const [ctas, setCtas] = useState<CtaAction[]>([]);
  const [media, setMedia] = useState<{
    base64: string;
    mimeType: string;
    fileName: string;
    previewUrl: string;
  } | null>(null);
  const [fallbackMode, setFallbackMode] = useState<CtaFallbackMode>('NUMBERED_TEXT');
  const [minDelaySec, setMinDelaySec] = useState(15);
  const [maxDelaySec, setMaxDelaySec] = useState(45);
  const [scheduleMode, setScheduleMode] = useState<'now' | 'scheduled'>('now');
  const [scheduledAtInput, setScheduledAtInput] = useState(() => {
    const d = new Date(Date.now() + 60 * 60 * 1000);
    d.setMinutes(d.getMinutes() - d.getTimezoneOffset());
    return d.toISOString().slice(0, 16);
  });
  const [notice, setNotice] = useState('');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [activePreset, setActivePreset] = useState<'all' | 'today' | '7d' | '30d' | 'month'>('all');

  const applyDatePreset = (preset: 'all' | 'today' | '7d' | '30d' | 'month') => {
    setActivePreset(preset);
    if (preset === 'all') {
      setStartDate('');
      setEndDate('');
      return;
    }
    const now = new Date();
    const end = now.toISOString().slice(0, 10);
    const startObj = new Date(now);
    if (preset === '7d') startObj.setDate(now.getDate() - 7);
    else if (preset === '30d') startObj.setDate(now.getDate() - 30);
    else if (preset === 'month') startObj.setDate(1);
    setStartDate(startObj.toISOString().slice(0, 10));
    setEndDate(end);
  };

  const filteredCampaigns = campaigns.filter((c) => {
    if (!startDate && !endDate) return true;
    if (!c.createdAt) return true;
    const d = c.createdAt.slice(0, 10);
    if (startDate && d < startDate) return false;
    if (endDate && d > endDate) return false;
    return true;
  });

  const loadData = async () => {
    const [cRes, chRes, audRes] = await Promise.all([
      apiFetch<CampaignItem[]>('/broadcasts'),
      apiFetch<ChannelOption[]>('/channels'),
      apiFetch<AudienceOptions>('/broadcasts/audience-options').catch(() => null),
    ]);
    setCampaigns(cRes);
    setChannels(chRes);
    if (audRes) setAudienceOptions(audRes);
    if (!channelId && chRes.length > 0) setChannelId(chRes[0].id);
  };

  useEffect(() => {
    void loadData();
    if (typeof window !== 'undefined') {
      const sp = new URLSearchParams(window.location.search);
      const rawDraft = sessionStorage.getItem('crm_advisor_broadcast_draft');
      if (sp.get('fromAdvisor') === '1' && rawDraft) {
        try {
          const draft = JSON.parse(rawDraft) as {
            name?: string;
            segmentMode?: TargetMode;
            segmentTags?: string[];
            temperature?: 'hot' | 'warm' | 'cold';
            draftMessage?: string;
          };
          setShowWizard(true);
          setStep(1);
          if (draft.name) setName(draft.name);
          if (draft.segmentMode) setTargetMode(draft.segmentMode);
          if (Array.isArray(draft.segmentTags) && draft.segmentTags.length > 0) {
            setSelectedTags(draft.segmentTags);
            if (!draft.segmentMode) setTargetMode('tags');
          }
          if (draft.temperature) {
            setTemperature(draft.temperature);
            if (!draft.segmentMode) setTargetMode('lead_temperature');
          }
          if (draft.draftMessage) setMessage(draft.draftMessage);
        } catch {
          // ignore malformed draft
        } finally {
          sessionStorage.removeItem('crm_advisor_broadcast_draft');
        }
      }
    }
  }, []);

  const buildTargetFilter = (): TargetAudienceFilter => ({
    mode: targetMode,
    ...(targetMode === 'tags' ? { tags: selectedTags } : {}),
    ...(targetMode === 'lead_temperature' ? { temperature } : {}),
    ...(targetMode === 'deal_stage' ? { dealStage } : {}),
    ...(targetMode === 'excel' ? { customTargets: excelTargets } : {}),
  });

  useEffect(() => {
    if (!showWizard) return;
    const filter = buildTargetFilter();
    void apiFetch<{ count: number }>('/broadcasts/preview-targets', {
      method: 'POST',
      body: JSON.stringify(filter),
    })
      .then((res) => setTargetPreviewCount(res.count))
      .catch(() => setTargetPreviewCount(null));
  }, [showWizard, targetMode, selectedTags, temperature, dealStage, excelTargets]);

  const handleExcelTargetUpload = async (file: File) => {
    const buf = await file.arrayBuffer();
    const wb = XLSX.read(buf, { type: 'array' });
    const sheet = wb.Sheets[wb.SheetNames[0]];
    const rows = XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet);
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
  };

  const formatTargetSummary = (filter: TargetAudienceFilter): string => {
    if (filter.mode === 'tags') {
      return filter.tags?.length ? `Grup/Tag: ${filter.tags.join(', ')}` : 'Semua Grup/Tag';
    }
    if (filter.mode === 'lead_temperature') {
      return filter.temperature === 'hot'
        ? 'Hot Customer (Skor >= 60)'
        : filter.temperature === 'warm'
          ? 'Warm Customer (Skor 20-59)'
          : 'Cold / Pelanggan Baru (Skor < 20)';
    }
    if (filter.mode === 'deal_stage') {
      return `Prospek Pipeline (${filter.dealStage || 'Semua'})`;
    }
    if (filter.mode === 'excel') {
      return `Upload Excel (${excelFileName || `${filter.customTargets?.length ?? 0} nomor`})`;
    }
    return 'Seluruh Kontak Aktif (Opt-In)';
  };

  const openCampaignReport = async (campaignId: string) => {
    setReportLoading(true);
    try {
      const res = await apiFetch<CampaignReportData>(`/broadcasts/${campaignId}/report`);
      setReportData(res);
    } catch (err) {
      await alertDialog({
        title: 'Gagal Memuat Laporan',
        message: err instanceof Error ? err.message : 'Laporan kampanye belum dapat dimuat.',
        variant: 'error',
      });
    } finally {
      setReportLoading(false);
    }
  };

  const selectedChannel = channels.find((c) => c.id === channelId);
  const isBaileysSelected = selectedChannel?.engineType === 'WHATSAPP_BAILEYS';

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

  const handleImageFile = (file: File) => {
    if (!file.type.startsWith('image/')) {
      setNotice('Hanya file gambar (PNG, JPG, WEBP) yang didukung untuk Image Ads.');
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      setNotice('Ukuran gambar maksimal 5MB agar pengiriman WhatsApp tetap cepat.');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = typeof reader.result === 'string' ? reader.result : '';
      const base64 = dataUrl.includes(',') ? dataUrl.split(',')[1] : dataUrl;
      if (!base64) return;
      setMedia({
        base64,
        mimeType: file.type,
        fileName: file.name || `ads-${Date.now()}.png`,
        previewUrl: dataUrl,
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
          handleImageFile(file);
          return;
        }
      }
    }
  };

  const handleLaunchCampaign = async () => {
    const filter = buildTargetFilter();
    const targetSummary = formatTargetSummary(filter);
    const estCount = targetPreviewCount ?? 0;

    if (estCount === 0) {
      await alertDialog({
        title: 'Target Penerima Kosong',
        message: 'Tidak ada kontak yang cocok dengan segmen target yang dipilih. Silakan ubah pilihan target di Langkah 1.',
        variant: 'warning',
      });
      return;
    }

    const confirmed = await confirmDialog({
      title: scheduleMode === 'scheduled' ? 'Konfirmasi Jadwal Broadcast' : 'Konfirmasi Kirim Broadcast',
      message:
        `Kampanye "${name}" akan dikirim melalui ${selectedChannel?.name || 'Channel Aktif'} ke segmen "${targetSummary}" (${estCount} kontak).` +
        (scheduleMode === 'scheduled' && scheduledAtInput
          ? ` Dijadwalkan pada ${new Date(scheduledAtInput).toLocaleString('id-ID')}.`
          : ' Pengiriman akan langsung berjalan ke antrean.'),
      confirmLabel: scheduleMode === 'scheduled' ? 'Ya, Jadwalkan' : 'Ya, Kirim Sekarang',
      cancelLabel: 'Periksa Lagi',
      danger: false,
    });
    if (!confirmed) return;

    const created = await apiFetch<{ id: string }>('/broadcasts', {
      method: 'POST',
      body: JSON.stringify({
        name,
        channelId: channelId || undefined,
        templateContent: message,
        ctas,
        ctaFallbackMode: fallbackMode,
        targetFilter: filter,
        media: media
          ? { base64: media.base64, mimeType: media.mimeType, fileName: media.fileName }
          : undefined,
        scheduledAt:
          scheduleMode === 'scheduled' && scheduledAtInput
            ? new Date(scheduledAtInput).toISOString()
            : undefined,
        throttleConfig: {
          minDelayMs: minDelaySec * 1000,
          maxDelayMs: maxDelaySec * 1000,
          batchPauseEvery: 50,
          batchPauseMs: 60000,
        },
      }),
    });

    await apiFetch(`/broadcasts/${created.id}/launch`, { method: 'POST' });
    setShowWizard(false);
    setStep(1);
    setName('');
    setMedia(null);
    setCtas([]);
    setScheduleMode('now');
    setNotice(
      scheduleMode === 'scheduled' && scheduledAtInput
        ? `Kampanye broadcast dijadwalkan untuk ${new Date(scheduledAtInput).toLocaleString('id-ID')} (${estCount} kontak)!`
        : `Kampanye broadcast berhasil masuk antrean untuk ${estCount} kontak!`,
    );
    await loadData();
  };

  const handleRetryFailed = async (id: string) => {
    await apiFetch(`/broadcasts/${id}/retry-failed`, { method: 'POST' });
    setNotice('Pesan yang gagal telah dimasukkan ulang ke antrean.');
    await loadData();
  };

  const previewText = message
    .replace(/\{([^{}|]+)\|[^}]+\}/g, '$1')
    .replace(/\{\{name\}\}/g, 'Budi');

  return (
    <AppShell
      title="Broadcast / Blast"
      action={
        <button
          onClick={() => setShowWizard(!showWizard)}
          className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2 text-sm font-medium text-white hover:bg-emerald-700"
        >
          <Plus className="h-4 w-4" />
          {showWizard ? 'Tutup Wizard' : 'Buat Broadcast'}
        </button>
      }
    >
      {notice && (
        <div className="mb-4 rounded-xl bg-emerald-50 px-4 py-3 text-sm text-emerald-800">
          {notice}
        </div>
      )}

      {showWizard ? (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          {/* Left: 4-Step Wizard */}
          <div className="rounded-2xl border border-slate-200/80 bg-white p-6 lg:col-span-7">
            <div className="mb-6 flex items-center gap-2 text-xs font-medium">
              {[
                '1. Target',
                '2. Pengirim',
                '3. Pesan & Tombol CTA',
                '4. Jeda & Kirim',
              ].map((label, idx) => (
                <button
                  key={label}
                  onClick={() => setStep(idx + 1)}
                  className={`rounded-full px-3 py-1.5 ${
                    step === idx + 1
                      ? 'bg-emerald-600 text-white'
                      : 'bg-slate-100 text-slate-600'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>

            {step === 1 && (
              <div className="space-y-4">
                <h3 className="text-base font-semibold text-slate-900">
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
                    className="w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm outline-none focus:border-emerald-500"
                  />
                </div>

                <div>
                  <label className="mb-2 block text-xs font-semibold text-slate-700">
                    Mau Dikirim ke Siapa? (Pilih Target Kontak)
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
                        desc: 'Kirim ke prospek tahap tertentu',
                      },
                      {
                        id: 'excel',
                        title: 'Upload File Excel (.xlsx / .csv)',
                        desc: 'Daftar nomor khusus sekali kirim',
                      },
                    ].map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => setTargetMode(opt.id as TargetMode)}
                        className={`rounded-xl border p-3 text-left transition ${
                          targetMode === opt.id
                            ? 'border-emerald-500 bg-emerald-50/60 ring-1 ring-emerald-500'
                            : 'border-slate-200 bg-white hover:bg-slate-50'
                        }`}
                      >
                        <div className="text-xs font-semibold text-slate-900">{opt.title}</div>
                        <div className="text-[11px] text-slate-500">{opt.desc}</div>
                      </button>
                    ))}
                  </div>
                </div>

                {/* Pintasan Segmen Berdasarkan Peluang Penawaran Partner */}
                <div className="rounded-xl border border-blue-200/80 bg-blue-50/40 p-3.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-slate-800">
                      Berdasarkan Peluang Penawaran (SYSPRO)
                    </span>
                    <span className="text-[11px] font-medium text-blue-700">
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
                              ? 'bg-blue-600 text-white'
                              : 'border border-blue-200 bg-white text-blue-700 hover:bg-blue-50'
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
                                  ? 'bg-emerald-600 text-white'
                                  : 'border border-slate-200 bg-white text-slate-700 hover:bg-slate-100'
                              }`}
                            >
                              {t.name} ({t.count})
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
                        label: '🔥 Hot Customer',
                        sub: `Skor >= 60 (${audienceOptions?.temperatures.hot ?? 0})`,
                      },
                      {
                        id: 'warm',
                        label: '🌤️ Warm',
                        sub: `Skor 20–59 (${audienceOptions?.temperatures.warm ?? 0})`,
                      },
                      {
                        id: 'cold',
                        label: '❄️ Cold / Baru',
                        sub: `Skor < 20 (${audienceOptions?.temperatures.cold ?? 0})`,
                      },
                    ].map((t) => (
                      <button
                        key={t.id}
                        type="button"
                        onClick={() => setTemperature(t.id as 'hot' | 'warm' | 'cold')}
                        className={`rounded-xl border p-2.5 text-left text-xs transition ${
                          temperature === t.id
                            ? 'border-emerald-500 bg-emerald-50 text-emerald-900'
                            : 'border-slate-200 bg-white text-slate-700'
                        }`}
                      >
                        <div className="font-semibold">{t.label}</div>
                        <div className="text-[11px] text-slate-500">{t.sub}</div>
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
                      className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700"
                    >
                      <option value="all_deals">
                        Semua Prospek di Pipeline ({audienceOptions?.dealStages?.all_deals ?? 0})
                      </option>
                      <option value="new">
                        Baru / New ({audienceOptions?.dealStages?.new ?? 0})
                      </option>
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
                  <div className="rounded-xl border border-dashed border-emerald-300 bg-emerald-50/40 p-3.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2 text-xs font-semibold text-emerald-900">
                        <FileSpreadsheet className="h-4 w-4 text-emerald-600" />
                        <span>
                          {excelFileName
                            ? `${excelFileName} (${excelTargets.length} nomor valid)`
                            : 'Pilih File Excel (.xlsx / .csv) berisi kolom nomor & nama'}
                        </span>
                      </div>
                      <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700">
                        <Upload className="h-3.5 w-3.5" />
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

                <div className="flex items-center justify-between rounded-xl border border-emerald-200 bg-emerald-50/70 px-4 py-2.5 text-xs">
                  <span className="inline-flex items-center gap-1.5 font-medium text-emerald-900">
                    <Users className="h-4 w-4 text-emerald-600" />
                    Estimasi Target Penerima:
                  </span>
                  <div className="flex items-center gap-2.5">
                    <span className="font-heading text-sm font-bold text-emerald-700 tabular-nums">
                      {targetPreviewCount ?? 0} Kontak Cocok
                    </span>
                    <button
                      type="button"
                      disabled={aiAnalyzing}
                      onClick={async () => {
                        setAiAnalyzing(true);
                        try {
                          const res = await apiFetch<NonNullable<typeof aiTargetAdvice>>(
                            '/broadcasts/analyze-target',
                            {
                              method: 'POST',
                              body: JSON.stringify({
                                campaignName: name,
                                targetFilter: buildTargetFilter(),
                              }),
                            },
                          );
                          setAiTargetAdvice(res);
                        } finally {
                          setAiAnalyzing(false);
                        }
                      }}
                      className="inline-flex items-center gap-1 rounded-lg bg-indigo-600 px-2.5 py-1.5 text-[11px] font-semibold text-white transition hover:bg-indigo-700 disabled:opacity-50"
                    >
                      <Sparkles className="h-3.5 w-3.5" />
                      {aiAnalyzing ? 'Menganalisa...' : 'Analisa & Saran AI'}
                    </button>
                  </div>
                </div>

                {aiTargetAdvice && (
                  <div className="space-y-2.5 rounded-xl border border-indigo-200 bg-indigo-50/50 p-4 text-xs">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="inline-flex items-center gap-1.5 font-heading font-bold text-indigo-950">
                        <Sparkles className="h-4 w-4 text-indigo-600" />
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
                        className="rounded-lg bg-emerald-600 px-3 py-1 text-[11px] font-semibold text-white hover:bg-emerald-700"
                      >
                        Terapkan Rekomendasi Ini
                      </button>
                    </div>
                  </div>
                )}
              </div>
            )}

            {step === 2 && (
              <div className="space-y-4">
                <h3 className="text-base font-semibold text-slate-900">
                  Langkah 2: Pilih Nomor Pengirim
                </h3>
                <select
                  value={channelId}
                  onChange={(e) => setChannelId(e.target.value)}
                  className="w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm"
                >
                  {channels.map((ch) => (
                    <option key={ch.id} value={ch.id}>
                      {ch.name} ({ch.engineType === 'WHATSAPP_CLOUD' ? 'Cloud API Resmi' : 'Personal QR'})
                    </option>
                  ))}
                </select>
                {isBaileysSelected && (
                  <div className="flex items-start gap-2.5 rounded-xl bg-amber-50 p-3.5 text-xs text-amber-800">
                    <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                    <span>
                      Anda memilih nomor <strong>Personal (Scan QR)</strong>. Untuk broadcast
                      skala besar disarankan memakai <strong>Cloud API Resmi</strong> agar lebih
                      aman dari blokir dan tombol CTA tampil native.
                    </span>
                  </div>
                )}
              </div>
            )}

            {step === 3 && (
              <div className="space-y-4">
                <div className="flex items-center justify-between">
                  <h3 className="text-base font-semibold text-slate-900">
                    Langkah 3: Tulis Pesan & Tombol CTA
                  </h3>
                  <button
                    type="button"
                    onClick={() =>
                      setMessage((m) => `{Halo|Hai|Selamat pagi} {{name}}, ${m}`)
                    }
                    className="inline-flex items-center gap-1 rounded-lg bg-indigo-50 px-2.5 py-1 text-xs font-medium text-indigo-700"
                  >
                    <Sparkles className="h-3.5 w-3.5" /> Sisipkan Variasi Kalimat
                  </button>
                </div>

                {/* Image Ads Upload / Paste */}
                <div className="rounded-xl border border-dashed border-slate-200 bg-slate-50/60 p-3.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2 text-xs font-semibold text-slate-700">
                      <ImageIcon className="h-4 w-4 text-emerald-600" strokeWidth={1.75} />
                      <span>Gambar Ads / Poster Promo (Opsional)</span>
                    </div>
                    <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 transition hover:bg-slate-50">
                      <Upload className="h-3.5 w-3.5" strokeWidth={1.75} />
                      {media ? 'Ganti Gambar' : 'Upload Gambar'}
                      <input
                        type="file"
                        accept="image/png,image/jpeg,image/webp"
                        onChange={(e) => {
                          const f = e.target.files?.[0];
                          if (f) handleImageFile(f);
                          e.target.value = '';
                        }}
                        className="hidden"
                      />
                    </label>
                  </div>
                  {media ? (
                    <div className="mt-3 flex items-center gap-3 rounded-lg border border-slate-200 bg-white p-2">
                      <img
                        src={media.previewUrl}
                        alt={media.fileName}
                        className="h-14 w-14 rounded-md object-cover"
                      />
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
                        title="Hapus Gambar"
                        className="rounded-lg p-1.5 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                      >
                        <X className="h-4 w-4" />
                      </button>
                    </div>
                  ) : (
                    <p className="mt-1.5 text-[11px] text-slate-500">
                      Pilih gambar (.png/.jpg/.webp, maks 5MB) atau tekan{' '}
                      <kbd className="rounded bg-white px-1 py-0.5 font-mono text-[10px] ring-1 ring-slate-200">
                        Ctrl+V
                      </kbd>{' '}
                      langsung di kolom teks di bawah untuk menempel screenshot.
                    </p>
                  )}
                </div>

                <textarea
                  rows={4}
                  value={message}
                  onChange={(e) => setMessage(e.target.value)}
                  onPaste={handlePasteImage}
                  className="w-full rounded-xl border border-slate-200 p-3 text-sm outline-none focus:border-emerald-500"
                />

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
                      <div key={c.id} className="flex flex-wrap items-center gap-2 rounded-xl bg-slate-50 p-2.5 text-xs">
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
                          className="min-w-[120px] flex-1 rounded-lg border border-slate-200 bg-white px-2 py-1"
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
                            className="min-w-[160px] flex-1 rounded-lg border border-slate-200 bg-white px-2 py-1"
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
                            placeholder="Kode Promo (misal: PROMO20)"
                            className="min-w-[140px] flex-1 rounded-lg border border-slate-200 bg-white px-2 py-1"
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
                            placeholder="No WA/Telp (misal: 628123...)"
                            className="min-w-[140px] flex-1 rounded-lg border border-slate-200 bg-white px-2 py-1"
                          />
                        )}
                        <button
                          type="button"
                          onClick={() => setCtas((prev) => prev.filter((_, i) => i !== idx))}
                          title="Hapus Tombol CTA"
                          className="rounded-lg p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    ))}

                    {isBaileysSelected && (
                      <div className="flex items-center gap-2 text-xs text-slate-600">
                        <span>Mode Fallback Quick Reply (Baileys):</span>
                        <select
                          value={fallbackMode}
                          onChange={(e) => setFallbackMode(e.target.value as CtaFallbackMode)}
                          className="rounded-lg border border-slate-200 px-2 py-1"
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
              <div className="space-y-4">
                <h3 className="text-base font-semibold text-slate-900">
                  Langkah 4: Waktu Mulai, Jeda Aman &amp; Kirim
                </h3>

                <div>
                  <label className="mb-2 block text-xs font-semibold text-slate-700">
                    Waktu Mulai Pengiriman
                  </label>
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <button
                      type="button"
                      onClick={() => setScheduleMode('now')}
                      className={`flex items-start gap-2.5 rounded-xl border p-3.5 text-left transition ${
                        scheduleMode === 'now'
                          ? 'border-emerald-500 bg-emerald-50/60 ring-1 ring-emerald-500'
                          : 'border-slate-200 bg-white hover:bg-slate-50'
                      }`}
                    >
                      <span
                        className={`mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-full border ${
                          scheduleMode === 'now'
                            ? 'border-emerald-600 bg-emerald-600'
                            : 'border-slate-300'
                        }`}
                      >
                        {scheduleMode === 'now' && (
                          <span className="h-1.5 w-1.5 rounded-full bg-white" />
                        )}
                      </span>
                      <div>
                        <div className="text-xs font-semibold text-slate-900">Sekarang</div>
                        <div className="text-[11px] text-slate-500">Langsung jalan</div>
                      </div>
                    </button>

                    <button
                      type="button"
                      onClick={() => setScheduleMode('scheduled')}
                      className={`flex items-start gap-2.5 rounded-xl border p-3.5 text-left transition ${
                        scheduleMode === 'scheduled'
                          ? 'border-emerald-500 bg-emerald-50/60 ring-1 ring-emerald-500'
                          : 'border-slate-200 bg-white hover:bg-slate-50'
                      }`}
                    >
                      <span
                        className={`mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-full border ${
                          scheduleMode === 'scheduled'
                            ? 'border-emerald-600 bg-emerald-600'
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
                    <div className="mt-3 rounded-xl border border-emerald-200 bg-emerald-50/40 p-3.5">
                      <label className="mb-1.5 block text-xs font-semibold text-emerald-900">
                        Tanggal &amp; Jam Publish Broadcast
                      </label>
                      <input
                        type="datetime-local"
                        value={scheduledAtInput}
                        onChange={(e) => setScheduledAtInput(e.target.value)}
                        className="w-full rounded-lg border border-emerald-200 bg-white px-3 py-2 text-sm text-slate-800 outline-none focus:border-emerald-500"
                      />
                    </div>
                  )}
                </div>

                <div className="grid grid-cols-2 gap-4">
                  <div>
                    <label className="mb-1 block text-xs font-medium text-slate-700">
                      Jeda Minimal (detik)
                    </label>
                    <input
                      type="number"
                      value={minDelaySec}
                      onChange={(e) => setMinDelaySec(Number(e.target.value))}
                      className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-medium text-slate-700">
                      Jeda Maksimal (detik)
                    </label>
                    <input
                      type="number"
                      value={maxDelaySec}
                      onChange={(e) => setMaxDelaySec(Number(e.target.value))}
                      className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
                    />
                  </div>
                </div>
                <button
                  onClick={handleLaunchCampaign}
                  disabled={!name.trim() || (scheduleMode === 'scheduled' && !scheduledAtInput)}
                  className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-emerald-600 py-3 text-sm font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
                >
                  {scheduleMode === 'scheduled' ? (
                    <Calendar className="h-4 w-4" />
                  ) : (
                    <Send className="h-4 w-4" />
                  )}
                  {scheduleMode === 'scheduled'
                    ? 'Jadwalkan Publish Broadcast'
                    : 'Mulai Broadcast Sekarang'}
                </button>
              </div>
            )}

            <div className="mt-6 flex justify-between border-t border-slate-100 pt-4">
              <button
                disabled={step === 1}
                onClick={() => setStep((s) => Math.max(1, s - 1))}
                className="rounded-xl border border-slate-200 px-4 py-2 text-xs font-medium text-slate-600 disabled:opacity-40"
              >
                Sebelumnya
              </button>
              {step < 4 && (
                <button
                  onClick={() => setStep((s) => Math.min(4, s + 1))}
                  className="rounded-xl bg-slate-900 px-4 py-2 text-xs font-medium text-white"
                >
                  Lanjut
                </button>
              )}
            </div>
          </div>

          {/* Right: Live WhatsApp Preview */}
          <div className="rounded-2xl border border-slate-200/80 bg-white p-6 lg:col-span-5">
            <h3 className="text-sm font-semibold text-slate-900">
              Pratinjau Langsung di WhatsApp ({isBaileysSelected ? 'Format Fallback Baileys' : 'Native Cloud API'})
            </h3>
            <div className="mt-4 rounded-2xl bg-[#ECE5DD] p-4">
              <div className="max-w-xs overflow-hidden rounded-2xl bg-white p-2.5 text-sm text-slate-800 shadow-sm">
                {media && (
                  <img
                    src={media.previewUrl}
                    alt={media.fileName}
                    className="mb-2.5 max-h-48 w-full rounded-xl object-cover"
                  />
                )}
                <div className="px-1">
                  <WhatsAppText text={previewText} />
                </div>
                {ctas.length > 0 && (
                  <div className="mt-3 space-y-1.5 border-t border-slate-100 pt-2">
                    {ctas.map((c, idx) =>
                      isBaileysSelected ? (
                        <div key={c.id} className="text-xs text-slate-700">
                          {c.type === 'cta_url' && `🔗 ${c.label}: https://go.../c/...`}
                          {c.type === 'cta_copy' && `🏷️ ${c.label}: \`${c.copyCode}\``}
                          {c.type === 'cta_call' && `📞 ${c.label}: wa.me/${c.phoneNumber}`}
                          {c.type === 'quick_reply' && `${idx + 1}. ${c.label}`}
                        </div>
                      ) : (
                        <div
                          key={c.id}
                          className="rounded-lg bg-slate-50 py-1.5 text-center text-xs font-semibold text-emerald-700"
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
      ) : (
        <div className="space-y-4">
          {/* Date Filter & Preset Bar */}
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200/80 bg-white px-5 py-3.5 shadow-sm">
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <span className="inline-flex items-center gap-1.5 font-medium text-slate-600">
                <Calendar className="h-4 w-4 text-emerald-600" />
                Filter Tanggal:
              </span>
              <input
                type="date"
                value={startDate}
                onChange={(e) => {
                  setStartDate(e.target.value);
                  setActivePreset('all');
                }}
                className="rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs text-slate-700"
              />
              <span className="text-slate-400">s/d</span>
              <input
                type="date"
                value={endDate}
                onChange={(e) => {
                  setEndDate(e.target.value);
                  setActivePreset('all');
                }}
                className="rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs text-slate-700"
              />
              {(startDate || endDate) && (
                <button
                  type="button"
                  onClick={() => applyDatePreset('all')}
                  className="rounded-lg bg-slate-100 px-2.5 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-200"
                >
                  Reset
                </button>
              )}
            </div>
            <div className="flex flex-wrap items-center gap-1.5 text-xs">
              <span className="mr-1 text-slate-400">Preset:</span>
              {[
                { id: 'all', label: 'Semua' },
                { id: 'today', label: 'Hari Ini' },
                { id: '7d', label: '7 Hari' },
                { id: '30d', label: '30 Hari' },
                { id: 'month', label: 'Bulan Ini' },
              ].map((p) => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() =>
                    applyDatePreset(p.id as 'all' | 'today' | '7d' | '30d' | 'month')
                  }
                  className={`rounded-lg px-2.5 py-1 font-medium transition ${
                    activePreset === p.id
                      ? 'bg-emerald-100 text-emerald-800'
                      : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                  }`}
                >
                  {p.label}
                </button>
              ))}
            </div>
          </div>

          <div className="overflow-hidden rounded-2xl border border-slate-200/80 bg-white shadow-sm">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b border-slate-100 bg-slate-50/70 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                  <th className="px-5 py-3.5">Judul Campaign</th>
                  <th className="px-5 py-3.5">Progres Pengiriman</th>
                  <th className="px-5 py-3.5">Status</th>
                  <th className="px-5 py-3.5 text-right">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredCampaigns.length === 0 ? (
                  <tr>
                    <td colSpan={4} className="px-5 py-12 text-center">
                      <Send className="mx-auto h-8 w-8 text-slate-300" />
                      <p className="mt-2 text-xs text-slate-500">
                        Belum ada aktivitas campaign broadcast pada rentang ini.
                      </p>
                      <button
                        type="button"
                        onClick={() => setShowWizard(true)}
                        className="mt-3 inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-700"
                      >
                        Mulai Broadcast Pertama
                      </button>
                    </td>
                  </tr>
                ) : (
                  filteredCampaigns.map((c) => {
                    const pct =
                      c.totalTargets > 0
                        ? Math.round((c.sentCount / c.totalTargets) * 100)
                        : 0;
                    return (
                      <tr key={c.id} className="hover:bg-slate-50/60">
                        <td className="px-5 py-3.5">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="font-semibold text-slate-900">{c.name}</span>
                            {c.ctaPayload?.media && (
                              <span className="inline-flex items-center gap-1 rounded-full bg-indigo-50 px-2 py-0.5 text-[10px] font-semibold text-indigo-700">
                                🖼️ Image
                              </span>
                            )}
                            {c.ctaPayload?.ctas && c.ctaPayload.ctas.length > 0 && (
                              <span className="inline-flex items-center gap-1 rounded-full bg-sky-50 px-2 py-0.5 text-[10px] font-semibold text-sky-700">
                                🔗 {c.ctaPayload.ctas.length} CTA
                              </span>
                            )}
                          </div>
                          {c.scheduledAt && c.status === 'scheduled' && (
                            <div className="mt-0.5 text-[11px] font-medium text-indigo-700">
                              🗓️ Dijadwalkan: {new Date(c.scheduledAt).toLocaleString('id-ID')}
                            </div>
                          )}
                          {c.createdAt && (
                            <div className="mt-0.5 text-[11px] text-slate-400">
                              {new Date(c.createdAt).toLocaleString('id-ID')}
                            </div>
                          )}
                        </td>
                        <td className="px-5 py-3.5">
                          <div className="w-44">
                            <div className="flex justify-between text-xs tabular-nums text-slate-600">
                              <span>
                                {c.sentCount}/{c.totalTargets} (Gagal: {c.failedCount})
                              </span>
                              <span className="font-semibold">{pct}%</span>
                            </div>
                            <div className="mt-1 h-1.5 w-full overflow-hidden rounded-full bg-slate-100">
                              <div
                                className="h-full rounded-full bg-emerald-600 transition-all"
                                style={{ width: `${pct}%` }}
                              />
                            </div>
                          </div>
                        </td>
                        <td className="px-5 py-3.5">
                          <CampaignStatusBadge status={c.status} />
                        </td>
                        <td className="px-5 py-3.5 text-right">
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => openCampaignReport(c.id)}
                              disabled={reportLoading}
                              className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50"
                            >
                              <BarChart3 className="h-3.5 w-3.5 text-emerald-600" />
                              Laporan
                            </button>
                            {c.failedCount > 0 && (
                              <button
                                onClick={() => handleRetryFailed(c.id)}
                                className="inline-flex items-center gap-1 rounded-lg bg-amber-50 px-2.5 py-1 text-xs font-medium text-amber-700 hover:bg-amber-100"
                              >
                                <RefreshCw className="h-3 w-3" /> Kirim Ulang Gagal
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Modal / Sheet Laporan Efektivitas Campaign */}
      {reportData && (
        <div className="fixed inset-0 z-[100] flex items-center justify-end bg-slate-900/50 backdrop-blur-[2px]">
          <div className="flex h-full w-full max-w-2xl flex-col bg-white shadow-2xl">
            <div className="flex items-center justify-between border-b border-slate-200 px-6 py-4">
              <div>
                <h3 className="font-heading text-base font-bold text-slate-900">
                  Laporan Efektivitas: {reportData.campaign.name}
                </h3>
                <p className="text-xs text-slate-500">
                  Segmen: {formatTargetSummary(reportData.campaign.targetFilter)}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setReportData(null)}
                className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="flex-1 space-y-5 overflow-y-auto p-6">
              {/* Verdict Ketepatan Sasaran */}
              <div className="rounded-xl border border-slate-200 bg-slate-50/80 p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                    Evaluasi Ketepatan Sasaran
                  </span>
                  <StatusBadge
                    tone={
                      reportData.effectiveness.verdict === 'sangat_tepat'
                        ? 'emerald'
                        : reportData.effectiveness.verdict === 'cukup_efektif'
                          ? 'sky'
                          : reportData.effectiveness.verdict === 'perlu_evaluasi'
                            ? 'amber'
                            : 'slate'
                    }
                  >
                    {reportData.effectiveness.verdictLabel}
                  </StatusBadge>
                </div>
                <p className="mt-2 text-xs text-slate-700">
                  {reportData.effectiveness.recommendation}
                </p>
              </div>

              {/* 4 Metrik Utama */}
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                <div className="rounded-xl border border-slate-200/80 bg-white p-3.5">
                  <div className="text-[11px] font-medium text-slate-500">Terkirim</div>
                  <div className="mt-1 font-heading text-xl font-bold text-emerald-700 tabular-nums">
                    {reportData.metrics.deliveryRatePct}%
                  </div>
                  <div className="text-[11px] text-slate-500 tabular-nums">
                    {reportData.metrics.sentCount}/{reportData.metrics.totalTargets} pesan
                  </div>
                </div>
                <div className="rounded-xl border border-slate-200/80 bg-white p-3.5">
                  <div className="text-[11px] font-medium text-slate-500">Klik CTA (CTR)</div>
                  <div className="mt-1 font-heading text-xl font-bold text-sky-700 tabular-nums">
                    {reportData.metrics.ctaClickRatePct}%
                  </div>
                  <div className="text-[11px] text-slate-500 tabular-nums">
                    {reportData.metrics.ctaClicksCount} klik tombol
                  </div>
                </div>
                <div className="rounded-xl border border-slate-200/80 bg-white p-3.5">
                  <div className="text-[11px] font-medium text-slate-500">Balasan Masuk</div>
                  <div className="mt-1 font-heading text-xl font-bold text-indigo-700 tabular-nums">
                    {reportData.metrics.replyRatePct}%
                  </div>
                  <div className="text-[11px] text-slate-500 tabular-nums">
                    {reportData.metrics.repliedCount} kontak balas
                  </div>
                </div>
                <div className="rounded-xl border border-slate-200/80 bg-white p-3.5">
                  <div className="text-[11px] font-medium text-slate-500">Gagal</div>
                  <div className="mt-1 font-heading text-xl font-bold text-rose-600 tabular-nums">
                    {reportData.metrics.failedCount}
                  </div>
                  <div className="text-[11px] text-slate-500 tabular-nums">
                    Pending: {reportData.metrics.pendingCount}
                  </div>
                </div>
              </div>

              {/* Log Pengiriman */}
              <div className="overflow-hidden rounded-xl border border-slate-200/80">
                <div className="border-b border-slate-200 bg-slate-50 px-4 py-2.5 text-xs font-semibold text-slate-700">
                  Rincian Log Penerima ({reportData.logs.length} terbaru)
                </div>
                <div className="max-h-72 overflow-y-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="sticky top-0 border-b border-slate-200 bg-white text-[11px] font-semibold uppercase text-slate-500">
                      <tr>
                        <th className="px-4 py-2">Nomor WA</th>
                        <th className="px-4 py-2">Status</th>
                        <th className="px-4 py-2">Waktu / Catatan</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {reportData.logs.map((l) => (
                        <tr key={l.id} className="hover:bg-slate-50/80">
                          <td className="px-4 py-2.5 font-medium text-slate-900 tabular-nums">
                            {l.phone}
                          </td>
                          <td className="px-4 py-2.5">
                            <StatusBadge
                              tone={
                                l.status === 'cta_clicked'
                                  ? 'sky'
                                  : l.status === 'sent'
                                    ? 'emerald'
                                    : l.status === 'failed'
                                      ? 'rose'
                                      : 'slate'
                              }
                            >
                              {l.status === 'cta_clicked'
                                ? 'Klik CTA'
                                : l.status === 'sent'
                                  ? 'Terkirim'
                                  : l.status === 'failed'
                                    ? 'Gagal'
                                    : 'Antrean'}
                            </StatusBadge>
                          </td>
                          <td className="px-4 py-2.5 text-slate-500">
                            {l.errorReason ? (
                              <span className="text-rose-600">{l.errorReason}</span>
                            ) : l.sentAt ? (
                              new Date(l.sentAt).toLocaleString('id-ID')
                            ) : (
                              '-'
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </AppShell>
  );
}
