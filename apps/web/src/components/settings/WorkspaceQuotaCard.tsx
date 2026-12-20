'use client';

import Link from 'next/link';
import { ArrowRight, Gauge, KeyRound, RefreshCw } from 'lucide-react';
import { CopyableKeyChip } from '@/components/shared';
import { useUiFeedback } from '@/components/UiFeedback';
import type { MeResponse, QuotaUsageItem } from './types';

interface WorkspaceQuotaCardProps {
  me: MeResponse | null;
  quotaItems: QuotaUsageItem[];
  refreshing?: boolean;
  onRefresh?: () => void;
}

export function WorkspaceQuotaCard({
  me,
  quotaItems,
  refreshing = false,
  onRefresh,
}: WorkspaceQuotaCardProps) {
  const { toast } = useUiFeedback();

  return (
    <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
      <div className="rounded-xl border border-border bg-card p-6 text-card-foreground shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
        <div className="flex items-center gap-2.5">
          <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-accent text-primary">
            <KeyRound className="h-5 w-5" strokeWidth={1.75} />
          </div>
          <div>
            <h3 className="font-heading font-semibold text-foreground">
              Identitas &amp; Akses API Workspace
            </h3>
            <p className="text-xs text-muted-foreground">
              Kredensial dasar untuk menghubungkan aplikasi kasir POS, ERP, atau sistem eksternal.
            </p>
          </div>
        </div>

        <div className="mt-5 space-y-3.5 text-sm">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border pb-3">
            <span className="text-xs text-muted-foreground">Workspace</span>
            <span className="font-medium text-foreground">{me?.tenant?.name ?? '-'}</span>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border pb-3">
            <span className="text-xs text-muted-foreground">Peran Akun Anda</span>
            <span className="rounded-md bg-muted px-2 py-0.5 text-xs font-semibold uppercase text-foreground">
              {me?.user?.role ?? '-'}
            </span>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border pb-3">
            <span className="text-xs text-muted-foreground">Kode Tenant</span>
            {me?.tenant?.shortId ? (
              <CopyableKeyChip
                value={me.tenant.shortId}
                masked={false}
                onCopied={() => toast('Kode tenant disalin!', 'success')}
              />
            ) : (
              <span className="text-xs text-muted-foreground">-</span>
            )}
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2 pb-1">
            <span className="text-xs text-muted-foreground">Prefix Kunci API</span>
            {me?.tenant?.apiKeyPrefix ? (
              <CopyableKeyChip
                value={me.tenant.apiKeyPrefix}
                masked={false}
                onCopied={() => toast('Prefix kunci API disalin!', 'success')}
              />
            ) : (
              <span className="text-xs text-muted-foreground">-</span>
            )}
          </div>
        </div>

        <div className="mt-5 flex justify-end">
          <Link
            href="/integrations"
            className="inline-flex items-center gap-1.5 rounded-lg bg-primary px-3.5 py-2 text-xs font-semibold text-primary-foreground transition hover:bg-primary-hover"
          >
            Buka Integrasi ERP / POS
            <ArrowRight className="h-3.5 w-3.5" strokeWidth={1.75} />
          </Link>
        </div>
      </div>

      <div className="rounded-xl border border-border bg-card p-6 text-card-foreground shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-accent text-primary">
              <Gauge className="h-5 w-5" strokeWidth={1.75} />
            </div>
            <div>
              <h3 className="font-heading font-semibold text-foreground">
                Paket &amp; Penggunaan Kuota SaaS
              </h3>
              <p className="text-xs text-muted-foreground">
                Pemakaian aktual dibandingkan batas kuota paket workspace Anda.
              </p>
            </div>
          </div>
          {onRefresh && (
            <button
              type="button"
              disabled={refreshing}
              onClick={onRefresh}
              className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-background px-2.5 py-1.5 text-xs font-medium text-foreground transition hover:bg-muted disabled:opacity-50"
            >
              <RefreshCw
                className={`h-3.5 w-3.5 ${refreshing ? 'animate-spin' : ''}`}
                strokeWidth={1.75}
              />
              Segarkan Kuota
            </button>
          )}
        </div>

        <div className="mt-5 space-y-4 text-sm">
          {quotaItems.length === 0 ? (
            <p className="rounded-xl border border-dashed border-border p-4 text-center text-xs text-muted-foreground">
              Data pemakaian kuota belum tersedia.
            </p>
          ) : (
            quotaItems.map((item) => {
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
            })
          )}
        </div>
      </div>
    </div>
  );
}
