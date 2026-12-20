'use client';

import * as React from 'react';
import {
  AlertTriangle,
  Bot,
  CheckCircle2,
  Database,
  KeyRound,
  Loader2,
  RefreshCw,
  Search,
  SlidersHorizontal,
  X,
} from 'lucide-react';

export interface ErpIntegrationItem {
  id: string;
  tenantId: string;
  tenantName: string;
  tenantShortId: string;
  provider: string;
  baseUrlOrigin: string | null;
  tenantCode: string | null;
  hasApiKey: boolean;
  isActive: boolean;
  lastSyncAt: string | null;
  lastHealthStatus: string | null;
  updatedAt: string;
}

export interface ExternalApiTenantStat {
  tenantId: string;
  tenantName: string;
  tenantShortId: string;
  total24h: number;
  failed24h: number;
  total7d: number;
  failed7d: number;
  errorRate24h: number;
  lastRequestAt: string | null;
  lastErrorAt: string | null;
}

export interface ExternalApiErrorItem {
  id: string;
  tenantId: string;
  tenantName: string;
  tenantShortId: string;
  endpoint: string;
  status: string;
  errorMessage: string;
  createdAt: string;
}

export interface ErpHubPayload {
  checkedAt: string;
  summary: {
    totalIntegrations: number;
    activeIntegrations: number;
    healthyIntegrations: number;
    unhealthyIntegrations: number;
    externalApiTotal24h: number;
    externalApiFailed24h: number;
    externalApiTotal7d: number;
    externalApiFailed7d: number;
  };
  integrations: ErpIntegrationItem[];
  apiUsageByTenant: ExternalApiTenantStat[];
  recentErrors: ExternalApiErrorItem[];
}

export interface AiGovernanceTenantItem {
  tenantId: string;
  tenantName: string;
  tenantShortId: string;
  planCode: string | null;
  isActive: boolean;
  hasProfile: boolean;
  advisorEnabled: boolean;
  botDirectiveMode: string | null;
  morningBriefingTime: string | null;
  nightlyAnalysisTime: string | null;
  lastAnalyzedAt: string | null;
  hasTenantByok: boolean;
  activeByokKeyCount: number;
  hasBotByok: boolean;
  activeBotsCount: number;
  botModels: string[];
  tokensUsed: number;
  tokenLimit: number;
  tokenUsedPct: number;
  advisorTokensUsed: number;
  advisorTokenCap: number | null;
  isLowToken: boolean;
  isExhausted: boolean;
  recs7d: number;
  recsPending: number;
  briefingsSent7d: number;
  briefingsFailed7d: number;
  directivesPending: number;
  partnerOffers7d: number;
}

export interface AiGovernancePayload {
  monthKey: string;
  checkedAt: string;
  summary: {
    totalUsedTokens: number;
    totalLimitTokens: number;
    totalAdvisorUsedTokens: number;
    byokTenantsCount: number;
    advisorEnabledCount: number;
    lowQuotaTenantsCount: number;
    exhaustedTenantsCount: number;
    briefingsSent7d: number;
    briefingsFailed7d: number;
    recsPendingCount: number;
  };
  tenants: AiGovernanceTenantItem[];
}

interface ErpAiHubTabProps {
  loadErpHub: () => Promise<ErpHubPayload>;
  loadAiGovernance: () => Promise<AiGovernancePayload>;
  onUpdateAdvisor: (
    tenantId: string,
    patch: { advisorEnabled?: boolean; monthlyAdvisorTokenCap?: number | null },
  ) => Promise<void>;
}

const numFmt = new Intl.NumberFormat('id-ID');

function formatDateTime(iso: string | null): string {
  if (!iso) return '-';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '-';
  return new Intl.DateTimeFormat('id-ID', {
    dateStyle: 'short',
    timeStyle: 'short',
  }).format(d);
}

function getHealthBadge(status: string | null): { label: string; className: string } {
  const s = (status ?? '').trim().toLowerCase();
  if (!s) {
    return {
      label: 'Belum dicek',
      className: 'border-border bg-muted text-muted-foreground',
    };
  }
  if (s === 'healthy' || s === 'ok' || s === 'up' || s === 'connected') {
    return {
      label: status ?? 'OK',
      className: 'border-emerald-500/25 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300',
    };
  }
  if (s === 'degraded' || s === 'warning') {
    return {
      label: status ?? 'Degraded',
      className: 'border-amber-500/25 bg-amber-500/10 text-amber-700 dark:text-amber-300',
    };
  }
  return {
    label: status ?? 'Error',
    className: 'border-rose-500/25 bg-rose-500/10 text-rose-700 dark:text-rose-300',
  };
}

