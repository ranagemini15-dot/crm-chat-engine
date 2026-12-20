'use client';

import { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  Banknote,
  MessageSquareReply,
  MousePointerClick,
  Plus,
  TrendingUp,
  Users,
} from 'lucide-react';
import { AppShell } from '@/components/AppShell';
import { useUiFeedback } from '@/components/UiFeedback';
import { ensureServerSessionSynced } from '@/lib/api';
import {
  createCtwaCampaignAction,
  deleteCtwaCampaignAction,
  fetchCtwaFormOptionsAction,
  fetchCtwaOverviewAction,
  updateCtwaCampaignAction,
  type UpsertCampaignPayload,
} from '../actions';
import type {
  AgentOption,
  ChannelOption,
  CtwaCampaign,
  CtwaCapiStatusSummary,
  CtwaTotals,
  FlowOption,
} from '../types';
import { CtwaCampaignModal } from './CtwaCampaignModal';
import { CtwaCampaignTable } from './CtwaCampaignTable';
import { CtwaCapiLogsTab } from './CtwaCapiLogsTab';
import { CtwaCapiSettingsTab } from './CtwaCapiSettingsTab';
import { CtwaEventsDrawer } from './CtwaEventsDrawer';

export function CtwaWorkspace() {
  const { confirmDialog, toast } = useUiFeedback();
  const [tab, setTab] = useState<'campaigns' | 'logs' | 'settings'>('campaigns');
  const [sessionSynced, setSessionSynced] = useState(false);

  const [campaigns, setCampaigns] = useState<CtwaCampaign[]>([]);
  const [totals, setTotals] = useState<CtwaTotals>({
    totalClicks: 0,
    totalLeads: 0,
    totalResponded: 0,
    avgResponseRate: 0,
    totalDeals: 0,
    totalRevenue: 0,
    capiSent: 0,
    capiFailed: 0,
  });
  const [capiStatus, setCapiStatus] = useState<CtwaCapiStatusSummary>({
    isEnabled: false,
    tokenStatus: 'unconfigured',
    tokenLastError: null,
  });
  const [channels, setChannels] = useState<ChannelOption[]>([]);
  const [flows, setFlows] = useState<FlowOption[]>([]);
  const [agents, setAgents] = useState<AgentOption[]>([]);
  const [loading, setLoading] = useState(true);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const [showModal, setShowModal] = useState(false);
  const [editingCampaign, setEditingCampaign] = useState<CtwaCampaign | null>(null);
  const [eventsCampaign, setEventsCampaign] = useState<CtwaCampaign | null>(null);

  const apiBase = (process.env.NEXT_PUBLIC_API_URL || 'http://localhost:3001/api/v1').replace(
    /\/$/,
    '',
  );

  useEffect(() => {
    void ensureServerSessionSynced().finally(() => setSessionSynced(true));
  }, []);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const [overviewRes, optionsRes] = await Promise.all([
        fetchCtwaOverviewAction(),
        fetchCtwaFormOptionsAction(),
      ]);
      if (overviewRes.ok) {
        setCampaigns(overviewRes.data.campaigns ?? []);
        setTotals(overviewRes.data.totals);
        setCapiStatus(overviewRes.data.capiStatus);
      } else if (overviewRes.code !== 'SESSION_MISSING') {
        toast(overviewRes.error, 'error');
      }
      setChannels(optionsRes.channels);
      setFlows(optionsRes.flows);
      setAgents(optionsRes.agents);
    } finally {
      setLoading(false);
    }
  }, [toast]);

  useEffect(() => {
    if (!sessionSynced) return;
    void loadData();
  }, [sessionSynced, loadData]);

  const handleCopy = async (id: string, text: string) => {
    await navigator.clipboard.writeText(text);
    setCopiedId(id);
    toast('Tautan pelacakan berhasil disalin!', 'success');
    setTimeout(() => setCopiedId(null), 2000);
  };

  const handleSaveCampaign = async (
    payload: UpsertCampaignPayload,
    editingId?: string,
  ): Promise<string | null> => {
    const res = editingId
      ? await updateCtwaCampaignAction(editingId, payload)
      : await createCtwaCampaignAction(payload);
    if (!res.ok) return res.error;
    toast(editingId ? 'Kampanye CTWA diperbarui.' : 'Kampanye CTWA berhasil dibuat.', 'success');
    await loadData();
    return null;
  };

  const handleToggleActive = async (campaign: CtwaCampaign) => {
    const res = await updateCtwaCampaignAction(campaign.id, { isActive: !campaign.isActive });
    if (!res.ok) {
      toast(res.error, 'error');
      return;
    }
    toast(
      campaign.isActive ? `Kampanye "${campaign.name}" dinonaktifkan.` : `Kampanye "${campaign.name}" diaktifkan.`,
      'success',
    );
    await loadData();
  };

  const handleDelete = async (campaign: CtwaCampaign) => {
    const ok = await confirmDialog({
      title: 'Hapus Kampanye Iklan',
      message: `Hapus pelacakan iklan "${campaign.name}"? Riwayat kontak yang sudah masuk tidak akan terhapus.`,
      confirmLabel: 'Hapus',
    });
    if (!ok) return;
    const res = await deleteCtwaCampaignAction(campaign.id);
    if (!res.ok) {
      toast(res.error, 'error');
      return;
    }
    toast('Kampanye iklan CTWA dihapus.', 'success');
    await loadData();
  };

  return (
    <AppShell
      title="Click-to-WhatsApp Ads (CTWA)"
      action={
        <button
          type="button"
          onClick={() => {
            setEditingCampaign(null);
            setShowModal(true);
          }}
          className="inline-flex h-9 items-center gap-2 rounded-lg bg-primary px-4 text-xs font-semibold text-primary-foreground shadow-sm hover:bg-primary-hover"
        >
          <Plus className="h-4 w-4" strokeWidth={1.75} />
          Buat Tautan Iklan
        </button>
      }
    >
      <div className="space-y-6">
        {capiStatus.tokenStatus === 'expired' && (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs text-rose-800">
            <div className="flex items-center gap-2 font-medium">
              <AlertTriangle className="h-4 w-4 shrink-0 text-rose-600" strokeWidth={1.75} />
              <span>
                Meta Access Token untuk Conversions API sudah kedaluwarsa. Event konversi sementara dijeda sampai token diperbarui.
              </span>
            </div>
            <button
              type="button"
              onClick={() => setTab('settings')}
              className="rounded-lg bg-rose-600 px-3 py-1.5 font-semibold text-white hover:bg-rose-700"
            >
              Perbarui Token
            </button>
          </div>
        )}

        {/* KPI Cards */}
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-5">
          {[
            {
              label: 'Total Klik Iklan',
              value: totals.totalClicks.toLocaleString('id-ID'),
              icon: MousePointerClick,
              tone: 'bg-indigo-50 text-indigo-600',
            },
            {
              label: 'Lead Chat Masuk',
              value: totals.totalLeads.toLocaleString('id-ID'),
              icon: Users,
              tone: 'bg-emerald-50 text-emerald-600',
            },
            {
              label: 'Tingkat Respons',
              value: `${totals.avgResponseRate}%`,
              icon: MessageSquareReply,
              tone: 'bg-blue-50 text-blue-600',
            },
            {
              label: 'Closing Deals',
              value: totals.totalDeals.toLocaleString('id-ID'),
              icon: TrendingUp,
              tone: 'bg-amber-50 text-amber-600',
            },
            {
              label: 'Total Omzet CTWA',
              value: `Rp ${totals.totalRevenue.toLocaleString('id-ID')}`,
              icon: Banknote,
              tone: 'bg-emerald-50 text-emerald-700',
            },
          ].map((kpi) => {
            const Icon = kpi.icon;
            return (
              <div
                key={kpi.label}
                className="rounded-xl border border-slate-200/80 bg-white p-5 shadow-[0_1px_2px_rgba(15,23,42,0.04)]"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                    {kpi.label}
                  </span>
                  <div className={`rounded-lg p-1.5 ${kpi.tone}`}>
                    <Icon className="h-4 w-4" strokeWidth={1.75} />
                  </div>
                </div>
                <p className="mt-2.5 font-heading text-xl font-bold tabular-nums text-slate-900">
                  {kpi.value}
                </p>
              </div>
            );
          })}
        </div>

        {/* Navigation Tabs */}
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => setTab('campaigns')}
            className={`rounded-lg px-4 py-2 text-xs font-semibold tabular-nums transition ${
              tab === 'campaigns'
                ? 'bg-primary text-primary-foreground'
                : 'border border-border bg-card text-muted-foreground hover:bg-muted hover:text-foreground'
            }`}
          >
            Kampanye Iklan ({campaigns.length})
          </button>
          <button
            type="button"
            onClick={() => setTab('logs')}
            className={`rounded-lg px-4 py-2 text-xs font-semibold tabular-nums transition ${
              tab === 'logs'
                ? 'bg-primary text-primary-foreground'
                : 'border border-border bg-card text-muted-foreground hover:bg-muted hover:text-foreground'
            }`}
          >
            Log Meta CAPI ({totals.capiSent} terkirim
            {totals.capiFailed > 0 ? ` • ${totals.capiFailed} gagal` : ''})
          </button>
          <button
            type="button"
            onClick={() => setTab('settings')}
            className={`rounded-lg px-4 py-2 text-xs font-semibold transition ${
              tab === 'settings'
                ? 'bg-primary text-primary-foreground'
                : 'border border-border bg-card text-muted-foreground hover:bg-muted hover:text-foreground'
            }`}
          >
            Pengaturan Meta CAPI
          </button>
        </div>

        {tab === 'campaigns' ? (
          <div className="rounded-xl border border-slate-200/80 bg-white shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
            <div className="border-b border-slate-200/80 px-5 py-4">
              <h2 className="font-heading text-sm font-bold text-slate-900">
                Daftar Tautan &amp; Atribusi Iklan WhatsApp
              </h2>
              <p className="mt-0.5 text-xs text-slate-500">
                Mendukung Evolution API Hybrid (Baileys &amp; WhatsApp Cloud API). Setiap klik iklan otomatis dicatat First-Touch &amp; Last-Touch, diberi tag, dan diteruskan ke Meta CAPI jika aktif.
              </p>
            </div>
            <CtwaCampaignTable
              campaigns={campaigns}
              loading={loading}
              copiedId={copiedId}
              getTrackedUrl={(code) => `${apiBase}/ad/${code}`}
              onCopy={(id, url) => void handleCopy(id, url)}
              onViewEvents={(c) => setEventsCampaign(c)}
              onEdit={(c) => {
                setEditingCampaign(c);
                setShowModal(true);
              }}
              onToggleActive={(c) => void handleToggleActive(c)}
              onDelete={(c) => void handleDelete(c)}
              onCreateNew={() => {
                setEditingCampaign(null);
                setShowModal(true);
              }}
            />
          </div>
        ) : tab === 'logs' ? (
          <CtwaCapiLogsTab />
        ) : (
          <CtwaCapiSettingsTab onConfigUpdated={() => void loadData()} />
        )}
      </div>

      <CtwaCampaignModal
        open={showModal}
        editing={editingCampaign}
        channels={channels}
        flows={flows}
        agents={agents}
        onClose={() => {
          setShowModal(false);
          setEditingCampaign(null);
        }}
        onSave={handleSaveCampaign}
      />

      <CtwaEventsDrawer
        campaign={eventsCampaign}
        onClose={() => setEventsCampaign(null)}
        onEventQueued={() => void loadData()}
      />
    </AppShell>
  );
}
