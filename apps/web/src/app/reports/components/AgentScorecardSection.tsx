'use client';

import { useState } from 'react';
import Link from 'next/link';
import {
  AlertTriangle,
  Award,
  ExternalLink,
  Star,
} from 'lucide-react';
import { CardSectionHeader } from '@/components/AnalyticsCharts';
import {
  DataTable,
  DetailDrawer,
  EmptyState,
  SectionSkeleton,
  StatusBadge,
  type DataTableColumn,
} from '@/components/shared';
import { useUiFeedback } from '@/components/UiFeedback';
import { fetchAgentDetail, formatMinutesHuman } from '../actions';
import type { AgentDetailReport, AgentScorecardRow, ReportQueryParams } from '../types';

const ROLE_LABEL: Record<string, string> = {
  owner: 'Pemilik',
  admin: 'Admin',
  supervisor: 'Supervisor',
  agent: 'Agen CS',
};

export function AgentScorecardSection({
  agents,
  queryParams,
  isSelfScope = false,
}: {
  agents: AgentScorecardRow[];
  queryParams: ReportQueryParams;
  isSelfScope?: boolean;
}) {
  const { toast } = useUiFeedback();
  const [onlineFilter, setOnlineFilter] = useState<'all' | 'online' | 'offline'>('all');
  const [selectedAgent, setSelectedAgent] = useState<AgentScorecardRow | null>(null);
  const [detail, setDetail] = useState<AgentDetailReport | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);

  const visibleAgents = agents.filter((a) => {
    if (onlineFilter === 'online') return a.onlineStatus === 'online';
    if (onlineFilter === 'offline') return a.onlineStatus === 'offline';
    return true;
  });

  async function openDetail(agent: AgentScorecardRow) {
    setSelectedAgent(agent);
    setDetail(null);
    setDetailLoading(true);
    try {
      const res = await fetchAgentDetail(agent.id, queryParams);
      setDetail(res);
    } catch (err) {
      toast(
        err instanceof Error ? err.message : 'Gagal memuat detail kinerja agen.',
        'error',
      );
      setSelectedAgent(null);
    } finally {
      setDetailLoading(false);
    }
  }

  const columns: DataTableColumn<AgentScorecardRow>[] = [
    {
      key: 'agent',
      header: 'Nama Agen & Status',
      render: (a) => (
        <div className="flex items-center gap-2.5">
          <span
            className={`h-2.5 w-2.5 shrink-0 rounded-full ${
              a.onlineStatus === 'online'
                ? 'bg-emerald-500 ring-2 ring-emerald-500/20'
                : 'bg-slate-300'
            }`}
            title={a.onlineStatus === 'online' ? 'Sedang aktif di Inbox' : 'Offline'}
          />
          <div className="min-w-0">
            <div className="truncate font-semibold text-slate-900">{a.fullName}</div>
            <div className="text-[11px] text-slate-500">
              {ROLE_LABEL[a.role] ?? a.role}
              {a.supervisorName ? ` • SPV: ${a.supervisorName}` : ''}
              {' • '}
              <span className={a.onlineStatus === 'online' ? 'text-emerald-700 font-medium' : ''}>
                {a.onlineStatus === 'online' ? 'Online' : 'Offline'}
              </span>
            </div>
          </div>
        </div>
      ),
    },
    {
      key: 'tickets',
      header: 'Tiket (Tangani / Selesai / Aktif)',
      align: 'center',
      render: (a) => (
        <div className="text-xs tabular-nums">
          <span className="font-semibold text-slate-900">{a.assignedCount}</span>
          <span className="text-slate-400"> / </span>
          <span className="font-semibold text-emerald-700">{a.resolvedCount}</span>
          <span className="text-slate-400"> / </span>
          <span className={a.openCount > 0 ? 'font-medium text-amber-700' : 'text-slate-500'}>
            {a.openCount}
          </span>
        </div>
      ),
    },
    {
      key: 'resolution',
      header: 'Resolusi',
      align: 'center',
      render: (a) => (
        <StatusBadge
          tone={a.resolutionRate >= 80 ? 'emerald' : a.resolutionRate >= 50 ? 'amber' : 'slate'}
          dot={false}
          className="tabular-nums"
        >
          {a.resolutionRate}%
        </StatusBadge>
      ),
    },
    {
      key: 'speed',
      header: 'FRT / ART (Jam Kerja)',
      align: 'center',
      render: (a) => (
        <div className="text-xs tabular-nums">
          <div className="font-semibold text-slate-900">
            {formatMinutesHuman(a.avgHumanFrtMinutes)}
          </div>
          <div className="text-[11px] text-slate-500">
            ART: {formatMinutesHuman(a.avgArtMinutes)}
          </div>
        </div>
      ),
    },
    {
      key: 'resolutionTime',
      header: 'Waktu Selesai',
      align: 'center',
      render: (a) => (
        <span className="text-xs font-medium text-slate-700 tabular-nums">
          {formatMinutesHuman(a.avgResolutionMinutes)}
        </span>
      ),
    },
    {
      key: 'sla',
      header: 'Pelanggaran SLA',
      align: 'center',
      render: (a) => (
        <StatusBadge
          tone={
            a.slaBreachRatePct === 0
              ? 'emerald'
              : a.slaBreachRatePct <= 20
                ? 'amber'
                : 'rose'
          }
          dot={false}
          className="tabular-nums"
        >
          {a.slaBreachCount} ({a.slaBreachRatePct}%)
        </StatusBadge>
      ),
    },
    {
      key: 'csat',
      header: 'CSAT',
      align: 'center',
      render: (a) =>
        a.csatCount > 0 ? (
          <div className="inline-flex items-center gap-1 text-xs font-semibold text-slate-900 tabular-nums">
            <Star className="h-3.5 w-3.5 fill-amber-400 text-amber-400" strokeWidth={1.75} />
            {a.csatAvg}
            <span className="font-normal text-slate-400">({a.csatCount})</span>
          </div>
        ) : (
          <span className="text-xs text-slate-400">-</span>
        ),
    },
    {
      key: 'action',
      header: 'Aksi',
      align: 'right',
      render: (a) => (
        <button
          type="button"
          onClick={() => openDetail(a)}
          className="inline-flex h-8 items-center rounded-lg border border-slate-200/80 bg-white px-2.5 text-xs font-semibold text-slate-700 transition hover:border-primary hover:text-primary"
        >
          Detail
        </button>
      ),
    },
  ];

  const onlineCount = agents.filter((a) => a.onlineStatus === 'online').length;

  return (
    <>
      <div className="overflow-hidden rounded-xl border border-slate-200/80 bg-white shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
        <CardSectionHeader
          title={isSelfScope ? 'Scorecard Kinerja Saya' : 'Agent Scorecard & SLA Tim'}
          subtitle="Kecepatan respons berbasis jam operasional, rasio penyelesaian, pelanggaran SLA, CSAT, dan status aktif"
          right={
            <div className="flex items-center gap-2">
              <StatusBadge tone="emerald" dot pulse={onlineCount > 0} className="tabular-nums">
                {onlineCount} Online
              </StatusBadge>
              <Award className="h-5 w-5 text-amber-500" strokeWidth={1.75} />
            </div>
          }
        />

        <div className="p-5">
          <DataTable
            data={visibleAgents}
            columns={columns}
            rowKey={(a) => a.id}
            searchable={!isSelfScope}
            searchPlaceholder="Cari nama agen atau supervisor..."
            searchFilter={(a, q) =>
              a.fullName.toLowerCase().includes(q) ||
              (a.supervisorName ?? '').toLowerCase().includes(q)
            }
            pageSize={10}
            emptyTitle="Belum Ada Data Agen"
            emptyDescription="Scorecard akan terisi setelah ada tiket atau percakapan yang ditangani pada periode ini."
            toolbarRight={
              !isSelfScope ? (
                <div className="inline-flex rounded-lg border border-slate-200/80 bg-slate-50 p-0.5 text-[11px]">
                  {(
                    [
                      { id: 'all', label: 'Semua' },
                      { id: 'online', label: 'Online' },
                      { id: 'offline', label: 'Offline' },
                    ] as const
                  ).map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => setOnlineFilter(opt.id)}
                      className={`rounded-md px-2.5 py-1 font-semibold transition ${
                        onlineFilter === opt.id
                          ? 'bg-primary text-primary-foreground'
                          : 'text-slate-600 hover:bg-white'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              ) : undefined
            }
          />
        </div>
      </div>

      {/* Drill-down Detail Drawer */}
      <DetailDrawer
        open={Boolean(selectedAgent)}
        onOpenChange={(open) => {
          if (!open) {
            setSelectedAgent(null);
            setDetail(null);
          }
        }}
        title={selectedAgent?.fullName ?? 'Detail Agen'}
        description={
          selectedAgent
            ? `${ROLE_LABEL[selectedAgent.role] ?? selectedAgent.role} • ${
                selectedAgent.onlineStatus === 'online' ? 'Online sekarang' : 'Offline'
              }`
            : undefined
        }
        className="sm:max-w-xl"
      >
        {detailLoading || !detail ? (
          <SectionSkeleton variant="list" rows={5} />
        ) : (
          <div className="space-y-6">
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
              <div className="rounded-xl border border-slate-200/80 bg-slate-50/70 p-3">
                <div className="text-[11px] text-slate-500">Tiket Selesai / Tangani</div>
                <div className="mt-1 font-heading text-base font-bold text-slate-900 tabular-nums">
                  {detail.summary.resolvedCount} / {detail.summary.assignedCount}
                </div>
              </div>
              <div className="rounded-xl border border-slate-200/80 bg-slate-50/70 p-3">
                <div className="text-[11px] text-slate-500">FRT Rata-Rata</div>
                <div className="mt-1 font-heading text-base font-bold text-sky-700 tabular-nums">
                  {formatMinutesHuman(detail.summary.avgHumanFrtMinutes)}
                </div>
              </div>
              <div className="rounded-xl border border-slate-200/80 bg-slate-50/70 p-3">
                <div className="text-[11px] text-slate-500">Kepatuhan SLA</div>
                <div className="mt-1 font-heading text-base font-bold text-emerald-700 tabular-nums">
                  {detail.summary.slaCompliancePct}%
                </div>
              </div>
              <div className="rounded-xl border border-slate-200/80 bg-slate-50/70 p-3">
                <div className="text-[11px] text-slate-500">ART Rata-Rata</div>
                <div className="mt-1 font-heading text-base font-bold text-slate-900 tabular-nums">
                  {formatMinutesHuman(detail.summary.avgArtMinutes)}
                </div>
              </div>
              <div className="rounded-xl border border-slate-200/80 bg-slate-50/70 p-3">
                <div className="text-[11px] text-slate-500">Waktu Selesai</div>
                <div className="mt-1 font-heading text-base font-bold text-slate-900 tabular-nums">
                  {formatMinutesHuman(detail.summary.avgResolutionMinutes)}
                </div>
              </div>
              <div className="rounded-xl border border-slate-200/80 bg-slate-50/70 p-3">
                <div className="text-[11px] text-slate-500">CSAT Rata-Rata</div>
                <div className="mt-1 font-heading text-base font-bold text-amber-600 tabular-nums">
                  {detail.summary.csatCount > 0
                    ? `${detail.summary.csatAvg} / 5 (${detail.summary.csatCount})`
                    : '-'}
                </div>
              </div>
            </div>

            {/* Breached SLA tickets */}
            <div className="space-y-2.5">
              <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wide text-slate-500">
                <AlertTriangle className="h-3.5 w-3.5 text-rose-500" strokeWidth={1.75} />
                Tiket Melanggar SLA ({detail.breachedTickets.length})
              </div>
              {detail.breachedTickets.length === 0 ? (
                <EmptyState
                  icon={Award}
                  title="Tidak Ada Pelanggaran SLA"
                  description="Seluruh percakapan agen ini pada periode terpilih ditangani sesuai target jam kerja."
                />
              ) : (
                <div className="space-y-2">
                  {detail.breachedTickets.map((t) => (
                    <div
                      key={t.conversationId}
                      className="flex items-center justify-between gap-3 rounded-lg border border-rose-200/70 bg-rose-50/40 p-3"
                    >
                      <div className="min-w-0">
                        <div className="truncate text-sm font-semibold text-slate-900">
                          {t.contactName}
                        </div>
                        <div className="text-[11px] text-slate-600 tabular-nums">
                          {t.channelName} • FRT {formatMinutesHuman(t.frtMinutes)} (target ≤{' '}
                          {t.targetMinutes} mnt)
                        </div>
                      </div>
                      <Link
                        href={`/inbox?conversationId=${t.conversationId}`}
                        className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-[11px] font-semibold text-slate-700 hover:border-primary hover:text-primary"
                      >
                        Buka Chat
                        <ExternalLink className="h-3 w-3" strokeWidth={1.75} />
                      </Link>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* CSAT reviews */}
            <div className="space-y-2.5">
              <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wide text-slate-500">
                <Star className="h-3.5 w-3.5 text-amber-500" strokeWidth={1.75} />
                Ulasan Kepuasan Pelanggan ({detail.csatReviews.length})
              </div>
              {detail.csatReviews.length === 0 ? (
                <p className="rounded-lg border border-dashed border-slate-200 p-4 text-center text-xs text-slate-500">
                  Belum ada penilaian CSAT untuk agen ini pada periode terpilih.
                </p>
              ) : (
                <div className="space-y-2">
                  {detail.csatReviews.map((r) => (
                    <div
                      key={r.conversationId}
                      className="rounded-lg border border-slate-200/80 bg-white p-3"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-semibold text-slate-900">
                          {r.contactName}
                        </span>
                        <StatusBadge tone={r.score >= 4 ? 'emerald' : r.score === 3 ? 'amber' : 'rose'} dot={false}>
                          {r.score} / 5
                        </StatusBadge>
                      </div>
                      {r.comment && (
                        <p className="mt-1.5 text-xs text-slate-600">{r.comment}</p>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}
      </DetailDrawer>
    </>
  );
}
