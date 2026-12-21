'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import {
  Activity,
  Bot,
  Brain,
  Database,
  FileText,
  FlaskConical,
  Image as ImageIcon,
  MessageSquare,
  Pencil,
  Plus,
  Route,
  Smartphone,
} from 'lucide-react';
import { AppShell } from '@/components/AppShell';
import { useUiFeedback } from '@/components/UiFeedback';
import { apiFetch } from '@/lib/api';
import { BotBrainModal } from './components/BotBrainModal';
import { BotCreateWizardModal } from './components/BotCreateWizardModal';
import { BotEditModal } from './components/BotEditModal';
import { BotIntentRulesModal } from './components/BotIntentRulesModal';
import { UniversalGalleryModal } from './components/BotMediaGallery';
import { BotSandboxModal } from './components/BotSandboxModal';
import { BotSessionsDrawer } from './components/BotSessionsDrawer';
import { DEFAULT_BOTS } from './constants';
import type {
  BotConfigItem,
  BotMediaItem,
  ChannelOption,
  DbSourceItem,
  GroupedDocument,
  IntentRuleItem,
  KnowledgeChunkItem,
  WaFlowOption,
} from './types';

export default function BotsStudioPage() {
  const { toast } = useUiFeedback();
  const [configs, setConfigs] = useState<BotConfigItem[]>([]);
  const [channels, setChannels] = useState<ChannelOption[]>([]);
  const [documents, setDocuments] = useState<GroupedDocument[]>([]);
  const [dbSources, setDbSources] = useState<DbSourceItem[]>([]);
  const [mediaItems, setMediaItems] = useState<BotMediaItem[]>([]);
  const [intentRules, setIntentRules] = useState<IntentRuleItem[]>([]);
  const [waFlows, setWaFlows] = useState<WaFlowOption[]>([]);
  const [notice, setNotice] = useState('');

  // Modal & Drawer visibility state
  const [showWizard, setShowWizard] = useState(false);
  const [editingBot, setEditingBot] = useState<BotConfigItem | null>(null);
  const [brainBot, setBrainBot] = useState<BotConfigItem | null>(null);
  const [showSessionsDrawer, setShowSessionsDrawer] = useState(false);
  const [showSandboxModal, setShowSandboxModal] = useState(false);
  const [showIntentsModal, setShowIntentsModal] = useState(false);
  const [showGlobalGallery, setShowGlobalGallery] = useState(false);

  const loadAll = useCallback(async () => {
    const [botRes, chRes, chunkRes, dbRes, mediaRes, intentRes, flowRes] = await Promise.all([
      apiFetch<BotConfigItem[]>('/bots'),
      apiFetch<ChannelOption[]>('/channels'),
      apiFetch<KnowledgeChunkItem[]>('/knowledge'),
      apiFetch<DbSourceItem[]>('/bots/db-sources'),
      apiFetch<BotMediaItem[]>('/bots/media').catch(() => []),
      apiFetch<IntentRuleItem[]>('/bots/intents'),
      apiFetch<WaFlowOption[]>('/flows').catch(() => []),
    ]);

    setMediaItems(mediaRes);
    setIntentRules(intentRes);
    setWaFlows(flowRes);

    const merged: BotConfigItem[] = [];
    const seenRoles = new Set<string>();

    for (const def of DEFAULT_BOTS) {
      const found = botRes.find((b) => b.botRole === def.role);
      merged.push(
        found ?? {
          botRole: def.role,
          displayName: def.title,
          description: def.desc,
          isActive: true,
          systemPrompt: def.defaultPrompt,
          modelName: 'gemini-3.5-flash-lite',
        },
      );
      seenRoles.add(def.role);
    }

    for (const custom of botRes) {
      if (!seenRoles.has(custom.botRole) && custom.botRole !== 'router') {
        merged.push(custom);
      }
    }

    setConfigs(merged);
    setChannels(chRes);
    setDbSources(dbRes);

    const grouped = new Map<string, GroupedDocument>();
    for (const c of chunkRes) {
      const key = `${c.botRole}::${c.sourceName}`;
      const existing = grouped.get(key);
      if (existing) {
        existing.chunkCount += 1;
        existing.chunkIds.push(c.id);
        existing.chunks.push({ id: c.id, content: c.content });
      } else {
        grouped.set(key, {
          key,
          sourceName: c.sourceName,
          botRole: c.botRole,
          chunkCount: 1,
          chunkIds: [c.id],
          chunks: [{ id: c.id, content: c.content }],
          createdAt: c.createdAt,
        });
      }
    }
    setDocuments(Array.from(grouped.values()));
  }, []);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const handleToggleBotActive = async (bot: BotConfigItem) => {
    const nextActive = !bot.isActive;
    try {
      await apiFetch(`/bots/${bot.botRole}`, {
        method: 'PATCH',
        body: JSON.stringify({ isActive: nextActive }),
      });
      setConfigs((prev) =>
        prev.map((b) => (b.botRole === bot.botRole ? { ...b, isActive: nextActive } : b)),
      );
      const label = bot.displayName || bot.botRole;
      setNotice(`Bot "${label}" sekarang ${nextActive ? 'Aktif' : 'Nonaktif'}.`);
      toast(`Bot "${label}" sekarang ${nextActive ? 'Aktif' : 'Nonaktif'}.`, 'success');
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Gagal mengubah status bot.', 'error');
    }
  };

  return (
    <AppShell
      title="Otak AI (Bot Studio)"
      action={
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setShowGlobalGallery(true)}
            className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-border bg-card px-3 text-xs font-medium text-foreground tabular-nums transition hover:bg-muted"
          >
            <ImageIcon className="h-4 w-4 text-primary" strokeWidth={1.75} />
            Galeri Universal ({mediaItems.length})
          </button>
          <button
            type="button"
            onClick={() => setShowIntentsModal(true)}
            className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-border bg-card px-3 text-xs font-medium text-foreground tabular-nums transition hover:bg-muted"
          >
            <Route className="h-4 w-4 text-primary" strokeWidth={1.75} />
            Aturan Intent ({intentRules.length})
          </button>
          <button
            type="button"
            onClick={() => setShowSessionsDrawer(true)}
            className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-border bg-card px-3 text-xs font-medium text-foreground transition hover:bg-muted"
          >
            <Activity className="h-4 w-4 text-primary" strokeWidth={1.75} />
            Sesi Aktif
          </button>
          <button
            type="button"
            onClick={() => setShowSandboxModal(true)}
            className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-border bg-card px-3 text-xs font-medium text-foreground transition hover:bg-muted"
          >
            <FlaskConical className="h-4 w-4 text-primary" strokeWidth={1.75} />
            Uji Sandbox
          </button>
          <button
            type="button"
            onClick={() => setShowWizard(true)}
            className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-primary px-3.5 text-xs font-semibold text-primary-foreground shadow-sm transition hover:bg-primary-hover"
          >
            <Plus className="h-4 w-4" strokeWidth={1.75} />
            Buat Bot Baru
          </button>
        </div>
      }
    >
      {notice && (
        <div className="mb-5 flex items-center justify-between rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800 dark:border-emerald-900/60 dark:bg-emerald-950/30 dark:text-emerald-200">
          <span>{notice}</span>
          <button
            type="button"
            onClick={() => setNotice('')}
            className="text-xs font-medium text-emerald-700 hover:underline dark:text-emerald-300"
          >
            Tutup
          </button>
        </div>
      )}

      {/* Grid of Bot Cards */}
      <div className="grid grid-cols-1 gap-5 md:grid-cols-2 xl:grid-cols-3">
        {configs.map((bot) => {
          const docCount = documents.filter((d) => d.botRole === bot.botRole).length;
          const dbCount = dbSources.filter(
            (s) => s.botRole === bot.botRole || s.botRole === 'all',
          ).length;
          const mediaCount = mediaItems.filter(
            (m) => m.isActive && (m.botRole === bot.botRole || m.botRole === 'all'),
          ).length;
          const botChannelIds =
            bot.channelIds && bot.channelIds.length > 0
              ? bot.channelIds
              : bot.channelId
                ? [bot.channelId]
                : [];
          const resolvedChannelNames =
            bot.channelNames && bot.channelNames.length > 0
              ? bot.channelNames
              : botChannelIds
                  .map((id) => channels.find((c) => c.id === id)?.name)
                  .filter((n): n is string => Boolean(n));
          const linkedChannel =
            resolvedChannelNames.length > 0
              ? resolvedChannelNames.join(', ')
              : bot.channelName || 'Otomatis (Router)';
          const liveChatHref = `/inbox?botRole=${encodeURIComponent(bot.botRole)}${
            botChannelIds.length > 0
              ? `&channelIds=${encodeURIComponent(botChannelIds.join(','))}`
              : ''
          }&botName=${encodeURIComponent(bot.displayName || bot.botRole)}`;

          return (
            <div
              key={bot.botRole}
              className="flex flex-col justify-between rounded-2xl border border-border bg-card p-5 shadow-sm transition duration-200 hover:-translate-y-0.5 hover:border-primary/40 hover:shadow-md"
            >
              <div>
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-center gap-3">
                    <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-emerald-50 text-emerald-600 dark:bg-emerald-500/15 dark:text-emerald-400">
                      <Bot className="h-5 w-5" strokeWidth={1.75} />
                    </div>
                    <div>
                      <h3 className="text-base font-semibold text-foreground">
                        {bot.displayName || bot.botRole}
                      </h3>
                      <div className="mt-0.5 flex items-center gap-1 text-xs text-muted-foreground">
                        <Smartphone className="h-3 w-3" strokeWidth={1.75} />
                        <span>{linkedChannel}</span>
                      </div>
                    </div>
                  </div>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={bot.isActive}
                    onClick={() => void handleToggleBotActive(bot)}
                    title="Klik untuk mengaktifkan atau menonaktifkan bot ini"
                    className={`inline-flex items-center gap-2 rounded-full border px-2.5 py-1 text-xs font-semibold transition ${
                      bot.isActive
                        ? 'border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-100 dark:border-emerald-900/60 dark:bg-emerald-500/15 dark:text-emerald-300'
                        : 'border-border bg-muted text-muted-foreground hover:bg-muted/80'
                    }`}
                  >
                    <span
                      className={`relative inline-flex h-4 w-7 items-center rounded-full transition-colors ${
                        bot.isActive ? 'bg-primary' : 'bg-muted-foreground/40'
                      }`}
                    >
                      <span
                        className={`inline-block h-3 w-3 transform rounded-full bg-white transition-transform ${
                          bot.isActive ? 'translate-x-3.5' : 'translate-x-0.5'
                        }`}
                      />
                    </span>
                    {bot.isActive ? 'Aktif' : 'Nonaktif'}
                  </button>
                </div>

                {bot.description && (
                  <p className="mt-3 line-clamp-2 text-xs text-muted-foreground">
                    {bot.description}
                  </p>
                )}

                <div className="mt-4 flex flex-wrap gap-2">
                  <span className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-muted/40 px-2.5 py-1 text-xs font-medium text-foreground tabular-nums">
                    <FileText
                      className="h-3.5 w-3.5 text-sky-600 dark:text-sky-400"
                      strokeWidth={1.75}
                    />
                    {docCount} Dokumen
                  </span>
                  <span className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-muted/40 px-2.5 py-1 text-xs font-medium text-foreground tabular-nums">
                    <Database
                      className="h-3.5 w-3.5 text-indigo-600 dark:text-indigo-400"
                      strokeWidth={1.75}
                    />
                    {dbCount} Koneksi DB
                  </span>
                  <span className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-muted/40 px-2.5 py-1 text-xs font-medium text-foreground tabular-nums">
                    <ImageIcon
                      className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400"
                      strokeWidth={1.75}
                    />
                    {mediaCount} Galeri
                  </span>
                </div>
              </div>

              <div className="mt-5 flex items-center gap-2 border-t border-border pt-4">
                <button
                  type="button"
                  onClick={() => setBrainBot(bot)}
                  className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg bg-primary px-3 py-2 text-xs font-semibold text-primary-foreground transition hover:bg-primary-hover"
                >
                  <Brain className="h-3.5 w-3.5" strokeWidth={1.75} />
                  Isi Otak &amp; Tes
                </button>
                <Link
                  href={liveChatHref}
                  className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-sky-200 bg-sky-50 px-3 py-2 text-xs font-semibold text-sky-700 transition hover:bg-sky-100 dark:border-sky-900/60 dark:bg-sky-950/40 dark:text-sky-300"
                  title="Buka jendela Live Chat pelanggan yang ditangani bot ini"
                >
                  <MessageSquare className="h-3.5 w-3.5" strokeWidth={1.75} />
                  Live Chat
                </Link>
                <button
                  type="button"
                  onClick={() => setEditingBot(bot)}
                  className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-border bg-card px-3 py-2 text-xs font-medium text-foreground transition hover:bg-muted"
                >
                  <Pencil className="h-3.5 w-3.5" strokeWidth={1.75} />
                  Edit
                </button>
              </div>
            </div>
          );
        })}
      </div>

      <BotCreateWizardModal
        open={showWizard}
        onClose={() => setShowWizard(false)}
        channels={channels}
        onCreated={async (displayName) => {
          const msg = `Bot "${displayName}" berhasil dibuat dan siap digunakan!`;
          setNotice(msg);
          toast(msg, 'success');
          await loadAll();
        }}
      />

      <BotEditModal
        bot={editingBot}
        channels={channels}
        waFlows={waFlows}
        onClose={() => setEditingBot(null)}
        onSaved={loadAll}
      />

      <BotBrainModal
        bot={brainBot}
        onClose={() => setBrainBot(null)}
        configs={configs}
        documents={documents}
        dbSources={dbSources}
        mediaItems={mediaItems}
        onChanged={loadAll}
        onNotice={setNotice}
      />

      <BotSessionsDrawer open={showSessionsDrawer} onOpenChange={setShowSessionsDrawer} />

      <BotSandboxModal
        open={showSandboxModal}
        onClose={() => setShowSandboxModal(false)}
        bots={configs}
      />

      <UniversalGalleryModal
        open={showGlobalGallery}
        onClose={() => setShowGlobalGallery(false)}
        configs={configs}
        mediaItems={mediaItems}
        onChanged={loadAll}
        onNotice={setNotice}
      />

      <BotIntentRulesModal
        open={showIntentsModal}
        onClose={() => setShowIntentsModal(false)}
        configs={configs}
        intentRules={intentRules}
        onChanged={loadAll}
      />
    </AppShell>
  );
}
