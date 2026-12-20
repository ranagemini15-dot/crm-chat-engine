import { Suspense } from 'react';
import { DashboardAnalyticsSection } from './_components/DashboardAnalyticsSection';
import { DashboardKpiSection } from './_components/DashboardKpiSection';
import { DashboardOperationalSection } from './_components/DashboardOperationalSection';
import { DashboardShellClient } from './_components/DashboardShellClient';
import {
  DashboardAnalyticsSkeleton,
  DashboardKpiSkeleton,
  DashboardOperationalSkeleton,
} from './_components/DashboardSkeletons';
import { getDashboardServerSession } from './dashboard-server';
import { normalizeChannelId, normalizeDashboardRange } from './dashboard-types';

export const dynamic = 'force-dynamic';

export default async function DashboardPage({
  searchParams,
}: {
  searchParams: Promise<{ range?: string; channelId?: string }>;
}) {
  const [sp, session] = await Promise.all([searchParams, getDashboardServerSession()]);

  const filter = {
    range: normalizeDashboardRange(sp.range),
    channelId: normalizeChannelId(sp.channelId),
  };
  const filterKey = `${filter.range}:${filter.channelId ?? 'all'}`;

  return (
    <DashboardShellClient role={session?.role ?? 'agent'} needsSync={!session}>
      {/* Section 1: Filter Bar, KPI Eksekutif (RBAC) & Status AI Bots */}
      <Suspense key={`kpi-${filterKey}`} fallback={<DashboardKpiSkeleton />}>
        <DashboardKpiSection filter={filter} />
      </Suspense>

      {/* Section 2: Operasional Tim — Live Agent Availability & SLA Alert */}
      <Suspense key={`ops-${filterKey}`} fallback={<DashboardOperationalSkeleton />}>
        <DashboardOperationalSection filter={filter} />
      </Suspense>

      {/* Section 3: Grafik Broadcast, AI Donut, Commerce/SYSPRO, Status WA & Riwayat */}
      <Suspense key={`anl-${filterKey}`} fallback={<DashboardAnalyticsSkeleton />}>
        <DashboardAnalyticsSection filter={filter} />
      </Suspense>
    </DashboardShellClient>
  );
}
