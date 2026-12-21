'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  Bot,
  Building2,
  Database,
  Gauge,
  Palette,
  RefreshCw,
  Settings,
} from 'lucide-react';
import { AppShell } from '@/components/AppShell';
import {
  AiAdvisorProfileData,
  AiStrategistOnboardingModal,
  TokenQuotaInfo,
} from '@/components/AiAdvisorModal';
import { PageHeader, SectionSkeleton } from '@/components/shared';
import { useUiFeedback } from '@/components/UiFeedback';
import { AiApiKeysCard } from '@/components/settings/AiApiKeysCard';
import { AiStrategistCard } from '@/components/settings/AiStrategistCard';
import { AppearanceCard } from '@/components/settings/AppearanceCard';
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

type SettingsTab = 'general' | 'ai' | 'erp' | 'appearance' | 'quota';

const TABS: Array<{ id: SettingsTab; label: string; icon: typeof Building2 }> = [
  { id: 'general', label: 'Umum & Profil', icon: Building2 },
  { id: 'ai', label: 'AI & Bot', icon: Bot },
  { id: 'erp', label: 'ERP & Briefing', icon: Database },
  { id: 'appearance', label: 'Tampilan & Tema', icon: Palette },
  { id: 'quota', label: 'Paket & Kuota', icon: Gauge },
];

function isValidTab(value: string | null): value is SettingsTab {
  return (
    value === 'general' ||
    value === 'ai' ||
    value === 'erp' ||
    value === 'appearance' ||
    value === 'quota'
  );
}

