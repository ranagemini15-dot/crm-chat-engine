'use client';

import { useRouter } from 'next/navigation';
import {
  Clock,
  Megaphone,
  MessageSquare,
  RefreshCw,
  Sparkles,
  X,
} from 'lucide-react';
import type { AiRecommendationItem } from '@/components/AiAdvisorModal';
import { EmptyState } from '@/components/EmptyState';
import { StatusBadge } from '@/components/StatusBadge';
import { TableSkeleton } from '@/components/TableSkeleton';
import { apiFetch } from '@/lib/api';

export function AiActionCenterDrawer({
  open,
  onClose,
  loading,
  analyzing,
  recommendations,
  onAnalyzeNow,
  onRefresh,
}: {
  open: boolean;
  onClose: () => void;
  loading: boolean;
  analyzing: boolean;
  recommendations: AiRecommendationItem[];
  onAnalyzeNow: () => Promise<void>;
  onRefresh: () => Promise<void>;
}) {
  const router = useRouter();
  if (!open) return null;

  const handleUpdateStatus = async (
    id: string,
    status: 'acted' | 'snoozed' | 'dismissed',
    snoozeDays?: number,
  ) => {
    await apiFetch(`/ai-advisor/recommendations/${id}/status`, {
      method: 'PATCH',
      body: JSON.stringify({ status, ...(snoozeDays ? { snoozeDays } : {}) }),
    });
    await onRefresh();
  };

  const handleExecuteAction = async (rec: AiRecommendationItem) => {
    await handleUpdateStatus(rec.id, 'acted');
    onClose();
    if (rec.suggestedActionType === 'create_broadcast') {
      sessionStorage.setItem(
        'crm_advisor_broadcast_draft',
        JSON.stringify({
          title: rec.title,
          ...rec.suggestedActionPayload,
        }),
      );
      router.push('/broadcasts?fromAdvisor=1');
    } else if (rec.suggestedActionType === 'open_live_chat') {
      sessionStorage.setItem(
        'crm_advisor_inbox_draft',
        JSON.stringify({
          contactId: rec.suggestedActionPayload.contactId,
          draftMessage: rec.suggestedActionPayload.draftMessage,
        }),
      );
      const cId = rec.suggestedActionPayload.contactId;
      router.push(cId ? `/inbox?contactId=${encodeURIComponent(cId)}` : '/inbox');
    } else {
      router.push('/contacts');
    }
  };

  const categoryLabel: Record<AiRecommendationItem['category'], string> = {
    campaign: 'Strategi Campaign',
    customer_maintenance: 'Maintenance Pelanggan',
    pipeline_followup: 'Follow-up Prospek',
    inventory_promo: 'Promo Stok Produk',
    shipment_proactive: 'Pengiriman Proaktif',
    ar_collection: 'Penagihan Piutang',
    stock_promo: 'Stok & Promo ERP',
  };

  const sourceBadgeLabel: Record<string, string> = {
    SYSPRO_STOCK: 'SYSPRO Stok',
    SYSPRO_SHIPMENT: 'SYSPRO Pengiriman',
    SYSPRO_AGING: 'SYSPRO Aging',
    SYSPRO_SO: 'SYSPRO Order',
    CRM_WHATSAPP: 'Chat WhatsApp',
    CRM_TELEGRAM: 'Chat Telegram',
    CRM_WEBCHAT: 'Web Chat',
    CRM_COMMERCE: 'Katalog CRM',
  };

  return (
    <div
      onClick={onClose}
      className="fixed inset-0 z-[90] flex justify-end bg-slate-900/50 backdrop-blur-[2px]"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="flex h-full w-full max-w-lg flex-col bg-white shadow-2xl"
      >
        <div className="flex items-center justify-between border-b border-slate-200 px-6 py-4">
          <div className="flex items-center gap-2.5">
            <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-emerald-50 text-emerald-600">
              <Sparkles className="h-5 w-5" strokeWidth={1.75} />
            </span>
            <div>
              <h3 className="font-heading text-base font-bold text-slate-900">
                Saran Strategis AI
              </h3>
              <p className="text-xs text-slate-500">
                Rekomendasi proaktif berbasis data CRM &amp; profil bisnis Anda
              </p>
            </div>
          </div>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              disabled={analyzing}
              onClick={() => void onAnalyzeNow()}
              className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
            >
              <RefreshCw
                className={`h-3.5 w-3.5 ${analyzing ? 'animate-spin' : ''}`}
                strokeWidth={1.75}
              />
              {analyzing ? 'Menganalisa...' : 'Analisa'}
            </button>
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
            >
              <X className="h-5 w-5" strokeWidth={1.75} />
            </button>
          </div>
        </div>

        <div className="flex-1 space-y-4 overflow-y-auto bg-slate-50/70 p-5">
          {loading ? (
            <TableSkeleton rows={3} columns={3} />
          ) : recommendations.filter((r) => r.status !== 'dismissed').length === 0 ? (
            <EmptyState
              icon={Sparkles}
              title="Belum Ada Saran Strategis"
              description="Jalankan analisa data CRM untuk mendapatkan rekomendasi waktu campaign & maintenance pelanggan."
              actionLabel={analyzing ? 'Menganalisa...' : 'Jalankan Analisa Pertama'}
              onAction={() => void onAnalyzeNow()}
            />
          ) : (
            recommendations
              .filter((r) => r.status !== 'dismissed')
              .map((rec) => (
                <div
                  key={rec.id}
                  className="rounded-xl border border-slate-200/80 bg-white p-4 shadow-[0_1px_2px_rgba(15,23,42,0.04)]"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <StatusBadge tone="sky" dot={false}>
                        {categoryLabel[rec.category] || rec.category}
                      </StatusBadge>
                      {(rec.dataSourceBadges ?? []).map((badge) => (
                        <span
                          key={badge}
                          className="rounded-md border border-slate-200 bg-slate-50 px-2 py-0.5 text-[10px] font-semibold text-slate-600"
                        >
                          {sourceBadgeLabel[badge] || badge}
                        </span>
                      ))}
                    </div>
                    <StatusBadge
                      tone={
                        rec.priority === 'high'
                          ? 'rose'
                          : rec.priority === 'medium'
                            ? 'amber'
                            : 'slate'
                      }
                    >
                      {rec.priority === 'high'
                        ? 'Prioritas Tinggi'
                        : rec.priority === 'medium'
                          ? 'Prioritas Sedang'
                          : 'Info'}
                    </StatusBadge>
                  </div>

                  <h4 className="mt-2.5 font-heading text-sm font-bold text-slate-900">
                    {rec.title}
                  </h4>
                  <p className="mt-1 text-xs leading-relaxed text-slate-600">{rec.reasoning}</p>

                  <div className="mt-3 flex flex-wrap gap-2 text-[11px] text-slate-500">
                    <span className="rounded-md bg-slate-100 px-2 py-0.5 font-medium text-slate-700">
                      Target: {rec.targetSummary}
                    </span>
                    <span className="inline-flex items-center gap-1 rounded-md bg-emerald-50 px-2 py-0.5 font-medium text-emerald-700">
                      <Clock className="h-3 w-3" strokeWidth={1.75} />
                      {rec.recommendedTiming}
                    </span>
                  </div>

                  {rec.suggestedActionPayload?.draftMessage && (
                    <div className="mt-3 rounded-lg border border-slate-100 bg-slate-50 p-2.5 text-[11px] text-slate-700">
                      <div className="mb-1 font-semibold text-slate-500">Draf Pesan WhatsApp:</div>
                      <p className="whitespace-pre-wrap">
                        {rec.suggestedActionPayload.draftMessage}
                      </p>
                    </div>
                  )}

                  <div className="mt-3.5 flex flex-wrap items-center gap-2 border-t border-slate-100 pt-3">
                    <button
                      type="button"
                      onClick={() => void handleExecuteAction(rec)}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-primary px-3 py-1.5 text-xs font-semibold text-white hover:bg-primary-hover"
                    >
                      {rec.suggestedActionType === 'create_broadcast' ? (
                        <Megaphone className="h-3.5 w-3.5" strokeWidth={1.75} />
                      ) : (
                        <MessageSquare className="h-3.5 w-3.5" strokeWidth={1.75} />
                      )}
                      {rec.suggestedActionType === 'create_broadcast'
                        ? 'Buat Draft Broadcast'
                        : 'Follow-up di Live Chat'}
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleUpdateStatus(rec.id, 'snoozed', 3)}
                      className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-50"
                    >
                      Tunda 3 Hari
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleUpdateStatus(rec.id, 'dismissed')}
                      className="rounded-lg px-2 py-1.5 text-xs font-medium text-slate-400 hover:text-rose-600"
                    >
                      Abaikan
                    </button>
                  </div>
                </div>
              ))
          )}
        </div>
      </div>
    </div>
  );
}