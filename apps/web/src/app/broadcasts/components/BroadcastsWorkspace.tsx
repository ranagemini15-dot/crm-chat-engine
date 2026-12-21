'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { Plus } from 'lucide-react';
import { AppShell } from '@/components/AppShell';
import { useUiFeedback } from '@/components/UiFeedback';
import { ensureServerSessionSynced, getAuthToken } from '@/lib/api';
import {
  cancelCampaignAction,
  fetchBroadcastsBootstrapAction,
  fetchCampaignReportAction,
  fetchCampaignsAction,
  pauseCampaignAction,
  resumeCampaignAction,
  retargetCampaignAction,
  retryFailedCampaignAction,
} from '../actions';
import { BroadcastWizard } from './BroadcastWizard';
import { CampaignListTable } from './CampaignListTable';
import { CampaignReportDrawer } from './CampaignReportDrawer';
import type {
  ActionResult,
  AudienceOptions,
  CampaignItem,
  CampaignReportData,
  ChannelOption,
  TargetMode,
} from '../types';

async function runWithSessionRetry<T>(
  fn: () => Promise<ActionResult<T>>,
): Promise<ActionResult<T>> {
  const first = await fn();
  if (!first.ok && first.unauthorized && getAuthToken()) {
    await ensureServerSessionSynced();
    return fn();
  }
  return first;
}

