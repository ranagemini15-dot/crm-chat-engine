'use client';

import * as React from 'react';
import { Loader2, Plus, Search, SlidersHorizontal } from 'lucide-react';

export interface FeatureFlagTenant {
  id: string;
  shortId: string;
  name: string;
  planCode?: string | null;
  isActive: boolean;
  featureFlags?: Record<string, boolean>;
}

interface PresetFlagMeta {
  key: string;
  label: string;
  description: string;
}

const PRESET_FLAGS: PresetFlagMeta[] = [
  {
    key: 'partner_offer',
    label: 'Partner Offer Intelligence',
    description: 'Rekomendasi restock, cross-sell, win-back & hold aging berbasis aturan.',
  },
  {
    key: 'ai_strategist',
    label: 'AI Strategist & Briefing',
    description: 'Analisa malam hari, morning WA briefing, dan arahan taktis bot.',
  },
  {
    key: 'erp_syspro',
    label: 'Integrasi SYSPRO ERP',
    description: 'Sinkronisasi inkremental partner, stok/pricelist, SO, dan aging piutang.',
  },
  {
    key: 'wa_flows',
    label: 'Cloud API CTA & Flows',
    description: 'Pesan interaktif tombol CTA, list, dan carousel via WhatsApp resmi.',
  },
  {
    key: 'external_api',
    label: 'External ERP/POS API',
    description: 'Pengiriman nota/invoice keluar menggunakan Number Key (nk_...).',
  },
  {
    key: 'human_handover',
    label: 'Human Handover Live Chat',
    description: 'Eskalasi otomatis percakapan AI ke agen manusia secara real-time.',
  },
];

const CUSTOM_KEY_REGEX = /^[a-z][a-z0-9_]{1,48}$/;

interface FeatureFlagsTabProps {
  tenants: FeatureFlagTenant[];
  onToggleFlag: (tenantId: string, flags: Record<string, boolean>) => Promise<Record<string, boolean>>;
}

