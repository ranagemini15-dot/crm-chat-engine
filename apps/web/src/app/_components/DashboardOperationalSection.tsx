import Link from 'next/link';
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  Clock,
  Headphones,
  MessageSquare,
} from 'lucide-react';
import { CardSectionHeader } from '@/components/AnalyticsCharts';
import { fetchDashboardOperationsServer } from '../dashboard-server';
import { formatMinutesLabel, type DashboardFilterParams } from '../dashboard-types';
import { DashboardEmptyState } from './DashboardInteractiveParts';
import { DashboardOperationalSkeleton } from './DashboardSkeletons';

function formatRoleLabel(role: string): string {
  switch (role.toLowerCase()) {
    case 'owner':
      return 'Owner';
    case 'admin':
      return 'Admin';
    case 'super_admin':
      return 'Super Admin';
    case 'supervisor':
      return 'Supervisor';
    default:
      return 'Agen';
  }
}

function getInitials(fullName: string): string {
  const parts = fullName.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'AG';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
}

export async function DashboardOperationalSection({ filter }: { filter: DashboardFilterParams }) {
  const res = await fetchDashboardOperationsServer(filter);

  if (!res.ok) {
    if (res.unauthorized) {
      return <DashboardOperationalSkeleton />;
    }
    return (
      <div className="flex items-start gap-3 rounded-xl border border-amber-200/80 bg-amber-50/70 p-4 text-sm text-amber-800">
        <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" strokeWidth={1.75} />
        <div>
          <p className="font-semibold">Status tim &amp; SLA belum dapat dimuat</p>
          <p className="mt-0.5 text-xs text-amber-700">{res.error}</p>
        </div>
      </div>
    );
  }

  const data = res.data;
  const maxLoad = Math.max(10, ...data.agents.map((a) => a.activeChats));

  return (
    <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
      {/* Live Agent Availability */}
      <div className="flex flex-col overflow-hidden rounded-xl border border-slate-200/80 bg-white shadow-[0_1px_2px_rgba(15,23,42,0.04)] lg:col-span-6">
        <CardSectionHeader
          title="Ketersediaan Agen (Live)"
          subtitle="Status online/offline & beban chat aktif masing-masing"
          right={
            <div className="flex items-center gap-1.5">
              <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-700 ring-1 ring-emerald-600/15 tabular-nums">
                <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-emerald-500" />
                {data.summary.onlineAgents} Online
              </span>
              <span className="inline-flex items-center gap-1.5 rounded-full bg-slate-100 px-2.5 py-0.5 text-[11px] font-semibold text-slate-600 ring-1 ring-slate-200/80 tabular-nums">
                {data.summary.offlineAgents} Offline
              </span>
            </div>
          }
        />

        <div className="flex-1 p-4">
          {data.agents.length === 0 ? (
            <DashboardEmptyState
              iconName="users"
              title="Belum Ada Agen Terdaftar"
              description="Tambahkan anggota tim admin atau CS agar beban chat aktif dapat dipantau di sini."
              actionLabel="Kelola User"
              actionHref="/users"
            />
          ) : (
            <div className="max-h-80 divide-y divide-slate-100 overflow-y-auto pr-1">
              {data.agents.map((agent) => {
                const isOnline = agent.onlineStatus === 'online';
                const loadPct = Math.min(100, Math.round((agent.activeChats / maxLoad) * 100));
                const loadBarColor =
                  agent.activeChats >= 15
                    ? 'bg-rose-500'
                    : agent.activeChats >= 8
                      ? 'bg-amber-500'
                      : 'bg-primary';

                return (
                  <div
                    key={agent.id}
                    className="flex items-center justify-between gap-3 py-3 first:pt-1 last:pb-1"
                  >
                    <div className="flex min-w-0 items-center gap-3">
                      <div className="relative shrink-0">
                        <div className="flex h-9 w-9 items-center justify-center rounded-full bg-slate-100 text-xs font-bold text-slate-700 ring-1 ring-slate-200/80">
                          {getInitials(agent.fullName)}
                        </div>
                        <span
                          className={`absolute -bottom-0.5 -right-0.5 h-3 w-3 rounded-full ring-2 ring-white ${
                            isOnline ? 'bg-emerald-500' : 'bg-slate-300'
                          }`}
                        />
                      </div>

                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <p className="truncate text-sm font-semibold text-slate-900">
                            {agent.fullName}
                          </p>
                          <span className="shrink-0 rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-medium text-slate-600">
                            {formatRoleLabel(agent.role)}
                          </span>
                        </div>
                        <div className="mt-0.5 flex items-center gap-2 text-[11px] text-slate-500">
                          <span className={isOnline ? 'font-medium text-emerald-700' : ''}>
                            {isOnline ? 'Online' : 'Offline'}
                          </span>
                          <span>•</span>
                          <span className="tabular-nums">
                            {agent.resolvedToday} selesai hari ini
                          </span>
                        </div>
                      </div>
                    </div>

                    <div className="flex shrink-0 flex-col items-end gap-1">
                      <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-800 tabular-nums">
                        <Headphones className="h-3.5 w-3.5 text-slate-400" strokeWidth={1.75} />
                        {agent.activeChats} chat
                      </div>
                      <div className="h-1.5 w-20 overflow-hidden rounded-full bg-slate-100">
                        <div
                          className={`h-full rounded-full transition-all ${loadBarColor}`}
                          style={{ width: `${agent.activeChats > 0 ? Math.max(8, loadPct) : 0}%` }}
                        />
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        <div className="flex items-center justify-between border-t border-slate-100 bg-slate-50/50 px-5 py-2.5 text-[11px] text-slate-600">
          <span className="tabular-nums">
            Total beban aktif:{' '}
            <strong className="font-semibold text-slate-900">
              {data.summary.totalActiveLoad} chat
            </strong>{' '}
            • Unassigned:{' '}
            <strong className="font-semibold text-amber-700">
              {data.summary.unassignedChats}
            </strong>
          </span>
          <Link href="/inbox" className="font-semibold text-primary hover:underline">
            Buka Antrean →
          </Link>
        </div>
      </div>

      {/* SLA Alert Monitor */}
      <div className="flex flex-col overflow-hidden rounded-xl border border-slate-200/80 bg-white shadow-[0_1px_2px_rgba(15,23,42,0.04)] lg:col-span-6">
        <CardSectionHeader
          title="Peringatan SLA Respons"
          subtitle={`Target respons pertama: ${data.slaAlerts.frtTargetMinutes} menit`}
          right={
            <div className="flex items-center gap-1.5">
              <span
                className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[11px] font-semibold tabular-nums ${
                  data.slaAlerts.breachedCount > 0
                    ? 'bg-rose-50 text-rose-700 ring-1 ring-rose-600/15'
                    : 'bg-slate-100 text-slate-500 ring-1 ring-slate-200/80'
                }`}
              >
                <span
                  className={`h-1.5 w-1.5 rounded-full ${
                    data.slaAlerts.breachedCount > 0 ? 'bg-rose-500' : 'bg-slate-400'
                  }`}
                />
                {data.slaAlerts.breachedCount} Lewat
              </span>
              <span
                className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[11px] font-semibold tabular-nums ${
                  data.slaAlerts.atRiskCount > 0
                    ? 'bg-amber-50 text-amber-700 ring-1 ring-amber-600/15'
                    : 'bg-slate-100 text-slate-500 ring-1 ring-slate-200/80'
                }`}
              >
                {data.slaAlerts.atRiskCount} Mendekati
              </span>
            </div>
          }
        />

        <div className="flex-1 p-4">
          {data.slaAlerts.items.length === 0 ? (
            <div className="flex h-full min-h-[200px] flex-col items-center justify-center rounded-xl border border-dashed border-emerald-200 bg-emerald-50/40 px-6 py-8 text-center">
              <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-emerald-100 text-emerald-700">
                <CheckCircle2 className="h-5 w-5" strokeWidth={1.75} />
              </div>
              <h4 className="mt-3 text-sm font-semibold text-slate-900">
                Semua Tiket Dalam Batas SLA
              </h4>
              <p className="mt-1 max-w-xs text-xs text-slate-600">
                Tidak ada percakapan aktif yang melewati atau mendekati batas waktu respons{' '}
                {data.slaAlerts.frtTargetMinutes} menit saat ini.
              </p>
            </div>
          ) : (
            <div className="max-h-80 divide-y divide-slate-100 overflow-y-auto pr-1">
              {data.slaAlerts.items.map((item) => {
                const isBreached = item.severity === 'breached';
                return (
                  <div
                    key={item.conversationId}
                    className="flex flex-wrap items-center justify-between gap-3 py-3 first:pt-1 last:pb-1"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span
                          className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                            isBreached
                              ? 'bg-rose-50 text-rose-700 ring-1 ring-rose-600/15'
                              : 'bg-amber-50 text-amber-700 ring-1 ring-amber-600/15'
                          }`}
                        >
                          <span
                            className={`h-1.5 w-1.5 rounded-full ${
                              isBreached ? 'bg-rose-500' : 'bg-amber-500'
                            }`}
                          />
                          {isBreached ? 'Melewati SLA' : 'Mendekati Batas'}
                        </span>
                        <span className="truncate text-sm font-semibold text-slate-900">
                          {item.contactName}
                        </span>
                      </div>

                      <div className="mt-1 flex flex-wrap items-center gap-2 text-[11px] text-slate-500">
                        <span className="inline-flex items-center gap-1">
                          <MessageSquare className="h-3 w-3" strokeWidth={1.75} />
                          {item.channelName}
                        </span>
                        <span>•</span>
                        <span>
                          {item.assignedAgentName
                            ? `Agen: ${item.assignedAgentName}`
                            : 'Belum ditugaskan'}
                        </span>
                        <span>•</span>
                        <span
                          className={`inline-flex items-center gap-1 font-medium tabular-nums ${
                            isBreached ? 'text-rose-700' : 'text-amber-700'
                          }`}
                        >
                          <Clock className="h-3 w-3" strokeWidth={1.75} />
                          Menunggu {formatMinutesLabel(item.elapsedMinutes)}
                        </span>
                      </div>
                    </div>

                    <Link
                      href={`/inbox?conversationId=${encodeURIComponent(item.conversationId)}`}
                      className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-primary px-3 py-1.5 text-xs font-semibold text-primary-foreground transition hover:bg-primary-hover"
                    >
                      Buka Chat
                      <ArrowRight className="h-3 w-3" strokeWidth={1.75} />
                    </Link>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        <div className="flex items-center justify-between border-t border-slate-100 bg-slate-50/50 px-5 py-2.5 text-[11px] text-slate-600">
          <span className="tabular-nums">
            Peringatan muncul sejak tunggu {data.slaAlerts.atRiskThresholdMinutes} menit
          </span>
          <Link href="/reports" className="font-semibold text-primary hover:underline">
            Laporan SLA →
          </Link>
        </div>
      </div>
    </div>
  );
}
