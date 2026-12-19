'use client';

import { useEffect, useState } from 'react';
import {
  Check,
  Copy,
  ExternalLink,
  Eye,
  Megaphone,
  MousePointerClick,
  Pencil,
  Plus,
  Trash2,
  TrendingUp,
  Users,
  X,
} from 'lucide-react';
import { AppShell } from '@/components/AppShell';
import { useUiFeedback } from '@/components/UiFeedback';
import { apiFetch } from '@/lib/api';

interface CtwaCampaign {
  id: string;
  name: string;
  platform: 'meta_ads' | 'instagram_ads' | 'tiktok_ads' | 'google_ads' | 'custom_link';
  adCode: string;
  triggerKeyword: string | null;
  autoTag: string;
  channelId: string | null;
  channelName: string | null;
  channelPhone: string | null;
  flowId: string | null;
  flowName: string | null;
  defaultGreeting: string | null;
  clicksCount: number;
  leadsCount: number;
  dealsCount: number;
  isActive: boolean;
  createdAt: string;
}

interface ChannelOption {
  id: string;
  name: string;
  phoneNumber: string | null;
}

interface FlowOption {
  id: string;
  name: string;
}

const PLATFORM_LABELS: Record<string, { label: string; badge: string }> = {
  meta_ads: { label: 'Facebook Ads', badge: 'bg-blue-50 text-blue-700' },
  instagram_ads: { label: 'Instagram Ads', badge: 'bg-pink-50 text-pink-700' },
  tiktok_ads: { label: 'TikTok Ads', badge: 'bg-slate-100 text-slate-800' },
  google_ads: { label: 'Google Ads', badge: 'bg-amber-50 text-amber-700' },
  custom_link: { label: 'Tautan Khusus', badge: 'bg-emerald-50 text-emerald-700' },
};

