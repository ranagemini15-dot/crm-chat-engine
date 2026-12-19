'use client';

import Link from 'next/link';
import { useEffect, useMemo, useState } from 'react';
import {
  Check,
  CheckCircle2,
  Copy,
  Globe,
  Layers,
  Mail,
  MessageCircle,
  Search,
  Send,
  ShoppingBag,
  Sparkles,
  Ticket,
  Trash2,
  X,
} from 'lucide-react';
import { AppShell } from '@/components/AppShell';
import { useUiFeedback } from '@/components/UiFeedback';
import { apiFetch } from '@/lib/api';

interface ConnectorRow {
  id: string;
  channelType: string;
  name: string;
  channelId: string | null;
  publicKey: string | null;
  config: Record<string, unknown>;
  isActive: boolean;
  createdAt: string;
}

interface CatalogItem {
  type: string;
  title: string;
  category: 'Messaging' | 'Chat Widget' | 'Social Media' | 'Commerce' | 'Ads';
  description: string;
  badge?: string;
  href?: string;
  icon: typeof Globe;
  accent: string;
}

const CATALOG: CatalogItem[] = [
  {
    type: 'whatsapp',
    title: 'WhatsApp API & Scan QR',
    category: 'Messaging',
    description: 'Hubungkan nomor WhatsApp Cloud API resmi atau Personal (Scan QR) dalam satu panel.',
    badge: 'Aktif',
    href: '/channels',
    icon: MessageCircle,
    accent: 'bg-emerald-50 text-emerald-600',
  },
  {
    type: 'web_chat',
    title: 'Embedded Live Chat (Web Chat)',
    category: 'Chat Widget',
    description: 'Pasang widget live chat 24/7 di website Anda dengan 1 baris script, terhubung ke Inbox & AI.',
    badge: 'Baru',
    icon: Globe,
    accent: 'bg-blue-50 text-blue-600',
  },
  {
    type: 'telegram',
    title: 'Telegram Bot',
    category: 'Messaging',
    description: 'Sambungkan bot Telegram (@BotFather) agar pesan pelanggan masuk ke Inbox & dijawab AI.',
    badge: 'Siap Pakai',
    icon: Send,
    accent: 'bg-sky-50 text-sky-600',
  },
  {
    type: 'meta_capi',
    title: 'Meta Conversion API (CAPI)',
    category: 'Ads',
    description: 'Kirim event konversi iklan (Lead / Purchase) langsung ke Meta Ads secara akurat.',
    badge: 'Beta',
    icon: Sparkles,
    accent: 'bg-indigo-50 text-indigo-600',
  },
  {
    type: 'ticket_api',
    title: 'Ticket Creation Integration',
    category: 'Chat Widget',
    description: 'Buat tiket layanan pelanggan otomatis ke Inbox dari aplikasi web, POS, atau ERP Anda.',
    href: '/integrations',
    icon: Ticket,
    accent: 'bg-amber-50 text-amber-600',
  },
  {
    type: 'instagram',
    title: 'Instagram DM API',
    category: 'Social Media',
    description: 'Kelola dan balas DM Instagram pelanggan secara otomatis (butuh Meta App credentials).',
    icon: Layers,
    accent: 'bg-pink-50 text-pink-600',
  },
  {
    type: 'messenger',
    title: 'Facebook Messenger',
    category: 'Social Media',
    description: 'Balas pesan masuk dari halaman Facebook Anda langsung di ruang Inbox terpadu.',
    icon: MessageCircle,
    accent: 'bg-blue-50 text-blue-700',
  },
  {
    type: 'tokopedia',
    title: 'Tokopedia Chat',
    category: 'Commerce',
    description: 'Kelola chat pembeli dari toko Tokopedia Seller Anda (butuh kredensial Seller Partner).',
    icon: ShoppingBag,
    accent: 'bg-emerald-50 text-emerald-700',
  },
  {
    type: 'shopee',
    title: 'Shopee Chat',
    category: 'Commerce',
    description: 'Sinkronisasi pesan pembeli dari toko Shopee ke Inbox CRM (butuh Shopee Open API).',
    icon: ShoppingBag,
    accent: 'bg-orange-50 text-orange-600',
  },
  {
    type: 'email',
    title: 'Email Inbox',
    category: 'Messaging',
    description: 'Terima dan balas email dukungan pelanggan langsung dari Inbox omnichannel.',
    icon: Mail,
    accent: 'bg-rose-50 text-rose-600',
  },
];

const CATEGORIES = ['Semua', 'Messaging', 'Chat Widget', 'Social Media', 'Commerce', 'Ads'] as const;

