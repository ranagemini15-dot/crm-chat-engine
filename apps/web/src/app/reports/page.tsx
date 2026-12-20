'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  Award,
  BarChart3,
  Clock,
  ShieldCheck,
  TrendingUp,
} from 'lucide-react';
import { AppShell } from '@/components/AppShell';
import { EmptyState, PageHeader, SectionSkeleton } from '@/components/shared';
import { useUiFeedback } from '@/components/UiFeedback';
import { fetchReportFilters, fetchReportOverview } from './actions';
import { AgentScorecardSection } from './components/AgentScorecardSection';
import { BusinessFunnelSection } from './components/BusinessFunnelSection';
import { ExportCenterDrawer } from './components/ExportCenterDrawer';
import { ReportsFilterBar } from './components/ReportsFilterBar';
import { SlaBusinessHoursModal } from './components/SlaBusinessHoursModal';
import { SlaOverviewSection } from './components/SlaOverviewSection';
import type { ReportFilterOptions, ReportOverview, ReportQueryParams } from './types';

type ActiveTab = 'overview' | 'scorecard' | 'business';

function defaultDateInput(daysAgo: number): string {
  const d = new Date(Date.now() - daysAgo * 86_400_000);
  return d.toISOString().slice(0, 10);
}

export default function ReportsPage() {
  const { toast } = useUiFeedback();
  const [preset, setPreset] = useState<'7' | '30' | '90' | 'custom'>('30');
  const [customFrom, setCustomFrom] = useState(() => defaultDateInput(29));
  const [customTo, setCustomTo] = useState(() => defaultDateInput(0));
  const [channelId, setChannelId] = useState('');
  const [supervisorId, setSupervisorId] = useState('');
  const [activeTab, setActiveTab] = useState<ActiveTab>('overview');

  const [filters, setFilters] = useState<ReportFilterOptions | null>(null);
  const [data, setData] = useState<ReportOverview | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [slaModalOpen, setSlaModalOpen] = useState(false);
  const [exportDrawerOpen, setExportDrawerOpen] = useState(false);

  const queryParams = useMemo<ReportQueryParams>(() => {
    const base: ReportQueryParams = {
      channelId: channelId || undefined,
      supervisorId: supervisorId || undefined,
    };
    if (preset === 'custom') {
      base.from = customFrom;
      base.to = customTo;
    } else {
      base.days = Number(preset);
    }
    return base;
  }, [preset, customFrom, customTo, channelId, supervisorId]);

  const loadData = useCallback(
    async (opts?: { refresh?: boolean }) => {
      if (opts?.refresh) {
        setRefreshing(true);
      } else {
        setLoading(true);
      }
      setErrorMsg(null);

      try {
        const res = await fetchReportOverview({
          ...queryParams,
          refresh: opts?.refresh,
        });
        setData(res);
        if (res.accessScope.scope === 'self' && activeTab === 'business') {
          setActiveTab('overview');
        }
      } catch (err) {
        const msg =
          err instanceof Error
            ? err.message
            : 'Tidak dapat memuat laporan saat ini. Silakan coba beberapa saat lagi.';
        setErrorMsg(msg);
        if (opts?.refresh) {
          toast(msg, 'error');
        }
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [queryParams, activeTab, toast],
  );

  useEffect(() => {
    fetchReportFilters()
      .then((res) => setFilters(res))
      .catch(() => undefined);
  }, []);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const canViewBusiness = Boolean(
    data?.accessScope.canViewBusiness ?? filters?.accessScope.canViewBusiness ?? true,
  );
  const scopeKind = data?.accessScope.scope ?? filters?.accessScope.scope ?? 'tenant';

  return (
    <AppShell title="Analisa Bisnis & SLA">
      <div className="space-y-6">
        <PageHeader
          title="Analisa Bisnis, SLA & Agent Scorecard"
          description="Pantau kepatuhan SLA berbasis jam operasional, kinerja tim CS, funnel CTWA ke order Commerce/SYSPRO, dan performa Broadcast."
          icon={BarChart3}
        />

        {/* Role Scope Info Banner for Supervisor / Agent */}
        {scopeKind !== 'tenant' && (
          <div className="flex items-center gap-2.5 rounded-xl border border-sky-200/80 bg-sky-50/70 px-4 py-2.5 text-xs text-sky-900">
            <ShieldCheck className="h-4 w-4 shrink-0 text-sky-600" strokeWidth={1.75} />
            {scopeKind === 'team' ? (
              <span>
                Menampilkan laporan <strong>Tim Anda</strong> ({data?.accessScope.teamSize ?? 1} anggota tim).
                Pengaturan jam kerja SLA hanya dapat diubah oleh Admin atau Pemilik workspace.
              </span>
            ) : (
              <span>
                Menampilkan <strong>Scorecard & SLA Pribadi Anda</strong>. Data finansial perusahaan dan kinerja agen lain disembunyikan sesuai hak akses akun.
              </span>
            )}
          </div>
        )}

        {/* Filter Bar */}
        <ReportsFilterBar
          preset={preset}
          onPresetChange={setPreset}
          customFrom={customFrom}
          customTo={customTo}
          onCustomFromChange={setCustomFrom}
          onCustomToChange={setCustomTo}
          channelId={channelId}
          onChannelChange={setChannelId}
          supervisorId={supervisorId}
          onSupervisorChange={setSupervisorId}
          filters={filters}
          overview={data}
          refreshing={refreshing}
          onRefresh={() => void loadData({ refresh: true })}
          onOpenSlaConfig={() => setSlaModalOpen(true)}
          onOpenExport={() => setExportDrawerOpen(true)}
        />

        {/* Section Tabs */}
        <div className="flex flex-wrap items-center gap-1.5 border-b border-slate-200/80">
          {(
            [
              { id: 'overview', label: 'Ringkasan & SLA', icon: Clock, show: true },
              {
                id: 'scorecard',
                label: scopeKind === 'self' ? 'Scorecard Saya' : 'Agent Scorecard',
                icon: Award,
                show: true,
              },
              {
                id: 'business',
                label: 'Analisa Bisnis & Funnel',
                icon: TrendingUp,
                show: canViewBusiness,
              },
            ] as const
          )
            .filter((t) => t.show)
            .map((tab) => {
              const Icon = tab.icon;
              const isActive = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setActiveTab(tab.id)}
                  className={`inline-flex items-center gap-2 border-b-2 px-4 py-2.5 text-xs font-semibold transition ${
                    isActive
                      ? 'border-primary text-primary'
                      : 'border-transparent text-slate-500 hover:border-slate-300 hover:text-slate-800'
                  }`}
                >
                  <Icon className="h-4 w-4" strokeWidth={1.75} />
                  {tab.label}
                </button>
              );
            })}
        </div>

        {/* Main Content Area */}
        {loading && !data ? (
          <div className="space-y-6">
            <SectionSkeleton variant="cards" rows={4} />
            <SectionSkeleton variant="table" rows={5} />
          </div>
        ) : errorMsg && !data ? (
          <div className="rounded-xl border border-slate-200/80 bg-white p-8 shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
            <EmptyState
              icon={AlertCircle}
              title="Gagal Memuat Laporan"
              description={errorMsg}
              actionLabel="Coba Lagi"
              onAction={() => void loadData()}
            />
          </div>
        ) : data ? (
          <div className={refreshing ? 'opacity-75 transition-opacity' : ''}>
            {activeTab === 'overview' && <SlaOverviewSection data={data} />}
            {activeTab === 'scorecard' && (
              <AgentScorecardSection
                agents={data.agentScorecard}
                queryParams={queryParams}
                isSelfScope={scopeKind === 'self'}
              />
            )}
            {activeTab === 'business' && canViewBusiness && (
              <BusinessFunnelSection data={data} />
            )}
          </div>
        ) : null}
      </div>

      <SlaBusinessHoursModal
        open={slaModalOpen}
        onClose={() => setSlaModalOpen(false)}
        onSaved={() => void loadData({ refresh: true })}
      />

      <ExportCenterDrawer
        open={exportDrawerOpen}
        onOpenChange={setExportDrawerOpen}
        queryParams={queryParams}
        canViewBusiness={canViewBusiness}
      />
    </AppShell>
  );
}
