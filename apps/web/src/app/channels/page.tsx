'use client';

import { useEffect, useState } from 'react';
import { useUiFeedback } from '@/components/UiFeedback';
import {
  Check,
  Copy,
  Phone,
  Plus,
  Power,
  QrCode,
  RefreshCw,
  ShieldCheck,
  SlidersHorizontal,
  Trash2,
  User,
  Users,
  Webhook,
} from 'lucide-react';
import { AppShell } from '@/components/AppShell';
import { ChannelStatusPill } from '@/components/StatusPill';
import { apiFetch } from '@/lib/api';

interface ChannelItem {
  id: string;
  name: string;
  phoneNumber: string | null;
  instanceName: string;
  engineType: 'WHATSAPP_CLOUD' | 'WHATSAPP_BAILEYS';
  numberKey: string;
  webhookForwardUrl: string | null;
  delayConfig: {
    minDelayMs: number;
    maxDelayMs: number;
    restEveryCount: number;
    restDurationMs: number;
  } | null;
  poolGroup: string | null;
  warmupDailyLimit: number;
  status: string;
  createdAt?: string;
}

const DELAY_PRESETS = [
  {
    label: 'Aman (Disarankan)',
    desc: 'Jeda 15–45 detik, istirahat 1 menit tiap 50 pesan',
    config: { minDelayMs: 15000, maxDelayMs: 45000, restEveryCount: 50, restDurationMs: 60000 },
  },
  {
    label: 'Normal',
    desc: 'Jeda 8–20 detik, istirahat 45 detik tiap 50 pesan',
    config: { minDelayMs: 8000, maxDelayMs: 20000, restEveryCount: 50, restDurationMs: 45000 },
  },
  {
    label: 'Cepat',
    desc: 'Jeda 3–8 detik, istirahat 30 detik tiap 100 pesan',
    config: { minDelayMs: 3000, maxDelayMs: 8000, restEveryCount: 100, restDurationMs: 30000 },
  },
];

