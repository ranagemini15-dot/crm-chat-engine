'use client';

import { useState } from 'react';
import { AlertTriangle, Pencil, RefreshCw, Send, Sparkles } from 'lucide-react';
import type { AiAdvisorProfileData, TokenQuotaInfo } from '@/components/AiAdvisorModal';
import { useUiFeedback } from '@/components/UiFeedback';
import { apiFetch } from '@/lib/api';

interface AiStrategistCardProps {
  advisorProfile: AiAdvisorProfileData | null;
  tokenQuota: TokenQuotaInfo | null;
  onProfileUpdated: (profile: AiAdvisorProfileData, quota: TokenQuotaInfo) => void;
  onOpenModal: () => void;
  onAnalyzed: () => Promise<void>;
}

export function AiStrategistCard({
  advisorProfile,
  tokenQuota,
  onProfileUpdated,
  onOpenModal,
  onAnalyzed,
}: AiStrategistCardProps) {
  const { alertDialog, toast } = useUiFeedback();
  const [advisorToggling, setAdvisorToggling] = useState(false);
  const [advisorAnalyzing, setAdvisorAnalyzing] = useState(false);
  const [sendingTestBriefing, setSendingTestBriefing] = useState(false);

  return (
    <div className="rounded-xl border border-border bg-card p-6 text-card-foreground shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-accent text-primary">
            <Sparkles className="h-4 w-4" strokeWidth={1.75} />
          </div>
          <div>
            <h3 className="font-heading font-semibold text-foreground">AI CRM Strategist</h3>
            <p className="text-xs text-muted-foreground">
              Penasihat proaktif jadwal campaign &amp; maintenance pelanggan.
            </p>
          </div>
        </div>
        <button
          type="button"
          disabled={advisorToggling}
          onClick={async () => {
            if (!advisorProfile?.industry && !advisorProfile?.advisorEnabled) {
              onOpenModal();
              return;
            }
            setAdvisorToggling(true);
            try {
              const res = await apiFetch<{
                profile: AiAdvisorProfileData;
                tokenQuota: TokenQuotaInfo;
              }>('/ai-advisor/profile', {
                method: 'PUT',
                body: JSON.stringify({
                  advisorEnabled: !advisorProfile?.advisorEnabled,
                }),
              });
              onProfileUpdated(res.profile, res.tokenQuota);
              toast(
                res.profile.advisorEnabled
                  ? 'AI CRM Strategist diaktifkan.'
                  : 'AI CRM Strategist dinonaktifkan.',
                'success',
              );
            } catch (err) {
              toast(err instanceof Error ? err.message : 'Gagal mengubah status.', 'error');
            } finally {
              setAdvisorToggling(false);
            }
          }}
          className={`rounded-full px-3 py-1 text-xs font-semibold transition ${
            advisorProfile?.advisorEnabled
              ? 'bg-emerald-50 text-emerald-700 ring-1 ring-emerald-600/20'
              : 'bg-muted text-muted-foreground hover:bg-muted/80'
          }`}
        >
          {advisorProfile?.advisorEnabled ? 'Aktif' : 'Nonaktif'}
        </button>
      </div>

      <div className="mt-4 space-y-3 rounded-xl border border-border bg-muted/40 p-4 text-xs">
        <div className="flex justify-between">
          <span className="text-muted-foreground">Bidang Usaha</span>
          <span className="font-semibold text-foreground">
            {advisorProfile?.industry || 'Belum diatur'}
          </span>
        </div>
        <div className="flex justify-between">
          <span className="text-muted-foreground">Siklus Repeat Order</span>
          <span className="font-semibold tabular-nums text-foreground">
            {advisorProfile?.reorderCycleDays ?? 30} hari
          </span>
        </div>
        <div className="flex justify-between">
          <span className="text-muted-foreground">Analisa Terakhir</span>
          <span className="font-medium text-foreground">
            {advisorProfile?.lastAnalyzedAt
              ? new Date(advisorProfile.lastAnalyzedAt).toLocaleString('id-ID')
              : 'Belum pernah dijalankan'}
          </span>
        </div>
      </div>

      {tokenQuota && (
        <div className="mt-4 space-y-1.5">
          <div className="flex items-center justify-between text-xs">
            <span className="font-medium text-muted-foreground">Ketersediaan Token AI Bulanan</span>
            <span className="font-semibold tabular-nums text-foreground">
              {tokenQuota.remaining.toLocaleString('id-ID')} tersisa ({100 - tokenQuota.usedPct}%)
            </span>
          </div>
          <div className="h-2 w-full overflow-hidden rounded-full bg-muted">
            <div
              style={{ width: `${Math.min(100, tokenQuota.usedPct)}%` }}
              className={`h-full rounded-full transition-all ${
                tokenQuota.isExhausted
                  ? 'bg-rose-500'
                  : tokenQuota.isLowToken
                    ? 'bg-amber-500'
                    : 'bg-primary'
              }`}
            />
          </div>
          {(tokenQuota.isExhausted || tokenQuota.isLowToken) && (
            <div
              className={`mt-2 flex items-center gap-2 rounded-lg px-3 py-2 text-[11px] font-medium ${
                tokenQuota.isExhausted
                  ? 'bg-rose-50 text-rose-700 ring-1 ring-rose-200'
                  : 'bg-amber-50 text-amber-800 ring-1 ring-amber-200'
              }`}
            >
              <AlertTriangle className="h-3.5 w-3.5 shrink-0" strokeWidth={1.75} />
              <span>
                {tokenQuota.isExhausted
                  ? 'Kuota token AI habis. Hubungi admin atau naikkan batas kuota agar analisa berjalan kembali.'
                  : 'Kuota token AI hampir habis (<20%). Pertimbangkan menaikkan batas kuota.'}
              </span>
            </div>
          )}
        </div>
      )}

      <div className="mt-4 flex flex-wrap gap-2">
        <button
          type="button"
          onClick={onOpenModal}
          className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg border border-border bg-background px-3 py-2 text-xs font-semibold text-foreground transition hover:bg-muted"
        >
          <Pencil className="h-3.5 w-3.5" strokeWidth={1.75} />
          {advisorProfile?.industry ? 'Edit Profil & Jadwal' : 'Siapkan Agen AI'}
        </button>
        <button
          type="button"
          disabled={sendingTestBriefing}
          onClick={async () => {
            setSendingTestBriefing(true);
            try {
              const res = await apiFetch<{ sentTo: string }>('/ai-advisor/briefings/send-test', {
                method: 'POST',
              });
              toast(`Contoh Morning Briefing dikirim ke ${res.sentTo}.`, 'success');
            } catch (err) {
              await alertDialog({
                title: 'Gagal Mengirim Contoh Briefing',
                message:
                  err instanceof Error
                    ? err.message
                    : 'Pastikan nomor WA Anda terisi di tabel Penerima Briefing & ada channel WA aktif.',
                variant: 'warning',
              });
            } finally {
              setSendingTestBriefing(false);
            }
          }}
          className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-border bg-background px-3 py-2 text-xs font-semibold text-foreground transition hover:bg-muted disabled:opacity-50"
        >
          <Send className="h-3.5 w-3.5" strokeWidth={1.75} />
          {sendingTestBriefing ? 'Mengirim...' : 'Kirim Contoh Briefing'}
        </button>
        <button
          type="button"
          disabled={advisorAnalyzing || !advisorProfile?.advisorEnabled}
          onClick={async () => {
            setAdvisorAnalyzing(true);
            try {
              const res = await apiFetch<{
                queued?: boolean;
                skippedReason?: string;
                createdCount?: number;
              }>('/ai-advisor/analyze-now', { method: 'POST' });
              if (res.skippedReason) {
                await alertDialog({
                  title: 'Analisa Strategis Dilewati',
                  message: res.skippedReason,
                  variant: 'info',
                });
              } else {
                toast(
                  res.createdCount
                    ? `${res.createdCount} saran strategis baru berhasil dibuat!`
                    : 'Analisa strategis selesai dijalankan.',
                  'success',
                );
              }
              await onAnalyzed();
            } catch (err) {
              await alertDialog({
                title: 'Gagal Menjalankan Analisa',
                message: err instanceof Error ? err.message : 'Terjadi kesalahan saat analisa.',
                variant: 'warning',
              });
            } finally {
              setAdvisorAnalyzing(false);
            }
          }}
          className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg bg-primary px-3 py-2 text-xs font-semibold text-primary-foreground transition hover:bg-primary-hover disabled:opacity-50"
        >
          <RefreshCw
            className={`h-3.5 w-3.5 ${advisorAnalyzing ? 'animate-spin' : ''}`}
            strokeWidth={1.75}
          />
          {advisorAnalyzing ? 'Menganalisa...' : 'Analisa Sekarang'}
        </button>
      </div>
    </div>
  );
}
