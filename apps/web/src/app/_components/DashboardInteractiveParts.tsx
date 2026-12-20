'use client';

import { useEffect, useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import {
  ArrowRight,
  Inbox,
  Megaphone,
  MessageSquare,
  MousePointerClick,
  RefreshCw,
  Shield,
  ShieldCheck,
  ShoppingBag,
  Smartphone,
  Users,
  type LucideIcon,
} from 'lucide-react';
import { CopyableKeyChip, EmptyState, StatCard } from '@/components/shared';
import { useUiFeedback } from '@/components/UiFeedback';
import { ensureServerSessionSynced, getAuthToken } from '@/lib/api';
import { refreshDashboardAction, retryFailedBroadcastAction } from '../actions';
import type {
  DashboardAdvisorRecItem,
  DashboardChannelItem,
  DashboardRange,
  DashboardScopeKind,
} from '../dashboard-types';

export type DashboardIconName =
  | 'inbox'
  | 'smartphone'
  | 'megaphone'
  | 'mouse-pointer'
  | 'shopping-bag'
  | 'message-square'
  | 'shield-check'
  | 'users';

const DASHBOARD_ICONS: Record<DashboardIconName, LucideIcon> = {
  inbox: Inbox,
  smartphone: Smartphone,
  megaphone: Megaphone,
  'mouse-pointer': MousePointerClick,
  'shopping-bag': ShoppingBag,
  'message-square': MessageSquare,
  'shield-check': ShieldCheck,
  users: Users,
};

export function DashboardStatCard({
  iconName,
  ...props
}: Omit<React.ComponentProps<typeof StatCard>, 'icon'> & {
  iconName: DashboardIconName;
}) {
  return <StatCard {...props} icon={DASHBOARD_ICONS[iconName]} />;
}

export function DashboardEmptyState({
  iconName,
  title,
  description,
  actionLabel,
  actionHref,
}: {
  iconName: DashboardIconName;
  title: string;
  description: string;
  actionLabel?: string;
  actionHref?: string;
}) {
  return (
    <EmptyState
      icon={DASHBOARD_ICONS[iconName]}
      title={title}
      description={description}
      actionLabel={actionLabel}
      actionHref={actionHref}
    />
  );
}

const RANGE_OPTIONS: Array<{ id: DashboardRange; label: string }> = [
  { id: 'today', label: 'Hari Ini' },
  { id: '7d', label: '7 Hari' },
  { id: '30d', label: '30 Hari' },
];

export function DashboardSessionSyncBridge({ needsSync }: { needsSync: boolean }) {
  const router = useRouter();
  const [attempted, setAttempted] = useState(false);

  useEffect(() => {
    if (!needsSync || attempted) return;
    const token = getAuthToken();
    if (!token) return;
    setAttempted(true);
    void ensureServerSessionSynced().then(() => {
      router.refresh();
    });
  }, [needsSync, attempted, router]);

  return null;
}

export function DashboardApiKeyChip({ apiKeyPrefix }: { apiKeyPrefix: string }) {
  const { toast } = useUiFeedback();
  return (
    <CopyableKeyChip
      value={apiKeyPrefix}
      label="API"
      masked={false}
      onCopied={() => toast('Prefix API Key berhasil disalin!', 'success')}
      className="h-8 bg-slate-50 px-2.5 text-[11px]"
    />
  );
}

export function DashboardFilterBar({
  range,
  channelId,
  channels,
  generatedAt,
  cached,
  scope,
  apiKeyPrefix,
}: {
  range: DashboardRange;
  channelId: string | null;
  channels: DashboardChannelItem[];
  generatedAt?: string;
  cached?: boolean;
  scope: DashboardScopeKind;
  apiKeyPrefix?: string | null;
}) {
  const router = useRouter();
  const { toast } = useUiFeedback();
  const [isPending, startTransition] = useTransition();
  const [refreshing, setRefreshing] = useState(false);

  const navigateFilter = (nextRange: DashboardRange, nextChannelId: string | null) => {
    const sp = new URLSearchParams();
    sp.set('range', nextRange);
    if (nextChannelId) sp.set('channelId', nextChannelId);
    startTransition(() => {
      router.replace(`/?${sp.toString()}`, { scroll: false });
    });
  };

  const handleRefresh = async () => {
    setRefreshing(true);
    try {
      const res = await refreshDashboardAction({ range, channelId });
      if (!res.ok) {
        toast(res.error, 'error');
        return;
      }
      router.refresh();
      toast('Data Dashboard berhasil diperbarui.', 'success');
    } finally {
      setRefreshing(false);
    }
  };

  const scopeLabel =
    scope === 'tenant'
      ? 'Seluruh Perusahaan'
      : scope === 'team'
        ? 'Ringkasan Tim'
        : 'Ringkasan Pribadi';

  const formattedTime = generatedAt
    ? new Date(generatedAt).toLocaleTimeString('id-ID', {
        hour: '2-digit',
        minute: '2-digit',
      })
    : null;

  return (
    <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200/80 bg-white px-4 py-3 shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
      <div className="flex flex-wrap items-center gap-2.5">
        {/* Segmented Range Filter */}
        <div
          role="tablist"
          aria-label="Filter rentang waktu Dashboard"
          className="inline-flex items-center rounded-lg border border-slate-200/80 bg-slate-50 p-0.5"
        >
          {RANGE_OPTIONS.map((opt) => {
            const active = range === opt.id;
            return (
              <button
                key={opt.id}
                type="button"
                role="tab"
                aria-selected={active}
                disabled={isPending}
                onClick={() => navigateFilter(opt.id, channelId)}
                className={`rounded-md px-3 py-1.5 text-xs font-semibold transition ${
                  active
                    ? 'bg-primary text-primary-foreground shadow-sm'
                    : 'text-slate-600 hover:bg-white hover:text-slate-900'
                }`}
              >
                {opt.label}
              </button>
            );
          })}
        </div>

        {/* Channel Filter */}
        <div className="relative flex items-center">
          <Smartphone
            className="pointer-events-none absolute left-2.5 h-3.5 w-3.5 text-slate-400"
            strokeWidth={1.75}
          />
          <select
            aria-label="Filter per nomor WhatsApp"
            value={channelId ?? ''}
            disabled={isPending}
            onChange={(e) => navigateFilter(range, e.target.value || null)}
            className="h-8 rounded-lg border border-slate-200/80 bg-white pl-8 pr-7 text-xs font-medium text-slate-700 transition focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/20"
          >
            <option value="">Semua Nomor WA ({channels.length})</option>
            {channels.map((ch) => (
              <option key={ch.id} value={ch.id}>
                {ch.name}
                {ch.phoneNumber ? ` (${ch.phoneNumber})` : ''}
              </option>
            ))}
          </select>
        </div>

        {apiKeyPrefix && <DashboardApiKeyChip apiKeyPrefix={apiKeyPrefix} />}
      </div>

      <div className="flex flex-wrap items-center gap-2.5">
        <span className="inline-flex items-center gap-1.5 rounded-full bg-slate-100 px-2.5 py-1 text-[11px] font-medium text-slate-600">
          <Shield className="h-3 w-3 text-slate-500" strokeWidth={1.75} />
          {scopeLabel}
        </span>

        {formattedTime && (
          <span
            className="hidden text-[11px] text-slate-400 tabular-nums sm:inline"
            title={cached ? 'Dimuat cepat dari cache' : 'Data terbaru dari server'}
          >
            Diperbarui {formattedTime}
          </span>
        )}

        <button
          type="button"
          onClick={handleRefresh}
          disabled={refreshing || isPending}
          className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-slate-200/80 bg-white px-3 text-xs font-medium text-slate-700 transition hover:bg-slate-50 disabled:opacity-60"
        >
          <RefreshCw
            className={`h-3.5 w-3.5 ${refreshing || isPending ? 'animate-spin text-primary' : 'text-slate-500'}`}
            strokeWidth={1.75}
          />
          {refreshing ? 'Menyegarkan...' : 'Segarkan'}
        </button>
      </div>
    </div>
  );
}

export function RetryBroadcastButton({
  campaignId,
  failedCount,
}: {
  campaignId: string;
  failedCount: number;
}) {
  const router = useRouter();
  const { toast, alertDialog } = useUiFeedback();
  const [loading, setLoading] = useState(false);

  if (failedCount <= 0) return null;

  const handleRetry = async () => {
    setLoading(true);
    try {
      const res = await retryFailedBroadcastAction(campaignId);
      if (!res.ok) {
        await alertDialog({
          title: 'Gagal Mengirim Ulang Broadcast',
          message: res.error,
          detail:
            'Pastikan nomor WhatsApp pengirim dalam status Terhubung lalu coba klik kembali.',
          variant: 'error',
        });
        return;
      }
      toast(`${failedCount} pesan gagal berhasil dimasukkan kembali ke antrean aman.`, 'success');
      router.refresh();
    } finally {
      setLoading(false);
    }
  };

  return (
    <button
      type="button"
      onClick={handleRetry}
      disabled={loading}
      className="inline-flex items-center gap-1 rounded-lg bg-amber-50 px-2.5 py-1 text-xs font-medium text-amber-800 ring-1 ring-amber-600/15 transition hover:bg-amber-100 disabled:opacity-60"
    >
      <RefreshCw className={`h-3 w-3 ${loading ? 'animate-spin' : ''}`} strokeWidth={1.75} />
      {loading ? 'Mengulang...' : 'Kirim Ulang Gagal'}
    </button>
  );
}

export function AdvisorActionButton({ rec }: { rec: DashboardAdvisorRecItem }) {
  const router = useRouter();

  const handleClick = () => {
    if (rec.suggestedActionType === 'create_broadcast') {
      sessionStorage.setItem(
        'crm_advisor_broadcast_draft',
        JSON.stringify({
          name: rec.title.slice(0, 60),
          segmentMode: rec.suggestedActionPayload?.segmentMode,
          segmentTags: rec.suggestedActionPayload?.segmentTags,
          temperature: rec.suggestedActionPayload?.temperature,
          draftMessage: rec.suggestedActionPayload?.draftMessage,
        }),
      );
      router.push('/broadcasts?fromAdvisor=1');
    } else if (rec.suggestedActionType === 'open_live_chat') {
      sessionStorage.setItem(
        'crm_advisor_inbox_draft',
        JSON.stringify({
          contactId: rec.suggestedActionPayload?.contactId,
          draftMessage: rec.suggestedActionPayload?.draftMessage,
        }),
      );
      const cid = rec.suggestedActionPayload?.contactId;
      router.push(cid ? `/inbox?contactId=${encodeURIComponent(cid)}` : '/inbox');
    } else {
      router.push('/inbox');
    }
  };

  return (
    <button
      type="button"
      onClick={handleClick}
      className="inline-flex items-center gap-1 rounded-lg bg-primary px-3 py-1.5 text-xs font-semibold text-primary-foreground transition hover:bg-primary-hover"
    >
      {rec.suggestedActionType === 'create_broadcast' ? 'Buat Draft Broadcast' : 'Follow-up Chat'}
      <ArrowRight className="h-3.5 w-3.5" strokeWidth={1.75} />
    </button>
  );
}
