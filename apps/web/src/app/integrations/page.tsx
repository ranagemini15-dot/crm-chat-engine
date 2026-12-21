'use client';

import { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  Check,
  CheckCircle2,
  Clock,
  Code2,
  Copy,
  ListChecks,
  Plug,
  RefreshCw,
  Send,
  Smartphone,
  XCircle,
} from 'lucide-react';
import { AppShell } from '@/components/AppShell';
import {
  CopyableKeyChip,
  EmptyState,
  PageHeader,
  SectionSkeleton,
  StatCard,
} from '@/components/shared';
import { useUiFeedback } from '@/components/UiFeedback';
import { ExternalLogsCard } from '@/components/integrations/ExternalLogsCard';
import { IntegrationDocsCard } from '@/components/integrations/IntegrationDocsCard';
import { IntegrationTesterCard } from '@/components/integrations/IntegrationTesterCard';
import { TenantApiKeyCard } from '@/components/integrations/TenantApiKeyCard';
import type {
  ChannelKeyItem,
  ExternalLogItem,
  ExternalLogsResponse,
  ExternalLogsSummary,
} from '@/components/integrations/types';
import { apiFetch } from '@/lib/api';

type IntegrationsTab = 'docs' | 'tester' | 'logs';

function isValidTab(value: string | null): value is IntegrationsTab {
  return value === 'docs' || value === 'tester' || value === 'logs';
}

const DEFAULT_SUMMARY: ExternalLogsSummary = {
  total: 0,
  sent: 0,
  queued: 0,
  failed: 0,
};

