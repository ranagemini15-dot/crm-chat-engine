'use client';

import type * as React from 'react';
import { Plus, Trash2 } from 'lucide-react';
import type { PlatformPlanItem, SuperAdminOverview } from './types';

export interface PlansTabProps {
  data: SuperAdminOverview;
  setShowCreatePlan: React.Dispatch<React.SetStateAction<boolean>>;
  handleDeletePlan: (p: PlatformPlanItem) => Promise<void>;
}

export function PlansTab({ data, setShowCreatePlan, handleDeletePlan }: PlansTabProps) {
  return (
            <div className="space-y-4">
              <div className="flex justify-end">
                <button
                  onClick={() => setShowCreatePlan(true)}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-primary px-3.5 py-2 text-xs font-semibold text-primary-foreground hover:bg-primary-hover"
                >
                  <Plus className="h-4 w-4" />
                  Tambah Master Paket
                </button>
              </div>
              <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
                {data.plans.map((p) => (
                  <div
                    key={p.id}
                    className="flex flex-col justify-between rounded-2xl border border-border bg-card p-5"
                  >
                    <div>
                      <div className="flex items-start justify-between">
                        <div>
                          <span className="font-mono text-xs uppercase text-blue-600">
                            {p.code}
                          </span>
                          <h3 className="text-lg font-bold text-foreground">{p.name}</h3>
                        </div>
                        <button
                          onClick={() => void handleDeletePlan(p)}
                          className="rounded-lg p-1 text-muted-foreground hover:bg-rose-500/10 hover:text-rose-600"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </div>
                      <p className="mt-1 text-xl font-bold text-emerald-700 dark:text-emerald-300">
                        Rp {p.priceMonthly.toLocaleString('id-ID')}
                        <span className="text-xs font-normal text-muted-foreground"> / bulan</span>
                      </p>
                      {p.description && (
                        <p className="mt-2 text-xs text-muted-foreground">{p.description}</p>
                      )}
                      <div className="mt-4 space-y-1 border-t border-border/70 pt-3 text-xs text-muted-foreground">
                        <div>Max Nomor WA: {p.quotas.maxChannels}</div>
                        <div>
                          Broadcast/Hari: {p.quotas.dailyBroadcastLimit.toLocaleString('id-ID')}
                        </div>
                        <div>
                          Token AI/Bulan: {p.quotas.monthlyAiTokens.toLocaleString('id-ID')}
                        </div>
                        <div>
                          API Eksternal/Bulan:{' '}
                          {p.quotas.monthlyExternalApiCalls.toLocaleString('id-ID')}
                        </div>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </div>
  );
}
