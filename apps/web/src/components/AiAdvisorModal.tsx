'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import {
  AlertTriangle,
  Bot,
  CheckCircle2,
  Send,
  Sparkles,
  X,
} from 'lucide-react';
import { StatusBadge } from '@/components/StatusBadge';
import { WhatsAppText } from '@/components/WhatsAppText';
import { apiFetch } from '@/lib/api';

export interface AiAdvisorProfileData {
  advisorEnabled: boolean;
  onboardingDismissed: boolean;
  industry?: string | null;
  businessModel: 'B2B' | 'B2C' | 'HYBRID';
  flagshipProducts?: string | null;
  reorderCycleDays: number;
  priorityGoals: string[];
  brandTone: 'formal' | 'warm' | 'casual';
  businessGuardrails?: string | null;
  analysisSchedule: 'daily_morning' | 'weekly_monday' | 'manual_only';
  timezone?: string;
  nightlyAnalysisTime?: string;
  morningBriefingTime?: string;
  briefingChannelId?: string | null;
  metaBriefingTemplateName?: string | null;
  botDirectiveMode?: 'require_approval' | 'auto_apply';
  enableExternalMarketContext?: boolean;
  monthlyAdvisorTokenCap?: number | null;
  lastAnalyzedAt?: string | null;
}

export interface TokenQuotaInfo {
  used: number;
  limit: number;
  remaining: number;
  usedPct: number;
  advisorUsed: number;
  advisorCap: number | null;
  isLowToken: boolean;
  isExhausted: boolean;
}

export interface AiRecommendationItem {
  id: string;
  category:
    | 'campaign'
    | 'customer_maintenance'
    | 'pipeline_followup'
    | 'inventory_promo'
    | 'shipment_proactive'
    | 'ar_collection'
    | 'stock_promo';
  priority: 'high' | 'medium' | 'low';
  targetRole?: 'manager' | 'spv' | 'sales';
  dataSourceBadges?: string[];
  title: string;
  reasoning: string;
  targetSummary: string;
  recommendedTiming: string;
  suggestedActionType: 'create_broadcast' | 'open_live_chat' | 'view_contact';
  suggestedActionPayload: {
    segmentMode?: 'all' | 'tags' | 'lead_temperature' | 'deal_stage';
    segmentTags?: string[];
    temperature?: 'hot' | 'warm' | 'cold';
    contactId?: string;
    contactName?: string;
    contactPhone?: string;
    draftMessage?: string;
  };
  status: 'unread' | 'acted' | 'snoozed' | 'dismissed';
  toastShownAt?: string | null;
  createdAt: string;
}

