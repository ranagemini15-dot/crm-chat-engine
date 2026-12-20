'use client';

import { useMemo, useState, type FormEvent } from 'react';
import {
  Activity,
  AlertTriangle,
  ChevronDown,
  Plus,
  RefreshCw,
  Search,
  Smartphone,
  Webhook,
  Wifi,
  X,
} from 'lucide-react';
import { AppShell } from '@/components/AppShell';
import { useUiFeedback } from '@/components/UiFeedback';
import { EmptyState, PageHeader, SectionSkeleton, StatCard } from '@/components/shared';
import {
  deleteChannelAction,
  disconnectChannelAction,
  restartChannelAction,
  syncAllChannelStatusAction,
  syncChannelContactsAction,
  updateBulkWebhookAction,
} from './actions';
import { ChannelCard } from './components/ChannelCard';
import { ChannelCreateModal } from './components/ChannelCreateModal';
import { ChannelQrModal } from './components/ChannelQrModal';
import { ChannelSettingsDrawer, type SettingsTabId } from './components/ChannelSettingsDrawer';
import { ChannelTestMessageModal } from './components/ChannelTestMessageModal';
import { useChannelsRealtime } from './hooks/useChannelsRealtime';
import {
  getDefaultWebhookDisplayUrl,
  isChannelOnline,
  type ChannelItem,
} from './types';

type FilterMode = 'all' | 'online' | 'attention' | 'cloud' | 'baileys';

