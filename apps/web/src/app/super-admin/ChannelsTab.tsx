'use client';

import type { SuperAdminOverview } from './types';

export interface ChannelsTabProps {
  data: SuperAdminOverview;
}

export function ChannelsTab({ data }: ChannelsTabProps) {
  return (
            <div className="overflow-x-auto rounded-2xl border border-border bg-card">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-border bg-muted/50 text-xs font-semibold uppercase text-muted-foreground">
                  <tr>
                    <th className="px-6 py-3">Perusahaan (Tenant)</th>
                    <th className="px-6 py-3">Nama Saluran & Nomor</th>
                    <th className="px-6 py-3">Tipe Engine</th>
                    <th className="px-6 py-3">Instance / Number Key</th>
                    <th className="px-6 py-3">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {data.channels.map((ch) => (
                    <tr key={ch.id} className="hover:bg-muted/50">
                      <td className="px-6 py-3.5">
                        <div className="font-semibold text-foreground">{ch.tenantName}</div>
                        <div className="font-mono text-xs text-muted-foreground">{ch.tenantShortId}</div>
                      </td>
                      <td className="px-6 py-3.5">
                        <div className="font-semibold text-foreground">{ch.name}</div>
                        <div className="text-xs text-muted-foreground">{ch.phoneNumber || '-'}</div>
                      </td>
                      <td className="px-6 py-3.5 text-xs font-semibold text-blue-700 dark:text-blue-300">
                        {ch.engineType}
                      </td>
                      <td className="px-6 py-3.5 font-mono text-xs text-muted-foreground">
                        <div>{ch.instanceName}</div>
                        <div className="text-muted-foreground">{ch.numberKey}</div>
                      </td>
                      <td className="px-6 py-3.5">
                        <span
                          className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                            ch.status === 'open'
                              ? 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
                              : 'bg-rose-500/10 text-rose-700 dark:text-rose-300'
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
  );
}
