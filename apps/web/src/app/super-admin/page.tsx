'use client';

import { useEffect, useState } from 'react';
import {
  Activity,
  Building2,
  CheckCircle2,
  Database,
  Pencil,
  Power,
  RefreshCw,
  Server,
  Smartphone,
  Users,
  X,
  XCircle,
} from 'lucide-react';
import { AppShell } from '@/components/AppShell';
import { useUiFeedback } from '@/components/UiFeedback';
import { apiFetch } from '@/lib/api';

interface TenantItem {
  id: string;
  shortId: string;
  name: string;
  slug: string;
  timezone: string;
  quotas: {
    maxChannels?: number;
    dailyBroadcastLimit?: number;
    monthlyAiTokens?: number;
    monthlyExternalApiCalls?: number;
  };
  isActive: boolean;
  createdAt: string;
  usersCount: number;
  channelsCount: number;
  connectedChannelsCount: number;
  contactsCount: number;
}

interface ChannelMonitorItem {
  id: string;
  tenantId: string;
  tenantName: string;
  tenantShortId: string;
  name: string;
  phoneNumber: string | null;
  engineType: string;
  status: string;
  instanceName: string;
  numberKey: string;
  createdAt: string;
}

interface SuperAdminOverview {
  totals: {
    totalTenants: number;
    activeTenants: number;
    totalChannels: number;
    onlineChannels: number;
    totalUsers: number;
    totalContacts: number;
  };
  infrastructure: {
    postgres: string;
    redis: string;
    evolution: string;
  };
  tenants: TenantItem[];
  channels: ChannelMonitorItem[];
}

