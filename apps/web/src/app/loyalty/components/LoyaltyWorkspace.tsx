'use client';

import { useCallback, useEffect, useState } from 'react';
import {
  BookOpen,
  Clock,
  Crown,
  Gift,
  Plus,
  Settings2,
  Ticket,
  Users,
} from 'lucide-react';
import { AppShell } from '@/components/AppShell';
import { PageHeader, SectionSkeleton, StatCard } from '@/components/shared';
import { useUiFeedback } from '@/components/UiFeedback';
import { fetchLoyaltySummaryAction } from '../actions';
import type { LoyaltyProgramConfig, LoyaltySummary } from '../types';
import { LedgerTab } from './LedgerTab';
import { MembersTab } from './MembersTab';
import { RedemptionsTab } from './RedemptionsTab';
import { RewardsTab } from './RewardsTab';
import { RulesAndSyncTab } from './RulesAndSyncTab';

type LoyaltyTab = 'members' | 'rewards' | 'ledger' | 'redemptions' | 'settings';

export function LoyaltyWorkspace({
  initialSummary,
  initialError,
}: {
  initialSummary: LoyaltySummary | null;
  initialError?: string | null;
}) {
  const { toast } = useUiFeedback();
  const [summary, setSummary] = useState<LoyaltySummary | null>(initialSummary);
  const [loading, setLoading] = useState(!initialSummary);
  const [error, setError] = useState<string | null>(initialError ?? null);
  const [activeTab, setActiveTab] = useState<LoyaltyTab>('members');
  const [showCreateReward, setShowCreateReward] = useState(false);

  const reloadSummary = useCallback(async () => {
    setLoading(true);
    const res = await fetchLoyaltySummaryAction();
    setLoading(false);
    if (!res.ok) {
      setError(res.error);
      if (summary) toast(res.error, 'error');
      return;
    }
    setError(null);
    setSummary(res.data);
  }, [summary, toast]);

  useEffect(() => {
    if (!initialSummary) {
      void reloadSummary();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const tierOptions = summary?.config.tiers.map((t) => t.code) ?? ['Silver', 'Gold', 'Platinum'];

  const handleConfigSaved = (nextCfg: LoyaltyProgramConfig) => {
    setSummary((prev) => (prev ? { ...prev, config: nextCfg } : prev));
  };

  const tabs: Array<{ id: LoyaltyTab; label: string; icon: typeof Users }> = [
    { id: 'members', label: 'Member & Poin', icon: Users },
    { id: 'rewards', label: 'Katalog Hadiah', icon: Gift },
    { id: 'ledger', label: 'Buku Besar Poin', icon: BookOpen },
    { id: 'redemptions', label: 'Penukaran Hadiah', icon: Ticket },
    { id: 'settings', label: 'Aturan & Sinkronisasi POS/ERP', icon: Settings2 },
  ];

  return (
    <AppShell title="Loyalty (Poin, Tier & Reward)">
      <div className="space-y-6">
        <PageHeader
          icon={Crown}
          title="Program Loyalty Member"
          description="Kelola buku besar poin yang akurat, tier member otomatis, katalog hadiah, serta sinkronisasi POS & SYSPRO ERP."
          actions={
            <button
              type="button"
              onClick={() => {
                setActiveTab('rewards');
                setShowCreateReward(true);
              }}
              className="inline-flex items-center gap-1.5 rounded-lg bg-primary px-4 py-2 text-xs font-semibold text-primary-foreground shadow-sm transition hover:bg-primary-hover"
            >
              <Plus className="h-4 w-4" strokeWidth={1.75} />
              Tambah Hadiah
            </button>
          }
        />

        {loading && !summary ? (
          <div className="space-y-6">
            <SectionSkeleton variant="cards" rows={4} />
            <SectionSkeleton variant="table" rows={6} />
          </div>
        ) : error && !summary ? (
          <div className="rounded-xl border border-rose-200 bg-rose-50 p-6 text-center text-sm text-rose-800">
            <p className="font-semibold">{error}</p>
            <button
              type="button"
              onClick={() => void reloadSummary()}
              className="mt-3 rounded-lg bg-primary px-4 py-2 text-xs font-semibold text-primary-foreground hover:bg-primary-hover"
            >
              Coba Muat Ulang
            </button>
          </div>
        ) : summary ? (
          <>
            {/* 4 Bento KPI StatCards */}
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <StatCard
                label="Total Member"
                value={summary.metrics.totalMembers.toLocaleString('id-ID')}
                subtext={`Silver ${summary.tierCounts.silver} • Gold ${summary.tierCounts.gold} • Platinum ${summary.tierCounts.platinum}`}
                icon={Users}
                accent="indigo"
              />
              <StatCard
                label="Total Poin Beredar"
                value={summary.metrics.totalPointsCirculating.toLocaleString('id-ID')}
                subtext="Tersinkron dengan buku besar poin"
                icon={Crown}
                accent="emerald"
              />
              <StatCard
                label="Kedaluwarsa 7 Hari"
                value={summary.metrics.expiringPoints7d.toLocaleString('id-ID')}
                subtext="Akan diingatkan otomatis via WhatsApp"
                icon={Clock}
                accent="amber"
              />
              <StatCard
                label="Penukaran Bulan Ini"
                value={summary.metrics.monthlyRedemptions.toLocaleString('id-ID')}
                subtext="Hadiah & voucher terbit bulan ini"
                icon={Gift}
                accent="sky"
              />
            </div>

            {/* Info Banner Bot WhatsApp */}
            <div className="rounded-xl border border-sky-200/80 bg-sky-50/70 px-4 py-3 text-xs text-sky-900">
              Pelanggan dapat langsung mengetik <strong>&ldquo;cek poin&rdquo;</strong> di WhatsApp
              untuk melihat saldo poin, progres naik tier, poin yang akan kedaluwarsa, dan hadiah
              yang sudah bisa ditukar secara otomatis.
            </div>

            {/* Tab Bar */}
            <div className="flex flex-wrap gap-1.5 border-b border-slate-200 pb-2">
              {tabs.map((t) => {
                const Icon = t.icon;
                const active = activeTab === t.id;
                return (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => setActiveTab(t.id)}
                    className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-semibold transition ${
                      active
                        ? 'bg-primary text-primary-foreground shadow-sm'
                        : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                    }`}
                  >
                    <Icon className="h-3.5 w-3.5" strokeWidth={1.75} />
                    {t.label}
                  </button>
                );
              })}
            </div>

            {/* Active Tab Body */}
            {activeTab === 'members' && (
              <MembersTab
                initialMembers={summary.members}
                rewards={summary.rewards}
                tierOptions={tierOptions}
                onDataChanged={() => void reloadSummary()}
              />
            )}
            {activeTab === 'rewards' && (
              <RewardsTab
                rewards={summary.rewards}
                tierOptions={tierOptions}
                showCreateModal={showCreateReward}
                onOpenCreateModal={() => setShowCreateReward(true)}
                onCloseCreateModal={() => setShowCreateReward(false)}
                onDataChanged={() => void reloadSummary()}
              />
            )}
            {activeTab === 'ledger' && (
              <LedgerTab initialTransactions={summary.transactions} />
            )}
            {activeTab === 'redemptions' && <RedemptionsTab />}
            {activeTab === 'settings' && (
              <RulesAndSyncTab
                initialConfig={summary.config}
                onConfigSaved={handleConfigSaved}
              />
            )}
          </>
        ) : null}
      </div>
    </AppShell>
  );
}