export default function SettingsPage() {
  const { confirmDialog, toast } = useUiFeedback();
  const [activeTab, setActiveTab] = useState<SettingsTab>('general');
  const [tabReady, setTabReady] = useState(false);

  const loadedTabsRef = useRef<Set<SettingsTab>>(new Set());
  const loadedMeRef = useRef(false);
  const loadedSettingsRef = useRef(false);

  const [tabLoading, setTabLoading] = useState<Partial<Record<SettingsTab, boolean>>>({});
  const [tabError, setTabError] = useState<Partial<Record<SettingsTab, string | null>>>({});
  const [refreshingQuota, setRefreshingQuota] = useState(false);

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

  const loadTabData = useCallback(async (tab: SettingsTab, force = false) => {
    if (tab === 'appearance') {
      loadedTabsRef.current.add('appearance');
      return;
    }
    if (!force && loadedTabsRef.current.has(tab)) {
      return;
    }

    setTabLoading((prev) => ({ ...prev, [tab]: true }));
    setTabError((prev) => ({ ...prev, [tab]: null }));

    try {
      if (tab === 'general') {
        const [meRes, settingsRes] = await Promise.all([
          apiFetch<MeResponse>('/auth/me'),
          apiFetch<SettingsResponse>('/settings'),
        ]);
        setMe(meRes);
        loadedMeRef.current = true;
        setSettingsData(settingsRes);
        loadedSettingsRef.current = true;
        setAiKeys(settingsRes?.aiKeys ?? []);
      } else if (tab === 'ai') {
        const [settingsRes, botsRes, advisorRes] = await Promise.all([
          !loadedSettingsRef.current || force
            ? apiFetch<SettingsResponse>('/settings')
            : Promise.resolve(null),
          apiFetch<BotToggleItem[]>('/bots'),
          apiFetch<{ profile: AiAdvisorProfileData; tokenQuota: TokenQuotaInfo }>(
            '/ai-advisor/profile',
          ),
        ]);
        if (settingsRes) {
          setSettingsData(settingsRes);
          loadedSettingsRef.current = true;
          setAiKeys(settingsRes.aiKeys ?? []);
        }
        setBots(botsRes ?? []);
        if (advisorRes) {
          setAdvisorProfile(advisorRes.profile);
          setTokenQuota(advisorRes.tokenQuota);
        }
      } else if (tab === 'erp') {
        const [erpRes, recUsersRes, dirRes, brfRes] = await Promise.all([
          apiFetch<{
            configured: boolean;
            baseUrl: string;
            tenantCode: string;
            maskedApiKey: string;
            isActive: boolean;
            lastHealthStatus: string | null;
          }>('/ai-advisor/erp-integration'),
          apiFetch<BriefingRecipientItem[]>('/ai-advisor/briefing-recipients'),
          apiFetch<BotDirectiveItem[]>('/ai-advisor/bot-directives'),
          apiFetch<BriefingHistoryItem[]>('/ai-advisor/briefings'),
        ]);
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
      } else if (tab === 'quota') {
        const [meRes, quotaRes] = await Promise.all([
          !loadedMeRef.current || force
            ? apiFetch<MeResponse>('/auth/me')
            : Promise.resolve(null),
          apiFetch<{ items: QuotaUsageItem[] }>('/dashboard/quota-usage'),
        ]);
        if (meRes) {
          setMe(meRes);
          loadedMeRef.current = true;
        }
        setQuotaItems(quotaRes.items ?? []);
      }
      loadedTabsRef.current.add(tab);
    } catch (err) {
      setTabError((prev) => ({
        ...prev,
        [tab]: err instanceof Error ? err.message : 'Gagal memuat data pengaturan.',
      }));
    } finally {
      setTabLoading((prev) => ({ ...prev, [tab]: false }));
    }
  }, []);

  const reloadAiSection = useCallback(async () => {
    try {
      const advisorRes = await apiFetch<{
        profile: AiAdvisorProfileData;
        tokenQuota: TokenQuotaInfo;
      }>('/ai-advisor/profile');
      if (advisorRes) {
        setAdvisorProfile(advisorRes.profile);
        setTokenQuota(advisorRes.tokenQuota);
      }
      // Invalidate ERP directives/briefings cache so switching to ERP fetches fresh results
      loadedTabsRef.current.delete('erp');
    } catch {
      // ignore background refresh error
    }
  }, []);

  const reloadErpDirectivesAndBriefings = useCallback(async () => {
    try {
      const [dirRes, brfRes] = await Promise.all([
        apiFetch<BotDirectiveItem[]>('/ai-advisor/bot-directives'),
        apiFetch<BriefingHistoryItem[]>('/ai-advisor/briefings'),
      ]);
      setBotDirectives(dirRes ?? []);
      setBriefingHistory(brfRes ?? []);
    } catch (err) {
      toast(
        err instanceof Error ? err.message : 'Gagal memuat ulang arahan & riwayat briefing.',
        'error',
      );
    }
  }, [toast]);

  const reloadQuotaSection = useCallback(async () => {
    setRefreshingQuota(true);
    try {
      const quotaRes = await apiFetch<{ items: QuotaUsageItem[] }>('/dashboard/quota-usage');
      setQuotaItems(quotaRes.items ?? []);
      toast('Data pemakaian kuota berhasil diperbarui.', 'success');
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Gagal memperbarui kuota.', 'error');
    } finally {
      setRefreshingQuota(false);
    }
  }, [toast]);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const initialParam = params.get('tab');
    const resolved: SettingsTab = isValidTab(initialParam) ? initialParam : 'general';
    setActiveTab(resolved);
    setTabReady(true);
  }, []);

  useEffect(() => {
    if (!tabReady) return;
    void loadTabData(activeTab);
  }, [activeTab, tabReady, loadTabData]);

  const handleSelectTab = (tab: SettingsTab) => {
    setActiveTab(tab);
    const url = new URL(window.location.href);
    url.searchParams.set('tab', tab);
    window.history.replaceState(null, '', url.toString());
  };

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

  const isCurrentLoading = Boolean(tabLoading[activeTab]);
  const currentError = tabError[activeTab] ?? null;

  return (
    <AppShell title="Pengaturan">
      <div className="space-y-6">
        <PageHeader
          title="Pengaturan"
          description="Kelola profil perusahaan, jam operasional, kecerdasan AI, integrasi ERP, tampilan, dan kuota workspace."
          icon={Settings}
        />

        <div
          role="tablist"
          aria-label="Kategori Pengaturan"
          className="flex flex-wrap gap-1.5 rounded-xl border border-border bg-card p-1.5 shadow-[0_1px_2px_rgba(15,23,42,0.04)]"
        >
          {TABS.map((tab) => {
            const Icon = tab.icon;
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => handleSelectTab(tab.id)}
                className={`inline-flex items-center gap-2 rounded-lg px-3.5 py-2 text-xs font-semibold transition sm:text-sm ${
                  active
                    ? 'bg-primary text-primary-foreground shadow-sm'
                    : 'text-muted-foreground hover:bg-muted hover:text-foreground'
                }`}
              >
                <Icon className="h-4 w-4" strokeWidth={1.75} />
                {tab.label}
              </button>
            );
          })}
        </div>

        {currentError ? (
          <div className="rounded-xl border border-rose-200 bg-rose-50 p-6 text-rose-800">
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div className="flex items-start gap-3">
                <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0" strokeWidth={1.75} />
                <div>
                  <h3 className="text-sm font-semibold">Gagal Memuat Data Pengaturan</h3>
                  <p className="mt-0.5 text-xs text-rose-700">{currentError}</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => void loadTabData(activeTab, true)}
                className="inline-flex items-center gap-1.5 rounded-lg bg-primary px-3.5 py-2 text-xs font-semibold text-primary-foreground transition hover:bg-primary-hover"
              >
                <RefreshCw className="h-3.5 w-3.5" strokeWidth={1.75} />
                Muat Ulang
              </button>
            </div>
          </div>
        ) : activeTab === 'appearance' ? (
          <AppearanceCard />
        ) : isCurrentLoading || !tabReady ? (
          <SectionSkeleton variant="cards" rows={2} />
        ) : (
          <>
            {activeTab === 'general' && (
              <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
                <CompanyProfileCard
                  shortId={me?.tenant?.shortId}
                  initialProfile={settingsData?.companyProfile}
                  platformBranding={settingsData?.platformBranding}
                  fallbackName={me?.tenant?.name}
                  onSaved={(res) => {
                    setSettingsData(res);
                    if (res.companyProfile) {
                      setMe((prev) =>
                        prev && prev.tenant
                          ? {
                              ...prev,
                              tenant: { ...prev.tenant, name: res.companyProfile!.name },
                            }
                          : prev,
                      );
                    }
                  }}
                />

                <BusinessHoursCard
                  initialTimezone={settingsData?.timezone}
                  initialHours={settingsData?.businessHours}
                  onSaved={(res) => {
                    setSettingsData(res);
                    setMe((prev) =>
                      prev && prev.tenant
                        ? {
                            ...prev,
                            tenant: { ...prev.tenant, timezone: res.timezone },
                          }
                        : prev,
                    );
                  }}
                />
              </div>
            )}

            {activeTab === 'ai' && (
              <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
                <AiApiKeysCard
                  aiKeys={aiKeys}
                  onKeysChange={(nextKeys) => {
                    setAiKeys(nextKeys);
                    setSettingsData((prev) => (prev ? { ...prev, aiKeys: nextKeys } : prev));
                  }}
                  onFirstKeyAdded={handleFirstKeyAdded}
                />

                <BotActivationCard bots={bots} onBotsChange={setBots} />

                <div className="lg:col-span-2">
                  <AiStrategistCard
                    advisorProfile={advisorProfile}
                    tokenQuota={tokenQuota}
                    onProfileUpdated={(profile, quota) => {
                      setAdvisorProfile(profile);
                      setTokenQuota(quota);
                    }}
                    onOpenModal={() => setShowAdvisorModal(true)}
                    onAnalyzed={reloadAiSection}
                  />
                </div>
              </div>
            )}

            {activeTab === 'erp' && (
              <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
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
                  onReload={reloadErpDirectivesAndBriefings}
                />
              </div>
            )}

            {activeTab === 'quota' && (
              <WorkspaceQuotaCard
                me={me}
                quotaItems={quotaItems}
                refreshing={refreshingQuota}
                onRefresh={() => void reloadQuotaSection()}
              />
            )}
          </>
        )}
      </div>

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
