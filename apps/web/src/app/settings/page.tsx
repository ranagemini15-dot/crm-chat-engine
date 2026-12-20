'use client';

import { useEffect, useState } from 'react';
import { AppShell } from '@/components/AppShell';
import {
  AiAdvisorProfileData,
  AiStrategistOnboardingModal,
  TokenQuotaInfo,
} from '@/components/AiAdvisorModal';
import { SectionSkeleton } from '@/components/shared';
import { useUiFeedback } from '@/components/UiFeedback';
import { AiApiKeysCard } from '@/components/settings/AiApiKeysCard';
import { AiStrategistCard } from '@/components/settings/AiStrategistCard';
import { BotActivationCard } from '@/components/settings/BotActivationCard';
import { BusinessHoursCard } from '@/components/settings/BusinessHoursCard';
import { CompanyProfileCard } from '@/components/settings/CompanyProfileCard';
import { SysproIntegrationCard } from '@/components/settings/SysproIntegrationCard';
import { WorkspaceQuotaCard } from '@/components/settings/WorkspaceQuotaCard';
import type {
  BotDirectiveItem,
  BotToggleItem,
  BriefingHistoryItem,
  BriefingRecipientItem,
  MeResponse,
  QuotaUsageItem,
  SettingsResponse,
  TenantAiKeyItem,
} from '@/components/settings/types';
import { apiFetch } from '@/lib/api';

