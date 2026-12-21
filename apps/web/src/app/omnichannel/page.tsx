'use client';

import Link from 'next/link';
import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ArrowRight,
  Globe,
  MessageCircle,
  Plus,
  RefreshCw,
  Search,
  Send,
  Sparkles,
} from 'lucide-react';
import { AppShell } from '@/components/AppShell';
import {
  EmptyState,
  PageHeader,
  SectionSkeleton,
  StatCard,
  StatusBadge,
} from '@/components/shared';
import { useUiFeedback } from '@/components/UiFeedback';
import { apiFetch } from '@/lib/api';
import { CATALOG, CATEGORIES } from './catalog';
import { ChannelBrandIcon } from './_components/ChannelBrandIcon';
import { ConnectedConnectorsSection } from './_components/ConnectedConnectorsSection';
import { ConnectorDrawer } from './_components/ConnectorDrawer';
import type {
  CatalogCategory,
  CatalogItem,
  ConnectorRow,
  OmnichannelSummary,
  TelegramTestResult,
} from './types';

export default function OmnichannelPage() {
  const { alertDialog, confirmDialog, toast } = useUiFeedback();

  const [summary, setSummary] = useState<OmnichannelSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [category, setCategory] = useState<CatalogCategory>('Semua');
  const [search, setSearch] = useState('');
  const [onlyConnected, setOnlyConnected] = useState(false);

  const [drawerOpen, setDrawerOpen] = useState(false);
  const [drawerChannelType, setDrawerChannelType] = useState<'web_chat' | 'telegram'>('web_chat');
  const [editingConnector, setEditingConnector] = useState<ConnectorRow | null>(null);

  const [togglingId, setTogglingId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [testingId, setTestingId] = useState<string | null>(null);

  const apiBase = (process.env.NEXT_PUBLIC_API_URL || 'http://localhost:3001/api/v1').replace(
    /\/$/,
    '',
  );

  const loadSummary = useCallback(async (isManual = false) => {
    if (isManual) setRefreshing(true);
    else setLoading(true);
    setLoadError(null);
    try {
      const data = await apiFetch<OmnichannelSummary>('/omnichannel/summary');
      setSummary(data);
    } catch (err) {
      setLoadError(
        err instanceof Error
          ? err.message
          : 'Gagal memuat data saluran omnichannel. Silakan muat ulang.',
      );
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    void loadSummary(false);
  }, [loadSummary]);

  const connectors = summary?.connectors ?? [];
  const counts = summary?.counts ?? {
    whatsappConnected: 0,
    whatsappTotal: 0,
    webChatActive: 0,
    webChatTotal: 0,
    telegramActive: 0,
    telegramTotal: 0,
    metaCapiConfigured: false,
    totalActiveChannels: 0,
  };

  const connectedIntegrationsCount =
    (counts.whatsappConnected > 0 ? 1 : 0) +
    (counts.webChatActive > 0 ? 1 : 0) +
    (counts.telegramActive > 0 ? 1 : 0) +
    (counts.metaCapiConfigured ? 1 : 0);

  const isCatalogConnected = useCallback(
    (item: CatalogItem): boolean => {
      if (item.type === 'whatsapp') return counts.whatsappConnected > 0;
      if (item.type === 'meta_capi') return counts.metaCapiConfigured;
      if (item.type === 'web_chat') return counts.webChatActive > 0;
      if (item.type === 'telegram') return counts.telegramActive > 0;
      return connectors.some((c) => c.channelType === item.type && c.isActive);
    },
    [connectors, counts],
  );

  const filteredCatalog = useMemo(() => {
    const q = search.trim().toLowerCase();
    return CATALOG.filter((item) => {
      if (category !== 'Semua' && item.category !== category) return false;
      if (
        q &&
        !item.title.toLowerCase().includes(q) &&
        !item.description.toLowerCase().includes(q) &&
        !item.category.toLowerCase().includes(q)
      ) {
        return false;
      }
      if (onlyConnected && !isCatalogConnected(item)) return false;
      return true;
    });
  }, [category, search, onlyConnected, isCatalogConnected]);

  function openCreateDrawer(type: 'web_chat' | 'telegram') {
    setDrawerChannelType(type);
    setEditingConnector(null);
    setDrawerOpen(true);
  }

  function openEditDrawer(connector: ConnectorRow) {
    if (connector.channelType !== 'web_chat' && connector.channelType !== 'telegram') return;
    setDrawerChannelType(connector.channelType);
    setEditingConnector(connector);
    setDrawerOpen(true);
  }

  async function handleRoadmapClick(item: CatalogItem) {
    await alertDialog({
      title: `${item.title} — Segera Hadir`,
      message:
        item.roadmapNote ||
        'Integrasi saluran ini sedang dalam tahap pengembangan dan akan segera tersedia.',
      variant: 'info',
      confirmLabel: 'Mengerti',
    });
  }

  async function handleToggleActive(connector: ConnectorRow) {
    setTogglingId(connector.id);
    try {
      await apiFetch(`/omnichannel/${connector.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ isActive: !connector.isActive }),
      });
      toast(
        connector.isActive
          ? `${connector.name} dinonaktifkan sementara.`
          : `${connector.name} berhasil diaktifkan kembali.`,
        'success',
      );
      await loadSummary(true);
    } catch (err) {
      await alertDialog({
        title: 'Gagal Mengubah Status Saluran',
        message:
          err instanceof Error
            ? err.message
            : 'Tidak dapat mengubah status saluran saat ini.',
        variant: 'error',
      });
    } finally {
      setTogglingId(null);
    }
  }

  async function handleQuickTestTelegram(connector: ConnectorRow) {
    setTestingId(connector.id);
    try {
      const res = await apiFetch<TelegramTestResult>(
        `/omnichannel/${connector.id}/test-telegram`,
        { method: 'POST', body: JSON.stringify({}) },
      );
      await alertDialog({
        title: 'Koneksi Telegram Berhasil',
        message: `Bot @${res.botUsername}${res.botName ? ` (${res.botName})` : ''} merespons dengan baik.`,
        detail: res.webhookUrl
          ? `Alamat penerima pesan aktif: ${res.webhookUrl}`
          : 'Buka tombol Atur untuk mendaftarkan alamat HTTPS penerima pesan otomatis.',
        variant: 'success',
        confirmLabel: 'OK',
      });
      await loadSummary(true);
    } catch (err) {
      await alertDialog({
        title: 'Tes Bot Telegram Gagal',
        message:
          err instanceof Error
            ? err.message
            : 'Bot Telegram tidak merespons. Periksa kembali token Anda.',
        variant: 'error',
      });
    } finally {
      setTestingId(null);
    }
  }

  async function handleDelete(connector: ConnectorRow) {
    const confirmed = await confirmDialog({
      title: 'Hapus Koneksi Saluran',
      message: `Hapus "${connector.name}"? Saluran ini akan langsung terputus dan berhenti menerima pesan baru.`,
      confirmLabel: 'Hapus Saluran',
      danger: true,
    });
    if (!confirmed) return;

    setDeletingId(connector.id);
    try {
      await apiFetch(`/omnichannel/${connector.id}`, { method: 'DELETE' });
      toast(`"${connector.name}" berhasil dihapus.`, 'success');
      await loadSummary(true);
    } catch (err) {
      await alertDialog({
        title: 'Gagal Menghapus Saluran',
        message:
          err instanceof Error
            ? err.message
            : 'Tidak dapat menghapus koneksi saluran saat ini.',
        variant: 'error',
      });
    } finally {
      setDeletingId(null);
    }
  }

  return (
    <AppShell title="Saluran Omnichannel">
      <div className="space-y-6">
        <PageHeader
          icon={Globe}
          title="Saluran & Integrasi Omnichannel"
          description="Hubungkan WhatsApp, Live Chat Website, dan Telegram ke satu Inbox & AI Bot yang sama."
          actions={
            <>
              <button
                type="button"
                disabled={refreshing}
                onClick={() => void loadSummary(true)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 transition hover:bg-slate-50 disabled:opacity-50"
              >
                <RefreshCw
                  className={`h-3.5 w-3.5 ${refreshing ? 'animate-spin' : ''}`}
                  strokeWidth={1.75}
                />
                Muat Ulang
              </button>
              <button
                type="button"
                onClick={() => openCreateDrawer('web_chat')}
                className="inline-flex items-center gap-1.5 rounded-lg bg-primary px-3.5 py-2 text-xs font-semibold text-primary-foreground transition hover:bg-primary-hover"
              >
                <Plus className="h-4 w-4" strokeWidth={1.75} />
                Tambah Saluran
              </button>
            </>
          }
        />

        {loading ? (
          <div className="space-y-6">
            <SectionSkeleton variant="cards" rows={4} />
            <SectionSkeleton variant="list" rows={3} />
          </div>
        ) : loadError ? (
          <EmptyState
            icon={Globe}
            title="Data Saluran Belum Berhasil Dimuat"
            description={loadError}
            actionLabel="Coba Muat Ulang"
            onAction={() => void loadSummary(false)}
          />
        ) : (
          <>
            {/* KPI Summary Row */}
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <StatCard
                label="Saluran Aktif"
                value={counts.totalActiveChannels}
                subtext={`${counts.whatsappConnected}/${counts.whatsappTotal} nomor WhatsApp terhubung`}
                icon={MessageCircle}
                accent="emerald"
              />
              <StatCard
                label="Live Chat Website"
                value={`${counts.webChatActive}/${counts.webChatTotal}`}
                subtext="Widget siap dipasang di situs Anda"
                icon={Globe}
                accent="sky"
              />
              <StatCard
                label="Bot Telegram"
                value={`${counts.telegramActive}/${counts.telegramTotal}`}
                subtext="Terkoneksi via @BotFather"
                icon={Send}
                accent="indigo"
              />
              <StatCard
                label="Jenis Terhubung"
                value={connectedIntegrationsCount}
                subtext={
                  counts.metaCapiConfigured
                    ? 'Meta CAPI aktif di Iklan WA'
                    : 'Meta CAPI belum diaktifkan'
                }
                icon={Sparkles}
                accent="amber"
              />
            </div>

            {/* Active / Installed Connectors Management */}
            <ConnectedConnectorsSection
              connectors={connectors}
              apiBase={apiBase}
              togglingId={togglingId}
              deletingId={deletingId}
              testingId={testingId}
              onEdit={openEditDrawer}
              onToggleActive={(conn) => void handleToggleActive(conn)}
              onQuickTestTelegram={(conn) => void handleQuickTestTelegram(conn)}
              onDelete={(conn) => void handleDelete(conn)}
              onCopied={(label) => toast(`${label} berhasil disalin!`, 'success')}
            />

            {/* Catalog Filter Bar */}
            <div className="rounded-xl border border-slate-200/80 bg-white p-5 shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
              <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
                <div>
                  <h2 className="font-heading text-sm font-semibold text-slate-900">
                    Katalog Saluran &amp; Aplikasi
                  </h2>
                  <p className="mt-0.5 text-xs text-slate-500">
                    Pilih aplikasi yang ingin dihubungkan ke tim CS dan AI Bot Anda.
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-3">
                  <div className="relative">
                    <Search
                      className="absolute left-3 top-2.5 h-4 w-4 text-slate-400"
                      strokeWidth={1.75}
                    />
                    <input
                      value={search}
                      onChange={(e) => setSearch(e.target.value)}
                      placeholder="Cari nama saluran..."
                      className="w-56 rounded-lg border border-slate-200 bg-white py-2 pl-9 pr-3 text-xs text-slate-900 outline-none transition focus:border-primary focus:ring-2 focus:ring-primary/20"
                    />
                  </div>
                  <label className="flex cursor-pointer items-center gap-2 text-xs font-medium text-slate-600">
                    <input
                      type="checkbox"
                      checked={onlyConnected}
                      onChange={(e) => setOnlyConnected(e.target.checked)}
                      className="h-4 w-4 rounded border-slate-300 text-primary focus:ring-primary/30"
                    />
                    Hanya yang terhubung
                  </label>
                </div>
              </div>

              <div className="mt-4 flex flex-wrap gap-2 border-t border-slate-100 pt-4">
                {CATEGORIES.map((cat) => (
                  <button
                    key={cat}
                    type="button"
                    onClick={() => setCategory(cat)}
                    className={`rounded-full px-3.5 py-1.5 text-xs font-semibold transition ${
                      category === cat
                        ? 'bg-primary text-primary-foreground shadow-sm'
                        : 'border border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                    }`}
                  >
                    {cat}
                  </button>
                ))}
              </div>
            </div>

            {/* Catalog Cards Grid */}
            {filteredCatalog.length === 0 ? (
              <EmptyState
                icon={Search}
                title="Saluran Tidak Ditemukan"
                description="Coba ubah kata kunci pencarian, kategori, atau matikan filter Hanya yang terhubung."
                actionLabel="Reset Filter"
                onAction={() => {
                  setCategory('Semua');
                  setSearch('');
                  setOnlyConnected(false);
                }}
              />
            ) : (
              <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
                {filteredCatalog.map((item) => {
                  const isRoadmap = item.availability === 'roadmap';
                  const activeCount =
                    item.type === 'whatsapp'
                      ? counts.whatsappConnected
                      : item.type === 'web_chat'
                        ? counts.webChatActive
                        : item.type === 'telegram'
                          ? counts.telegramActive
                          : item.type === 'meta_capi'
                            ? counts.metaCapiConfigured
                              ? 1
                              : 0
                            : 0;

                  const badgeTone = isRoadmap
                    ? 'slate'
                    : item.availability === 'native'
                      ? 'emerald'
                      : 'sky';

                  return (
                    <div
                      key={item.type}
                      className={`flex flex-col justify-between rounded-xl border bg-white p-5 shadow-[0_1px_2px_rgba(15,23,42,0.04)] transition ${
                        isRoadmap
                          ? 'border-slate-200/70 bg-slate-50/40'
                          : 'border-slate-200/80 hover:border-primary/50 hover:shadow-sm'
                      }`}
                    >
                      <div>
                        <div className="flex items-start justify-between gap-3">
                          <ChannelBrandIcon
                            type={item.type}
                            size="lg"
                            className={isRoadmap ? 'opacity-85' : undefined}
                          />
                          {item.badge ? (
                            <StatusBadge tone={badgeTone} dot={!isRoadmap}>
                              {item.badge}
                            </StatusBadge>
                          ) : null}
                        </div>

                        <h3 className="mt-4 font-heading text-sm font-semibold text-slate-900">
                          {item.title}
                        </h3>
                        <p className="mt-1 text-xs leading-relaxed text-slate-500">
                          {item.description}
                        </p>
                      </div>

                      <div className="mt-5 flex items-center justify-between border-t border-slate-100 pt-3.5">
                        {isRoadmap ? (
                          <span className="text-[11px] font-medium text-slate-400">
                            {item.category}
                          </span>
                        ) : activeCount > 0 ? (
                          <StatusBadge tone="emerald" dot>
                            <span className="tabular-nums">
                              {item.type === 'meta_capi'
                                ? 'Aktif'
                                : `${activeCount} Terhubung`}
                            </span>
                          </StatusBadge>
                        ) : (
                          <span className="text-[11px] text-slate-400">
                            {item.type === 'ticket_api' ? 'Siap dipakai via API' : 'Belum terhubung'}
                          </span>
                        )}

                        {item.href ? (
                          <Link
                            href={item.href}
                            className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 transition hover:border-primary/40 hover:bg-accent hover:text-accent-foreground"
                          >
                            {item.ctaLabel}
                            <ArrowRight className="h-3.5 w-3.5" strokeWidth={1.75} />
                          </Link>
                        ) : item.availability === 'native' ? (
                          <button
                            type="button"
                            onClick={() =>
                              openCreateDrawer(item.type === 'telegram' ? 'telegram' : 'web_chat')
                            }
                            className="inline-flex items-center gap-1 rounded-lg bg-primary px-3 py-1.5 text-xs font-semibold text-primary-foreground transition hover:bg-primary-hover"
                          >
                            <Plus className="h-3.5 w-3.5" strokeWidth={1.75} />
                            {activeCount > 0 ? 'Tambah' : 'Hubungkan'}
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={() => void handleRoadmapClick(item)}
                            className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-500 transition hover:bg-slate-50 hover:text-slate-700"
                          >
                            {item.ctaLabel}
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </>
        )}
      </div>

      <ConnectorDrawer
        open={drawerOpen}
        channelType={drawerChannelType}
        editing={editingConnector}
        apiBase={apiBase}
        onClose={() => setDrawerOpen(false)}
        onSaved={async () => {
          await loadSummary(true);
        }}
      />
    </AppShell>
  );
}