export function ErpAiHubTab({
  loadErpHub,
  loadAiGovernance,
  onUpdateAdvisor,
}: ErpAiHubTabProps) {
  const [section, setSection] = React.useState<'erp' | 'ai'>('erp');
  const [erpData, setErpData] = React.useState<ErpHubPayload | null>(null);
  const [aiData, setAiData] = React.useState<AiGovernancePayload | null>(null);
  const [loading, setLoading] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [search, setSearch] = React.useState('');
  const [busyTenantId, setBusyTenantId] = React.useState<string | null>(null);
  const [selectedError, setSelectedError] = React.useState<ExternalApiErrorItem | null>(null);
  const [editingAdvisor, setEditingAdvisor] = React.useState<AiGovernanceTenantItem | null>(null);
  const [capInput, setCapInput] = React.useState('');
  const [capError, setCapError] = React.useState<string | null>(null);

  const refresh = React.useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [erpRes, aiRes] = await Promise.all([loadErpHub(), loadAiGovernance()]);
      setErpData(erpRes);
      setAiData(aiRes);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal memuat data ERP & AI Hub.');
    } finally {
      setLoading(false);
    }
  }, [loadErpHub, loadAiGovernance]);

  React.useEffect(() => {
    void refresh();
  }, [refresh]);

  const query = search.trim().toLowerCase();

  const filteredIntegrations = React.useMemo(() => {
    const rows = erpData?.integrations ?? [];
    if (!query) return rows;
    return rows.filter(
      (r) =>
        r.tenantName.toLowerCase().includes(query) ||
        r.tenantShortId.toLowerCase().includes(query) ||
        r.provider.toLowerCase().includes(query) ||
        (r.tenantCode ?? '').toLowerCase().includes(query) ||
        (r.baseUrlOrigin ?? '').toLowerCase().includes(query),
    );
  }, [erpData, query]);

  const filteredApiStats = React.useMemo(() => {
    const rows = erpData?.apiUsageByTenant ?? [];
    if (!query) return rows;
    return rows.filter(
      (r) =>
        r.tenantName.toLowerCase().includes(query) ||
        r.tenantShortId.toLowerCase().includes(query),
    );
  }, [erpData, query]);

  const filteredErrors = React.useMemo(() => {
    const rows = erpData?.recentErrors ?? [];
    if (!query) return rows;
    return rows.filter(
      (r) =>
        r.tenantName.toLowerCase().includes(query) ||
        r.endpoint.toLowerCase().includes(query) ||
        r.errorMessage.toLowerCase().includes(query),
    );
  }, [erpData, query]);

  const filteredAiTenants = React.useMemo(() => {
    const rows = aiData?.tenants ?? [];
    if (!query) return rows;
    return rows.filter(
      (r) =>
        r.tenantName.toLowerCase().includes(query) ||
        r.tenantShortId.toLowerCase().includes(query) ||
        (r.planCode ?? '').toLowerCase().includes(query) ||
        r.botModels.some((m) => m.toLowerCase().includes(query)),
    );
  }, [aiData, query]);

  async function handleToggleAdvisor(item: AiGovernanceTenantItem) {
    setBusyTenantId(item.tenantId);
    setError(null);
    try {
      await onUpdateAdvisor(item.tenantId, { advisorEnabled: !item.advisorEnabled });
      await refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal mengubah status AI Advisor.');
    } finally {
      setBusyTenantId(null);
    }
  }

  function openCapModal(item: AiGovernanceTenantItem) {
    setEditingAdvisor(item);
    setCapInput(item.advisorTokenCap === null ? '' : String(item.advisorTokenCap));
    setCapError(null);
  }

  async function handleSaveCap(e: React.FormEvent) {
    e.preventDefault();
    if (!editingAdvisor) return;
    const trimmed = capInput.trim();
    let parsedCap: number | null = null;
    if (trimmed !== '') {
      const n = Number(trimmed);
      if (!Number.isInteger(n) || n < 0 || n > 500_000_000) {
        setCapError('Masukkan angka bulat antara 0 hingga 500.000.000 (atau kosongkan).');
        return;
      }
      parsedCap = n;
    }

    setBusyTenantId(editingAdvisor.tenantId);
    setCapError(null);
    try {
      await onUpdateAdvisor(editingAdvisor.tenantId, { monthlyAdvisorTokenCap: parsedCap });
      setEditingAdvisor(null);
      await refresh();
    } catch (err) {
      setCapError(err instanceof Error ? err.message : 'Gagal menyimpan batas token advisor.');
    } finally {
      setBusyTenantId(null);
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-3 rounded-xl border border-border bg-card p-4 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-lg border border-border bg-muted/50 p-1">
            <button
              type="button"
              onClick={() => setSection('erp')}
              className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold transition-colors ${
                section === 'erp'
                  ? 'bg-primary text-primary-foreground'
                  : 'text-muted-foreground hover:text-foreground'
              }`}
            >
              <Database className="h-3.5 w-3.5" strokeWidth={1.75} />
              ERP & External API
            </button>
            <button
              type="button"
              onClick={() => setSection('ai')}
              className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold transition-colors ${
                section === 'ai'
                  ? 'bg-primary text-primary-foreground'
                  : 'text-muted-foreground hover:text-foreground'
              }`}
            >
              <Bot className="h-3.5 w-3.5" strokeWidth={1.75} />
              AI Governance & Kuota
            </button>
          </div>
          {aiData?.monthKey && section === 'ai' ? (
            <span className="rounded-md bg-muted px-2 py-1 font-mono text-[11px] text-muted-foreground tabular-nums">
              Periode: {aiData.monthKey}
            </span>
          ) : null}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="relative">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Cari tenant, provider, model..."
              className="h-8 w-56 rounded-lg border border-input bg-background pl-8 pr-2.5 text-xs text-foreground placeholder:text-muted-foreground focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/20"
            />
          </div>

          <button
            type="button"
            onClick={() => void refresh()}
            disabled={loading}
            className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-primary px-3 text-xs font-semibold text-primary-foreground transition-colors hover:bg-primary-hover disabled:opacity-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} strokeWidth={1.75} />
            Muat Ulang
          </button>
        </div>
      </div>

      {error ? (
        <div className="flex items-start gap-2 rounded-xl border border-rose-500/30 bg-rose-500/10 px-4 py-3 text-xs text-rose-700 dark:text-rose-300">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" strokeWidth={1.75} />
          <span>{error}</span>
        </div>
      ) : null}

      {section === 'erp' ? (
        <div className="space-y-4">
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <div className="rounded-xl border border-border bg-card p-3.5">
              <div className="text-[11px] font-medium text-muted-foreground">Integrasi ERP Aktif</div>
              <div className="mt-1 text-xl font-bold text-foreground tabular-nums">
                {numFmt.format(erpData?.summary.activeIntegrations ?? 0)}{' '}
                <span className="text-xs font-medium text-muted-foreground">
                  / {numFmt.format(erpData?.summary.totalIntegrations ?? 0)}
                </span>
              </div>
            </div>
            <div className="rounded-xl border border-border bg-card p-3.5">
              <div className="text-[11px] font-medium text-muted-foreground">Integrasi Bermasalah</div>
              <div
                className={`mt-1 text-xl font-bold tabular-nums ${
                  (erpData?.summary.unhealthyIntegrations ?? 0) > 0
                    ? 'text-rose-700 dark:text-rose-300'
                    : 'text-foreground'
                }`}
              >
                {numFmt.format(erpData?.summary.unhealthyIntegrations ?? 0)}
              </div>
            </div>
            <div className="rounded-xl border border-border bg-card p-3.5">
              <div className="text-[11px] font-medium text-muted-foreground">External API (24 Jam)</div>
              <div className="mt-1 text-xl font-bold text-foreground tabular-nums">
                {numFmt.format(erpData?.summary.externalApiTotal24h ?? 0)}
                <span className="ml-1.5 text-xs font-medium text-muted-foreground">
                  (7h: {numFmt.format(erpData?.summary.externalApiTotal7d ?? 0)})
                </span>
              </div>
            </div>
            <div className="rounded-xl border border-border bg-card p-3.5">
              <div className="text-[11px] font-medium text-muted-foreground">Error API (24 Jam)</div>
              <div
                className={`mt-1 text-xl font-bold tabular-nums ${
                  (erpData?.summary.externalApiFailed24h ?? 0) > 0
                    ? 'text-rose-700 dark:text-rose-300'
                    : 'text-foreground'
                }`}
              >
                {numFmt.format(erpData?.summary.externalApiFailed24h ?? 0)}
                <span className="ml-1.5 text-xs font-medium text-muted-foreground">
                  (7h: {numFmt.format(erpData?.summary.externalApiFailed7d ?? 0)})
                </span>
              </div>
            </div>
          </div>

          <div className="overflow-hidden rounded-xl border border-border bg-card">
            <div className="border-b border-border px-4 py-3">
              <h4 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                Integrasi ERP Lintas Tenant ({filteredIntegrations.length})
              </h4>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[760px] text-left text-xs">
                <thead className="border-b border-border bg-muted/50 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                  <tr>
                    <th className="px-4 py-2.5">Tenant</th>
                    <th className="px-4 py-2.5">Provider / Kode</th>
                    <th className="px-4 py-2.5">Origin Server</th>
                    <th className="px-4 py-2.5">API Key</th>
                    <th className="px-4 py-2.5">Health</th>
                    <th className="px-4 py-2.5">Sync Terakhir</th>
                    <th className="px-4 py-2.5">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {!erpData && loading ? (
                    <tr>
                      <td colSpan={7} className="px-4 py-8 text-center text-muted-foreground">
                        Memuat data integrasi ERP...
                      </td>
                    </tr>
                  ) : filteredIntegrations.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="px-4 py-8 text-center text-muted-foreground">
                        Belum ada integrasi ERP yang terdaftar.
                      </td>
                    </tr>
                  ) : (
                    filteredIntegrations.map((item) => {
                      const healthBadge = getHealthBadge(item.lastHealthStatus);
                      return (
                        <tr key={item.id} className="transition-colors hover:bg-muted/35">
                          <td className="px-4 py-2.5">
                            <div className="font-semibold text-foreground">{item.tenantName}</div>
                            <div className="font-mono text-[10px] text-muted-foreground">
                              {item.tenantShortId}
                            </div>
                          </td>
                          <td className="px-4 py-2.5">
                            <div className="font-medium uppercase text-foreground">{item.provider}</div>
                            <div className="font-mono text-[10px] text-muted-foreground">
                              {item.tenantCode ?? '-'}
                            </div>
                          </td>
                          <td className="px-4 py-2.5 font-mono text-[11px] text-muted-foreground">
                            {item.baseUrlOrigin ?? '-'}
                          </td>
                          <td className="px-4 py-2.5">
                            <span
                              className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-semibold ${
                                item.hasApiKey
                                  ? 'border-emerald-500/25 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
                                  : 'border-amber-500/25 bg-amber-500/10 text-amber-700 dark:text-amber-300'
                              }`}
                            >
                              <KeyRound className="h-3 w-3" strokeWidth={1.75} />
                              {item.hasApiKey ? 'Tersimpan' : 'Kosong'}
                            </span>
                          </td>
                          <td className="px-4 py-2.5">
                            <span
                              className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[11px] font-semibold ${healthBadge.className}`}
                            >
                              {healthBadge.label}
                            </span>
                          </td>
                          <td className="whitespace-nowrap px-4 py-2.5 text-muted-foreground tabular-nums">
                            {formatDateTime(item.lastSyncAt)}
                          </td>
                          <td className="px-4 py-2.5">
                            <span
                              className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                                item.isActive
                                  ? 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
                                  : 'bg-muted text-muted-foreground'
                              }`}
                            >
                              {item.isActive ? (
                                <CheckCircle2 className="h-3 w-3" strokeWidth={1.75} />
                              ) : null}
                              {item.isActive ? 'Aktif' : 'Nonaktif'}
                            </span>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>

          <div className="overflow-hidden rounded-xl border border-border bg-card">
            <div className="border-b border-border px-4 py-3">
              <h4 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                Traffic External API per Tenant (7 Hari Terakhir)
              </h4>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[700px] text-left text-xs">
                <thead className="border-b border-border bg-muted/50 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                  <tr>
                    <th className="px-4 py-2.5">Tenant</th>
                    <th className="px-4 py-2.5 text-right">24j Total</th>
                    <th className="px-4 py-2.5 text-right">24j Error</th>
                    <th className="px-4 py-2.5 text-right">Error Rate 24j</th>
                    <th className="px-4 py-2.5 text-right">7h Total</th>
                    <th className="px-4 py-2.5 text-right">7h Error</th>
                    <th className="px-4 py-2.5">Request Terakhir</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {filteredApiStats.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="px-4 py-8 text-center text-muted-foreground">
                        Belum ada traffic External API dalam 7 hari terakhir.
                      </td>
                    </tr>
                  ) : (
                    filteredApiStats.map((st) => (
                      <tr key={st.tenantId} className="transition-colors hover:bg-muted/35">
                        <td className="px-4 py-2.5">
                          <div className="font-semibold text-foreground">{st.tenantName}</div>
                          <div className="font-mono text-[10px] text-muted-foreground">
                            {st.tenantShortId}
                          </div>
                        </td>
                        <td className="px-4 py-2.5 text-right font-medium text-foreground tabular-nums">
                          {numFmt.format(st.total24h)}
                        </td>
                        <td
                          className={`px-4 py-2.5 text-right font-semibold tabular-nums ${
                            st.failed24h > 0
                              ? 'text-rose-700 dark:text-rose-300'
                              : 'text-muted-foreground'
                          }`}
                        >
                          {numFmt.format(st.failed24h)}
                        </td>
                        <td className="px-4 py-2.5 text-right tabular-nums">
                          <span
                            className={`font-semibold ${
                              st.errorRate24h >= 10
                                ? 'text-rose-700 dark:text-rose-300'
                                : st.errorRate24h > 0
                                  ? 'text-amber-700 dark:text-amber-300'
                                  : 'text-muted-foreground'
                            }`}
                          >
                            {st.errorRate24h}%
                          </span>
                        </td>
                        <td className="px-4 py-2.5 text-right text-muted-foreground tabular-nums">
                          {numFmt.format(st.total7d)}
                        </td>
                        <td className="px-4 py-2.5 text-right text-muted-foreground tabular-nums">
                          {numFmt.format(st.failed7d)}
                        </td>
                        <td className="whitespace-nowrap px-4 py-2.5 text-muted-foreground tabular-nums">
                          {formatDateTime(st.lastRequestAt)}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>

          <div className="overflow-hidden rounded-xl border border-border bg-card">
            <div className="border-b border-border px-4 py-3">
              <h4 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                Log Error External API Terbaru ({filteredErrors.length})
              </h4>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[740px] text-left text-xs">
                <thead className="border-b border-border bg-muted/50 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                  <tr>
                    <th className="px-4 py-2.5">Waktu</th>
                    <th className="px-4 py-2.5">Tenant</th>
                    <th className="px-4 py-2.5">Endpoint</th>
                    <th className="px-4 py-2.5">Status</th>
                    <th className="px-4 py-2.5">Pesan Error</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {filteredErrors.length === 0 ? (
                    <tr>
                      <td colSpan={5} className="px-4 py-8 text-center text-muted-foreground">
                        Tidak ada error External API tercatat.
                      </td>
                    </tr>
                  ) : (
                    filteredErrors.map((errItem) => (
                      <tr key={errItem.id} className="transition-colors hover:bg-muted/35">
                        <td className="whitespace-nowrap px-4 py-2.5 text-muted-foreground tabular-nums">
                          {formatDateTime(errItem.createdAt)}
                        </td>
                        <td className="px-4 py-2.5">
                          <div className="font-medium text-foreground">{errItem.tenantName}</div>
                          <div className="font-mono text-[10px] text-muted-foreground">
                            {errItem.tenantShortId}
                          </div>
                        </td>
                        <td className="px-4 py-2.5 font-mono text-[11px] text-foreground">
                          {errItem.endpoint}
                        </td>
                        <td className="px-4 py-2.5">
                          <span className="inline-flex rounded-full border border-rose-500/25 bg-rose-500/10 px-2 py-0.5 text-[11px] font-semibold text-rose-700 dark:text-rose-300">
                            {errItem.status}
                          </span>
                        </td>
                        <td className="max-w-sm px-4 py-2.5">
                          <button
                            type="button"
                            onClick={() => setSelectedError(errItem)}
                            className="line-clamp-2 text-left text-rose-700 hover:underline dark:text-rose-300"
                          >
                            {errItem.errorMessage || '-'}
                          </button>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      ) : (
        <div className="space-y-4">
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <div className="rounded-xl border border-border bg-card p-3.5">
              <div className="text-[11px] font-medium text-muted-foreground">
                Total Token Bulan Ini
              </div>
              <div className="mt-1 text-xl font-bold text-foreground tabular-nums">
                {numFmt.format(aiData?.summary.totalUsedTokens ?? 0)}
              </div>
              <div className="mt-0.5 text-[11px] text-muted-foreground tabular-nums">
                Limit gabungan: {numFmt.format(aiData?.summary.totalLimitTokens ?? 0)}
              </div>
            </div>
            <div className="rounded-xl border border-border bg-card p-3.5">
              <div className="text-[11px] font-medium text-muted-foreground">Tenant BYOK Aktif</div>
              <div className="mt-1 text-xl font-bold text-foreground tabular-nums">
                {numFmt.format(aiData?.summary.byokTenantsCount ?? 0)}{' '}
                <span className="text-xs font-medium text-muted-foreground">
                  / {numFmt.format(aiData?.tenants.length ?? 0)}
                </span>
              </div>
              <div className="mt-0.5 text-[11px] text-muted-foreground tabular-nums">
                Advisor aktif: {numFmt.format(aiData?.summary.advisorEnabledCount ?? 0)} tenant
              </div>
            </div>
            <div className="rounded-xl border border-border bg-card p-3.5">
              <div className="text-[11px] font-medium text-muted-foreground">
                Low / Habis Kuota
              </div>
              <div
                className={`mt-1 text-xl font-bold tabular-nums ${
                  (aiData?.summary.exhaustedTenantsCount ?? 0) > 0
                    ? 'text-rose-700 dark:text-rose-300'
                    : (aiData?.summary.lowQuotaTenantsCount ?? 0) > 0
                      ? 'text-amber-700 dark:text-amber-300'
                      : 'text-foreground'
                }`}
              >
                {numFmt.format(aiData?.summary.lowQuotaTenantsCount ?? 0)}{' '}
                <span className="text-xs font-medium text-muted-foreground">
                  / {numFmt.format(aiData?.summary.exhaustedTenantsCount ?? 0)} habis
                </span>
              </div>
            </div>
            <div className="rounded-xl border border-border bg-card p-3.5">
              <div className="text-[11px] font-medium text-muted-foreground">
                Briefing WA (7 Hari)
              </div>
              <div className="mt-1 text-xl font-bold text-foreground tabular-nums">
                {numFmt.format(aiData?.summary.briefingsSent7d ?? 0)}{' '}
                <span className="text-xs font-medium text-rose-700 dark:text-rose-300">
                  / {numFmt.format(aiData?.summary.briefingsFailed7d ?? 0)} gagal
                </span>
              </div>
              <div className="mt-0.5 text-[11px] text-muted-foreground tabular-nums">
                Rekomendasi pending: {numFmt.format(aiData?.summary.recsPendingCount ?? 0)}
              </div>
            </div>
          </div>

          <div className="overflow-hidden rounded-xl border border-border bg-card">
            <div className="border-b border-border px-4 py-3">
              <h4 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                Token Metering & Kontrol AI Advisor ({filteredAiTenants.length})
              </h4>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[920px] text-left text-xs">
                <thead className="border-b border-border bg-muted/50 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                  <tr>
                    <th className="px-4 py-2.5">Tenant</th>
                    <th className="px-4 py-2.5">Bot & BYOK</th>
                    <th className="px-4 py-2.5">Kuota Token Bulanan</th>
                    <th className="px-4 py-2.5">Token Advisor</th>
                    <th className="px-4 py-2.5">Aktivitas 7h</th>
                    <th className="px-4 py-2.5">AI Advisor</th>
                    <th className="px-4 py-2.5 text-right">Batas Cap</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {!aiData && loading ? (
                    <tr>
                      <td colSpan={7} className="px-4 py-8 text-center text-muted-foreground">
                        Memuat data AI governance...
                      </td>
                    </tr>
                  ) : filteredAiTenants.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="px-4 py-8 text-center text-muted-foreground">
                        Tidak ada tenant yang cocok dengan pencarian.
                      </td>
                    </tr>
                  ) : (
                    filteredAiTenants.map((item) => {
                      const barClass = item.isExhausted
                        ? 'bg-rose-500'
                        : item.isLowToken
                          ? 'bg-amber-500'
                          : 'bg-primary';
                      const isBusy = busyTenantId === item.tenantId;
                      const usesByok = item.hasTenantByok || item.hasBotByok;

                      return (
                        <tr key={item.tenantId} className="transition-colors hover:bg-muted/35">
                          <td className="px-4 py-2.5">
                            <div className="font-semibold text-foreground">{item.tenantName}</div>
                            <div className="mt-0.5 flex flex-wrap items-center gap-1.5">
                              <span className="font-mono text-[10px] text-muted-foreground">
                                {item.tenantShortId}
                              </span>
                              {item.planCode ? (
                                <span className="rounded bg-accent px-1.5 py-0.5 text-[10px] font-semibold uppercase text-accent-foreground">
                                  {item.planCode}
                                </span>
                              ) : null}
                            </div>
                          </td>
                          <td className="px-4 py-2.5">
                            <div className="flex flex-wrap items-center gap-1">
                              <span
                                className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-semibold ${
                                  usesByok
                                    ? 'border-emerald-500/25 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
                                    : 'border-border bg-muted text-muted-foreground'
                                }`}
                              >
                                <KeyRound className="h-2.5 w-2.5" strokeWidth={1.75} />
                                {item.hasTenantByok
                                  ? `BYOK Tenant (${item.activeByokKeyCount || 1})`
                                  : item.hasBotByok
                                    ? 'BYOK Bot'
                                    : 'Platform'}
                              </span>
                              <span className="text-[11px] text-muted-foreground tabular-nums">
                                {item.activeBotsCount} bot
                              </span>
                            </div>
                            {item.botModels.length > 0 ? (
                              <div className="mt-1 truncate font-mono text-[10px] text-muted-foreground">
                                {item.botModels.join(', ')}
                              </div>
                            ) : null}
                          </td>
                          <td className="min-w-[180px] px-4 py-2.5">
                            <div className="flex items-center justify-between text-[11px] tabular-nums">
                              <span className="font-semibold text-foreground">
                                {numFmt.format(item.tokensUsed)}
                              </span>
                              <span className="text-muted-foreground">
                                / {numFmt.format(item.tokenLimit)} ({item.tokenUsedPct}%)
                              </span>
                            </div>
                            <div className="mt-1 h-1.5 w-full overflow-hidden rounded-full bg-muted">
                              <div
                                className={`h-full rounded-full transition-all ${barClass}`}
                                style={{ width: `${Math.min(100, item.tokenUsedPct)}%` }}
                              />
                            </div>
                          </td>
                          <td className="whitespace-nowrap px-4 py-2.5 tabular-nums">
                            <div className="font-medium text-foreground">
                              {numFmt.format(item.advisorTokensUsed)}
                            </div>
                            <div className="text-[10px] text-muted-foreground">
                              Cap: {item.advisorTokenCap === null ? 'Ikut kuota' : numFmt.format(item.advisorTokenCap)}
                            </div>
                          </td>
                          <td className="whitespace-nowrap px-4 py-2.5 text-[11px] text-muted-foreground tabular-nums">
                            <div>Rec: {item.recs7d} ({item.recsPending} pending)</div>
                            <div>
                              Brief: {item.briefingsSent7d} ok /{' '}
                              <span
                                className={
                                  item.briefingsFailed7d > 0
                                    ? 'font-semibold text-rose-700 dark:text-rose-300'
                                    : ''
                                }
                              >
                                {item.briefingsFailed7d} gagal
                              </span>
                            </div>
                            <div>Offer: {item.partnerOffers7d} · Dir: {item.directivesPending}</div>
                          </td>
                          <td className="px-4 py-2.5">
                            {item.hasProfile ? (
                              <button
                                type="button"
                                role="switch"
                                aria-checked={item.advisorEnabled}
                                disabled={isBusy}
                                onClick={() => void handleToggleAdvisor(item)}
                                className="inline-flex items-center gap-1.5 disabled:opacity-50"
                              >
                                {isBusy ? (
                                  <Loader2 className="h-3.5 w-3.5 animate-spin text-muted-foreground" />
                                ) : (
                                  <span
                                    className={`inline-flex h-5 w-9 items-center rounded-full p-0.5 transition-colors ${
                                      item.advisorEnabled
                                        ? 'justify-end bg-primary'
                                        : 'justify-start border border-border bg-muted'
                                    }`}
                                  >
                                    <span
                                      className={`h-3.5 w-3.5 rounded-full ${
                                        item.advisorEnabled
                                          ? 'bg-primary-foreground'
                                          : 'bg-muted-foreground/60'
                                      }`}
                                    />
                                  </span>
                                )}
                                <span className="text-[11px] font-medium text-foreground">
                                  {item.advisorEnabled ? 'On' : 'Off'}
                                </span>
                              </button>
                            ) : (
                              <span className="text-[11px] text-muted-foreground">Belum diatur</span>
                            )}
                          </td>
                          <td className="px-4 py-2.5 text-right">
                            <button
                              type="button"
                              disabled={!item.hasProfile || isBusy}
                              onClick={() => openCapModal(item)}
                              className="inline-flex h-7 items-center gap-1 rounded-md border border-border bg-background px-2.5 text-[11px] font-semibold text-foreground hover:bg-muted disabled:opacity-40"
                            >
                              <SlidersHorizontal className="h-3 w-3" strokeWidth={1.75} />
                              Atur Cap
                            </button>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {selectedError ? (
        <div
          className="crm-modal-backdrop fixed inset-0 z-50 flex items-center justify-center p-4"
          onClick={() => setSelectedError(null)}
        >
          <div
            className="crm-modal-panel w-full max-w-lg border border-border bg-card p-5 text-card-foreground"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <h4 className="text-sm font-semibold text-foreground">Detail Error External API</h4>
                <p className="mt-0.5 text-xs text-muted-foreground tabular-nums">
                  {selectedError.tenantName} · {formatDateTime(selectedError.createdAt)}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSelectedError(null)}
                aria-label="Tutup detail error"
                className="rounded-lg p-1 text-muted-foreground hover:bg-muted hover:text-foreground"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="mt-4 space-y-2 text-xs">
              <div className="rounded-lg border border-border bg-muted/30 p-3 font-mono text-[11px] text-foreground">
                <div>Endpoint: {selectedError.endpoint}</div>
                <div className="mt-1">Status: {selectedError.status}</div>
              </div>
              <div className="rounded-lg border border-rose-500/25 bg-rose-500/10 p-3 text-rose-700 dark:text-rose-300">
                {selectedError.errorMessage || 'Tidak ada pesan error.'}
              </div>
            </div>
          </div>
        </div>
      ) : null}

      {editingAdvisor ? (
        <div
          className="crm-modal-backdrop fixed inset-0 z-50 flex items-center justify-center p-4"
          onClick={() => setEditingAdvisor(null)}
        >
          <div
            className="crm-modal-panel w-full max-w-md border border-border bg-card p-5 text-card-foreground"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <h4 className="text-sm font-semibold text-foreground">Atur Batas Token AI Advisor</h4>
                <p className="mt-0.5 text-xs text-muted-foreground">
                  {editingAdvisor.tenantName} ({editingAdvisor.tenantShortId})
                </p>
              </div>
              <button
                type="button"
                onClick={() => setEditingAdvisor(null)}
                aria-label="Tutup modal batas token"
                className="rounded-lg p-1 text-muted-foreground hover:bg-muted hover:text-foreground"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={(e) => void handleSaveCap(e)} className="mt-4 space-y-3 text-xs">
              <div>
                <label className="mb-1 block font-medium text-foreground">
                  Batas Token Advisor per Bulan
                </label>
                <input
                  type="number"
                  min={0}
                  max={500000000}
                  value={capInput}
                  onChange={(e) => setCapInput(e.target.value)}
                  placeholder="Kosongkan untuk mengikuti kuota bulanan tenant"
                  className="h-9 w-full rounded-lg border border-input bg-background px-3 text-xs text-foreground placeholder:text-muted-foreground focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/20"
                />
                <p className="mt-1 text-[11px] text-muted-foreground tabular-nums">
                  Pemakaian advisor bulan ini: {numFmt.format(editingAdvisor.advisorTokensUsed)} token.
                  Total kuota tenant: {numFmt.format(editingAdvisor.tokenLimit)} token.
                </p>
              </div>

              {capError ? (
                <div className="rounded-lg border border-rose-500/25 bg-rose-500/10 px-3 py-2 text-rose-700 dark:text-rose-300">
                  {capError}
                </div>
              ) : null}

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setEditingAdvisor(null)}
                  className="h-8 rounded-lg border border-border bg-background px-3 text-xs font-semibold text-foreground hover:bg-muted"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={busyTenantId === editingAdvisor.tenantId}
                  className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-primary px-3 text-xs font-semibold text-primary-foreground hover:bg-primary-hover disabled:opacity-50"
                >
                  {busyTenantId === editingAdvisor.tenantId ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : null}
                  Simpan Batas
                </button>
              </div>
            </form>
          </div>
        </div>
      ) : null}
    </div>
  );
}