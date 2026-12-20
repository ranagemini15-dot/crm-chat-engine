'use client';

import {
  Check,
  Copy,
  ExternalLink,
  Eye,
  MousePointerClick,
  Pencil,
  Power,
  Trash2,
} from 'lucide-react';
import { EmptyState } from '@/components/EmptyState';
import { TableSkeleton } from '@/components/TableSkeleton';
import { PLATFORM_LABELS, type CtwaCampaign } from '../types';

interface CtwaCampaignTableProps {
  campaigns: CtwaCampaign[];
  loading: boolean;
  copiedId: string | null;
  getTrackedUrl: (adCode: string) => string;
  onCopy: (id: string, url: string) => void;
  onViewEvents: (campaign: CtwaCampaign) => void;
  onEdit: (campaign: CtwaCampaign) => void;
  onToggleActive: (campaign: CtwaCampaign) => void;
  onDelete: (campaign: CtwaCampaign) => void;
  onCreateNew: () => void;
}

export function CtwaCampaignTable({
  campaigns,
  loading,
  copiedId,
  getTrackedUrl,
  onCopy,
  onViewEvents,
  onEdit,
  onToggleActive,
  onDelete,
  onCreateNew,
}: CtwaCampaignTableProps) {
  if (loading) {
    return (
      <div className="p-5">
        <TableSkeleton rows={5} />
      </div>
    );
  }

  if (campaigns.length === 0) {
    return (
      <div className="p-6">
        <EmptyState
          icon={MousePointerClick}
          title="Belum Ada Kampanye Click-to-WhatsApp Ads"
          description="Buat tautan pelacakan atau hubungkan Meta Ad ID agar setiap klik iklan otomatis diberi tag, ditugaskan ke sales, dan dilaporkan ke Meta Conversions API."
          actionLabel="+ Buat Tautan Iklan"
          onAction={onCreateNew}
        />
      </div>
    );
  }

  return (
    <div className="overflow-x-auto">
      <table className="w-full text-left text-xs">
        <thead className="border-b border-slate-200 bg-slate-50/70 text-[11px] font-semibold uppercase tracking-wide text-slate-500">
          <tr>
            <th className="px-5 py-3">Kampanye &amp; Platform</th>
            <th className="px-4 py-3">Tautan Pelacakan</th>
            <th className="px-4 py-3">Tag &amp; Routing</th>
            <th className="px-3 py-3 text-center">Klik</th>
            <th className="px-3 py-3 text-center">Lead</th>
            <th className="px-3 py-3 text-center">Respons</th>
            <th className="px-3 py-3 text-center">Closing</th>
            <th className="px-4 py-3 text-right">Omzet (Rp)</th>
            <th className="px-5 py-3 text-right">Aksi</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100">
          {campaigns.map((item) => {
            const p = PLATFORM_LABELS[item.platform] ?? PLATFORM_LABELS.custom_link;
            const trackedUrl = getTrackedUrl(item.adCode);
            return (
              <tr key={item.id} className="transition hover:bg-slate-50/80">
                <td className="px-5 py-3.5">
                  <div className="flex items-center gap-2">
                    <span
                      className={`font-semibold ${
                        item.isActive ? 'text-slate-900' : 'text-slate-400 line-through'
                      }`}
                    >
                      {item.name}
                    </span>
                    {!item.isActive && (
                      <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-semibold text-slate-500">
                        Nonaktif
                      </span>
                    )}
                  </div>
                  <div className="mt-1 flex flex-wrap items-center gap-1.5">
                    <span className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${p.badge}`}>
                      {p.label}
                    </span>
                    {item.channelName && (
                      <span className="text-[11px] text-slate-500">&bull; {item.channelName}</span>
                    )}
                    {item.metaAdId && (
                      <span className="font-mono text-[10px] text-slate-400">
                        ID: {item.metaAdId}
                      </span>
                    )}
                  </div>
                </td>
                <td className="px-4 py-3.5">
                  <div className="flex items-center gap-1.5">
                    <code className="max-w-[180px] truncate rounded-md bg-slate-100 px-2 py-1 text-[11px] text-slate-700">
                      {trackedUrl}
                    </code>
                    <button
                      type="button"
                      onClick={() => onCopy(item.id, trackedUrl)}
                      className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-50"
                    >
                      {copiedId === item.id ? (
                        <Check className="h-3 w-3 text-emerald-600" strokeWidth={1.75} />
                      ) : (
                        <Copy className="h-3 w-3" strokeWidth={1.75} />
                      )}
                      {copiedId === item.id ? 'Disalin' : 'Salin'}
                    </button>
                    <a
                      href={trackedUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="rounded p-1 text-slate-400 hover:text-blue-600"
                      title="Buka tautan pelacakan"
                    >
                      <ExternalLink className="h-3.5 w-3.5" strokeWidth={1.75} />
                    </a>
                  </div>
                  {item.triggerKeyword && (
                    <p className="mt-1 truncate text-[11px] text-slate-500 max-w-[240px]">
                      Pembuka: &ldquo;{item.triggerKeyword}&rdquo;
                    </p>
                  )}
                </td>
                <td className="px-4 py-3.5">
                  <span className="inline-flex rounded-full bg-blue-50 px-2.5 py-0.5 text-[11px] font-medium text-blue-700">
                    {item.autoTag}
                  </span>
                  {item.assignMode === 'specific_agent' && (
                    <div className="mt-1 text-[10px] text-slate-500">Auto-assign: Agen Khusus</div>
                  )}
                  {item.assignMode === 'round_robin' && (
                    <div className="mt-1 text-[10px] text-slate-500">
                      Auto-assign: Round-Robin ({item.assignedAgentIds?.length ?? 0} agen)
                    </div>
                  )}
                  {item.flowName && (
                    <div className="mt-0.5 text-[10px] text-emerald-700">Flow: {item.flowName}</div>
                  )}
                </td>
                <td className="px-3 py-3.5 text-center font-semibold tabular-nums text-slate-900">
                  {item.clicksCount.toLocaleString('id-ID')}
                </td>
                <td className="px-3 py-3.5 text-center font-semibold tabular-nums text-emerald-700">
                  {item.leadsCount.toLocaleString('id-ID')}
                </td>
                <td className="px-3 py-3.5 text-center font-medium tabular-nums text-slate-700">
                  {item.responseRate}%
                </td>
                <td className="px-3 py-3.5 text-center font-semibold tabular-nums text-indigo-700">
                  {item.dealsCount.toLocaleString('id-ID')}
                </td>
                <td className="px-4 py-3.5 text-right font-semibold tabular-nums text-slate-900">
                  {Number(item.revenueAmount || 0).toLocaleString('id-ID')}
                </td>
                <td className="px-5 py-3.5 text-right">
                  <div className="inline-flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => onViewEvents(item)}
                      className="rounded-lg p-1.5 text-slate-400 hover:bg-blue-50 hover:text-blue-600"
                      title="Lihat Event & Kirim Konversi Manual"
                    >
                      <Eye className="h-4 w-4" strokeWidth={1.75} />
                    </button>
                    <button
                      type="button"
                      onClick={() => onEdit(item)}
                      className="rounded-lg p-1.5 text-slate-400 hover:bg-amber-50 hover:text-amber-600"
                      title="Edit Kampanye"
                    >
                      <Pencil className="h-4 w-4" strokeWidth={1.75} />
                    </button>
                    <button
                      type="button"
                      onClick={() => onToggleActive(item)}
                      className={`rounded-lg p-1.5 ${
                        item.isActive
                          ? 'text-emerald-600 hover:bg-emerald-50'
                          : 'text-slate-400 hover:bg-slate-100'
                      }`}
                      title={item.isActive ? 'Nonaktifkan Kampanye' : 'Aktifkan Kampanye'}
                    >
                      <Power className="h-4 w-4" strokeWidth={1.75} />
                    </button>
                    <button
                      type="button"
                      onClick={() => onDelete(item)}
                      className="rounded-lg p-1.5 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                      title="Hapus Kampanye"
                    >
                      <Trash2 className="h-4 w-4" strokeWidth={1.75} />
                    </button>
                  </div>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