export function AiStrategistOnboardingModal({
  open,
  initialProfile,
  onClose,
  onSaved,
}: {
  open: boolean;
  initialProfile?: AiAdvisorProfileData | null;
  onClose: () => void;
  onSaved: (profile: AiAdvisorProfileData) => void;
}) {
  const [step, setStep] = useState<1 | 2>(1);
  const [industry, setIndustry] = useState('');
  const [businessModel, setBusinessModel] = useState<'B2B' | 'B2C' | 'HYBRID'>('B2C');
  const [flagshipProducts, setFlagshipProducts] = useState('');
  const [reorderCycleDays, setReorderCycleDays] = useState(30);
  const [priorityGoals, setPriorityGoals] = useState<string[]>(['repeat_order', 'cold_leads']);
  const [brandTone, setBrandTone] = useState<'formal' | 'warm' | 'casual'>('warm');
  const [businessGuardrails, setBusinessGuardrails] = useState('');
  const [analysisSchedule, setAnalysisSchedule] = useState<
    'daily_morning' | 'weekly_monday' | 'manual_only'
  >('daily_morning');
  const [nightlyAnalysisTime, setNightlyAnalysisTime] = useState('00:30');
  const [morningBriefingTime, setMorningBriefingTime] = useState('07:30');
  const [briefingChannelId, setBriefingChannelId] = useState('');
  const [botDirectiveMode, setBotDirectiveMode] = useState<'require_approval' | 'auto_apply'>(
    'require_approval',
  );
  const [enableExternalMarketContext, setEnableExternalMarketContext] = useState(false);
  const [waChannelsList, setWaChannelsList] = useState<
    Array<{ id: string; name: string; phoneNumber?: string | null; status: string }>
  >([]);
  const [monthlyCap, setMonthlyCap] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    setStep(1);
    void apiFetch<Array<{ id: string; name: string; phoneNumber?: string | null; status: string }>>(
      '/channels',
    )
      .then((rows) => setWaChannelsList(rows ?? []))
      .catch(() => setWaChannelsList([]));
    if (initialProfile) {
      setIndustry(initialProfile.industry || '');
      setBusinessModel(initialProfile.businessModel || 'B2C');
      setFlagshipProducts(initialProfile.flagshipProducts || '');
      setReorderCycleDays(initialProfile.reorderCycleDays || 30);
      setPriorityGoals(
        initialProfile.priorityGoals?.length
          ? initialProfile.priorityGoals
          : ['repeat_order', 'cold_leads'],
      );
      setBrandTone(initialProfile.brandTone || 'warm');
      setBusinessGuardrails(initialProfile.businessGuardrails || '');
      setAnalysisSchedule(initialProfile.analysisSchedule || 'daily_morning');
      setNightlyAnalysisTime(initialProfile.nightlyAnalysisTime || '00:30');
      setMorningBriefingTime(initialProfile.morningBriefingTime || '07:30');
      setBriefingChannelId(initialProfile.briefingChannelId || '');
      setBotDirectiveMode(initialProfile.botDirectiveMode || 'require_approval');
      setEnableExternalMarketContext(Boolean(initialProfile.enableExternalMarketContext));
      setMonthlyCap(
        initialProfile.monthlyAdvisorTokenCap ? String(initialProfile.monthlyAdvisorTokenCap) : '',
      );
    }
  }, [open, initialProfile]);

  if (!open) return null;

  const toggleGoal = (goal: string) => {
    setPriorityGoals((prev) =>
      prev.includes(goal) ? prev.filter((g) => g !== goal) : [...prev, goal],
    );
  };

  const handleSave = async () => {
    setSaving(true);
    try {
      const res = await apiFetch<{ profile: AiAdvisorProfileData }>('/ai-advisor/profile', {
        method: 'PUT',
        body: JSON.stringify({
          advisorEnabled: true,
          onboardingDismissed: false,
          industry,
          businessModel,
          flagshipProducts,
          reorderCycleDays,
          priorityGoals,
          brandTone,
          businessGuardrails,
          analysisSchedule,
          nightlyAnalysisTime,
          morningBriefingTime,
          briefingChannelId: briefingChannelId || null,
          botDirectiveMode,
          enableExternalMarketContext,
          monthlyAdvisorTokenCap: monthlyCap.trim() ? Number(monthlyCap) : null,
        }),
      });
      onSaved(res.profile);
      onClose();
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[105] flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-[2px]">
      <div className="w-full max-w-xl overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl">
        <div className="flex items-center justify-between border-b border-slate-100 px-6 py-4">
          <div className="flex items-center gap-2.5">
            <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-emerald-50 text-emerald-600">
              <Sparkles className="h-5 w-5" strokeWidth={1.75} />
            </span>
            <div>
              <h3 className="font-heading text-base font-bold text-slate-900">
                Setup AI CRM Strategist
              </h3>
              <p className="text-xs text-slate-500">
                Langkah {step} dari 2 &bull; Profil ini juga memperkaya konteks 3 Bot Anda
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
          >
            <X className="h-5 w-5" strokeWidth={1.75} />
          </button>
        </div>

        <div className="space-y-4 p-6">
          {step === 1 ? (
            <>
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  Bidang Usaha / Industri
                </label>
                <input
                  value={industry}
                  onChange={(e) => setIndustry(e.target.value)}
                  placeholder="Misal: Penerbitan Al-Quran, Fashion Muslim, Klinik Kecantikan"
                  className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm outline-none focus:border-emerald-500"
                />
              </div>
              <div>
                <label className="mb-1.5 block text-xs font-semibold text-slate-700">
                  Model Bisnis
                </label>
                <div className="grid grid-cols-3 gap-2">
                  {[
                    { id: 'B2C', label: 'B2C (Ritel / End User)' },
                    { id: 'B2B', label: 'B2B (Grosir / Reseller)' },
                    { id: 'HYBRID', label: 'Hybrid (Keduanya)' },
                  ].map((m) => (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => setBusinessModel(m.id as 'B2B' | 'B2C' | 'HYBRID')}
                      className={`rounded-lg border px-3 py-2 text-xs font-semibold transition ${
                        businessModel === m.id
                          ? 'border-emerald-500 bg-emerald-50 text-emerald-700'
                          : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                      }`}
                    >
                      {m.label}
                    </button>
                  ))}
                </div>
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  Produk / Layanan Unggulan
                </label>
                <input
                  value={flagshipProducts}
                  onChange={(e) => setFlagshipProducts(e.target.value)}
                  placeholder="Misal: Al-Quran Hafalan Tikrar, Azalia B6, Paket Wakaf"
                  className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm outline-none focus:border-emerald-500"
                />
              </div>
              <div>
                <label className="mb-1.5 block text-xs font-semibold text-slate-700">
                  Rata-rata Siklus Repeat Order Pelanggan
                </label>
                <div className="flex flex-wrap items-center gap-2">
                  {[
                    { days: 7, label: 'Mingguan (7 Hari)' },
                    { days: 30, label: 'Bulanan (30 Hari)' },
                    { days: 90, label: 'Triwulan (90 Hari)' },
                  ].map((c) => (
                    <button
                      key={c.days}
                      type="button"
                      onClick={() => setReorderCycleDays(c.days)}
                      className={`rounded-full px-3 py-1.5 text-xs font-semibold transition ${
                        reorderCycleDays === c.days
                          ? 'bg-emerald-600 text-white'
                          : 'border border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                      }`}
                    >
                      {c.label}
                    </button>
                  ))}
                  <input
                    type="number"
                    min={1}
                    max={365}
                    value={reorderCycleDays}
                    onChange={(e) => setReorderCycleDays(Math.max(1, Number(e.target.value) || 30))}
                    className="w-24 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs tabular-nums"
                  />
                  <span className="text-xs text-slate-500">hari</span>
                </div>
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  Batasan Bisnis (Guardrails)
                </label>
                <textarea
                  rows={2}
                  value={businessGuardrails}
                  onChange={(e) => setBusinessGuardrails(e.target.value)}
                  placeholder="Contoh: Maksimal diskon 10%, jangan jadwalkan broadcast hari Minggu"
                  className="w-full rounded-lg border border-slate-200 p-2.5 text-xs outline-none focus:border-blue-500"
                />
              </div>
            </>
          ) : (
            <>
              <div>
                <label className="mb-1.5 block text-xs font-semibold text-slate-700">
                  Fokus Strategi Utama
                </label>
                <div className="flex flex-wrap gap-2">
                  {[
                    { id: 'repeat_order', label: 'Naikkan Repeat Order' },
                    { id: 'cold_leads', label: 'Follow-up Prospek Dingin' },
                    { id: 'slow_moving_stock', label: 'Promosi Stok Lambat' },
                    { id: 'vip_retention', label: 'Jaga Pelanggan VIP' },
                  ].map((g) => {
                    const active = priorityGoals.includes(g.id);
                    return (
                      <button
                        key={g.id}
                        type="button"
                        onClick={() => toggleGoal(g.id)}
                        className={`rounded-full px-3 py-1.5 text-xs font-medium transition ${
                          active
                            ? 'bg-emerald-600 text-white'
                            : 'border border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                        }`}
                      >
                        {g.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-700">
                    Gaya Komunikasi
                  </label>
                  <select
                    value={brandTone}
                    onChange={(e) => setBrandTone(e.target.value as 'formal' | 'warm' | 'casual')}
                    className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium"
                  >
                    <option value="warm">Hangat &amp; Ramah (Sopan)</option>
                    <option value="formal">Formal &amp; Profesional</option>
                    <option value="casual">Kasual &amp; Akrab</option>
                  </select>
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-700">
                    Frekuensi Analisa AI
                  </label>
                  <select
                    value={analysisSchedule}
                    onChange={(e) =>
                      setAnalysisSchedule(
                        e.target.value as 'daily_morning' | 'weekly_monday' | 'manual_only',
                      )
                    }
                    className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium"
                  >
                    <option value="daily_morning">Harian (Setiap Pagi)</option>
                    <option value="weekly_monday">Mingguan (Setiap Senin)</option>
                    <option value="manual_only">Manual Saja</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-700">
                    Jam Analisa Malam (SYSPRO + CRM)
                  </label>
                  <input
                    type="time"
                    value={nightlyAnalysisTime}
                    onChange={(e) => setNightlyAnalysisTime(e.target.value)}
                    className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium tabular-nums"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-700">
                    Jam Kirim Morning WA Briefing
                  </label>
                  <input
                    type="time"
                    value={morningBriefingTime}
                    onChange={(e) => setMorningBriefingTime(e.target.value)}
                    className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium tabular-nums"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-700">
                    Nomor WA Pengirim Briefing Internal
                  </label>
                  <select
                    value={briefingChannelId}
                    onChange={(e) => setBriefingChannelId(e.target.value)}
                    className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium"
                  >
                    <option value="">Otomatis (Channel Terhubung)</option>
                    {waChannelsList.map((ch) => (
                      <option key={ch.id} value={ch.id}>
                        {ch.name} {ch.phoneNumber ? `(${ch.phoneNumber})` : ''}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-700">
                    Mode Aktivasi Arahan 3 AI Bot
                  </label>
                  <select
                    value={botDirectiveMode}
                    onChange={(e) =>
                      setBotDirectiveMode(e.target.value as 'require_approval' | 'auto_apply')
                    }
                    className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium"
                  >
                    <option value="require_approval">Persetujuan Manager Dulu (Disarankan)</option>
                    <option value="auto_apply">Otomatis Aktif Tiap Pagi (24 Jam)</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-700">
                    Batas Token Strategist Bulanan (Opsional)
                  </label>
                  <input
                    type="number"
                    min={1000}
                    value={monthlyCap}
                    onChange={(e) => setMonthlyCap(e.target.value)}
                    placeholder="Ikuti kuota workspace"
                    className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs tabular-nums"
                  />
                </div>
                <div className="flex items-end pb-1">
                  <label className="flex cursor-pointer items-center gap-2 rounded-lg border border-slate-200 bg-slate-50/60 px-3 py-2 text-xs text-slate-700">
                    <input
                      type="checkbox"
                      checked={enableExternalMarketContext}
                      onChange={(e) => setEnableExternalMarketContext(e.target.checked)}
                      className="rounded border-slate-300 text-blue-600"
                    />
                    <span>Sertakan konteks kalender/musiman</span>
                  </label>
                </div>
              </div>
            </>
          )}
        </div>

        <div className="flex items-center justify-between border-t border-slate-100 bg-slate-50/60 px-6 py-3.5">
          {step === 2 ? (
            <button
              type="button"
              onClick={() => setStep(1)}
              className="rounded-lg border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              Kembali
            </button>
          ) : (
            <span />
          )}
          {step === 1 ? (
            <button
              type="button"
              onClick={() => setStep(2)}
              className="rounded-lg bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-700"
            >
              Lanjut ke Strategi
            </button>
          ) : (
            <button
              type="button"
              disabled={saving}
              onClick={handleSave}
              className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
            >
              <CheckCircle2 className="h-4 w-4" strokeWidth={1.75} />
              {saving ? 'Menyimpan...' : 'Aktifkan AI CRM Strategist'}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

export function AiAdvisorChatModal({
  open,
  onClose,
  recommendations,
  tokenQuota,
  onQuotaUpdated,
  onOpenActionCenter,
}: {
  open: boolean;
  onClose: () => void;
  recommendations: AiRecommendationItem[];
  tokenQuota: TokenQuotaInfo | null;
  onQuotaUpdated: (q: TokenQuotaInfo) => void;
  onOpenActionCenter: () => void;
}) {
  const [question, setQuestion] = useState('');
  const [asking, setAsking] = useState(false);
  const [messages, setMessages] = useState<Array<{ role: 'user' | 'assistant'; text: string }>>([]);
  const [errorMsg, setErrorMsg] = useState('');

  if (!open) return null;

  const handleAsk = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!question.trim() || asking) return;
    const q = question.trim();
    setQuestion('');
    setErrorMsg('');
    setMessages((prev) => [...prev, { role: 'user', text: q }]);
    setAsking(true);
    try {
      const res = await apiFetch<{ answer: string; tokenQuota: TokenQuotaInfo }>(
        '/ai-advisor/ask',
        {
          method: 'POST',
          body: JSON.stringify({ question: q }),
        },
      );
      setMessages((prev) => [...prev, { role: 'assistant', text: res.answer }]);
      if (res.tokenQuota) onQuotaUpdated(res.tokenQuota);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal menghubungi AI Strategist.');
    } finally {
      setAsking(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[105] flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-[2px]">
      <div className="flex max-h-[85vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl">
        {/* Header Profile AI Strategist */}
        <div className="flex items-center justify-between border-b border-slate-200 px-6 py-4">
          <div className="flex items-center gap-3">
            <span className="flex h-10 w-10 items-center justify-center rounded-full bg-emerald-600 text-white shadow-sm">
              <Bot className="h-5 w-5" strokeWidth={1.75} />
            </span>
            <div>
              <div className="flex items-center gap-2">
                <h3 className="font-heading text-base font-bold text-slate-900">
                  AI CRM Strategist
                </h3>
                <StatusBadge tone="emerald">Advisor Aktif</StatusBadge>
              </div>
              <p className="text-xs text-slate-500">
                Lihat rekomendasi yang telah disampaikan atau tanya strategi CRM langsung
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
          >
            <X className="h-5 w-5" strokeWidth={1.75} />
          </button>
        </div>

        {/* Token Quota Meter & Warning */}
        {tokenQuota && (
          <div
            className={`border-b px-6 py-2.5 text-xs ${
              tokenQuota.isExhausted
                ? 'border-rose-200 bg-rose-50 text-rose-800'
                : tokenQuota.isLowToken
                  ? 'border-amber-200 bg-amber-50 text-amber-800'
                  : 'border-slate-100 bg-slate-50/70 text-slate-600'
            }`}
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 font-medium">
                {(tokenQuota.isExhausted || tokenQuota.isLowToken) && (
                  <AlertTriangle className="h-4 w-4 shrink-0" strokeWidth={1.75} />
                )}
                {tokenQuota.isExhausted
                  ? 'Kuota token AI bulanan Anda sudah habis! AI Strategist tidak dapat menjawab hingga kuota ditambah.'
                  : tokenQuota.isLowToken
                    ? `Peringatan: Sisa token AI menipis (${100 - tokenQuota.usedPct}% tersisa).`
                    : 'Ketersediaan Token AI Bulanan'}
              </span>
              <div className="flex items-center gap-2">
                <span className="font-semibold tabular-nums">
                  {tokenQuota.used.toLocaleString('id-ID')} /{' '}
                  {tokenQuota.limit.toLocaleString('id-ID')} ({tokenQuota.usedPct}%)
                </span>
                {(tokenQuota.isLowToken || tokenQuota.isExhausted) && (
                  <Link
                    href="/settings"
                    onClick={onClose}
                    className="rounded bg-white px-2 py-0.5 text-[11px] font-semibold text-slate-800 ring-1 ring-slate-300 hover:bg-slate-50"
                  >
                    Cek Pengaturan
                  </Link>
                )}
              </div>
            </div>
          </div>
        )}

        {/* Body: Recent Recommendations + Interactive Chat */}
        <div className="flex-1 space-y-4 overflow-y-auto bg-slate-50/60 p-6">
          <div className="rounded-xl border border-slate-200/80 bg-white p-4">
            <div className="mb-2 flex items-center justify-between">
              <span className="text-xs font-semibold text-slate-800">
                Rekomendasi Terbaru ({recommendations.length})
              </span>
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onOpenActionCenter();
                }}
                className="text-xs font-semibold text-emerald-600 hover:underline"
              >
                Buka Action Center →
              </button>
            </div>
            {recommendations.length === 0 ? (
              <p className="text-xs text-slate-500">
                Belum ada rekomendasi tersimpan. Anda bisa menanyakan strategi campaign langsung di bawah.
              </p>
            ) : (
              <div className="space-y-2">
                {recommendations.slice(0, 3).map((rec) => (
                  <div
                    key={rec.id}
                    className="rounded-lg border border-slate-100 bg-slate-50/80 p-2.5 text-xs"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-slate-900">{rec.title}</span>
                      <StatusBadge
                        tone={
                          rec.priority === 'high'
                            ? 'rose'
                            : rec.priority === 'medium'
                              ? 'amber'
                              : 'slate'
                        }
                      >
                        {rec.status === 'unread' ? 'Baru' : rec.status}
                      </StatusBadge>
                    </div>
                    <p className="mt-1 text-[11px] text-slate-600">{rec.reasoning}</p>
                  </div>
                ))}
              </div>
            )}
          </div>

          {messages.length > 0 && (
            <div className="space-y-2.5">
              {messages.map((m, i) => (
                <div
                  key={i}
                  className={`flex ${m.role === 'user' ? 'justify-end' : 'justify-start'}`}
                >
                  <div
                    className={`max-w-[85%] rounded-2xl px-4 py-2.5 text-xs leading-relaxed ${
                      m.role === 'user'
                        ? 'bg-emerald-600 text-white'
                        : 'border border-slate-200 bg-white text-slate-800 shadow-sm'
                    }`}
                  >
                    <WhatsAppText text={m.text} />
                  </div>
                </div>
              ))}
            </div>
          )}

          {errorMsg && (
            <div className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs text-rose-700">
              {errorMsg}
            </div>
          )}
        </div>

        {/* Input Chat Strategist */}
        <form
          onSubmit={handleAsk}
          className="flex items-center gap-2 border-t border-slate-200 bg-white p-4"
        >
          <input
            value={question}
            onChange={(e) => setQuestion(e.target.value)}
            disabled={asking || Boolean(tokenQuota?.isExhausted)}
            placeholder={
              tokenQuota?.isExhausted
                ? 'Kuota token habis — silakan cek Pengaturan AI'
                : 'Tanya AI Strategist (misal: Kapan waktu terbaik broadcast produk baru?)'
            }
            className="flex-1 rounded-lg border border-slate-200 px-3.5 py-2 text-sm outline-none focus:border-emerald-500 disabled:bg-slate-50"
          />
          <button
            type="submit"
            disabled={asking || !question.trim() || Boolean(tokenQuota?.isExhausted)}
            className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
          >
            <Send className="h-4 w-4" strokeWidth={1.75} />
            {asking ? 'Menganalisa...' : 'Tanya'}
          </button>
        </form>
      </div>
    </div>
  );
}