export default function OmnichannelPage() {
  const { confirmDialog, toast } = useUiFeedback();
  const [connectors, setConnectors] = useState<ConnectorRow[]>([]);
  const [category, setCategory] = useState<(typeof CATEGORIES)[number]>('Semua');
  const [search, setSearch] = useState('');
  const [onlyConnected, setOnlyConnected] = useState(false);
  const [activeType, setActiveType] = useState<CatalogItem | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  // Form states for modal
  const [name, setName] = useState('');
  const [greeting, setGreeting] = useState('Halo Kak! Ada yang bisa kami bantu hari ini?');
  const [primaryColor, setPrimaryColor] = useState('#2563EB');
  const [botToken, setBotToken] = useState('');
  const [webhookBaseUrl, setWebhookBaseUrl] = useState('');
  const [pixelId, setPixelId] = useState('');
  const [accessToken, setAccessToken] = useState('');
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState('');

  const apiBase = (process.env.NEXT_PUBLIC_API_URL || 'http://localhost:3001/api/v1').replace(
    /\/$/,
    '',
  );

  async function loadConnectors() {
    try {
      const data = await apiFetch<ConnectorRow[]>('/omnichannel');
      setConnectors(data ?? []);
    } catch {
      // handled
    }
  }

  useEffect(() => {
    void loadConnectors();
  }, []);

  const filteredCatalog = useMemo(() => {
    const q = search.trim().toLowerCase();
    return CATALOG.filter((item) => {
      if (category !== 'Semua' && item.category !== category) return false;
      if (q && !item.title.toLowerCase().includes(q) && !item.description.toLowerCase().includes(q)) {
        return false;
      }
      if (onlyConnected) {
        if (item.type === 'whatsapp' || item.type === 'ticket_api') return true;
        return connectors.some((c) => c.channelType === item.type && c.isActive);
      }
      return true;
    });
  }, [category, search, onlyConnected, connectors]);

  async function handleCreateConnector(e: React.FormEvent) {
    e.preventDefault();
    if (!activeType) return;
    setSaving(true);
    setFeedback('');
    try {
      let config: Record<string, unknown> = {};
      if (activeType.type === 'web_chat') {
        config = { greeting, primaryColor };
      } else if (activeType.type === 'telegram') {
        config = { botToken };
      } else if (activeType.type === 'meta_capi') {
        config = { pixelId, accessToken };
      } else {
        config = { accessToken };
      }

      await apiFetch('/omnichannel', {
        method: 'POST',
        body: JSON.stringify({
          channelType: activeType.type,
          name: name.trim() || activeType.title,
          config,
          isActive: true,
        }),
      });
      setName('');
      setBotToken('');
      setAccessToken('');
      setFeedback('Saluran berhasil disimpan dan diaktifkan!');
      await loadConnectors();
    } catch (err) {
      setFeedback(err instanceof Error ? err.message : 'Gagal menyimpan saluran');
    } finally {
      setSaving(false);
    }
  }

  async function handleTestTelegram(id: string) {
    setFeedback('');
    try {
      const res = await apiFetch<{ botUsername?: string; webhookSet?: boolean }>(
        `/omnichannel/${id}/test-telegram`,
        {
          method: 'POST',
          body: JSON.stringify({ webhookBaseUrl: webhookBaseUrl.trim() || undefined }),
        },
      );
      setFeedback(
        `Terhubung ke @${res.botUsername}${res.webhookSet ? ' & Webhook berhasil didaftarkan!' : '!'}` ,
      );
    } catch (err) {
      setFeedback(err instanceof Error ? err.message : 'Tes Telegram gagal');
    }
  }

  async function handleDelete(id: string) {
    const ok = await confirmDialog({
      title: 'Hapus Koneksi Saluran',
      message: 'Hapus koneksi saluran omnichannel ini?',
      confirmLabel: 'Hapus Saluran',
    });
    if (!ok) return;
    await apiFetch(`/omnichannel/${id}`, { method: 'DELETE' });
    toast('Koneksi saluran berhasil dihapus.', 'success');
    await loadConnectors();
  }

  async function copyText(id: string, text: string) {
    await navigator.clipboard.writeText(text);
    setCopiedKey(id);
    setTimeout(() => setCopiedKey(null), 2000);
  }

  return (
    <AppShell title="Saluran & Integrasi Omnichannel">
      <div className="space-y-6">
        {/* Header Filter Bar */}
        <div className="rounded-2xl border border-slate-200/80 bg-white p-5">
          <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
            <div>
              <h2 className="text-lg font-bold text-slate-900">
                Hubungkan Saluran Komunikasi Pelanggan
              </h2>
              <p className="mt-0.5 text-xs text-slate-500">
                Semua chat dari WhatsApp, Web Chat, Telegram, dan saluran lain masuk ke satu
                Inbox terpadu & dijawab AI Bot yang sama.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-3">
              <div className="relative">
                <Search className="absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
                <input
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Cari nama saluran..."
                  className="rounded-xl border border-slate-200 py-2 pl-9 pr-3 text-xs outline-none focus:border-emerald-500"
                />
              </div>
              <label className="flex cursor-pointer items-center gap-2 text-xs font-medium text-slate-600">
                <input
                  type="checkbox"
                  checked={onlyConnected}
                  onChange={(e) => setOnlyConnected(e.target.checked)}
                  className="h-4 w-4 rounded border-slate-300 text-blue-600"
                />
                Tampilkan yang terhubung
              </label>
            </div>
          </div>

          <div className="mt-4 flex flex-wrap gap-2 border-t border-slate-100 pt-4">
            {CATEGORIES.map((cat) => (
              <button
                key={cat}
                onClick={() => setCategory(cat)}
                className={`rounded-full px-3.5 py-1.5 text-xs font-semibold transition ${
                  category === cat
                    ? 'bg-emerald-600 text-white shadow-sm'
                    : 'border border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                }`}
              >
                {cat}
              </button>
            ))}
          </div>
        </div>

        {/* Channel Cards Grid */}
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
          {filteredCatalog.map((item) => {
            const Icon = item.icon;
            const connectedList = connectors.filter((c) => c.channelType === item.type && c.isActive);
            return (
              <div
                key={item.type}
                className="relative flex flex-col justify-between rounded-2xl border border-slate-200/80 bg-white p-5 transition hover:border-blue-300 hover:shadow-sm"
              >
                {item.badge && (
                  <span className="absolute right-4 top-4 rounded-full bg-blue-50 px-2.5 py-0.5 text-[10px] font-bold text-blue-700">
                    {item.badge}
                  </span>
                )}
                <div>
                  <div className={`inline-flex h-11 w-11 items-center justify-center rounded-xl ${item.accent}`}>
                    <Icon className="h-5 w-5" />
                  </div>
                  <h3 className="mt-3 text-sm font-bold text-slate-900">{item.title}</h3>
                  <p className="mt-1 text-xs leading-relaxed text-slate-500">{item.description}</p>
                </div>

                <div className="mt-5 flex items-center justify-between border-t border-slate-100 pt-3">
                  {connectedList.length > 0 ? (
                    <span className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-700">
                      <CheckCircle2 className="h-3.5 w-3.5" />
                      {connectedList.length} Terhubung
                    </span>
                  ) : (
                    <span className="text-[11px] text-slate-400">{item.category}</span>
                  )}

                  {item.href ? (
                    <Link
                      href={item.href}
                      className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-semibold text-blue-700 hover:bg-blue-50"
                    >
                      Kelola
                    </Link>
                  ) : (
                    <button
                      onClick={() => {
                        setActiveType(item);
                        setFeedback('');
                        setName(item.title);
                      }}
                      className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-semibold text-blue-700 hover:bg-blue-50"
                    >
                      Kelola
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Manage Channel Modal */}
      {activeType && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-900/50 p-4">
          <div className="max-h-[90vh] w-full max-w-xl overflow-y-auto rounded-2xl bg-white p-6 shadow-xl">
            <div className="flex items-center justify-between border-b border-slate-200 pb-4">
              <div>
                <h3 className="text-lg font-bold text-slate-900">Kelola {activeType.title}</h3>
                <p className="text-xs text-slate-500">{activeType.description}</p>
              </div>
              <button
                onClick={() => setActiveType(null)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {feedback && (
              <div className="mt-4 rounded-xl bg-blue-50 px-3.5 py-2.5 text-xs font-medium text-blue-800">
                {feedback}
              </div>
            )}

            {/* Existing instances for this type */}
            {connectors.filter((c) => c.channelType === activeType.type).length > 0 && (
              <div className="mt-4 space-y-3">
                <p className="text-xs font-bold uppercase tracking-wide text-slate-500">
                  Koneksi Terdaftar
                </p>
                {connectors
                  .filter((c) => c.channelType === activeType.type)
                  .map((conn) => {
                    const embedCode = conn.publicKey
                      ? `<script src="${apiBase}/widget/embed.js?key=${conn.publicKey}" async></script>`
                      : null;
                    return (
                      <div
                        key={conn.id}
                        className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 text-xs space-y-2"
                      >
                        <div className="flex items-center justify-between">
                          <span className="font-bold text-slate-900">{conn.name}</span>
                          <button
                            onClick={() => handleDelete(conn.id)}
                            className="text-rose-600 hover:underline inline-flex items-center gap-1"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                            Hapus
                          </button>
                        </div>

                        {embedCode && (
                          <div className="space-y-1.5">
                            <p className="text-[11px] font-medium text-slate-600">
                              Tempel kode ini sebelum &lt;/body&gt; di website Anda:
                            </p>
                            <div className="flex items-center gap-2">
                              <code className="flex-1 truncate rounded-lg bg-slate-900 px-2.5 py-1.5 text-[11px] text-emerald-300">
                                {embedCode}
                              </code>
                              <button
                                onClick={() => copyText(conn.id, embedCode)}
                                className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-2.5 py-1.5 font-semibold text-white hover:bg-emerald-700"
                              >
                                {copiedKey === conn.id ? (
                                  <>
                                    <Check className="h-3.5 w-3.5" />
                                    Disalin
                                  </>
                                ) : (
                                  <>
                                    <Copy className="h-3.5 w-3.5" />
                                    Salin
                                  </>
                                )}
                              </button>
                            </div>
                          </div>
                        )}

                        {conn.channelType === 'telegram' && (
                          <div className="space-y-2 pt-1">
                            <input
                              value={webhookBaseUrl}
                              onChange={(e) => setWebhookBaseUrl(e.target.value)}
                              placeholder="URL Publik HTTPS Anda (opsional untuk setWebhook otomatis)"
                              className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs"
                            />
                            <button
                              type="button"
                              onClick={() => handleTestTelegram(conn.id)}
                              className="rounded-lg bg-sky-600 px-3 py-1.5 font-semibold text-white hover:bg-sky-700"
                            >
                              Tes Koneksi & Set Webhook Telegram
                            </button>
                          </div>
                        )}
                      </div>
                    );
                  })}
              </div>
            )}

            {/* Create new connector */}
            <form onSubmit={handleCreateConnector} className="mt-5 space-y-3 border-t border-slate-200 pt-4">
              <p className="text-xs font-bold uppercase tracking-wide text-slate-500">
                Tambah Koneksi Baru
              </p>

              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  Nama Saluran
                </label>
                <input
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm outline-none focus:border-emerald-500"
                />
              </div>

              {activeType.type === 'web_chat' && (
                <>
                  <div>
                    <label className="mb-1 block text-xs font-semibold text-slate-700">
                      Pesan Sapaan Awal
                    </label>
                    <input
                      value={greeting}
                      onChange={(e) => setGreeting(e.target.value)}
                      className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm outline-none focus:border-emerald-500"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-semibold text-slate-700">
                      Warna Widget
                    </label>
                    <input
                      type="color"
                      value={primaryColor}
                      onChange={(e) => setPrimaryColor(e.target.value)}
                      className="h-10 w-20 cursor-pointer rounded-lg border border-slate-200"
                    />
                  </div>
                </>
              )}

              {activeType.type === 'telegram' && (
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-700">
                    Bot Token (dari @BotFather)
                  </label>
                  <input
                    required
                    value={botToken}
                    onChange={(e) => setBotToken(e.target.value)}
                    placeholder="123456789:ABCdefGHIjklMNO..."
                    className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm outline-none focus:border-emerald-500"
                  />
                </div>
              )}

              {activeType.type === 'meta_capi' && (
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="mb-1 block text-xs font-semibold text-slate-700">
                      Meta Pixel ID
                    </label>
                    <input
                      required
                      value={pixelId}
                      onChange={(e) => setPixelId(e.target.value)}
                      className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-semibold text-slate-700">
                      Access Token
                    </label>
                    <input
                      required
                      value={accessToken}
                      onChange={(e) => setAccessToken(e.target.value)}
                      className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
                    />
                  </div>
                </div>
              )}

              {!['web_chat', 'telegram', 'meta_capi'].includes(activeType.type) && (
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-700">
                    API Key / Access Token Partner
                  </label>
                  <input
                    required
                    value={accessToken}
                    onChange={(e) => setAccessToken(e.target.value)}
                    placeholder="Masukkan token integrasi resmi..."
                    className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm outline-none focus:border-emerald-500"
                  />
                </div>
              )}

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setActiveType(null)}
                  className="rounded-xl border border-slate-200 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
                >
                  Tutup
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="rounded-xl bg-emerald-600 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
                >
                  {saving ? 'Menyimpan...' : 'Simpan & Aktifkan'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </AppShell>
  );
}