export default function ChannelsPage() {
  const { alertDialog, confirmDialog, toast } = useUiFeedback();
  const {
    channels,
    agents,
    loading,
    error,
    busyIds,
    lastSyncedAt,
    setChannelBusy,
    refreshChannels,
  } = useChannelsRealtime();

  const [search, setSearch] = useState('');
  const [filterMode, setFilterMode] = useState<FilterMode>('all');
  const [syncingAll, setSyncingAll] = useState(false);
  const [showAdvancedMenu, setShowAdvancedMenu] = useState(false);

  // Modals & Drawers
  const [showCreate, setShowCreate] = useState(false);
  const [qrTarget, setQrTarget] = useState<ChannelItem | null>(null);
  const [settingsState, setSettingsState] = useState<{
    channel: ChannelItem;
    tab: SettingsTabId;
  } | null>(null);
  const [testTarget, setTestTarget] = useState<ChannelItem | null>(null);

  const [showBulkWebhook, setShowBulkWebhook] = useState(false);
  const [bulkWebhookUrl, setBulkWebhookUrl] = useState(() => getDefaultWebhookDisplayUrl());
  const [updatingBulkWebhook, setUpdatingBulkWebhook] = useState(false);

  // Live metrics
  const metrics = useMemo(() => {
    const total = channels.length;
    const online = channels.filter(isChannelOnline).length;
    const attention = total - online;
    const dailyCapacity = channels.reduce((sum, ch) => sum + (ch.warmupDailyLimit || 0), 0);
    return { total, online, attention, dailyCapacity };
  }, [channels]);

  const filteredChannels = useMemo(() => {
    const q = search.trim().toLowerCase();
    return channels.filter((ch) => {
      const online = isChannelOnline(ch);
      if (filterMode === 'online' && !online) return false;
      if (filterMode === 'attention' && online) return false;
      if (filterMode === 'cloud' && ch.engineType !== 'WHATSAPP_CLOUD') return false;
      if (filterMode === 'baileys' && ch.engineType !== 'WHATSAPP_BAILEYS') return false;

      if (!q) return true;
      return (
        ch.name.toLowerCase().includes(q) ||
        (ch.phoneNumber ?? '').toLowerCase().includes(q) ||
        (ch.poolGroup ?? '').toLowerCase().includes(q)
      );
    });
  }, [channels, filterMode, search]);

  const qrChannelLive = useMemo(() => {
    if (!qrTarget) return null;
    return channels.find((c) => c.id === qrTarget.id) ?? qrTarget;
  }, [channels, qrTarget]);

  const handleSyncAll = async () => {
    setSyncingAll(true);
    try {
      const res = await syncAllChannelStatusAction();
      if (!res.ok) {
        await alertDialog({
          variant: 'error',
          title: 'Gagal Sinkronisasi Status',
          message: res.error || 'Tidak dapat menyinkronkan status nomor saat ini.',
        });
        return;
      }
      await refreshChannels();
      toast(`Status ${res.data?.synced ?? 0} nomor WhatsApp berhasil diperbarui.`, 'success');
    } finally {
      setSyncingAll(false);
    }
  };

  const handleRestart = async (ch: ChannelItem) => {
    setChannelBusy(ch.id, true);
    try {
      const res = await restartChannelAction(ch.id);
      if (!res.ok) {
        await alertDialog({
          variant: 'error',
          title: 'Gagal Restart Sesi',
          message: res.error || 'Sesi tidak dapat disegarkan ulang saat ini.',
        });
        return;
      }
      await refreshChannels({ silent: true });
      toast(`Sesi "${ch.name}" sedang disegarkan ulang.`, 'info');
    } finally {
      setChannelBusy(ch.id, false);
    }
  };

  const handleDisconnect = async (ch: ChannelItem) => {
    const ok = await confirmDialog({
      title: 'Putuskan Koneksi Nomor',
      message: `Putuskan koneksi WhatsApp "${ch.name}"? Pesan tidak akan diterima hingga Anda menautkan ulang lewat Scan QR.`,
      confirmLabel: 'Ya, Putuskan',
      danger: true,
    });
    if (!ok) return;

    setChannelBusy(ch.id, true);
    try {
      const res = await disconnectChannelAction(ch.id);
      if (!res.ok) {
        await alertDialog({
          variant: 'error',
          title: 'Gagal Memutus Koneksi',
          message: res.error || 'Terjadi kendala saat memutus koneksi nomor.',
        });
        return;
      }
      await refreshChannels({ silent: true });
      toast(`Koneksi "${ch.name}" berhasil diputuskan.`, 'success');
    } finally {
      setChannelBusy(ch.id, false);
    }
  };

  const handleDelete = async (ch: ChannelItem) => {
    const ok = await confirmDialog({
      title: 'Hapus Nomor WhatsApp',
      message: `Hapus nomor "${ch.name}" secara permanen dari daftar aktif? Koneksi perangkat akan diputus dan sesi akan dibersihkan.`,
      confirmLabel: 'Hapus Nomor',
      danger: true,
    });
    if (!ok) return;

    setChannelBusy(ch.id, true);
    try {
      const res = await deleteChannelAction(ch.id);
      if (!res.ok) {
        await alertDialog({
          variant: 'error',
          title: 'Gagal Menghapus Nomor',
          message: res.error || 'Nomor tidak dapat dihapus saat ini.',
        });
        return;
      }
      await refreshChannels({ silent: true });
      toast(`Nomor "${ch.name}" berhasil dihapus.`, 'success');
    } finally {
      setChannelBusy(ch.id, false);
    }
  };

  const handleSyncContacts = async (ch: ChannelItem) => {
    setChannelBusy(ch.id, true);
    try {
      const res = await syncChannelContactsAction(ch.id);
      if (!res.ok || !res.data) {
        await alertDialog({
          variant: 'error',
          title: 'Gagal Sinkronisasi Kontak',
          message:
            res.error || 'Tidak dapat mengambil kontak WhatsApp saat ini. Pastikan perangkat terhubung.',
        });
        return;
      }
      await alertDialog({
        variant: res.data.synced > 0 ? 'success' : 'info',
        title: 'Sinkronisasi Kontak Selesai',
        message: `Berhasil menambahkan ${res.data.synced} kontak baru dari total ${res.data.totalFetched} kontak WhatsApp di "${ch.name}".`,
      });
    } finally {
      setChannelBusy(ch.id, false);
    }
  };

  const handleCopyWebhook = async (url: string, label: string) => {
    try {
      await navigator.clipboard.writeText(url);
      toast(`${label} berhasil disalin!`, 'success');
    } catch {
      toast('Browser membatasi akses clipboard. Salin secara manual dari Pengaturan.', 'info');
    }
  };

  const handleSubmitBulkWebhook = async (e: FormEvent) => {
    e.preventDefault();
    const trimmed = bulkWebhookUrl.trim();
    if (!trimmed) {
      await alertDialog({
        variant: 'warning',
        title: 'Alamat URL Kosong',
        message: 'Masukkan alamat Webhook URL terlebih dahulu.',
      });
      return;
    }

    setUpdatingBulkWebhook(true);
    try {
      const res = await updateBulkWebhookAction(trimmed);
      if (!res.ok || !res.data) {
        await alertDialog({
          variant: 'error',
          title: 'Gagal Memperbarui Webhook URL',
          message: res.error || 'Terjadi kendala saat memperbarui URL untuk seluruh nomor.',
        });
        return;
      }
      setShowBulkWebhook(false);
      if ((res.data.failedCount ?? 0) > 0) {
        await alertDialog({
          variant: 'warning',
          title: 'Sebagian Nomor Gagal Diperbarui',
          message: `${res.data.updatedCount} nomor berhasil diperbarui, ${res.data.failedCount} nomor gagal.`,
          detail: res.data.failed?.map((f) => `${f.name}: ${f.reason}`).join('\n'),
        });
      } else {
        toast(`Webhook URL berhasil diterapkan ke ${res.data.updatedCount} nomor.`, 'success');
      }
    } finally {
      setUpdatingBulkWebhook(false);
    }
  };

  const filterChips: Array<{ id: FilterMode; label: string; count?: number }> = [
    { id: 'all', label: 'Semua', count: metrics.total },
    { id: 'online', label: 'Terhubung', count: metrics.online },
    { id: 'attention', label: 'Perlu Perhatian', count: metrics.attention },
    { id: 'baileys', label: 'Personal (QR)' },
    { id: 'cloud', label: 'Resmi Cloud' },
  ];

  return (
    <AppShell title="Nomor WhatsApp">
      <div className="space-y-6">
        <PageHeader
          icon={Smartphone}
          title="Nomor WhatsApp"
          description="Kelola koneksi multi-nomor, penugasan agen, jam operasional, dan keamanan pengiriman Anda."
          actions={
            <>
              <div className="relative">
                <button
                  type="button"
                  onClick={() => setShowAdvancedMenu((v) => !v)}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 transition hover:bg-slate-50 dark:border-neutral-700 dark:bg-neutral-900 dark:text-neutral-200"
                >
                  Pengaturan Lanjutan
                  <ChevronDown className="h-3.5 w-3.5" strokeWidth={1.75} />
                </button>
                {showAdvancedMenu && (
                  <>
                    <div
                      className="fixed inset-0 z-20"
                      onClick={() => setShowAdvancedMenu(false)}
                      aria-hidden="true"
                    />
                    <div className="absolute right-0 z-30 mt-1.5 w-60 rounded-xl border border-slate-200 bg-white p-1.5 shadow-lg dark:border-neutral-700 dark:bg-neutral-900">
                      <button
                        type="button"
                        onClick={() => {
                          setShowAdvancedMenu(false);
                          setShowBulkWebhook(true);
                        }}
                        className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-xs font-medium text-slate-700 transition hover:bg-slate-100 dark:text-neutral-200 dark:hover:bg-neutral-800"
                      >
                        <Webhook className="h-4 w-4 text-primary" strokeWidth={1.75} />
                        Perbarui Webhook URL Global
                      </button>
                    </div>
                  </>
                )}
              </div>

              <button
                type="button"
                disabled={syncingAll}
                onClick={() => void handleSyncAll()}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 transition hover:bg-slate-50 disabled:opacity-50 dark:border-neutral-700 dark:bg-neutral-900 dark:text-neutral-200"
              >
                <RefreshCw
                  className={`h-3.5 w-3.5 ${syncingAll ? 'animate-spin' : ''}`}
                  strokeWidth={1.75}
                />
                Sinkronkan Status
              </button>

              <button
                type="button"
                onClick={() => setShowCreate(true)}
                className="inline-flex items-center gap-1.5 rounded-lg bg-primary px-4 py-2 text-xs font-semibold text-primary-foreground shadow-sm transition hover:bg-primary-hover"
              >
                <Plus className="h-4 w-4" strokeWidth={1.75} />
                Tambah Nomor Baru
              </button>
            </>
          }
        />

        {/* Summary Stat Cards */}
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <StatCard
            label="Total Nomor Terdaftar"
            value={metrics.total}
            subtext="Nomor aktif dalam workspace ini"
            icon={Smartphone}
            accent="sky"
          />
          <StatCard
            label="Terhubung Online"
            value={metrics.online}
            subtext={
              metrics.total > 0
                ? `${Math.round((metrics.online / metrics.total) * 100)}% siap menerima & mengirim`
                : 'Belum ada nomor aktif'
            }
            icon={Wifi}
            accent="emerald"
          />
          <StatCard
            label="Perlu Perhatian"
            value={metrics.attention}
            subtext="Terputus, menunggu QR, atau dibatasi"
            icon={AlertTriangle}
            accent={metrics.attention > 0 ? 'rose' : 'emerald'}
          />
          <StatCard
            label="Kapasitas Harian"
            value={metrics.dailyCapacity.toLocaleString('id-ID')}
            subtext="Total batas aman warmup per hari"
            icon={Activity}
            accent="amber"
          />
        </div>

        {/* Search & Filter Toolbar */}
        <div className="flex flex-col gap-3 rounded-xl border border-slate-200/80 bg-white p-3.5 shadow-[0_1px_2px_rgba(15,23,42,0.04)] sm:flex-row sm:items-center sm:justify-between dark:border-neutral-800 dark:bg-neutral-900">
          <div className="flex flex-wrap items-center gap-1.5">
            {filterChips.map((chip) => (
              <button
                key={chip.id}
                type="button"
                onClick={() => setFilterMode(chip.id)}
                className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                  filterMode === chip.id
                    ? 'bg-primary text-primary-foreground shadow-sm'
                    : 'bg-slate-100/80 text-slate-600 hover:bg-slate-200/70 dark:bg-neutral-800 dark:text-neutral-300'
                }`}
              >
                <span>{chip.label}</span>
                {typeof chip.count === 'number' && (
                  <span
                    className={`rounded-full px-1.5 py-0.5 text-[10px] tabular-nums ${
                      filterMode === chip.id
                        ? 'bg-white/20 text-primary-foreground'
                        : 'bg-white text-slate-500 dark:bg-neutral-900 dark:text-neutral-400'
                    }`}
                  >
                    {chip.count}
                  </span>
                )}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-2.5">
            <div className="relative flex-1 sm:w-64 sm:flex-none">
              <Search
                className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400"
                strokeWidth={1.75}
              />
              <input
                type="search"
                placeholder="Cari nama, nomor, atau grup..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                className="w-full rounded-lg border border-slate-200 bg-slate-50/60 py-1.5 pl-8 pr-3 text-xs text-slate-900 placeholder:text-slate-400 focus:border-primary focus:bg-white focus:outline-none focus:ring-2 focus:ring-primary/20 dark:border-neutral-700 dark:bg-neutral-950 dark:text-white"
              />
            </div>
            {lastSyncedAt && (
              <span className="hidden text-[11px] text-slate-400 tabular-nums xl:inline">
                Sinkron{' '}
                {lastSyncedAt.toLocaleTimeString('id-ID', {
                  hour: '2-digit',
                  minute: '2-digit',
                })}
              </span>
            )}
          </div>
        </div>

        {/* Error notice */}
        {error && (
          <div className="flex items-center justify-between gap-3 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs text-rose-800 dark:border-rose-900/50 dark:bg-rose-950/30 dark:text-rose-200">
            <span>{error}</span>
            <button
              type="button"
              onClick={() => void refreshChannels()}
              className="shrink-0 font-semibold underline hover:no-underline"
            >
              Muat Ulang
            </button>
          </div>
        )}

        {/* Content Grid */}
        {loading ? (
          <SectionSkeleton variant="cards" rows={3} className="lg:grid-cols-3" />
        ) : channels.length === 0 ? (
          <EmptyState
            icon={Smartphone}
            title="Belum Ada Nomor WhatsApp Terhubung"
            description="Tambahkan nomor WhatsApp pertama Anda (Personal via Scan QR atau Resmi Meta Cloud API) untuk mulai melayani pelanggan dan mengirim broadcast."
            actionLabel="+ Tambah Nomor Pertama"
            onAction={() => setShowCreate(true)}
          />
        ) : filteredChannels.length === 0 ? (
          <EmptyState
            icon={Search}
            title="Nomor Tidak Ditemukan"
            description="Tidak ada nomor WhatsApp yang sesuai dengan filter atau kata kunci pencarian saat ini."
            actionLabel="Reset Filter"
            onAction={() => {
              setFilterMode('all');
              setSearch('');
            }}
          />
        ) : (
          <div className="grid grid-cols-1 gap-5 md:grid-cols-2 xl:grid-cols-3">
            {filteredChannels.map((ch) => (
              <ChannelCard
                key={ch.id}
                channel={ch}
                agents={agents}
                isBusy={busyIds.has(ch.id)}
                onOpenQr={(item) => setQrTarget(item)}
                onOpenSettings={(item, tab = 'general') =>
                  setSettingsState({ channel: item, tab })
                }
                onOpenTestMessage={(item) => setTestTarget(item)}
                onRestart={(item) => void handleRestart(item)}
                onDisconnect={(item) => void handleDisconnect(item)}
                onDelete={(item) => void handleDelete(item)}
                onSyncContacts={(item) => void handleSyncContacts(item)}
                onCopyWebhook={(url, label) => void handleCopyWebhook(url, label)}
                onKeyCopied={() => toast('Kunci nomor berhasil disalin!', 'success')}
              />
            ))}
          </div>
        )}
      </div>

      {/* Modals & Drawers */}
      <ChannelCreateModal
        open={showCreate}
        agents={agents}
        onClose={() => setShowCreate(false)}
        onCreated={(created, openQrNow) => {
          setShowCreate(false);
          void refreshChannels({ silent: true });
          toast(`Nomor "${created.name}" berhasil ditambahkan!`, 'success');
          if (openQrNow) {
            setQrTarget(created);
          }
        }}
      />

      <ChannelQrModal
        channel={qrChannelLive}
        realtimeConnected={qrChannelLive ? isChannelOnline(qrChannelLive) : false}
        onClose={() => setQrTarget(null)}
        onConnected={() => {
          toast('Nomor WhatsApp berhasil terhubung!', 'success');
          void refreshChannels({ silent: true });
        }}
        onCopySuccess={(msg) => toast(msg, 'success')}
      />

      <ChannelSettingsDrawer
        channel={settingsState?.channel ?? null}
        initialTab={settingsState?.tab ?? 'general'}
        agents={agents}
        onClose={() => setSettingsState(null)}
        onSaved={() => void refreshChannels({ silent: true })}
      />

      <ChannelTestMessageModal
        channel={testTarget}
        onClose={() => setTestTarget(null)}
      />

      {/* Modal Update Webhook URL Global (Pengaturan Lanjutan) */}
      {showBulkWebhook && (
        <div
          className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-[2px]"
          role="dialog"
          aria-modal="true"
          aria-labelledby="bulk-webhook-title"
          onClick={() => {
            if (!updatingBulkWebhook) setShowBulkWebhook(false);
          }}
        >
          <form
            noValidate
            onSubmit={(e) => void handleSubmitBulkWebhook(e)}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-2xl dark:border-neutral-700 dark:bg-neutral-900"
          >
            <div className="flex items-start justify-between gap-2">
              <div>
                <h3
                  id="bulk-webhook-title"
                  className="font-heading text-base font-bold text-slate-900 dark:text-neutral-100"
                >
                  Perbarui Webhook URL Global
                </h3>
                <p className="mt-1 text-xs text-slate-500 dark:text-neutral-400">
                  Alamat penerima event WhatsApp ini akan diterapkan ke seluruh nomor aktif Anda.
                </p>
              </div>
              <button
                type="button"
                disabled={updatingBulkWebhook}
                onClick={() => setShowBulkWebhook(false)}
                aria-label="Tutup"
                className="rounded-lg p-1 text-slate-400 transition hover:bg-slate-100"
              >
                <X className="h-4 w-4" strokeWidth={1.75} />
              </button>
            </div>
            <label
              htmlFor="bulk-webhook-url"
              className="mt-4 block text-xs font-medium text-slate-700 dark:text-neutral-300"
            >
              Alamat Webhook URL
            </label>
            <input
              id="bulk-webhook-url"
              type="url"
              autoFocus
              value={bulkWebhookUrl}
              onChange={(e) => setBulkWebhookUrl(e.target.value)}
              placeholder="https://domain-anda.com/api/v1/webhooks/evolution"
              className="mt-1.5 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-900 focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/20 dark:border-neutral-700 dark:bg-neutral-950 dark:text-neutral-100"
            />
            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                disabled={updatingBulkWebhook}
                onClick={() => setShowBulkWebhook(false)}
                className="rounded-lg border border-slate-200 px-4 py-2 text-xs font-semibold text-slate-700 transition hover:bg-slate-50 disabled:opacity-50 dark:border-neutral-700 dark:text-neutral-200 dark:hover:bg-neutral-800"
              >
                Batal
              </button>
              <button
                type="submit"
                disabled={updatingBulkWebhook}
                className="rounded-lg bg-primary px-4 py-2 text-xs font-semibold text-primary-foreground shadow-sm transition hover:bg-primary-hover disabled:opacity-50"
              >
                {updatingBulkWebhook ? 'Menyimpan...' : 'Simpan untuk Semua'}
              </button>
            </div>
          </form>
        </div>
      )}
    </AppShell>
  );
}