export default function SuperAdminPage() {
  const { toast } = useUiFeedback();
  const [tab, setTab] = useState<'tenants' | 'channels'>('tenants');
  const [data, setData] = useState<SuperAdminOverview | null>(null);
  const [loading, setLoading] = useState(true);

  const [editingTenant, setEditingTenant] = useState<TenantItem | null>(null);
  const [maxChannels, setMaxChannels] = useState(3);
  const [dailyBroadcastLimit, setDailyBroadcastLimit] = useState(1000);
  const [monthlyAiTokens, setMonthlyAiTokens] = useState(500000);
  const [monthlyExternalApiCalls, setMonthlyExternalApiCalls] = useState(5000);
  const [saving, setSaving] = useState(false);

  async function loadOverview() {
    setLoading(true);
    try {
      const res = await apiFetch<SuperAdminOverview>('/super-admin/overview');
      setData(res);
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Gagal memuat konsol Super Admin', 'error');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void loadOverview();
  }, []);

  async function toggleTenantActive(t: TenantItem) {
    await apiFetch(`/super-admin/tenants/${t.id}`, {
      method: 'PATCH',
      body: JSON.stringify({ isActive: !t.isActive }),
    });
    toast(
      `Perusahaan "${t.name}" ${!t.isActive ? 'diaktifkan' : 'dinonaktifkan'}.`,
      'success',
    );
    await loadOverview();
  }

  function openEditQuotas(t: TenantItem) {
    setEditingTenant(t);
    setMaxChannels(t.quotas?.maxChannels ?? 3);
    setDailyBroadcastLimit(t.quotas?.dailyBroadcastLimit ?? 1000);
    setMonthlyAiTokens(t.quotas?.monthlyAiTokens ?? 500000);
    setMonthlyExternalApiCalls(t.quotas?.monthlyExternalApiCalls ?? 5000);
  }

  async function saveQuotas(e: React.FormEvent) {
    e.preventDefault();
    if (!editingTenant) return;
    setSaving(true);
    try {
      await apiFetch(`/super-admin/tenants/${editingTenant.id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          quotas: {
            maxChannels: Number(maxChannels),
            dailyBroadcastLimit: Number(dailyBroadcastLimit),
            monthlyAiTokens: Number(monthlyAiTokens),
            monthlyExternalApiCalls: Number(monthlyExternalApiCalls),
          },
        }),
      });
      toast(`Kuota untuk "${editingTenant.name}" berhasil diperbarui.`, 'success');
      setEditingTenant(null);
      await loadOverview();
    } finally {
      setSaving(false);
    }
  }

  return (
    <AppShell
      title="Super Admin Platform (Kelola Tenant & Infrastruktur)"
      action={
        <button
          onClick={() => void loadOverview()}
          className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
        >
          <RefreshCw className="h-4 w-4" />
          Muat Ulang
        </button>
      }
    >
      {loading || !data ? (
        <div className="rounded-2xl border border-slate-200 bg-white p-10 text-center text-sm text-slate-500">
          Memuat data lintas tenant & kesehatan infrastruktur...
        </div>
      ) : (
        <div className="space-y-6">
          {/* Infrastructure Status Bar */}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-4">
            <div className="rounded-2xl border border-slate-200/80 bg-white p-5">
              <div className="flex items-center justify-between text-xs font-semibold text-slate-500">
                <span>PERUSAHAAN TERDAFTAR</span>
                <Building2 className="h-4 w-4 text-blue-600" />
              </div>
              <p className="mt-2 text-2xl font-bold text-slate-900">{data.totals.totalTenants}</p>
              <p className="mt-1 text-xs text-emerald-700">
                {data.totals.activeTenants} Aktif
              </p>
            </div>

            <div className="rounded-2xl border border-slate-200/80 bg-white p-5">
              <div className="flex items-center justify-between text-xs font-semibold text-slate-500">
                <span>TOTAL KONEKSI SALURAN</span>
                <Smartphone className="h-4 w-4 text-emerald-600" />
              </div>
              <p className="mt-2 text-2xl font-bold text-slate-900">{data.totals.totalChannels}</p>
              <p className="mt-1 text-xs text-slate-500">
                {data.totals.onlineChannels} Terhubung (Online)
              </p>
            </div>

            <div className="rounded-2xl border border-slate-200/80 bg-white p-5">
              <div className="flex items-center justify-between text-xs font-semibold text-slate-500">
                <span>TOTAL USER & KONTAK</span>
                <Users className="h-4 w-4 text-indigo-600" />
              </div>
              <p className="mt-2 text-2xl font-bold text-slate-900">{data.totals.totalUsers}</p>
              <p className="mt-1 text-xs text-slate-500">
                {data.totals.totalContacts.toLocaleString('id-ID')} Kontak CRM
              </p>
            </div>

            <div className="rounded-2xl border border-slate-200/80 bg-white p-5">
              <div className="flex items-center justify-between text-xs font-semibold text-slate-500">
                <span>INFRASTRUKTUR INTI</span>
                <Server className="h-4 w-4 text-slate-600" />
              </div>
              <div className="mt-3 space-y-1 text-xs">
                {(['postgres', 'redis', 'evolution'] as const).map((svc) => {
                  const ok = data.infrastructure[svc] === 'up';
                  return (
                    <div key={svc} className="flex items-center justify-between">
                      <span className="uppercase font-medium text-slate-600">{svc}</span>
                      <span
                        className={`inline-flex items-center gap-1 font-bold ${
                          ok ? 'text-emerald-700' : 'text-rose-600'
                        }`}
                      >
                        {ok ? (
                          <CheckCircle2 className="h-3.5 w-3.5" />
                        ) : (
                          <XCircle className="h-3.5 w-3.5" />
                        )}
                        {ok ? 'UP' : 'DOWN'}
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>

          {/* Tabs */}
          <div className="flex gap-2 border-b border-slate-200 pb-3">
            <button
              onClick={() => setTab('tenants')}
              className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 text-xs font-semibold ${
                tab === 'tenants'
                  ? 'bg-blue-600 text-white'
                  : 'border border-slate-200 bg-white text-slate-600'
              }`}
            >
              <Building2 className="h-4 w-4" />
              Daftar Perusahaan / Tenant ({data.tenants.length})
            </button>
            <button
              onClick={() => setTab('channels')}
              className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 text-xs font-semibold ${
                tab === 'channels'
                  ? 'bg-blue-600 text-white'
                  : 'border border-slate-200 bg-white text-slate-600'
              }`}
            >
              <Activity className="h-4 w-4" />
              Monitor Semua Koneksi ({data.channels.length})
            </button>
          </div>

          {tab === 'tenants' ? (
            <div className="rounded-2xl border border-slate-200/80 bg-white overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-slate-200 bg-slate-50/70 text-xs font-semibold uppercase text-slate-500">
                  <tr>
                    <th className="px-6 py-3">Perusahaan & Kode</th>
                    <th className="px-6 py-3 text-center">User</th>
                    <th className="px-6 py-3 text-center">Saluran</th>
                    <th className="px-6 py-3 text-center">Kontak</th>
                    <th className="px-6 py-3">Kuota Paket</th>
                    <th className="px-6 py-3">Status</th>
                    <th className="px-6 py-3 text-right">Aksi</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {data.tenants.map((t) => (
                    <tr key={t.id} className="hover:bg-slate-50/60">
                      <td className="px-6 py-4">
                        <div className="font-bold text-slate-900">{t.name}</div>
                        <div className="text-xs font-mono text-slate-500">
                          {t.shortId} • {t.slug}
                        </div>
                      </td>
                      <td className="px-6 py-4 text-center font-semibold">{t.usersCount}</td>
                      <td className="px-6 py-4 text-center">
                        <span className="font-semibold text-slate-900">{t.channelsCount}</span>
                        <span className="ml-1 text-xs text-emerald-700">
                          ({t.connectedChannelsCount} online)
                        </span>
                      </td>
                      <td className="px-6 py-4 text-center font-semibold">
                        {t.contactsCount.toLocaleString('id-ID')}
                      </td>
                      <td className="px-6 py-4 text-xs text-slate-600">
                        <div>Max WA: {t.quotas?.maxChannels ?? 3}</div>
                        <div>
                          AI Token:{' '}
                          {(t.quotas?.monthlyAiTokens ?? 500000).toLocaleString('id-ID')}
                        </div>
                      </td>
                      <td className="px-6 py-4">
                        <span
                          className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                            t.isActive
                              ? 'bg-emerald-50 text-emerald-700'
                              : 'bg-rose-50 text-rose-700'
                          }`}
                        >
                          {t.isActive ? 'Aktif' : 'Nonaktif'}
                        </span>
                      </td>
                      <td className="px-6 py-4 text-right space-x-2">
                        <button
                          onClick={() => openEditQuotas(t)}
                          className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                        >
                          <Pencil className="h-3.5 w-3.5" />
                          Kuota
                        </button>
                        <button
                          onClick={() => void toggleTenantActive(t)}
                          className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-semibold ${
                            t.isActive
                              ? 'bg-rose-50 text-rose-700 hover:bg-rose-100'
                              : 'bg-emerald-50 text-emerald-700 hover:bg-emerald-100'
                          }`}
                        >
                          <Power className="h-3.5 w-3.5" />
                          {t.isActive ? 'Suspend' : 'Aktifkan'}
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <div className="rounded-2xl border border-slate-200/80 bg-white overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-slate-200 bg-slate-50/70 text-xs font-semibold uppercase text-slate-500">
                  <tr>
                    <th className="px-6 py-3">Perusahaan (Tenant)</th>
                    <th className="px-6 py-3">Nama Saluran & Nomor</th>
                    <th className="px-6 py-3">Tipe Engine</th>
                    <th className="px-6 py-3">Instance / Number Key</th>
                    <th className="px-6 py-3">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {data.channels.map((ch) => (
                    <tr key={ch.id} className="hover:bg-slate-50/60">
                      <td className="px-6 py-3.5">
                        <div className="font-semibold text-slate-900">{ch.tenantName}</div>
                        <div className="text-xs font-mono text-slate-400">
                          {ch.tenantShortId}
                        </div>
                      </td>
                      <td className="px-6 py-3.5">
                        <div className="font-semibold text-slate-900">{ch.name}</div>
                        <div className="text-xs text-slate-500">{ch.phoneNumber || '-'}</div>
                      </td>
                      <td className="px-6 py-3.5 text-xs font-semibold text-blue-700">
                        {ch.engineType}
                      </td>
                      <td className="px-6 py-3.5 text-xs font-mono text-slate-600">
                        <div>{ch.instanceName}</div>
                        <div className="text-slate-400">{ch.numberKey}</div>
                      </td>
                      <td className="px-6 py-3.5">
                        <span
                          className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                            ch.status === 'open'
                              ? 'bg-emerald-50 text-emerald-700'
                              : 'bg-rose-50 text-rose-700'
                          }`}
                        >
                          {ch.status === 'open' ? 'Terhubung' : ch.status}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* Edit Tenant Quota Modal */}
      {editingTenant && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <div className="w-full max-w-md rounded-2xl bg-white p-6 shadow-xl">
            <div className="flex items-center justify-between border-b border-slate-200 pb-3">
              <div>
                <h3 className="text-base font-bold text-slate-900">
                  Atur Kuota: {editingTenant.name}
                </h3>
                <p className="text-xs text-slate-500">Kode: {editingTenant.shortId}</p>
              </div>
              <button onClick={() => setEditingTenant(null)}>
                <X className="h-5 w-5 text-slate-400" />
              </button>
            </div>
            <form onSubmit={saveQuotas} className="mt-4 space-y-3 text-sm">
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  Maksimum Nomor WA & Saluran
                </label>
                <input
                  type="number"
                  min={1}
                  value={maxChannels}
                  onChange={(e) => setMaxChannels(Number(e.target.value))}
                  className="w-full rounded-xl border border-slate-200 px-3 py-2"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  Batas Broadcast Harian
                </label>
                <input
                  type="number"
                  min={0}
                  value={dailyBroadcastLimit}
                  onChange={(e) => setDailyBroadcastLimit(Number(e.target.value))}
                  className="w-full rounded-xl border border-slate-200 px-3 py-2"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  Kuota Token AI Bulanan
                </label>
                <input
                  type="number"
                  min={0}
                  value={monthlyAiTokens}
                  onChange={(e) => setMonthlyAiTokens(Number(e.target.value))}
                  className="w-full rounded-xl border border-slate-200 px-3 py-2"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  Kuota API Eksternal Bulanan
                </label>
                <input
                  type="number"
                  min={0}
                  value={monthlyExternalApiCalls}
                  onChange={(e) => setMonthlyExternalApiCalls(Number(e.target.value))}
                  className="w-full rounded-xl border border-slate-200 px-3 py-2"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setEditingTenant(null)}
                  className="rounded-xl border border-slate-200 px-4 py-2 text-xs font-semibold"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-blue-600 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-700 disabled:opacity-50"
                >
                  <Database className="h-3.5 w-3.5" />
                  {saving ? 'Menyimpan...' : 'Simpan Kuota'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </AppShell>
  );
}