export default function SettingsPage() {
  const { confirmDialog, toast } = useUiFeedback();
  const [loading, setLoading] = useState(true);
  const [me, setMe] = useState<MeResponse | null>(null);
  const [settingsData, setSettingsData] = useState<SettingsResponse | null>(null);
  const [quotaItems, setQuotaItems] = useState<QuotaUsageItem[]>([]);
  const [aiKeys, setAiKeys] = useState<TenantAiKeyItem[]>([]);
  const [bots, setBots] = useState<BotToggleItem[]>([]);

  const [advisorProfile, setAdvisorProfile] = useState<AiAdvisorProfileData | null>(null);
  const [tokenQuota, setTokenQuota] = useState<TokenQuotaInfo | null>(null);
  const [showAdvisorModal, setShowAdvisorModal] = useState(false);

  const [erpBaseUrl, setErpBaseUrl] = useState('');
  const [erpTenantCode, setErpTenantCode] = useState('');
  const [erpMaskedKey, setErpMaskedKey] = useState('');
  const [erpActive, setErpActive] = useState(true);
  const [erpHealth, setErpHealth] = useState<string | null>(null);

  const [recipients, setRecipients] = useState<BriefingRecipientItem[]>([]);
  const [botDirectives, setBotDirectives] = useState<BotDirectiveItem[]>([]);
  const [briefingHistory, setBriefingHistory] = useState<BriefingHistoryItem[]>([]);

  const loadSettingsData = async () => {
    try {
      const [
        meRes,
        settingsRes,
        botsRes,
        quotaRes,
        advisorRes,
        erpRes,
        recUsersRes,
        dirRes,
        brfRes,
      ] = await Promise.all([
        apiFetch<MeResponse>('/auth/me'),
        apiFetch<SettingsResponse>('/settings'),
        apiFetch<BotToggleItem[]>('/bots').catch(() => []),
        apiFetch<{ items: QuotaUsageItem[] }>('/dashboard/quota-usage').catch(() => ({
          items: [],
        })),
        apiFetch<{ profile: AiAdvisorProfileData; tokenQuota: TokenQuotaInfo }>(
          '/ai-advisor/profile',
        ).catch(() => null),
        apiFetch<{
          configured: boolean;
          baseUrl: string;
          tenantCode: string;
          maskedApiKey: string;
          isActive: boolean;
          lastHealthStatus: string | null;
        }>('/ai-advisor/erp-integration').catch(() => null),
        apiFetch<BriefingRecipientItem[]>('/ai-advisor/briefing-recipients').catch(() => []),
        apiFetch<BotDirectiveItem[]>('/ai-advisor/bot-directives').catch(() => []),
        apiFetch<BriefingHistoryItem[]>('/ai-advisor/briefings').catch(() => []),
      ]);

      setMe(meRes);
      setSettingsData(settingsRes);
      setQuotaItems(quotaRes.items ?? []);
      setAiKeys(settingsRes?.aiKeys ?? []);
      setBots(botsRes);

      if (advisorRes) {
        setAdvisorProfile(advisorRes.profile);
        setTokenQuota(advisorRes.tokenQuota);
      }
      if (erpRes) {
        setErpBaseUrl(erpRes.baseUrl || '');
        setErpTenantCode(erpRes.tenantCode || '');
        setErpMaskedKey(erpRes.maskedApiKey || '');
        setErpActive(erpRes.isActive ?? true);
        setErpHealth(erpRes.lastHealthStatus);
      }
      setRecipients(recUsersRes ?? []);
      setBotDirectives(dirRes ?? []);
      setBriefingHistory(brfRes ?? []);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadSettingsData();
  }, []);

  const handleFirstKeyAdded = async () => {
    if (advisorProfile?.advisorEnabled || advisorProfile?.onboardingDismissed) return;
    const accepted = await confirmDialog({
      title: 'Aktifkan AI CRM Strategist?',
      message:
        'API Key AI berhasil tersimpan. Ingin dibantu Agen AI CRM Strategist untuk menganalisa data SYSPRO ERP & chat omnichannel Anda tiap malam serta mengirim rekomendasi strategi ke WhatsApp tim tiap pagi?',
      confirmLabel: 'Ya, Aktifkan Agen Strategist',
      cancelLabel: 'Nanti Saja',
      danger: false,
    });
    if (accepted) {
      setShowAdvisorModal(true);
      return;
    }
    const dismissed = await apiFetch<{
      profile: AiAdvisorProfileData;
      tokenQuota: TokenQuotaInfo;
    }>('/ai-advisor/profile', {
      method: 'PUT',
      body: JSON.stringify({ onboardingDismissed: true }),
    }).catch(() => null);
    if (dismissed) {
      setAdvisorProfile(dismissed.profile);
    }
  };

  return (
    <AppShell title="Pengaturan">
      {loading ? (
        <SectionSkeleton variant="cards" rows={4} />
      ) : (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
          <CompanyProfileCard
            shortId={me?.tenant?.shortId}
            initialProfile={settingsData?.companyProfile}
            fallbackName={me?.tenant?.name}
          />

          <BusinessHoursCard
            initialTimezone={settingsData?.timezone}
            initialHours={settingsData?.businessHours}
          />

          <AiApiKeysCard
            aiKeys={aiKeys}
            onKeysChange={setAiKeys}
            onFirstKeyAdded={handleFirstKeyAdded}
          />

          <BotActivationCard bots={bots} onBotsChange={setBots} />

          <AiStrategistCard
            advisorProfile={advisorProfile}
            tokenQuota={tokenQuota}
            onProfileUpdated={(profile, quota) => {
              setAdvisorProfile(profile);
              setTokenQuota(quota);
            }}
            onOpenModal={() => setShowAdvisorModal(true)}
            onAnalyzed={loadSettingsData}
          />

          <SysproIntegrationCard
            erpBaseUrl={erpBaseUrl}
            erpTenantCode={erpTenantCode}
            erpMaskedKey={erpMaskedKey}
            erpActive={erpActive}
            erpHealth={erpHealth}
            onErpBaseUrlChange={setErpBaseUrl}
            onErpTenantCodeChange={setErpTenantCode}
            onErpMaskedKeyChange={setErpMaskedKey}
            onErpActiveChange={setErpActive}
            onErpHealthChange={setErpHealth}
            recipients={recipients}
            onRecipientsChange={setRecipients}
            botDirectives={botDirectives}
            briefingHistory={briefingHistory}
            onReload={loadSettingsData}
          />

          <WorkspaceQuotaCard me={me} quotaItems={quotaItems} />
        </div>
      )}

      <AiStrategistOnboardingModal
        open={showAdvisorModal}
        initialProfile={advisorProfile}
        onClose={() => setShowAdvisorModal(false)}
        onSaved={(savedProfile) => {
          setAdvisorProfile(savedProfile);
          toast('Profil AI CRM Strategist berhasil disimpan & diaktifkan.', 'success');
        }}
      />
    </AppShell>
  );
}
