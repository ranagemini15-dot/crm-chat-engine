'use client';

import type { MeResponse, QuotaUsageItem } from './types';

interface WorkspaceQuotaCardProps {
  me: MeResponse | null;
  quotaItems: QuotaUsageItem[];
}

export function WorkspaceQuotaCard({ me, quotaItems }: WorkspaceQuotaCardProps) {
  return (
    <div className="space-y-6 lg:col-span-2 lg:grid lg:grid-cols-2 lg:gap-6 lg:space-y-0">
      <div className="rounded-xl border border-border bg-card p-6 text-card-foreground shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
        <h3 className="font-heading font-semibold text-foreground">Profil Organisasi</h3>
        <div className="mt-4 space-y-3 text-sm">
          <div className="flex justify-between border-b border-border pb-2">
            <span className="text-muted-foreground">Nama Workspace</span>
            <span className="font-medium text-foreground">{me?.tenant?.name ?? '-'}</span>
          </div>
          <div className="flex justify-between border-b border-border pb-2">
            <span className="text-muted-foreground">Kode Tenant</span>
            <span className="font-mono text-foreground">{me?.tenant?.shortId ?? '-'}</span>
          </div>
          <div className="flex justify-between">
            <span className="text-muted-foreground">Prefix Kunci API</span>
            <span className="font-mono text-foreground">{me?.tenant?.apiKeyPrefix ?? '-'}</span>
          </div>
        </div>
      </div>

      <div className="rounded-xl border border-border bg-card p-6 text-card-foreground shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
        <h3 className="font-heading font-semibold text-foreground">
          Paket &amp; Penggunaan Kuota SaaS
        </h3>
        <p className="mt-1 text-xs text-muted-foreground">
          Pemakaian aktual dibandingkan batas kuota paket workspace Anda.
        </p>
        <div className="mt-4 space-y-4 text-sm">
          {quotaItems.map((item) => {
            const pct =
              item.limit > 0 ? Math.min(100, Math.round((item.used / item.limit) * 100)) : 0;
            const barColor =
              pct >= 90 ? 'bg-rose-500' : pct >= 70 ? 'bg-amber-500' : 'bg-primary';
            return (
              <div key={item.key} className="space-y-1.5">
                <div className="flex justify-between text-xs">
                  <span className="font-medium text-foreground">{item.label}</span>
                  <span className="font-semibold tabular-nums text-foreground">
                    {item.used.toLocaleString('id-ID')} / {item.limit.toLocaleString('id-ID')} (
                    {pct}%)
                  </span>
                </div>
                <div className="h-2 w-full overflow-hidden rounded-full bg-muted">
                  <div
                    style={{ width: `${pct}%` }}
                    className={`h-full rounded-full transition-all ${barColor}`}
                  />
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