export function BroadcastsWorkspace() {
  const { alertDialog, confirmDialog, toast } = useUiFeedback();

  const [campaigns, setCampaigns] = useState<CampaignItem[]>([]);
  const [channels, setChannels] = useState<ChannelOption[]>([]);
  const [audienceOptions, setAudienceOptions] = useState<AudienceOptions | null>(null);
  const [timezone, setTimezone] = useState<string>('Asia/Jakarta');

  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [showWizard, setShowWizard] = useState(false);
  const [editingCampaign, setEditingCampaign] = useState<CampaignItem | null>(null);
  const [duplicateCampaign, setDuplicateCampaign] = useState<CampaignItem | null>(null);
  const [notice, setNotice] = useState('');
  const [reportData, setReportData] = useState<CampaignReportData | null>(null);
  const [advisorDraft, setAdvisorDraft] = useState<{
    name?: string;
    segmentMode?: TargetMode;
    segmentTags?: string[];
    temperature?: 'hot' | 'warm' | 'cold';
    draftMessage?: string;
  } | null>(null);

  const loadBootstrap = useCallback(async () => {
    setLoading(true);
    try {
      await ensureServerSessionSynced();
      const res = await runWithSessionRetry(() => fetchBroadcastsBootstrapAction());
      if (!res.ok) {
        toast(res.error, 'error');
        return;
      }
      setCampaigns(res.data.campaigns);
      setChannels(res.data.channels);
      setAudienceOptions(res.data.audienceOptions);
      setTimezone(res.data.timezone);
    } finally {
      setLoading(false);
    }
  }, [toast]);

  const refreshCampaigns = useCallback(async () => {
    const res = await runWithSessionRetry(() => fetchCampaignsAction());
    if (res.ok) {
      setCampaigns(res.data);
    }
  }, []);

  useEffect(() => {
    void loadBootstrap();

    if (typeof window !== 'undefined') {
      const sp = new URLSearchParams(window.location.search);
      const rawDraft = sessionStorage.getItem('crm_advisor_broadcast_draft');
      if (sp.get('fromAdvisor') === '1' && rawDraft) {
        try {
          const draft = JSON.parse(rawDraft) as typeof advisorDraft;
          setAdvisorDraft(draft);
          setShowWizard(true);
        } catch {
          // ignore malformed draft
        } finally {
          sessionStorage.removeItem('crm_advisor_broadcast_draft');
        }
      }
    }
  }, [loadBootstrap]);

  // Lightweight polling only while active campaigns exist
  const hasActiveCampaigns = useMemo(
    () => campaigns.some((c) => c.status === 'running' || c.status === 'scheduled'),
    [campaigns],
  );

  useEffect(() => {
    if (!hasActiveCampaigns || showWizard) return;
    const timer = setInterval(() => {
      void refreshCampaigns();
    }, 8000);
    return () => clearInterval(timer);
  }, [hasActiveCampaigns, showWizard, refreshCampaigns]);

  const handleWizardSuccess = async (message: string) => {
    setShowWizard(false);
    setEditingCampaign(null);
    setDuplicateCampaign(null);
    setAdvisorDraft(null);
    setNotice(message);
    toast('Broadcast berhasil diproses!', 'success');
    await refreshCampaigns();
  };

  const handleOpenReport = async (campaignId: string) => {
    const res = await runWithSessionRetry(() => fetchCampaignReportAction(campaignId));
    if (!res.ok) {
      await alertDialog({
        title: 'Gagal Memuat Laporan',
        message: res.error,
        variant: 'error',
      });
      return;
    }
    setReportData(res.data);
  };

  const handlePause = async (c: CampaignItem) => {
    setBusyId(c.id);
    try {
      const res = await runWithSessionRetry(() => pauseCampaignAction(c.id));
      if (!res.ok) {
        await alertDialog({ title: 'Gagal Menjeda Kampanye', message: res.error, variant: 'error' });
        return;
      }
      toast(`Kampanye "${c.name}" dijeda.`, 'info');
      await refreshCampaigns();
    } finally {
      setBusyId(null);
    }
  };

  const handleResume = async (c: CampaignItem) => {
    setBusyId(c.id);
    try {
      const res = await runWithSessionRetry(() => resumeCampaignAction(c.id));
      if (!res.ok) {
        await alertDialog({
          title: 'Gagal Melanjutkan Kampanye',
          message: res.error,
          variant: 'error',
        });
        return;
      }
      toast(`Kampanye "${c.name}" dilanjutkan (${res.data.resumedCount} tersisa).`, 'success');
      await refreshCampaigns();
    } finally {
      setBusyId(null);
    }
  };

  const handleCancel = async (c: CampaignItem) => {
    const confirmed = await confirmDialog({
      title: 'Batalkan Kampanye Broadcast',
      message: `Yakin ingin membatalkan "${c.name}"? Pesan yang masih menunggu di antrean akan dihentikan dan tidak dikirim.`,
      confirmLabel: 'Ya, Batalkan',
      cancelLabel: 'Kembali',
      danger: true,
    });
    if (!confirmed) return;

    setBusyId(c.id);
    try {
      const res = await runWithSessionRetry(() => cancelCampaignAction(c.id));
      if (!res.ok) {
        await alertDialog({
          title: 'Gagal Membatalkan Kampanye',
          message: res.error,
          variant: 'error',
        });
        return;
      }
      toast(`Kampanye "${c.name}" telah dibatalkan.`, 'success');
      await refreshCampaigns();
    } finally {
      setBusyId(null);
    }
  };

  const handleRetryFailed = async (c: CampaignItem) => {
    const confirmed = await confirmDialog({
      title: 'Kirim Ulang Pesan Gagal',
      message: `Kirim ulang ${c.failedCount} pesan gagal pada kampanye "${c.name}"? Kontak yang sudah opt-out/blacklist tetap dikecualikan.`,
      confirmLabel: 'Ya, Kirim Ulang',
      cancelLabel: 'Batal',
      danger: false,
    });
    if (!confirmed) return;

    setBusyId(c.id);
    try {
      const res = await runWithSessionRetry(() => retryFailedCampaignAction(c.id));
      if (!res.ok) {
        await alertDialog({
          title: 'Gagal Mengirim Ulang',
          message: res.error,
          variant: 'error',
        });
        return;
      }
      setNotice(
        `${res.data.requeuedCount} pesan gagal telah dimasukkan ulang ke antrean.` +
          (res.data.skippedOptOutCount
            ? ` (${res.data.skippedOptOutCount} kontak opt-out dilewati.)`
            : ''),
      );
      toast('Pesan gagal dimasukkan ulang ke antrean.', 'success');
      await refreshCampaigns();
    } finally {
      setBusyId(null);
    }
  };

  const handleRetarget = async (segment: 'failed' | 'not_replied' | 'cta_clicked') => {
    if (!reportData) return;

    const label =
      segment === 'failed'
        ? 'Gagal Terkirim'
        : segment === 'cta_clicked'
          ? 'Sudah Klik CTA'
          : 'Belum Membalas';

    const confirmed = await confirmDialog({
      title: `Retargeting: ${label}`,
      message: `Sistem akan membuat dan langsung menjalankan kampanye tindak lanjut untuk segmen "${label}" dari "${reportData.campaign.name}". Kontak opt-out/blacklist otomatis dikecualikan.`,
      confirmLabel: 'Buat & Kirim',
      cancelLabel: 'Batal',
      danger: false,
    });
    if (!confirmed) return;

    const res = await runWithSessionRetry(() =>
      retargetCampaignAction(reportData.campaign.id, {
        segment,
        autoLaunch: true,
      }),
    );

    if (!res.ok) {
      await alertDialog({
        title: 'Gagal Membuat Retargeting',
        message: res.error,
        variant: 'error',
      });
      return;
    }

    setReportData(null);
    setNotice(
      `Kampanye retargeting "${res.data.campaign.name}" berhasil masuk antrean untuk ${res.data.targetedCount} kontak.`,
    );
    toast('Kampanye retargeting berhasil dijalankan!', 'success');
    await refreshCampaigns();
  };

  return (
    <AppShell
      title="Broadcast / Blast"
      action={
        <button
          type="button"
          onClick={() => {
            if (showWizard) {
              setShowWizard(false);
              setEditingCampaign(null);
              setDuplicateCampaign(null);
            } else {
              setEditingCampaign(null);
              setDuplicateCampaign(null);
              setAdvisorDraft(null);
              setShowWizard(true);
            }
            setNotice('');
          }}
          className="inline-flex items-center gap-1.5 rounded-lg bg-primary px-4 py-2 text-sm font-medium text-primary-foreground transition hover:bg-primary-hover"
        >
          <Plus className="h-4 w-4" strokeWidth={1.75} />
          {showWizard ? 'Tutup Wizard' : 'Buat Broadcast'}
        </button>
      }
    >
      {notice && (
        <div className="mb-4 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">
          {notice}
        </div>
      )}

      {showWizard ? (
        <BroadcastWizard
          key={
            editingCampaign?.id ??
            (duplicateCampaign ? `dup-${duplicateCampaign.id}` : advisorDraft ? 'advisor' : 'new')
          }
          channels={channels}
          audienceOptions={audienceOptions}
          timezone={timezone}
          editingCampaign={editingCampaign}
          duplicateFrom={duplicateCampaign}
          initialDraft={advisorDraft}
          onSuccess={(msg) => void handleWizardSuccess(msg)}
          onCancel={() => {
            setShowWizard(false);
            setEditingCampaign(null);
            setDuplicateCampaign(null);
          }}
        />
      ) : (
        <CampaignListTable
          campaigns={campaigns}
          loading={loading}
          busyId={busyId}
          onOpenWizard={() => {
            setEditingCampaign(null);
            setDuplicateCampaign(null);
            setAdvisorDraft(null);
            setShowWizard(true);
          }}
          onOpenReport={(id) => void handleOpenReport(id)}
          onEdit={(c) => {
            setEditingCampaign(c);
            setDuplicateCampaign(null);
            setAdvisorDraft(null);
            setShowWizard(true);
            setNotice('');
          }}
          onDuplicate={(c) => {
            setDuplicateCampaign(c);
            setEditingCampaign(null);
            setAdvisorDraft(null);
            setShowWizard(true);
            setNotice('');
          }}
          onPause={(c) => void handlePause(c)}
          onResume={(c) => void handleResume(c)}
          onCancel={(c) => void handleCancel(c)}
          onRetryFailed={(c) => void handleRetryFailed(c)}
        />
      )}

      {reportData && (
        <CampaignReportDrawer
          report={reportData}
          onClose={() => setReportData(null)}
          onRetarget={handleRetarget}
        />
      )}
    </AppShell>
  );
}