export default function CtwaPage() {
  const { alertDialog, confirmDialog, toast } = useUiFeedback();
  const [campaigns, setCampaigns] = useState<CtwaCampaign[]>([]);
  const [totals, setTotals] = useState({ totalClicks: 0, totalLeads: 0, totalDeals: 0 });
  const [channels, setChannels] = useState<ChannelOption[]>([]);
  const [flows, setFlows] = useState<FlowOption[]>([]);
  const [loading, setLoading] = useState(true);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [showModal, setShowModal] = useState(false);

  const [name, setName] = useState('');
  const [platform, setPlatform] = useState<CtwaCampaign['platform']>('meta_ads');
  const [adCode, setAdCode] = useState('');
  const [triggerKeyword, setTriggerKeyword] = useState('');
  const [autoTag, setAutoTag] = useState('CTWA-Promo');
  const [channelId, setChannelId] = useState('');
  const [flowId, setFlowId] = useState('');
  const [defaultGreeting, setDefaultGreeting] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const apiBase = (process.env.NEXT_PUBLIC_API_URL || 'http://localhost:3001/api/v1').replace(
    /\/$/,
    '',
  );

  async function loadData() {
    setLoading(true);
    try {
      const [ctwaRes, chRes, flowRes] = await Promise.all([
        apiFetch<{ campaigns: CtwaCampaign[]; totals: typeof totals }>('/ctwa'),
        apiFetch<ChannelOption[]>('/channels'),
        apiFetch<FlowOption[]>('/flows'),
      ]);
      setCampaigns(ctwaRes.campaigns ?? []);
      setTotals(ctwaRes.totals ?? { totalClicks: 0, totalLeads: 0, totalDeals: 0 });
      setChannels(chRes ?? []);
      setFlows(flowRes ?? []);
    } catch {
      // handled gracefully
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void loadData();
  }, []);

  function getTrackedUrl(code: string) {
    return `${apiBase}/ad/${code}`;
  }

  async function handleCopy(id: string, text: string) {
    await navigator.clipboard.writeText(text);
    setCopiedId(id);
    setTimeout(() => setCopiedId(null), 2000);
  }

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setError('');
    try {
      await apiFetch('/ctwa', {
        method: 'POST',
        body: JSON.stringify({
          name,
          platform,
          adCode: adCode.trim() || undefined,
          triggerKeyword: triggerKeyword.trim() || null,
          autoTag,
          channelId: channelId || null,
          flowId: flowId || null,
          defaultGreeting: defaultGreeting.trim() || null,
        }),
      });
      setShowModal(false);
      setName('');
      setAdCode('');
      setTriggerKeyword('');
      setDefaultGreeting('');
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal menyimpan kampanye iklan');
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete(id: string) {
    const ok = await confirmDialog({
      title: 'Hapus Tautan Iklan',
      message: 'Hapus pelacakan iklan Click-to-WhatsApp Ads ini?',
      confirmLabel: 'Hapus',
    });
    if (!ok) return;
    await apiFetch(`/ctwa/${id}`, { method: 'DELETE' });
    toast('Kampanye iklan CTWA dihapus.', 'success');
    await loadData();
  }

  const conversionRate =
    totals.totalClicks > 0 ? Math.round((totals.totalLeads / totals.totalClicks) * 100) : 0;

  return (
    <AppShell
      title="Click-to-WhatsApp Ads (CTWA)"
      action={
        <button
          onClick={() => setShowModal(true)}
          className="inline-flex items-center gap-2 rounded-xl bg-emerald-600 px-4 py-2.5 text-sm font-semibold text-white shadow-sm hover:bg-emerald-700"
        >
          <Plus className="h-4 w-4" />
          Buat Tautan Iklan
        </button>
      }
    >
      <div className="space-y-6">
        {/* KPI Cards */}
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-4">
          <div className="rounded-2xl border border-slate-200/80 bg-white p-5">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                Kampanye Aktif
              </span>
              <div className="rounded-xl bg-blue-50 p-2 text-blue-600">
                <Megaphone className="h-4 w-4" />
              </div>
            </div>
            <p className="mt-3 text-2xl font-bold text-slate-900">{campaigns.length}</p>
          </div>

          <div className="rounded-2xl border border-slate-200/80 bg-white p-5">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                Total Klik Iklan
              </span>
              <div className="rounded-xl bg-indigo-50 p-2 text-indigo-600">
                <MousePointerClick className="h-4 w-4" />
              </div>
            </div>
            <p className="mt-3 text-2xl font-bold text-slate-900">{totals.totalClicks}</p>
          </div>

          <div className="rounded-2xl border border-slate-200/80 bg-white p-5">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                Lead Chat Masuk
              </span>
              <div className="rounded-xl bg-emerald-50 p-2 text-emerald-600">
                <Users className="h-4 w-4" />
              </div>
            </div>
            <p className="mt-3 text-2xl font-bold text-slate-900">{totals.totalLeads}</p>
          </div>

          <div className="rounded-2xl border border-slate-200/80 bg-white p-5">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                Rasio Klik → Chat
              </span>
              <div className="rounded-xl bg-amber-50 p-2 text-amber-600">
                <TrendingUp className="h-4 w-4" />
              </div>
            </div>
            <p className="mt-3 text-2xl font-bold text-slate-900">{conversionRate}%</p>
          </div>
        </div>

        {/* Campaigns Table */}
        <div className="rounded-2xl border border-slate-200/80 bg-white">
          <div className="border-b border-slate-200 px-6 py-4">
            <h2 className="text-base font-semibold text-slate-900">
              Daftar Tautan & Atribusi Iklan WhatsApp
            </h2>
            <p className="mt-0.5 text-xs text-slate-500">
              Pasang tautan pelacakan di Facebook, Instagram, TikTok, atau Google Ads. Saat calon
              pelanggan chat, kontak otomatis diberi label sumber iklan dan bisa langsung memicu
              WhatsApp Flow.
            </p>
          </div>

          {loading ? (
            <div className="p-8 text-center text-sm text-slate-500">Memuat data iklan...</div>
          ) : campaigns.length === 0 ? (
            <div className="p-10 text-center">
              <MousePointerClick className="mx-auto h-10 w-10 text-slate-300" />
              <p className="mt-3 text-sm font-medium text-slate-700">
                Belum ada kampanye Click-to-WhatsApp Ads
              </p>
              <p className="mt-1 text-xs text-slate-500">
                Buat tautan iklan pertama Anda untuk melacak berapa banyak klik dan chat yang
                dihasilkan iklan.
              </p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-slate-200 bg-slate-50/70 text-xs font-semibold uppercase text-slate-500">
                  <tr>
                    <th className="px-6 py-3">Kampanye & Platform</th>
                    <th className="px-6 py-3">Tautan Pelacakan</th>
                    <th className="px-6 py-3">Tag & Otomatisasi</th>
                    <th className="px-6 py-3 text-center">Klik</th>
                    <th className="px-6 py-3 text-center">Lead</th>
                    <th className="px-6 py-3 text-right">Aksi</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {campaigns.map((item) => {
                    const p = PLATFORM_LABELS[item.platform] ?? PLATFORM_LABELS.custom_link;
                    const trackedUrl = getTrackedUrl(item.adCode);
                    return (
                      <tr key={item.id} className="hover:bg-slate-50/60">
                        <td className="px-6 py-4">
                          <div className="font-semibold text-slate-900">{item.name}</div>
                          <div className="mt-1 flex items-center gap-2">
                            <span className={`rounded-full px-2.5 py-0.5 text-xs font-medium ${p.badge}`}>
                              {p.label}
                            </span>
                            {item.channelName && (
                              <span className="text-xs text-slate-500">• {item.channelName}</span>
                            )}
                          </div>
                        </td>
                        <td className="px-6 py-4">
                          <div className="flex items-center gap-2">
                            <code className="max-w-[230px] truncate rounded-lg bg-slate-100 px-2.5 py-1 text-xs text-slate-700">
                              {trackedUrl}
                            </code>
                            <button
                              onClick={() => handleCopy(item.id, trackedUrl)}
                              className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100"
                            >
                              {copiedId === item.id ? (
                                <>
                                  <Check className="h-3.5 w-3.5 text-emerald-600" />
                                  Disalin
                                </>
                              ) : (
                                <>
                                  <Copy className="h-3.5 w-3.5" />
                                  Salin
                                </>
                              )}
                            </button>
                            <a
                              href={trackedUrl}
                              target="_blank"
                              rel="noreferrer"
                              className="text-slate-400 hover:text-blue-600"
                              title="Buka tautan"
                            >
                              <ExternalLink className="h-4 w-4" />
                            </a>
                          </div>
                          {item.triggerKeyword && (
                            <p className="mt-1 text-xs text-slate-500">
                              Pesan pembuka: &ldquo;{item.triggerKeyword}&rdquo;
                            </p>
                          )}
                        </td>
                        <td className="px-6 py-4">
                          <span className="inline-flex rounded-full bg-blue-50 px-2.5 py-0.5 text-xs font-medium text-blue-700">
                            {item.autoTag}
                          </span>
                          {item.flowName && (
                            <p className="mt-1 text-xs text-emerald-700">
                              Flow Otomatis: {item.flowName}
                            </p>
                          )}
                        </td>
                        <td className="px-6 py-4 text-center font-semibold text-slate-900">
                          {item.clicksCount}
                        </td>
                        <td className="px-6 py-4 text-center font-semibold text-emerald-700">
                          {item.leadsCount}
                        </td>
                        <td className="px-6 py-4 text-right">
                          <div className="inline-flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() =>
                                void alertDialog({
                                  variant: 'info',
                                  title: item.name,
                                  message: `Platform: ${item.platform} • Kode Iklan: ${item.adCode} • Tag: ${item.autoTag} • Klik: ${item.clicksCount} • Lead: ${item.leadsCount}`,
                                  detail: item.triggerKeyword
                                    ? `Pesan pembuka: "${item.triggerKeyword}"`
                                    : undefined,
                                })
                              }
                              className="rounded-lg p-1.5 text-slate-400 hover:bg-blue-50 hover:text-blue-600"
                              title="Lihat Detail"
                            >
                              <Eye className="h-4 w-4" strokeWidth={1.75} />
                            </button>
                            <button
                              type="button"
                              onClick={() => handleCopy(item.id, trackedUrl)}
                              className="rounded-lg p-1.5 text-slate-400 hover:bg-amber-50 hover:text-amber-600"
                              title="Salin Tautan Iklan"
                            >
                              <Pencil className="h-4 w-4" strokeWidth={1.75} />
                            </button>
                            <button
                              type="button"
                              onClick={() => handleDelete(item.id)}
                              className="rounded-lg p-1.5 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                              title="Hapus"
                            >
                              <Trash2 className="h-4 w-4" strokeWidth={1.75} />
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>

      {/* Create Modal */}
      {showModal && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-900/50 p-4">
          <div className="w-full max-w-lg rounded-2xl bg-white p-6 shadow-xl">
            <div className="flex items-center justify-between border-b border-slate-200 pb-4">
              <h3 className="text-lg font-bold text-slate-900">Buat Tautan Iklan WhatsApp</h3>
              <button
                onClick={() => setShowModal(false)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <form onSubmit={handleCreate} className="mt-4 space-y-4">
              {error && (
                <div className="rounded-xl bg-rose-50 px-3 py-2 text-xs font-medium text-rose-700">
                  {error}
                </div>
              )}

              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  Nama Kampanye Iklan
                </label>
                <input
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Contoh: Promo Ramadan IG Ads"
                  className="w-full rounded-xl border border-slate-200 px-3.5 py-2 text-sm outline-none focus:border-emerald-500"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-700">
                    Platform Iklan
                  </label>
                  <select
                    value={platform}
                    onChange={(e) => setPlatform(e.target.value as CtwaCampaign['platform'])}
                    className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm outline-none focus:border-emerald-500"
                  >
                    <option value="meta_ads">Facebook Ads</option>
                    <option value="instagram_ads">Instagram Ads</option>
                    <option value="tiktok_ads">TikTok Ads</option>
                    <option value="google_ads">Google Ads</option>
                    <option value="custom_link">Tautan Khusus / Bio</option>
                  </select>
                </div>

                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-700">
                    Tag Kontak Otomatis
                  </label>
                  <input
                    required
                    value={autoTag}
                    onChange={(e) => setAutoTag(e.target.value)}
                    placeholder="CTWA-Promo"
                    className="w-full rounded-xl border border-slate-200 px-3.5 py-2 text-sm outline-none focus:border-emerald-500"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-700">
                    Nomor WA Penerima
                  </label>
                  <select
                    value={channelId}
                    onChange={(e) => setChannelId(e.target.value)}
                    className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm outline-none focus:border-emerald-500"
                  >
                    <option value="">Otomatis (Nomor Utama)</option>
                    {channels.map((ch) => (
                      <option key={ch.id} value={ch.id}>
                        {ch.name} {ch.phoneNumber ? `(${ch.phoneNumber})` : ''}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-700">
                    Kode Link (Opsional)
                  </label>
                  <input
                    value={adCode}
                    onChange={(e) => setAdCode(e.target.value)}
                    placeholder="promo-ramadan"
                    className="w-full rounded-xl border border-slate-200 px-3.5 py-2 text-sm outline-none focus:border-emerald-500"
                  />
                </div>
              </div>

              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  Teks Pembuka Otomatis (Pre-filled Text)
                </label>
                <input
                  value={triggerKeyword}
                  onChange={(e) => setTriggerKeyword(e.target.value)}
                  placeholder="Halo Kak, saya tertarik promo Ramadan dari iklan IG"
                  className="w-full rounded-xl border border-slate-200 px-3.5 py-2 text-sm outline-none focus:border-emerald-500"
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  Jalankan WhatsApp Flow Otomatis (Opsional)
                </label>
                <select
                  value={flowId}
                  onChange={(e) => setFlowId(e.target.value)}
                  className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm outline-none focus:border-emerald-500"
                >
                  <option value="">Tidak ada (Dijawab AI Bot biasa)</option>
                  {flows.map((f) => (
                    <option key={f.id} value={f.id}>
                      {f.name}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  Balasan Sapaan Khusus (Opsional jika tidak pakai Flow)
                </label>
                <textarea
                  rows={2}
                  value={defaultGreeting}
                  onChange={(e) => setDefaultGreeting(e.target.value)}
                  placeholder="Kosongkan agar AI Bot langsung membalas otomatis."
                  className="w-full rounded-xl border border-slate-200 px-3.5 py-2 text-sm outline-none focus:border-emerald-500"
                />
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowModal(false)}
                  className="rounded-xl border border-slate-200 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="rounded-xl bg-emerald-600 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
                >
                  {saving ? 'Menyimpan...' : 'Simpan Kampanye'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </AppShell>
  );
}