export function FeatureFlagsTab({ tenants, onToggleFlag }: FeatureFlagsTabProps) {
  const [search, setSearch] = React.useState('');
  const [customKey, setCustomKey] = React.useState('');
  const [customKeys, setCustomKeys] = React.useState<string[]>([]);
  const [overrides, setOverrides] = React.useState<Record<string, Record<string, boolean>>>({});
  const [savingKey, setSavingKey] = React.useState<string | null>(null);
  const [error, setError] = React.useState<string | null>(null);

  const presetMap = React.useMemo(() => {
    const map = new Map<string, PresetFlagMeta>();
    for (const p of PRESET_FLAGS) map.set(p.key, p);
    return map;
  }, []);

  const allFlagKeys = React.useMemo(() => {
    const set = new Set<string>(PRESET_FLAGS.map((p) => p.key));
    for (const k of customKeys) set.add(k);
    for (const t of tenants) {
      const merged = overrides[t.id] ?? t.featureFlags ?? {};
      for (const k of Object.keys(merged)) set.add(k);
    }
    return Array.from(set);
  }, [tenants, overrides, customKeys]);

  const filteredTenants = React.useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return tenants;
    return tenants.filter((t) => {
      return (
        t.name.toLowerCase().includes(q) ||
        t.shortId.toLowerCase().includes(q) ||
        (t.planCode ?? '').toLowerCase().includes(q)
      );
    });
  }, [tenants, search]);

  function getTenantFlags(tenant: FeatureFlagTenant): Record<string, boolean> {
    return overrides[tenant.id] ?? tenant.featureFlags ?? {};
  }

  function handleAddCustomKey(e: React.FormEvent) {
    e.preventDefault();
    const normalized = customKey.trim().toLowerCase().replace(/[\s-]+/g, '_');
    if (!CUSTOM_KEY_REGEX.test(normalized)) {
      setError('Key flag harus diawali huruf kecil, hanya boleh a-z, 0-9, dan underscore (2–49 karakter).');
      return;
    }
    setError(null);
    if (!customKeys.includes(normalized) && !presetMap.has(normalized)) {
      setCustomKeys((prev) => [...prev, normalized]);
    }
    setCustomKey('');
  }

  async function handleToggle(tenant: FeatureFlagTenant, flagKey: string, nextValue: boolean) {
    const opKey = `${tenant.id}:${flagKey}`;
    setSavingKey(opKey);
    setError(null);
    try {
      const updated = await onToggleFlag(tenant.id, { [flagKey]: nextValue });
      setOverrides((prev) => ({
        ...prev,
        [tenant.id]: {
          ...getTenantFlags(tenant),
          ...updated,
          [flagKey]: updated[flagKey] ?? nextValue,
        },
      }));
    } catch (err) {
      setError(err instanceof Error ? err.message : `Gagal mengubah flag "${flagKey}".`);
    } finally {
      setSavingKey(null);
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-3 rounded-xl border border-border bg-card p-4 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex items-start gap-2.5">
          <div className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-accent text-accent-foreground">
            <SlidersHorizontal className="h-4 w-4" strokeWidth={1.75} />
          </div>
          <div>
            <h3 className="text-sm font-semibold text-foreground">Feature Flags per Tenant</h3>
            <p className="text-xs text-muted-foreground">
              Rollout modul secara bertahap per workspace tanpa deploy ulang. Setiap perubahan otomatis tercatat di Audit Log.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="relative">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Cari tenant / kode / paket..."
              className="h-8 w-52 rounded-lg border border-input bg-background pl-8 pr-2.5 text-xs text-foreground placeholder:text-muted-foreground focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/20"
            />
          </div>

          <form onSubmit={handleAddCustomKey} className="flex items-center gap-1.5">
            <input
              type="text"
              value={customKey}
              onChange={(e) => setCustomKey(e.target.value)}
              placeholder="flag_baru_snake_case"
              aria-label="Tambah custom feature flag"
              className="h-8 w-44 rounded-lg border border-input bg-background px-2.5 font-mono text-[11px] text-foreground placeholder:text-muted-foreground focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/20"
            />
            <button
              type="submit"
              className="inline-flex h-8 items-center gap-1 rounded-lg bg-primary px-2.5 text-xs font-semibold text-primary-foreground transition-colors hover:bg-primary-hover"
            >
              <Plus className="h-3.5 w-3.5" strokeWidth={1.75} />
              Tambah
            </button>
          </form>
        </div>
      </div>

      {error ? (
        <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-4 py-3 text-xs text-rose-700 dark:text-rose-300">
          {error}
        </div>
      ) : null}

      {filteredTenants.length === 0 ? (
        <div className="rounded-xl border border-border bg-card px-4 py-10 text-center text-xs text-muted-foreground">
          Tidak ada tenant yang cocok dengan filter pencarian.
        </div>
      ) : (
        <div className="space-y-3">
          {filteredTenants.map((tenant) => {
            const flags = getTenantFlags(tenant);
            const activeCount = allFlagKeys.filter((k) => Boolean(flags[k])).length;

            return (
              <div
                key={tenant.id}
                className="rounded-xl border border-border bg-card p-4"
              >
                <div className="mb-3 flex flex-wrap items-center justify-between gap-2 border-b border-border pb-2.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <h4 className="text-sm font-semibold text-foreground">{tenant.name}</h4>
                    <span className="rounded-md bg-muted px-2 py-0.5 font-mono text-[11px] text-muted-foreground">
                      {tenant.shortId}
                    </span>
                    {tenant.planCode ? (
                      <span className="rounded-full border border-primary/25 bg-accent px-2 py-0.5 text-[11px] font-semibold uppercase text-accent-foreground">
                        {tenant.planCode}
                      </span>
                    ) : null}
                    <span
                      className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                        tenant.isActive
                          ? 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
                          : 'bg-rose-500/10 text-rose-700 dark:text-rose-300'
                      }`}
                    >
                      {tenant.isActive ? 'Aktif' : 'Nonaktif'}
                    </span>
                  </div>
                  <span className="text-[11px] font-medium text-muted-foreground tabular-nums">
                    {activeCount}/{allFlagKeys.length} flag aktif
                  </span>
                </div>

                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
                  {allFlagKeys.map((flagKey) => {
                    const meta = presetMap.get(flagKey);
                    const enabled = Boolean(flags[flagKey]);
                    const isSaving = savingKey === `${tenant.id}:${flagKey}`;

                    return (
                      <button
                        key={flagKey}
                        type="button"
                        role="switch"
                        aria-checked={enabled}
                        disabled={isSaving}
                        onClick={() => void handleToggle(tenant, flagKey, !enabled)}
                        className={`flex items-start justify-between gap-3 rounded-lg border p-3 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-60 ${
                          enabled
                            ? 'border-primary/40 bg-accent/50'
                            : 'border-border bg-background hover:bg-muted/40'
                        }`}
                      >
                        <div className="min-w-0 flex-1">
                          <div className="text-xs font-semibold text-foreground">
                            {meta ? meta.label : flagKey}
                          </div>
                          <div className="mt-0.5 font-mono text-[10px] text-muted-foreground">
                            {flagKey}
                          </div>
                          {meta ? (
                            <p className="mt-1 text-[11px] leading-snug text-muted-foreground">
                              {meta.description}
                            </p>
                          ) : null}
                        </div>

                        <span className="mt-0.5 flex shrink-0 items-center gap-1">
                          {isSaving ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin text-muted-foreground" />
                          ) : (
                            <span
                              className={`inline-flex h-5 w-9 items-center rounded-full p-0.5 transition-colors ${
                                enabled ? 'bg-primary justify-end' : 'bg-muted justify-start border border-border'
                              }`}
                            >
                              <span
                                className={`h-3.5 w-3.5 rounded-full transition-transform ${
                                  enabled ? 'bg-primary-foreground' : 'bg-muted-foreground/60'
                                }`}
                              />
                            </span>
                          )}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}