export default function ChannelsPage() {
  const { alertDialog, confirmDialog, toast } = useUiFeedback();
  const [channels, setChannels] = useState<ChannelItem[]>([]);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [notice, setNotice] = useState<string>('');
  const [syncing, setSyncing] = useState(false);

  // Modals
  const [showAdd, setShowAdd] = useState(false);
  const [newName, setNewName] = useState('');
  const [newPhone, setNewPhone] = useState('');
  const [newEngine, setNewEngine] = useState<'WHATSAPP_BAILEYS' | 'WHATSAPP_CLOUD'>('WHATSAPP_BAILEYS');
  const [cloudToken, setCloudToken] = useState('');
  const [cloudNumberId, setCloudNumberId] = useState('');

  const [qrModal, setQrModal] = useState<{ name: string; base64?: string; code?: string } | null>(
    null,
  );
  const [delayTarget, setDelayTarget] = useState<ChannelItem | null>(null);
  const [forwardTarget, setForwardTarget] = useState<ChannelItem | null>(null);
  const [forwardUrl, setForwardUrl] = useState('');
  const [showBulkWebhook, setShowBulkWebhook] = useState(false);
  const [bulkWebhookUrl, setBulkWebhookUrl] = useState(
    'http://host.docker.internal:3001/api/v1/webhooks/evolution',
  );
  const [updatingBulkWebhook, setUpdatingBulkWebhook] = useState(false);

  const loadChannels = async () => {
    const res = await apiFetch<ChannelItem[]>('/channels');
    setChannels(res);
  };

  useEffect(() => {
    void loadChannels();
  }, []);

  const copyText = async (id: string, text: string) => {
    await navigator.clipboard.writeText(text);
    setCopiedId(id);
    setTimeout(() => setCopiedId(null), 2000);
  };

  const handleSyncStatus = async () => {
    setSyncing(true);
    try {
      await apiFetch('/channels/sync-status', { method: 'POST' });
      await loadChannels();
      setNotice('Status semua nomor WhatsApp berhasil disinkronkan.');
    } finally {
      setSyncing(false);
    }
  };

  const handleUpdateWebhookBulk = () => {
    setShowBulkWebhook(true);
  };

  const handleSubmitBulkWebhook = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedUrl = bulkWebhookUrl.trim();
    if (!trimmedUrl) {
      await alertDialog({
        title: 'URL Tujuan Belum Diisi',
        message: 'Silakan masukkan alamat Webhook URL terlebih dahulu.',
        variant: 'warning',
      });
      return;
    }
    setUpdatingBulkWebhook(true);
    try {
      await apiFetch('/channels/update-webhook', {
        method: 'POST',
        body: JSON.stringify({ webhookUrl: trimmedUrl }),
      });
      setNotice('Webhook URL seluruh nomor berhasil diperbarui.');
      toast('Webhook URL seluruh nomor berhasil diperbarui.', 'success');
      setShowBulkWebhook(false);
    } catch (err) {
      await alertDialog({
        title: 'Gagal Memperbarui Webhook URL',
        message:
          'Terjadi kendala saat memperbarui URL untuk semua nomor. Pastikan alamat URL valid lalu coba lagi.',
        detail: err instanceof Error ? err.message : undefined,
        variant: 'error',
      });
    } finally {
      setUpdatingBulkWebhook(false);
    }
  };

  const handleCreateChannel = async (e: React.FormEvent) => {
    e.preventDefault();
    await apiFetch('/channels', {
      method: 'POST',
      body: JSON.stringify({
        name: newName,
        phoneNumber: newPhone || undefined,
        engineType: newEngine,
        cloudCredentials:
          newEngine === 'WHATSAPP_CLOUD'
            ? { token: cloudToken, numberId: cloudNumberId }
            : undefined,
      }),
    });
    setShowAdd(false);
    setNewName('');
    setNewPhone('');
    await loadChannels();
    setNotice('Nomor WhatsApp baru berhasil ditambahkan!');
  };

  const handleOpenQr = async (ch: ChannelItem) => {
    const qr = await apiFetch<{ base64?: string; code?: string }>(`/channels/${ch.id}/qr`);
    setQrModal({ name: ch.name, base64: qr.base64, code: qr.code });
  };

  const handleSaveDelayPreset = async (config: (typeof DELAY_PRESETS)[0]['config']) => {
    if (!delayTarget) return;
    await apiFetch(`/channels/${delayTarget.id}`, {
      method: 'PATCH',
      body: JSON.stringify({ delayConfig: config }),
    });
    setDelayTarget(null);
    await loadChannels();
    setNotice('Jeda pengiriman aman berhasil diperbarui.');
  };

  const handleSaveForward = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!forwardTarget) return;
    await apiFetch(`/channels/${forwardTarget.id}`, {
      method: 'PATCH',
      body: JSON.stringify({ webhookForwardUrl: forwardUrl || null }),
    });
    setForwardTarget(null);
    await loadChannels();
    setNotice('Pengaturan Webhook Forward disimpan.');
  };

  const handleDeleteChannel = async (ch: ChannelItem) => {
    const ok = await confirmDialog({
      title: 'Hapus Nomor WhatsApp',
      message: `Hapus nomor WhatsApp "${ch.name}"? Koneksi ini akan diputus permanen.`,
      confirmLabel: 'Hapus Nomor',
    });
    if (!ok) return;
    await apiFetch(`/channels/${ch.id}`, { method: 'DELETE' });
    await loadChannels();
    toast(`Nomor "${ch.name}" berhasil dihapus.`, 'success');
    setNotice(`Nomor "${ch.name}" berhasil dihapus.`);
  };

  const handleDisconnectChannel = async (ch: ChannelItem) => {
    const ok = await confirmDialog({
      title: 'Putuskan Koneksi Nomor',
      message: `Putuskan koneksi WhatsApp "${ch.name}"? Anda dapat menyambungkan ulang kapan saja lewat Scan QR.`,
      confirmLabel: 'Disconnect',
    });
    if (!ok) return;
    await apiFetch(`/channels/${ch.id}/disconnect`, { method: 'POST' });
    await loadChannels();
    toast(`Koneksi "${ch.name}" diputuskan.`, 'success');
    setNotice(`Koneksi "${ch.name}" diputuskan.`);
  };

  const handleSyncContactsChannel = async (ch: ChannelItem) => {
    try {
      const res = await apiFetch<{ synced: number; totalFetched: number }>(
        `/channels/${ch.id}/sync-contacts`,
        { method: 'POST' },
      );
      await alertDialog({
        variant: res.synced > 0 ? 'success' : 'info',
        title: 'Sinkronisasi Kontak WhatsApp',
        message: `Sinkronisasi selesai untuk "${ch.name}": ${res.synced} kontak baru disimpan (dari ${res.totalFetched} kontak WA).`,
      });
    } catch (err) {
      await alertDialog({
        variant: 'error',
        title: 'Gagal Sinkronisasi Kontak',
        message:
          err instanceof Error
            ? err.message
            : 'Tidak dapat mengambil kontak WhatsApp saat ini. Pastikan perangkat terhubung.',
      });
    }
  };

  return (
    <AppShell
      title="Nomor WhatsApp"
      action={
        <div className="flex flex-wrap items-center gap-2">
          <button
            onClick={handleUpdateWebhookBulk}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
          >
            <Webhook className="h-3.5 w-3.5" />
            Update Webhook URL
          </button>
          <button
            onClick={handleSyncStatus}
            disabled={syncing}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${syncing ? 'animate-spin' : ''}`} />
            Sinkronkan Status
          </button>
          <button
            onClick={() => setShowAdd(true)}
            className="inline-flex items-center gap-1.5 rounded-xl bg-primary px-4 py-2 text-sm font-medium text-white hover:bg-primary-hover"
          >
            <Plus className="h-4 w-4" />
            Tambah Nomor Baru
          </button>
        </div>
      }
    >
      {notice && (
        <div className="mb-4 rounded-xl bg-emerald-50 px-4 py-3 text-sm text-emerald-800">
          {notice}
        </div>
      )}

      <div className="grid grid-cols-1 gap-5 md:grid-cols-2 xl:grid-cols-3">
        {channels.map((ch) => {
          const delaySecText = ch.delayConfig
            ? `Jeda ${Math.round(ch.delayConfig.minDelayMs / 1000)}-${Math.round(ch.delayConfig.maxDelayMs / 1000)}d`
            : `Batas ${ch.warmupDailyLimit}/hari`;
          const createdText = ch.createdAt
            ? new Date(ch.createdAt).toLocaleString('id-ID', {
                day: '2-digit',
                month: 'short',
                year: 'numeric',
                hour: '2-digit',
                minute: '2-digit',
              })
            : '-';

          return (
            <div
              key={ch.id}
              className="flex flex-col justify-between rounded-2xl border border-slate-200/80 bg-white p-5 shadow-sm transition duration-200 hover:-translate-y-0.5 hover:border-emerald-300 hover:shadow-md dark:border-neutral-800 dark:bg-neutral-800"
            >
              <div className="space-y-3">
                {/* Header: Icon + Name + Phone + Status Pill */}
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-center gap-3 overflow-hidden">
                    <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-emerald-50 text-emerald-600 dark:bg-emerald-500/10 dark:text-emerald-400">
                      <Phone className="h-4 w-4" />
                    </div>
                    <div className="min-w-0">
                      <h3 className="truncate text-sm font-bold text-slate-900 dark:text-white">
                        {ch.name}
                      </h3>
                      <p className="truncate text-xs text-slate-500 dark:text-neutral-400">
                        {ch.phoneNumber || 'Belum Terdeteksi'}
                      </p>
                    </div>
                  </div>
                  <ChannelStatusPill status={ch.status} />
                </div>

                {/* Row 1: Number Key Copy Bar */}
                <div className="flex items-center justify-between gap-2 rounded-xl bg-slate-50 px-3.5 py-2.5 dark:bg-neutral-900">
                  <span className="shrink-0 text-[11px] font-medium text-slate-500">
                    Number Key:
                  </span>
                  <div className="flex min-w-0 items-center gap-1.5">
                    <code className="truncate font-mono text-xs font-semibold text-emerald-700 dark:text-emerald-400">
                      {ch.numberKey}
                    </code>
                    <button
                      type="button"
                      onClick={() => copyText(ch.id, ch.numberKey)}
                      title="Salin Number Key"
                      className="rounded-md p-1 text-slate-400 transition hover:bg-white hover:text-emerald-600"
                    >
                      {copiedId === ch.id ? (
                        <Check className="h-3.5 w-3.5 text-emerald-600" />
                      ) : (
                        <Copy className="h-3.5 w-3.5" />
                      )}
                    </button>
                  </div>
                </div>

                {/* Row 2: Engine Badge + Delay Summary + Atur Jeda */}
                <div className="flex items-center justify-between gap-2 rounded-xl border border-slate-200/80 px-3.5 py-2 dark:border-neutral-700">
                  <div className="flex min-w-0 items-center gap-2">
                    <span
                      className={`inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide ${
                        ch.engineType === 'WHATSAPP_CLOUD'
                          ? 'bg-sky-50 text-sky-700 ring-1 ring-sky-200/80'
                          : 'bg-slate-100 text-slate-700 ring-1 ring-slate-200/80'
                      }`}
                    >
                      <User className="h-3 w-3" />
                      {ch.engineType === 'WHATSAPP_CLOUD' ? 'Resmi Cloud' : 'Personal'}
                    </span>
                    <span className="truncate text-[11px] text-slate-500">{delaySecText}</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => setDelayTarget(ch)}
                    className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-amber-200 bg-amber-50 px-2.5 py-1 text-[11px] font-semibold text-amber-700 transition hover:bg-amber-100"
                  >
                    <ShieldCheck className="h-3 w-3" />
                    Atur Jeda
                  </button>
                </div>

                {/* Row 3: Webhook Forward Strip */}
                <div className="flex items-center justify-between gap-2 rounded-xl border border-indigo-100 bg-indigo-50/50 px-3.5 py-2.5 dark:border-indigo-900/40 dark:bg-indigo-950/20">
                  <div className="flex min-w-0 items-center gap-2.5">
                    <Webhook className="h-4 w-4 shrink-0 text-indigo-600" />
                    <div className="min-w-0">
                      <div className="text-[10px] font-bold uppercase tracking-wider text-indigo-700 dark:text-indigo-400">
                        Webhook Forward:
                      </div>
                      <div className="truncate text-[11px] italic text-slate-500">
                        {ch.webhookForwardUrl ? ch.webhookForwardUrl : 'Nonaktif'}
                      </div>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setForwardTarget(ch);
                      setForwardUrl(ch.webhookForwardUrl ?? '');
                    }}
                    title="Atur Webhook Forward"
                    className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-indigo-200 bg-white text-indigo-600 transition hover:bg-indigo-50"
                  >
                    <SlidersHorizontal className="h-3.5 w-3.5" />
                  </button>
                </div>

                {/* Row 4: Metadata Box */}
                <div className="space-y-1 rounded-xl bg-slate-50/80 px-3.5 py-2.5 text-[11px] dark:bg-neutral-900/70">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-slate-500">Instance:</span>
                    <span className="truncate font-mono font-medium text-slate-700 dark:text-neutral-300">
                      {ch.instanceName}
                    </span>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-slate-500">Dibuat Pada:</span>
                    <span className="tabular-nums font-medium text-slate-700 dark:text-neutral-300">
                      {createdText}
                    </span>
                  </div>
                </div>
              </div>

              {/* Footer CTA: Online -> Sync Kontak + Disconnect | Offline -> Scan QR / Cloud */}
              <div className="mt-4 flex items-center gap-2 pt-1">
                {ch.status === 'open' || ch.status === 'connected' ? (
                  <>
                    <button
                      type="button"
                      onClick={() => void handleSyncContactsChannel(ch)}
                      className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-emerald-200 bg-emerald-50/70 px-3.5 py-2.5 text-xs font-semibold text-emerald-700 transition hover:bg-emerald-100"
                    >
                      <Users className="h-4 w-4" />
                      Sync Kontak
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleDisconnectChannel(ch)}
                      className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-xs font-semibold text-slate-700 transition hover:border-rose-200 hover:bg-rose-50 hover:text-rose-700"
                    >
                      <Power className="h-4 w-4 text-rose-500" />
                      Disconnect
                    </button>
                  </>
                ) : ch.engineType === 'WHATSAPP_BAILEYS' ? (
                  <button
                    type="button"
                    onClick={() => handleOpenQr(ch)}
                    className="inline-flex flex-1 items-center justify-center gap-2 rounded-xl bg-primary px-4 py-2.5 text-xs font-semibold text-white shadow-sm transition hover:bg-primary-hover"
                  >
                    <QrCode className="h-4 w-4" />
                    Scan QR
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => setDelayTarget(ch)}
                    className="inline-flex flex-1 items-center justify-center gap-2 rounded-xl bg-sky-600 px-4 py-2.5 text-xs font-semibold text-white shadow-sm transition hover:bg-sky-700"
                  >
                    Pengaturan Cloud API
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => handleDeleteChannel(ch)}
                  title="Hapus Nomor"
                  className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-slate-200 text-slate-400 transition hover:border-rose-200 hover:bg-rose-50 hover:text-rose-600"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              </div>
            </div>
          );
        })}
      </div>

      {/* Modal Tambah Nomor */}
      {showAdd && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-900/50 p-4">
          <form
            onSubmit={handleCreateChannel}
            className="w-full max-w-md rounded-2xl bg-white p-6 shadow-xl"
          >
            <h3 className="text-lg font-semibold text-slate-900">Tambah Nomor WhatsApp Baru</h3>
            <div className="mt-4 space-y-3">
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">Nama Nomor</label>
                <input
                  required
                  placeholder="Misal: CS Utama atau Kasir Cabang 1"
                  value={newName}
                  onChange={(e) => setNewName(e.target.value)}
                  className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">
                  Nomor Telepon (Opsional)
                </label>
                <input
                  placeholder="628123456789"
                  value={newPhone}
                  onChange={(e) => setNewPhone(e.target.value)}
                  className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">
                  Tipe Koneksi WhatsApp
                </label>
                <select
                  value={newEngine}
                  onChange={(e) =>
                    setNewEngine(e.target.value as 'WHATSAPP_BAILEYS' | 'WHATSAPP_CLOUD')
                  }
                  className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
                >
                  <option value="WHATSAPP_BAILEYS">Personal (Scan QR / Baileys)</option>
                  <option value="WHATSAPP_CLOUD">Resmi (Meta Cloud API)</option>
                </select>
              </div>
              {newEngine === 'WHATSAPP_CLOUD' && (
                <>
                  <input
                    required
                    placeholder="Meta Access Token"
                    value={cloudToken}
                    onChange={(e) => setCloudToken(e.target.value)}
                    className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
                  />
                  <input
                    required
                    placeholder="Phone Number ID"
                    value={cloudNumberId}
                    onChange={(e) => setCloudNumberId(e.target.value)}
                    className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
                  />
                </>
              )}
            </div>
            <div className="mt-6 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowAdd(false)}
                className="rounded-xl border border-slate-200 px-4 py-2 text-sm text-slate-600"
              >
                Batal
              </button>
              <button
                type="submit"
                className="rounded-xl bg-primary px-4 py-2 text-sm font-semibold text-white"
              >
                Simpan Nomor
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Modal Atur Jeda */}
      {delayTarget && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-900/50 p-4">
          <div className="w-full max-w-md rounded-2xl bg-white p-6 shadow-xl">
            <h3 className="text-lg font-semibold text-slate-900">
              Atur Jeda Pengiriman Aman — {delayTarget.name}
            </h3>
            <p className="mt-1 text-xs text-slate-500">
              Pilih kecepatan pengiriman agar nomor WhatsApp tetap aman dari blokir.
            </p>
            <div className="mt-4 space-y-2.5">
              {DELAY_PRESETS.map((preset) => (
                <button
                  key={preset.label}
                  onClick={() => handleSaveDelayPreset(preset.config)}
                  className="w-full rounded-xl border border-slate-200 p-3.5 text-left hover:border-emerald-500 hover:bg-emerald-50/40"
                >
                  <div className="text-sm font-semibold text-slate-900">{preset.label}</div>
                  <div className="text-xs text-slate-500">{preset.desc}</div>
                </button>
              ))}
            </div>
            <div className="mt-4 flex justify-end">
              <button
                onClick={() => setDelayTarget(null)}
                className="rounded-xl border border-slate-200 px-4 py-2 text-sm text-slate-600"
              >
                Tutup
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal Webhook Forward */}
      {forwardTarget && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-900/50 p-4">
          <form
            onSubmit={handleSaveForward}
            className="w-full max-w-md rounded-2xl bg-white p-6 shadow-xl"
          >
            <h3 className="text-lg font-semibold text-slate-900">
              Webhook Forward — {forwardTarget.name}
            </h3>
            <p className="mt-1 text-xs text-slate-500">
              Teruskan pesan masuk ke aplikasi ERP/POS/n8n eksternal secara otomatis.
            </p>
            <input
              type="url"
              placeholder="https://erp-anda.com/webhook/wa"
              value={forwardUrl}
              onChange={(e) => setForwardUrl(e.target.value)}
              className="mt-4 w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
            />
            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setForwardTarget(null)}
                className="rounded-xl border border-slate-200 px-4 py-2 text-sm text-slate-600"
              >
                Batal
              </button>
              <button
                type="submit"
                className="rounded-xl bg-primary px-4 py-2 text-sm font-semibold text-white"
              >
                Simpan
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Modal Scan QR */}
      {qrModal && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-900/50 p-4">
          <div className="w-full max-w-sm rounded-2xl bg-white p-6 text-center shadow-xl">
            <h3 className="text-lg font-semibold text-slate-900">Scan QR — {qrModal.name}</h3>
            <p className="mt-1 text-xs text-slate-500">
              Buka WhatsApp di HP Anda &rarr; Perangkat Tertaut &rarr; Tautkan Perangkat.
            </p>
            <div className="my-5 flex justify-center">
              {qrModal.base64 ? (
                <img src={qrModal.base64} alt="QR Code WhatsApp" className="h-56 w-56 rounded-xl" />
              ) : (
                <div className="rounded-xl bg-slate-100 p-6 text-xs text-slate-600">
                  QR Code belum tersedia atau nomor sudah terhubung.
                </div>
              )}
            </div>
            <button
              onClick={() => setQrModal(null)}
              className="w-full rounded-xl bg-slate-900 py-2 text-sm font-medium text-white"
            >
              Selesai
            </button>
          </div>
        </div>
      )}

      {/* Modal Update Webhook URL Global */}
      {showBulkWebhook && (
        <div
          className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-[2px] animate-fade-in"
          onClick={() => {
            if (!updatingBulkWebhook) setShowBulkWebhook(false);
          }}
          onKeyDown={(e) => {
            if (e.key === 'Escape' && !updatingBulkWebhook) setShowBulkWebhook(false);
          }}
          role="dialog"
          aria-modal="true"
          aria-labelledby="bulk-webhook-title"
        >
          <form
            noValidate
            onSubmit={(e) => void handleSubmitBulkWebhook(e)}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-2xl dark:border-neutral-700 dark:bg-neutral-900"
          >
            <h3
              id="bulk-webhook-title"
              className="text-lg font-semibold text-slate-900 dark:text-neutral-100"
            >
              Perbarui Webhook URL Global
            </h3>
            <p className="mt-1 text-xs text-slate-500 dark:text-neutral-400">
              Alamat penerima pesan WhatsApp ini akan diterapkan ke seluruh nomor yang terdaftar.
            </p>
            <label
              htmlFor="bulk-webhook-url"
              className="mt-4 block text-xs font-medium text-slate-700 dark:text-neutral-300"
            >
              Webhook URL Global
            </label>
            <input
              id="bulk-webhook-url"
              type="url"
              autoFocus
              value={bulkWebhookUrl}
              onChange={(e) => setBulkWebhookUrl(e.target.value)}
              placeholder="http://host.docker.internal:3001/api/v1/webhooks/evolution"
              className="mt-1.5 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/20 dark:border-neutral-700 dark:bg-neutral-950 dark:text-neutral-100"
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