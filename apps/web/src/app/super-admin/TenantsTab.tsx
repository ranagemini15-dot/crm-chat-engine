'use client';

import { Eye, Pencil, Power } from 'lucide-react';
import { useUiFeedback } from '@/components/UiFeedback';
import type { TenantItem, SuperAdminOverview } from './types';

export interface TenantsTabProps {
  data: SuperAdminOverview;
  toggleTenantActive: (t: TenantItem) => Promise<void>;
  openEditQuotas: (t: TenantItem) => any;
}

export function TenantsTab({ data, toggleTenantActive, openEditQuotas }: TenantsTabProps) {
  const { alertDialog } = useUiFeedback();
  return (
            <div className="overflow-x-auto rounded-2xl border border-border bg-card">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-border bg-muted/50 text-xs font-semibold uppercase text-muted-foreground">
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
                <tbody className="divide-y divide-border">
                  {data.tenants.map((t) => (
                    <tr key={t.id} className="hover:bg-muted/50">
                      <td className="px-6 py-4">
                        <div className="flex items-center gap-3">
                          {t.quotas?.logoUrl ? (
                            <img
                              src={t.quotas.logoUrl}
                              alt={t.name}
                              className="h-9 w-9 shrink-0 rounded-xl border border-border bg-card object-contain p-0.5"
                            />
                          ) : (
                            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-blue-600 to-indigo-600 text-xs font-bold uppercase text-white">
                              {t.name
                                .split(' ')
                                .filter(Boolean)
                                .slice(0, 2)
                                .map((w) => w[0])
                                .join('') || 'CR'}
                            </span>
                          )}
                          <div>
                            <div className="font-bold text-foreground">{t.name}</div>
                            <div className="font-mono text-xs text-muted-foreground">
                              {t.shortId} • {t.slug}
                            </div>
                          </div>
                        </div>
                      </td>
                      <td className="px-6 py-4 text-center font-semibold">{t.usersCount}</td>
                      <td className="px-6 py-4 text-center">
                        <span className="font-semibold text-foreground">{t.channelsCount}</span>
                        <span className="ml-1 text-xs text-emerald-700 dark:text-emerald-300">
                          ({t.connectedChannelsCount} online)
                        </span>
                      </td>
                      <td className="px-6 py-4 text-center font-semibold">
                        {t.contactsCount.toLocaleString('id-ID')}
                      </td>
                      <td className="px-6 py-4 text-xs text-muted-foreground">
                        <div>Max WA: {t.quotas?.maxChannels ?? 3}</div>
                        <div>
                          AI Token: {(t.quotas?.monthlyAiTokens ?? 500000).toLocaleString('id-ID')}
                        </div>
                      </td>
                      <td className="px-6 py-4">
                        <span
                          className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                            t.isActive
                              ? 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
                              : 'bg-rose-500/10 text-rose-700 dark:text-rose-300'
                          }`}
                        >
                          {t.isActive ? 'Aktif' : 'Nonaktif'}
                        </span>
                      </td>
                      <td className="px-6 py-4 text-right">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            title="Lihat Detail Tenant"
                            onClick={() =>
                              void alertDialog({
                                variant: 'info',
                                title: t.name,
                                message: `Kode: ${t.shortId} • User: ${t.usersCount} • Nomor WA: ${t.channelsCount} • Kontak: ${t.contactsCount}`,
                                detail: `Max WA: ${t.quotas.maxChannels} | Broadcast/Hari: ${t.quotas.dailyBroadcastLimit} | Token AI/Bln: ${t.quotas.monthlyAiTokens}`,
                              })
                            }
                            className="rounded-lg p-1.5 text-muted-foreground hover:bg-blue-500/10 hover:text-blue-600"
                          >
                            <Eye className="h-3.5 w-3.5" strokeWidth={1.75} />
                          </button>
                          <button
                            type="button"
                            title="Edit Perusahaan & Kuota"
                            onClick={() => openEditQuotas(t)}
                            className="inline-flex items-center gap-1 rounded-lg border border-border px-2.5 py-1 text-xs font-semibold text-foreground/90 hover:bg-amber-500/10 hover:text-amber-700 dark:text-amber-300"
                          >
                            <Pencil className="h-3.5 w-3.5" strokeWidth={1.75} />
                            Edit
                          </button>
                          <button
                            type="button"
                            onClick={() => void toggleTenantActive(t)}
                            className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-semibold ${
                              t.isActive
                                ? 'bg-rose-500/10 text-rose-700 dark:text-rose-300 hover:bg-rose-100'
                                : 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-100'
                            }`}
                          >
                            <Power className="h-3.5 w-3.5" strokeWidth={1.75} />
                            {t.isActive ? 'Suspend' : 'Aktifkan'}
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
  );
}