export default function IntegrationsPage() {
  const { toast } = useUiFeedback();
  const [activeTab, setActiveTab] = useState<IntegrationsTab>('docs');
  const [tabReady, setTabReady] = useState(false);

  const [channels, setChannels] = useState<ChannelKeyItem[]>([]);
  const [selectedKey, setSelectedKey] = useState('');
  const [summary, setSummary] = useState<ExternalLogsSummary>(DEFAULT_SUMMARY);
  const [logs, setLogs] = useState<ExternalLogItem[]>([]);

  const [statusFilter, setStatusFilter] = useState<'all' | 'sent' | 'queued' | 'failed'>('all');
  const [searchQuery, setSearchQuery] = useState('');

  const [loading, setLoading] = useState(true);
  const [logsLoading, setLogsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copiedHeader, setCopiedHeader] = useState(false);

  const fetchLogs = useCallback(
    async (status: 'all' | 'sent' | 'queued' | 'failed', search: string) => {
      setLogsLoading(true);
      try {
        const params = new URLSearchParams();
        if (status !== 'all') params.set('status', status);
        if (search.trim()) params.set('search', search.trim());
        const queryStr = params.toString();
        const logRes = await apiFetch<ExternalLogsResponse>(
          `/external/logs${queryStr ? `?${queryStr}` : ''}`,
        );
        setSummary(logRes.summary ?? DEFAULT_SUMMARY);
        setLogs(logRes.items ?? []);
      } catch (err) {
        toast(
          err instanceof Error ? err.message : 'Gagal memuat ulang log pengiriman API.',
          'error',
        );
      } finally {
        setLogsLoading(false);
      }
    },
    [toast],
  );

  const loadInitialData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [chRes, logRes] = await Promise.all([
        apiFetch<ChannelKeyItem[]>('/channels'),
        apiFetch<ExternalLogsResponse>('/external/logs'),
      ]);
      const channelList = Array.isArray(chRes) ? chRes : [];
      setChannels(channelList);
      setSelectedKey((prev) =>
        prev && channelList.some((c) => c.numberKey === prev)
          ? prev
          : channelList[0]?.numberKey ?? '',
      );
      setSummary(logRes.summary ?? DEFAULT_SUMMARY);
      setLogs(logRes.items ?? []);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal memuat data integrasi ERP / POS.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const paramTab = params.get('tab');
    setActiveTab(isValidTab(paramTab) ? paramTab : 'docs');
    setTabReady(true);
    void loadInitialData();
  }, [loadInitialData]);

  useEffect(() => {
    if (!tabReady || loading) return;
    const timer = window.setTimeout(() => {
      void fetchLogs(statusFilter, searchQuery);
    }, 250);
    return () => window.clearTimeout(timer);
  }, [statusFilter, searchQuery, tabReady, loading, fetchLogs]);

  const handleSelectTab = (tab: IntegrationsTab) => {
    setActiveTab(tab);
    const url = new URL(window.location.href);
    url.searchParams.set('tab', tab);
    window.history.replaceState(null, '', url.toString());
  };

  const selectedChannel = channels.find((c) => c.numberKey === selectedKey);

  const handleCopyHeader = async () => {
    if (!selectedKey) return;
    try {
      await navigator.clipboard.writeText(`X-Number-Key: ${selectedKey}`);
      setCopiedHeader(true);
      toast('Header X-Number-Key berhasil disalin!', 'success');
      window.setTimeout(() => setCopiedHeader(false), 2000);
    } catch {
      toast('Gagal menyalin header. Silakan salin manual.', 'error');
    }
  };

  return (
    <AppShell title="Integrasi ERP / POS">
      <div className="space-y-6">
        <PageHeader
          title="Integrasi ERP / POS"
          description="Hubungkan aplikasi kasir POS, ERP, atau sistem eksternal ke WhatsApp dengan antrean transaksional prioritas tinggi."
          icon={Plug}
          actions={
            <button
              type="button"
              disabled={loading || logsLoading}
              onClick={() => void loadInitialData()}
              className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-card px-3.5 py-2 text-xs font-semibold text-foreground transition hover:bg-muted disabled:opacity-50"
            >
              <RefreshCw
                className={`h-3.5 w-3.5 ${loading || logsLoading ? 'animate-spin' : ''}`}
                strokeWidth={1.75}
              />
              Segarkan Data
            </button>
          }
        />

        {error ? (
          <div className="rounded-xl border border-rose-200 bg-rose-50 p-6 text-rose-800">
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div className="flex items-start gap-3">
                <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0" strokeWidth={1.75} />
                <div>
                  <h3 className="text-sm font-semibold">Gagal Memuat Halaman Integrasi</h3>
                  <p className="mt-0.5 text-xs text-rose-700">{error}</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => void loadInitialData()}
                className="inline-flex items-center gap-1.5 rounded-lg bg-primary px-3.5 py-2 text-xs font-semibold text-primary-foreground transition hover:bg-primary-hover"
              >
                <RefreshCw className="h-3.5 w-3.5" strokeWidth={1.75} />
                Coba Lagi
              </button>
            </div>
          </div>
        ) : loading ? (
          <SectionSkeleton variant="cards" rows={4} />
        ) : (
          <>
            {/* KPI Summary */}
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <StatCard
                label="Total Request API"
                value={summary.total.toLocaleString('id-ID')}
                subtext="Semua panggilan eksternal tercatat"
                icon={Activity}
                accent="sky"
              />
              <StatCard
                label="Berhasil Terkirim"
                value={summary.sent.toLocaleString('id-ID')}
                subtext="Nota & pesan sukses diproses"
                icon={CheckCircle2}
                accent="emerald"
              />
              <StatCard
                label="Dalam Antrean"
                value={summary.queued.toLocaleString('id-ID')}
                subtext="Sedang dikirim oleh worker"
                icon={Clock}
                accent="amber"
              />
              <StatCard
                label="Gagal Kirim"
                value={summary.failed.toLocaleString('id-ID')}
                subtext="Tinjau log untuk kirim ulang"
                icon={XCircle}
                accent="rose"
              />
            </div>

            {/* Single Global Credentials Bar */}
            <div className="rounded-xl border border-border bg-card p-5 shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
              {channels.length === 0 ? (
                <EmptyState
                  icon={Smartphone}
                  title="Belum ada nomor WhatsApp terhubung"
                  description="Hubungkan minimal satu nomor WhatsApp terlebih dahulu untuk mendapatkan Kunci Nomor (X-Number-Key) bagi aplikasi kasir POS atau ERP."
                  actionLabel="Hubungkan Nomor WhatsApp"
                  actionHref="/channels"
                />
              ) : (
                <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
                  <div>
                    <h3 className="font-heading text-sm font-semibold text-foreground">
                      Kunci Koneksi POS / ERP (X-Number-Key)
                    </h3>
                    <p className="mt-0.5 text-xs text-muted-foreground">
                      Pilih nomor WhatsApp pengirim untuk mengisi contoh kode dan simulator uji kirim di bawah.
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2.5">
                    <select
                      value={selectedKey}
                      onChange={(e) => setSelectedKey(e.target.value)}
                      className="rounded-lg border border-border bg-background px-3 py-1.5 text-xs font-medium text-foreground outline-none focus:border-primary focus:ring-2 focus:ring-primary/20"
                    >
                      {channels.map((c) => (
                        <option key={c.id} value={c.numberKey}>
                          {c.name} ({c.status === 'open' || c.status === 'connected' ? 'Terhubung' : 'Terputus'})
                        </option>
                      ))}
                    </select>

                    {selectedKey && (
                      <CopyableKeyChip
                        value={selectedKey}
                        label="Key"
                        masked={true}
                        onCopied={() => toast('Kunci nomor berhasil disalin!', 'success')}
                      />
                    )}

                    <button
                      type="button"
                      onClick={() => void handleCopyHeader()}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-primary px-3 py-1.5 text-xs font-semibold text-primary-foreground transition hover:bg-primary-hover"
                    >
                      {copiedHeader ? (
                        <Check className="h-3.5 w-3.5" strokeWidth={1.75} />
                      ) : (
                        <Copy className="h-3.5 w-3.5" strokeWidth={1.75} />
                      )}
                      {copiedHeader ? 'Header Disalin!' : 'Salin Header'}
                    </button>
                  </div>
                </div>
              )}
            </div>

            {/* Tenant API Key (X-API-Key) Show-Once Rotation */}
            <TenantApiKeyCard />

            {/* 3 Focused Tabs */}
            <div
              role="tablist"
              aria-label="Menu Integrasi ERP / POS"
              className="flex flex-wrap gap-1.5 rounded-xl border border-border bg-card p-1.5 shadow-[0_1px_2px_rgba(15,23,42,0.04)]"
            >
              {[
                { id: 'docs' as const, label: 'Panduan & Kode', icon: Code2 },
                { id: 'tester' as const, label: 'Simulator Uji Kirim', icon: Send },
                {
                  id: 'logs' as const,
                  label: `Log Pengiriman API (${summary.total.toLocaleString('id-ID')})`,
                  icon: ListChecks,
                },
              ].map((tab) => {
                const Icon = tab.icon;
                const active = activeTab === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => handleSelectTab(tab.id)}
                    className={`inline-flex items-center gap-2 rounded-lg px-3.5 py-2 text-xs font-semibold transition sm:text-sm ${
                      active
                        ? 'bg-primary text-primary-foreground shadow-sm'
                        : 'text-muted-foreground hover:bg-muted hover:text-foreground'
                    }`}
                  >
                    <Icon className="h-4 w-4" strokeWidth={1.75} />
                    {tab.label}
                  </button>
                );
              })}
            </div>

            {activeTab === 'docs' && <IntegrationDocsCard selectedKey={selectedKey} />}

            {activeTab === 'tester' && (
              <IntegrationTesterCard
                selectedKey={selectedKey}
                selectedChannelName={selectedChannel?.name}
                selectedChannelEngine={selectedChannel?.engineType}
                selectedChannelStatus={selectedChannel?.status}
                onSent={() => fetchLogs(statusFilter, searchQuery)}
              />
            )}

            {activeTab === 'logs' && (
              <ExternalLogsCard
                logs={logs}
                statusFilter={statusFilter}
                searchQuery={searchQuery}
                loading={logsLoading}
                onStatusFilterChange={setStatusFilter}
                onSearchQueryChange={setSearchQuery}
                onRefresh={() => fetchLogs(statusFilter, searchQuery)}
              />
            )}
          </>
        )}
      </div>
    </AppShell>
  );
}
