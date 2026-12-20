'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import {
  Activity,
  Bot,
  FlaskConical,
  ShieldCheck,
  Brain,
  CheckCircle2,
  Database,
  Eye,
  FileText,
  Globe,
  Image as ImageIcon,
  Loader2,
  MessageSquare,
  Pencil,
  Play,
  Plus,
  Route,
  Send,
  Smartphone,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { AppShell } from '@/components/AppShell';
import { EmptyState } from '@/components/EmptyState';
import { PasswordInput } from '@/components/PasswordInput';
import { WhatsAppText } from '@/components/WhatsAppText';
import { useUiFeedback } from '@/components/UiFeedback';
import { apiFetch } from '@/lib/api';
import { BotGuardrailsPanel } from './components/BotGuardrailsPanel';
import { BotSandboxModal } from './components/BotSandboxModal';
import { BotSessionsDrawer } from './components/BotSessionsDrawer';
import type { BotConfigItem, BotToolsConfig, SandboxMeta } from './types';

interface ChannelOption {
  id: string;
  name: string;
  phoneNumber: string | null;
}

interface KnowledgeChunkItem {
  id: string;
  botRole: string;
  sourceName: string;
  content: string;
  createdAt: string;
}

interface GroupedDocument {
  key: string;
  sourceName: string;
  botRole: string;
  chunkCount: number;
  chunkIds: string[];
  chunks: Array<{ id: string; content: string }>;
  createdAt: string;
}

interface DbColumnMapping {
  column: string;
  label: string;
  isSearchable: boolean;
  format: 'text' | 'currency';
}

interface DbSourceItem {
  id: string;
  name: string;
  dbType: string;
  customSql: string | null;
  columnMappings: DbColumnMapping[] | null;
  tableName: string | null;
  nameColumn: string | null;
  priceColumn: string | null;
  stockColumn: string | null;
  descriptionColumn: string | null;
  botRole: string;
  isActive: boolean;
  connectionMeta?: {
    host: string;
    port: string;
    username: string;
    database: string;
    apiUrl?: string;
    apiMethod?: 'GET' | 'POST';
    apiAuthHeaderName?: string;
    apiDataPath?: string;
    apiSearchParam?: string;
    hasApiToken?: boolean;
  };
}

interface BotMediaItem {
  id: string;
  botRole: string;
  title: string;
  description: string | null;
  keywords: string | null;
  mediaType: 'image' | 'document';
  mimeType: string;
  fileName: string;
  fallbackUrl: string | null;
  aiSummary?: string | null;
  isActive: boolean;
}

interface IntentRuleItem {
  id: string;
  intentName: string;
  triggerKeywords: string[];
  matchType?: 'contains' | 'exact' | 'regex';
  targetBotRole: string;
  attitudePrompt: string;
  autoReplyTemplate?: string | null;
  priority: number;
  isActive: boolean;
}

const DEFAULT_BOTS = [
  {
    role: 'bot_sales',
    title: 'Bot Sales',
    desc: 'Menjawab harga & katalog produk dari dokumen atau database, serta mencatat prospek.',
    defaultPrompt: 'Anda adalah staf Sales yang ramah, bantu jelaskan produk dan arahkan ke pembelian.',
  },
  {
    role: 'bot_marketing',
    title: 'Bot Marketing',
    desc: 'Menangani balasan promo/broadcast, memberi tag pelanggan, dan menaikkan lead score.',
    defaultPrompt: 'Anda adalah staf Marketing yang antusias menjelaskan promo terbaru.',
  },
  {
    role: 'bot_cs',
    title: 'Bot Customer Service',
    desc: 'Menjawab FAQ/SOP dan otomatis menyambungkan ke Admin jika pelanggan butuh bantuan manusia.',
    defaultPrompt: 'Anda adalah Customer Service yang sopan, sabar, dan solutif.',
  },
];

const TITLE_SUGGESTIONS = [
  'Jawab Harga Produk',
  'Jawab Status Pengiriman SO',
  'Nama Karyawan',
  'Jawab Cek Stok Barang',
];

const PERSONA_PRESETS = [
  {
    label: 'Sales Muslimah Santun',
    prompt:
      'Anda adalah seorang muslimah usia 20-30 tahun yang ramah, taat, bermartabat, dan merupakan Sales profesional. Gunakan sapaan hangat seperti "Assalamualaikum kak" atau "kakak", jelaskan produk dengan jujur, sabar, dan bantu arahkan transaksi dengan elegan.',
  },
  {
    label: 'CS Empatik & Solutif',
    prompt:
      'Anda adalah staf Customer Service yang sangat sabar, empatik, dan solutif. Dengarkan keluhan atau pertanyaan pelanggan dengan baik, berikan kepastian status pesanan dengan jelas, dan jangan pernah berdebat.',
  },
  {
    label: 'Marketing Antusias',
    prompt:
      'Anda adalah staf Marketing yang ceria, komunikatif, dan antusias menjelaskan promo atau penawaran menarik tanpa terkesan memaksa.',
  },
  {
    label: 'HRD Profesional',
    prompt:
      'Anda adalah staf HRD yang ramah, rapi, objektif, dan menjelaskan aturan perusahaan, cuti, lembur, serta data kepegawaian sesuai SOP.',
  },
];

export default function BotsStudioPage() {
  const { toast, confirmDialog } = useUiFeedback();
  const [configs, setConfigs] = useState<BotConfigItem[]>([]);
  const [channels, setChannels] = useState<ChannelOption[]>([]);
  const [documents, setDocuments] = useState<GroupedDocument[]>([]);
  const [dbSources, setDbSources] = useState<DbSourceItem[]>([]);
  const [mediaItems, setMediaItems] = useState<BotMediaItem[]>([]);
  const [notice, setNotice] = useState('');

  // Create Wizard Modal
  const [showWizard, setShowWizard] = useState(false);
  const [wizardStep, setWizardStep] = useState(1);
  const [wizName, setWizName] = useState('');
  const [wizChannelIds, setWizChannelIds] = useState<string[]>([]);
  const [wizPrompt, setWizPrompt] = useState('');
  const [wizFiles, setWizFiles] = useState<File[]>([]);
  const [wizUseDb, setWizUseDb] = useState<'no' | 'yes'>('no');
  const [wizSaving, setWizSaving] = useState(false);
  const [wizError, setWizError] = useState('');

  // Edit Bot Modal
  const [editingBot, setEditingBot] = useState<BotConfigItem | null>(null);
  const [editTab, setEditTab] = useState<'persona' | 'behavior' | 'guardrails' | 'model'>('persona');
  const [editApiKey, setEditApiKey] = useState('');
  const [clearEditApiKey, setClearEditApiKey] = useState(false);
  const [editSaving, setEditSaving] = useState(false);
  const [showSessionsDrawer, setShowSessionsDrawer] = useState(false);
  const [showSandboxModal, setShowSandboxModal] = useState(false);
  const [simOutsideHours, setSimOutsideHours] = useState(false);
  const [waFlows, setWaFlows] = useState<Array<{ id: string; name: string; isActive: boolean }>>([]);

  // Brain Inspector Modal ("Isi Otak")
  const [brainBot, setBrainBot] = useState<BotConfigItem | null>(null);
  const [brainTab, setBrainTab] = useState<'docs' | 'media' | 'db' | 'api' | 'test'>('docs');
  const [showAddDocInBrain, setShowAddDocInBrain] = useState(false);
  const [showAddMediaInBrain, setShowAddMediaInBrain] = useState(false);
  const [showAddDbInBrain, setShowAddDbInBrain] = useState(false);
  const [showAddApiInBrain, setShowAddApiInBrain] = useState(false);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [uploading, setUploading] = useState(false);
  const [uploadMsg, setUploadMsg] = useState('');
  const [viewingDoc, setViewingDoc] = useState<GroupedDocument | null>(null);

  // Media Library upload state
  const [mediaFile, setMediaFile] = useState<File | null>(null);
  const [mediaTitle, setMediaTitle] = useState('');
  const [mediaDesc, setMediaDesc] = useState('');
  const [mediaKeywords, setMediaKeywords] = useState('');
  const [mediaFallbackUrl, setMediaFallbackUrl] = useState('');
  const [mediaUploading, setMediaUploading] = useState(false);

  // Simulator inside Brain Modal (multi-turn + attachments)
  const [simMessage, setSimMessage] = useState('');
  const [simThread, setSimThread] = useState<
    Array<{
      role: 'user' | 'model';
      text: string;
      attachments?: Array<{
        id: string;
        title: string;
        mediaType: string;
        fileName: string;
        fallbackUrl: string | null;
      }>;
      tokensUsed?: number;
      sandboxMeta?: SandboxMeta;
    }>
  >([]);
  const [simLoading, setSimLoading] = useState(false);

  // Intent Rules & Universal Gallery Modals
  const [showIntentsModal, setShowIntentsModal] = useState(false);
  const [showGlobalGallery, setShowGlobalGallery] = useState(false);
  const [detailMediaItem, setDetailMediaItem] = useState<BotMediaItem | null>(null);
  const [mediaScope, setMediaScope] = useState<string>('all');
  const [intentRules, setIntentRules] = useState<IntentRuleItem[]>([]);
  const [intentName, setIntentName] = useState('');
  const [intentKeywords, setIntentKeywords] = useState('');
  const [intentMatchType, setIntentMatchType] = useState<'contains' | 'exact' | 'regex'>('contains');
  const [intentTargetRole, setIntentTargetRole] = useState('bot_sales');
  const [intentAttitude, setIntentAttitude] = useState('');
  const [intentAutoReply, setIntentAutoReply] = useState('');
  const [intentPriority, setIntentPriority] = useState(10);

  // Shared DB Query Builder state
  const [editingDbSourceId, setEditingDbSourceId] = useState<string | null>(null);
  const [dbTaskTitle, setDbTaskTitle] = useState('Jawab Harga Produk');
  const [dbType, setDbType] = useState<'postgresql' | 'mysql' | 'mariadb' | 'rest_api'>(
    'postgresql',
  );
  const [apiUrl, setApiUrl] = useState('');
  const [apiMethod, setApiMethod] = useState<'GET' | 'POST'>('GET');
  const [apiAuthHeaderName, setApiAuthHeaderName] = useState('Authorization');
  const [apiAuthToken, setApiAuthToken] = useState('');
  const [apiDataPath, setApiDataPath] = useState('');
  const [apiSearchParam, setApiSearchParam] = useState('');
  const [dbHost, setDbHost] = useState('localhost');
  const [dbPort, setDbPort] = useState('5432');
  const [dbUser, setDbUser] = useState('postgres');
  const [dbPassword, setDbPassword] = useState('');
  const [dbDatabase, setDbDatabase] = useState('');
  const [dbAlias, setDbAlias] = useState('');
  const [queryMode, setQueryMode] = useState<'sql' | 'simple'>('sql');
  const [sqlEditorTab, setSqlEditorTab] = useState<'query' | 'results' | 'logs'>('query');
  const [customSql, setCustomSql] = useState(
    `SELECT\n  public.pi_mstr.pi_desc,\n  public.pt_mstr.pt_desc1,\n  public.pidd_det.pidd_price,\n  public.pi_mstr.pi_active\nFROM public.pi_mstr\n  INNER JOIN public.pid_det ON (public.pi_mstr.pi_oid = public.pid_det.pid_pi_oid)\n  INNER JOIN public.pidd_det ON (public.pid_det.pid_oid = public.pidd_det.pidd_pid_oid)\n  INNER JOIN public.pt_mstr ON (public.pid_det.pid_pt_id = public.pt_mstr.pt_id)\nWHERE (public.pi_mstr.pi_desc = 'PL REGULAR')`,
  );
  const [dbTable, setDbTable] = useState('products');
  const [dbNameCol, setDbNameCol] = useState('pt_desc1');
  const [dbPriceCol, setDbPriceCol] = useState('pidd_price');
  const [dbStockCol, setDbStockCol] = useState('pi_active');
  const [dbDescCol, setDbDescCol] = useState('');
  const [dbConnTesting, setDbConnTesting] = useState(false);
  const [dbConnStatus, setDbConnStatus] = useState<{ ok: boolean; msg: string } | null>(null);
  const [dbTesting, setDbTesting] = useState(false);
  const [dbSaving, setDbSaving] = useState(false);
  const [dbError, setDbError] = useState('');
  const [dbPreviewRows, setDbPreviewRows] = useState<Array<Record<string, unknown>> | null>(null);
  const [dbPreviewCols, setDbPreviewCols] = useState<string[]>([]);
  const [dbQueryLogs, setDbQueryLogs] = useState<string[]>([]);
  const [columnMappings, setColumnMappings] = useState<DbColumnMapping[]>([
    { column: 'pt_desc1', label: 'Nama Barang', isSearchable: true, format: 'text' },
    { column: 'pidd_price', label: 'Harga', isSearchable: false, format: 'currency' },
    { column: 'pi_active', label: 'Status Aktif', isSearchable: false, format: 'text' },
  ]);

  const loadAll = async () => {
    const [botRes, chRes, chunkRes, dbRes, mediaRes, intentRes, flowRes] = await Promise.all([
      apiFetch<BotConfigItem[]>('/bots'),
      apiFetch<ChannelOption[]>('/channels'),
      apiFetch<KnowledgeChunkItem[]>('/knowledge'),
      apiFetch<DbSourceItem[]>('/bots/db-sources'),
      apiFetch<BotMediaItem[]>('/bots/media').catch(() => []),
      apiFetch<IntentRuleItem[]>('/bots/intents'),
      apiFetch<Array<{ id: string; name: string; isActive: boolean }>>('/flows').catch(() => []),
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
  };

  useEffect(() => {
    void loadAll();
  }, []);

  const buildConnectionUrl = () => {
    if (dbType === 'rest_api') {
      return JSON.stringify({
        url: apiUrl.trim(),
        method: apiMethod,
        authHeaderName: apiAuthHeaderName.trim() || 'Authorization',
        authToken: apiAuthToken.trim(),
        dataPath: apiDataPath.trim(),
        searchParam: apiSearchParam.trim(),
      });
    }
    const user = encodeURIComponent(dbUser.trim());
    const pass = encodeURIComponent(dbPassword);
    const host = dbHost.trim() || 'localhost';
    const port = dbPort.trim() || (dbType === 'postgresql' ? '5432' : '3306');
    const database = encodeURIComponent(dbDatabase.trim());
    const scheme = dbType === 'postgresql' ? 'postgresql' : 'mysql';
    return `${scheme}://${user}:${pass}@${host}:${port}/${database}`;
  };

  const openEditDbSource = (src: DbSourceItem) => {
    const [titlePart] = src.name.includes(' — ') ? src.name.split(' — ') : [src.name];
    setEditingDbSourceId(src.id);
    setDbTaskTitle(titlePart);
    setDbType((src.dbType as 'postgresql' | 'mysql' | 'mariadb' | 'rest_api') || 'postgresql');
    setDbHost(src.connectionMeta?.host || 'localhost');
    setDbPort(src.connectionMeta?.port || '5432');
    setDbUser(src.connectionMeta?.username || 'postgres');
    setDbDatabase(src.connectionMeta?.database || '');
    setApiUrl(src.connectionMeta?.apiUrl || '');
    setApiMethod(src.connectionMeta?.apiMethod || 'GET');
    setApiAuthHeaderName(src.connectionMeta?.apiAuthHeaderName || 'Authorization');
    setApiDataPath(src.connectionMeta?.apiDataPath || '');
    setApiSearchParam(src.connectionMeta?.apiSearchParam || '');
    setApiAuthToken('');
    setDbPassword('');
    setDbAlias('');
    setDbConnStatus(null);
    setDbError('');
    setDbPreviewRows(null);

    if (src.dbType === 'rest_api') {
      setQueryMode('sql');
      setSqlEditorTab('results');
      if (src.columnMappings && src.columnMappings.length > 0) {
        setColumnMappings(src.columnMappings);
      }
      setBrainTab('api');
      setShowAddApiInBrain(true);
      setShowAddDbInBrain(false);
      return;
    } else if (src.customSql) {
      setQueryMode('sql');
      setCustomSql(src.customSql);
      setSqlEditorTab('query');
      if (src.columnMappings && src.columnMappings.length > 0) {
        setColumnMappings(src.columnMappings);
      }
    } else {
      setQueryMode('simple');
      setDbTable(src.tableName || 'products');
      setDbNameCol(src.nameColumn || 'name');
      setDbPriceCol(src.priceColumn || 'price');
      setDbStockCol(src.stockColumn || '');
      setDbDescCol(src.descriptionColumn || '');
    }
    setBrainTab('db');
    setShowAddDbInBrain(true);
    setShowAddApiInBrain(false);
  };

  const handleDbTypeChange = (
    nextType: 'postgresql' | 'mysql' | 'mariadb' | 'rest_api',
  ) => {
    setDbType(nextType);
    setDbConnStatus(null);
    if (nextType === 'rest_api') {
      setQueryMode('sql');
      return;
    }
    if (nextType === 'postgresql') {
      if (dbPort === '3306') setDbPort('5432');
      if (dbUser === 'root') setDbUser('postgres');
    } else {
      if (dbPort === '5432') setDbPort('3306');
      if (dbUser === 'postgres') setDbUser('root');
    }
  };

  const handleTestConnectionOnly = async () => {
    setDbConnTesting(true);
    setDbConnStatus(null);
    try {
      const res = await apiFetch<{ ok: boolean; latencyMs: number }>(
        '/bots/db-sources/test-connection',
        {
          method: 'POST',
          body: JSON.stringify({
            dbType,
            sourceId: editingDbSourceId ?? undefined,
            connectionUrl:
              dbType === 'rest_api'
                ? buildConnectionUrl()
                : editingDbSourceId && !dbPassword
                  ? undefined
                  : buildConnectionUrl(),
          }),
        },
      );
      setDbConnStatus({
        ok: true,
        msg: `Koneksi ${dbType.toUpperCase()} berhasil! (${res.latencyMs}ms)`,
      });
    } catch (err) {
      setDbConnStatus({
        ok: false,
        msg: err instanceof Error ? err.message : 'Koneksi gagal.',
      });
    } finally {
      setDbConnTesting(false);
    }
  };

  const handlePreviewDb = async () => {
    setDbTesting(true);
    setDbError('');
    setDbPreviewRows(null);
    const ts = new Date().toLocaleTimeString('id-ID');
    try {
      const res = await apiFetch<{
        rows: Array<Record<string, unknown>>;
        columns: string[];
        executionMs: number;
      }>('/bots/db-sources/preview', {
        method: 'POST',
        body: JSON.stringify({
          dbType,
          sourceId: editingDbSourceId ?? undefined,
          connectionUrl:
            dbType === 'rest_api'
              ? buildConnectionUrl()
              : editingDbSourceId && !dbPassword
                ? undefined
                : buildConnectionUrl(),
          customSql: dbType === 'rest_api' ? undefined : queryMode === 'sql' ? customSql : undefined,
          columnMappings:
            dbType === 'rest_api' || queryMode === 'sql'
              ? columnMappings.filter((m) => m.column.trim())
              : undefined,
          tableName: dbType !== 'rest_api' && queryMode === 'simple' ? dbTable : undefined,
          nameColumn: dbType !== 'rest_api' && queryMode === 'simple' ? dbNameCol : undefined,
          priceColumn: dbType !== 'rest_api' && queryMode === 'simple' ? dbPriceCol : undefined,
          stockColumn:
            dbType !== 'rest_api' && queryMode === 'simple' ? dbStockCol || undefined : undefined,
          descriptionColumn:
            dbType !== 'rest_api' && queryMode === 'simple' ? dbDescCol || undefined : undefined,
        }),
      });
      const cols =
        res.columns.length > 0 ? res.columns : res.rows[0] ? Object.keys(res.rows[0]) : [];
      setDbPreviewRows(res.rows);
      setDbPreviewCols(cols);
      if (cols.length > 0) {
        setColumnMappings((prev) => {
          const allMatch = prev.every((m) => cols.includes(m.column));
          if (allMatch && prev.length > 0) return prev;
          return cols.map((col, idx) => ({
            column: col,
            label: col,
            isSearchable: idx === 0,
            format:
              col.toLowerCase().includes('price') || col.toLowerCase().includes('harga')
                ? 'currency'
                : 'text',
          }));
        });
      }
      setDbQueryLogs((prev) => [
        `[${ts}] OK: ${res.rows.length} baris dikembalikan (${res.executionMs} ms)`,
        ...prev,
      ]);
      if (queryMode === 'sql') setSqlEditorTab('results');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Gagal menjalankan query.';
      setDbError(msg);
      setDbQueryLogs((prev) => [`[${ts}] ERROR: ${msg}`, ...prev]);
      if (queryMode === 'sql') setSqlEditorTab('logs');
    } finally {
      setDbTesting(false);
    }
  };

  const handleCreateBotWizard = async () => {
    setWizSaving(true);
    setWizError('');
    try {
      const createdBot = await apiFetch<{ botRole: string; displayName: string }>('/bots', {
        method: 'POST',
        body: JSON.stringify({
          displayName: wizName.trim(),
          channelId: wizChannelIds[0] || undefined,
          channelIds: wizChannelIds,
          systemPrompt:
            wizPrompt.trim() ||
            `Anda adalah asisten AI ${wizName.trim()} yang ramah, akurat, dan membantu.`,
        }),
      });

      for (const file of wizFiles) {
        const form = new FormData();
        form.append('file', file);
        form.append('botRole', createdBot.botRole);
        await apiFetch('/knowledge/upload', { method: 'POST', body: form });
      }

      if (wizUseDb === 'yes' && (dbType === 'rest_api' ? apiUrl.trim() : dbDatabase.trim())) {
        const titlePrefix = dbTaskTitle.trim() || `Data ${wizName.trim()}`;
        const aliasInfo =
          dbAlias.trim() ||
          (dbType === 'rest_api'
            ? apiUrl.trim().replace(/^https?:\/\//i, '').slice(0, 45)
            : `${dbDatabase.trim()} (${dbHost.trim()}:${dbPort.trim()})`);
        await apiFetch('/bots/db-sources', {
          method: 'POST',
          body: JSON.stringify({
            name: `${titlePrefix} — ${aliasInfo}`,
            dbType,
            connectionUrl: buildConnectionUrl(),
            customSql: dbType === 'rest_api' ? undefined : queryMode === 'sql' ? customSql : undefined,
            columnMappings:
              dbType === 'rest_api' || queryMode === 'sql'
                ? columnMappings.filter((m) => m.column.trim())
                : undefined,
            tableName: dbType !== 'rest_api' && queryMode === 'simple' ? dbTable : undefined,
            nameColumn: dbType !== 'rest_api' && queryMode === 'simple' ? dbNameCol : undefined,
            priceColumn: dbType !== 'rest_api' && queryMode === 'simple' ? dbPriceCol : undefined,
            stockColumn:
              dbType !== 'rest_api' && queryMode === 'simple' ? dbStockCol || undefined : undefined,
            descriptionColumn:
              dbType !== 'rest_api' && queryMode === 'simple' ? dbDescCol || undefined : undefined,
            botRole: createdBot.botRole,
          }),
        });
      }

      setShowWizard(false);
      setWizardStep(1);
      setWizName('');
      setWizPrompt('');
      setWizFiles([]);
      setWizUseDb('no');
      setNotice(`Bot "${createdBot.displayName}" berhasil dibuat dan siap digunakan!`);
      await loadAll();
    } catch (err) {
      setWizError(err instanceof Error ? err.message : 'Gagal membuat bot.');
    } finally {
      setWizSaving(false);
    }
  };

  const handleSaveEditBot = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingBot) return;
    setEditSaving(true);
    try {
      const payload: Record<string, unknown> = {
        displayName: editingBot.displayName ?? editingBot.botRole,
        description: editingBot.description ?? '',
        channelId: editingBot.channelId ?? null,
        channelIds:
          editingBot.channelIds ??
          (editingBot.channelId ? [editingBot.channelId] : []),
        isActive: editingBot.isActive,
        systemPrompt: editingBot.systemPrompt,
        modelName: editingBot.modelName || 'gemini-3.5-flash-lite',
        toolsConfig: editingBot.toolsConfig ?? {},
      };
      if (clearEditApiKey) {
        payload.clearApiKey = true;
      } else if (editApiKey.trim()) {
        payload.apiKey = editApiKey.trim();
      }
      await apiFetch(`/bots/${editingBot.botRole}`, {
        method: 'PATCH',
        body: JSON.stringify(payload),
      });
      toast(`Pengaturan "${editingBot.displayName || editingBot.botRole}" berhasil disimpan!`, 'success');
      setEditingBot(null);
      setEditApiKey('');
      setClearEditApiKey(false);
      await loadAll();
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Gagal menyimpan pengaturan bot.', 'info');
    } finally {
      setEditSaving(false);
    }
  };

  const handleDeleteBot = async (botRole: string) => {
    const ok = await confirmDialog(
      `Hapus bot "${botRole}"? Konfigurasi bot ini akan dihapus permanen.`,
    );
    if (!ok) return;
    try {
      await apiFetch(`/bots/${botRole}`, { method: 'DELETE' });
      setEditingBot(null);
      toast('Bot berhasil dihapus.', 'success');
      await loadAll();
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Gagal menghapus bot.', 'info');
    }
  };

  const handleUploadDocInBrain = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedFile || !brainBot) return;
    setUploading(true);
    setUploadMsg('');
    try {
      const form = new FormData();
      form.append('file', selectedFile);
      form.append('botRole', brainBot.botRole);
      const res = await apiFetch<{ sourceName: string; chunksCreated: number }>(
        '/knowledge/upload',
        { method: 'POST', body: form },
      );
      setSelectedFile(null);
      setShowAddDocInBrain(false);
      setUploadMsg(`Dokumen "${res.sourceName}" (${res.chunksCreated} bagian) siap digunakan.`);
      await loadAll();
    } finally {
      setUploading(false);
    }
  };

  const handleDeleteDocument = async (doc: GroupedDocument) => {
    for (const id of doc.chunkIds) {
      await apiFetch(`/knowledge/${id}`, { method: 'DELETE' });
    }
    await loadAll();
  };

  const handleSaveDbInBrain = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!brainBot) return;
    setDbSaving(true);
    setDbError('');
    const titlePrefix = dbTaskTitle.trim() || `Data ${brainBot.displayName || brainBot.botRole}`;
    const aliasInfo =
      dbAlias.trim() ||
      (dbType === 'rest_api'
        ? apiUrl.trim().replace(/^https?:\/\//i, '').slice(0, 45)
        : `${dbDatabase.trim()} (${dbHost.trim()}:${dbPort.trim()})`);
    const payload = {
      name: `${titlePrefix} — ${aliasInfo}`,
      dbType,
      connectionUrl:
        dbType === 'rest_api'
          ? buildConnectionUrl()
          : editingDbSourceId && !dbPassword
            ? undefined
            : buildConnectionUrl(),
      customSql: dbType === 'rest_api' ? null : queryMode === 'sql' ? customSql : null,
      columnMappings:
        dbType === 'rest_api' || queryMode === 'sql'
          ? columnMappings.filter((m) => m.column.trim())
          : null,
      tableName: dbType !== 'rest_api' && queryMode === 'simple' ? dbTable : null,
      nameColumn: dbType !== 'rest_api' && queryMode === 'simple' ? dbNameCol : null,
      priceColumn: dbType !== 'rest_api' && queryMode === 'simple' ? dbPriceCol : null,
      stockColumn: dbType !== 'rest_api' && queryMode === 'simple' ? dbStockCol || null : null,
      descriptionColumn: dbType !== 'rest_api' && queryMode === 'simple' ? dbDescCol || null : null,
      botRole: brainBot.botRole,
    };

    try {
      if (editingDbSourceId) {
        await apiFetch(`/bots/db-sources/${editingDbSourceId}`, {
          method: 'PATCH',
          body: JSON.stringify(payload),
        });
      } else {
        await apiFetch('/bots/db-sources', {
          method: 'POST',
          body: JSON.stringify(payload),
        });
      }
      setShowAddDbInBrain(false);
      setShowAddApiInBrain(false);
      setEditingDbSourceId(null);
      setDbPassword('');
      setDbPreviewRows(null);
      await loadAll();
    } catch (err) {
      setDbError(err instanceof Error ? err.message : 'Gagal menyimpan koneksi database.');
    } finally {
      setDbSaving(false);
    }
  };

  const handleDeleteDbSource = async (id: string) => {
    await apiFetch(`/bots/db-sources/${id}`, { method: 'DELETE' });
    await loadAll();
  };

  const handleToggleBotActive = async (bot: BotConfigItem) => {
    await apiFetch(`/bots/${bot.botRole}`, {
      method: 'PATCH',
      body: JSON.stringify({ isActive: !bot.isActive }),
    });
    setConfigs((prev) =>
      prev.map((b) => (b.botRole === bot.botRole ? { ...b, isActive: !b.isActive } : b)),
    );
    setNotice(
      `Bot "${bot.displayName || bot.botRole}" sekarang ${!bot.isActive ? 'Aktif' : 'Nonaktif'}.`,
    );
  };

  const handleUploadMediaInBrain = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!mediaFile || !mediaTitle.trim()) return;
    setMediaUploading(true);
    try {
      const form = new FormData();
      form.append('file', mediaFile);
      form.append('title', mediaTitle.trim());
      if (mediaDesc.trim()) form.append('description', mediaDesc.trim());
      if (mediaKeywords.trim()) form.append('keywords', mediaKeywords.trim());
      if (mediaFallbackUrl.trim()) form.append('fallbackUrl', mediaFallbackUrl.trim());
      form.append('botRole', mediaScope || 'all');
      await apiFetch('/bots/media/upload', { method: 'POST', body: form });
      setMediaFile(null);
      setMediaTitle('');
      setMediaDesc('');
      setMediaKeywords('');
      setMediaFallbackUrl('');
      setShowAddMediaInBrain(false);
      setNotice('File berhasil disimpan ke Galeri Bot!');
      await loadAll();
    } finally {
      setMediaUploading(false);
    }
  };

  const handleToggleMediaActive = async (item: BotMediaItem) => {
    await apiFetch(`/bots/media/${item.id}`, {
      method: 'PATCH',
      body: JSON.stringify({ isActive: !item.isActive }),
    });
    await loadAll();
  };

  const handleDeleteMedia = async (id: string) => {
    await apiFetch(`/bots/media/${id}`, { method: 'DELETE' });
    await loadAll();
  };

  const handleRelearnMedia = async (id: string) => {
    setNotice('Sedang mempelajari ulang isi file/gambar dengan AI...');
    await apiFetch(`/bots/media/${id}/relearn`, { method: 'POST' });
    setNotice('Isi file/gambar berhasil dipelajari ulang dan siap dijawab oleh bot!');
    await loadAll();
  };

  const handleSimulateInBrain = async (e: React.FormEvent) => {
    e.preventDefault();
    const userMsg = simMessage.trim();
    if (!userMsg || !brainBot) return;
    const history = simThread.map((m) => ({ role: m.role, text: m.text }));
    setSimThread((prev) => [...prev, { role: 'user', text: userMsg }]);
    setSimMessage('');
    setSimLoading(true);
    try {
      const res = await apiFetch<{
        reply: string;
        attachments?: Array<{
          id: string;
          title: string;
          mediaType: string;
          fileName: string;
          fallbackUrl: string | null;
        }>;
        tokensUsed?: number;
        sandboxMeta?: SandboxMeta;
      }>(`/bots/${brainBot.botRole}/test-chat`, {
        method: 'POST',
        body: JSON.stringify({
          message: userMsg,
          history,
          simulateOutsideHours: simOutsideHours,
        }),
      });
      setSimThread((prev) => [
        ...prev,
        {
          role: 'model',
          text: res.reply,
          attachments: res.attachments,
          tokensUsed: res.tokensUsed,
          sandboxMeta: res.sandboxMeta,
        },
      ]);
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Simulasi bot gagal dijalankan.', 'info');
    } finally {
      setSimLoading(false);
    }
  };

  const handleCreateIntentRule = async (e: React.FormEvent) => {
    e.preventDefault();
    const keywords = (
      intentMatchType === 'regex'
        ? intentKeywords.split(/\r?\n/)
        : intentKeywords.split(',')
    )
      .map((k) => k.trim())
      .filter(Boolean);
    if (keywords.length === 0) {
      toast('Isi minimal satu kata kunci atau pola pemicu.', 'info');
      return;
    }

    if (intentMatchType === 'regex') {
      for (const pattern of keywords) {
        if (pattern.length > 120) {
          toast('Pola regex maksimal 120 karakter.', 'info');
          return;
        }
        if (/(\([^)]*[+*][^)]*\))[+*]/.test(pattern) || /\.\*\.\*/.test(pattern)) {
          toast(`Pola regex berisiko lambat (ReDoS): ${pattern}`, 'info');
          return;
        }
        try {
          new RegExp(pattern, 'i');
        } catch {
          toast(`Pola regex tidak valid: ${pattern}`, 'info');
          return;
        }
      }
    }

    try {
      await apiFetch('/bots/intents', {
        method: 'POST',
        body: JSON.stringify({
          intentName,
          triggerKeywords: keywords,
          matchType: intentMatchType,
          targetBotRole: intentTargetRole,
          attitudePrompt: intentAttitude,
          autoReplyTemplate: intentAutoReply.trim() || undefined,
          priority: intentPriority,
        }),
      });
      setIntentName('');
      setIntentKeywords('');
      setIntentMatchType('contains');
      setIntentAttitude('');
      setIntentAutoReply('');
      toast('Aturan intent berhasil ditambahkan.', 'success');
      await loadAll();
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Gagal menyimpan aturan intent.', 'info');
    }
  };

  const handleDeleteIntentRule = async (id: string) => {
    await apiFetch(`/bots/intents/${id}`, { method: 'DELETE' });
    await loadAll();
  };

  const renderSqlEditorBlock = () => (
    <div className="space-y-3">
      <div className="rounded-xl border border-gray-200 bg-gray-50 p-4 space-y-2.5 dark:border-neutral-700 dark:bg-neutral-800/60">
        <div className="flex items-center justify-between">
          <span className="text-xs font-semibold uppercase tracking-wider text-gray-500">
            Koneksi Database
          </span>
          <select
            value={dbType}
            onChange={(e) =>
              handleDbTypeChange(
                e.target.value as 'postgresql' | 'mysql' | 'mariadb' | 'rest_api',
              )
            }
            className="rounded-lg border border-gray-200 bg-white px-2.5 py-1 text-xs font-medium text-gray-700 dark:border-neutral-700 dark:bg-neutral-800 dark:text-neutral-200"
          >
            <option value="postgresql">PostgreSQL</option>
            <option value="mysql">MySQL</option>
            <option value="mariadb">MariaDB</option>
            <option value="rest_api">Endpoint API (REST / JSON)</option>
          </select>
        </div>

        {dbType === 'rest_api' ? (
          <div className="space-y-2.5">
            <div className="grid grid-cols-4 gap-2.5">
              <div className="col-span-3">
                <label className="mb-1 block text-[11px] font-medium text-gray-600">
                  URL Endpoint API
                </label>
                <input
                  required
                  type="url"
                  placeholder="https://api.tokoanda.com/v1/products"
                  value={apiUrl}
                  onChange={(e) => setApiUrl(e.target.value)}
                  className="w-full rounded-lg border border-gray-200 bg-white px-3 py-1.5 text-xs dark:border-neutral-700 dark:bg-neutral-900"
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] font-medium text-gray-600">Method</label>
                <select
                  value={apiMethod}
                  onChange={(e) => setApiMethod(e.target.value as 'GET' | 'POST')}
                  className="w-full rounded-lg border border-gray-200 bg-white px-2.5 py-1.5 text-xs dark:border-neutral-700 dark:bg-neutral-900"
                >
                  <option value="GET">GET</option>
                  <option value="POST">POST</option>
                </select>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label className="mb-1 block text-[11px] font-medium text-gray-600">
                  Header Auth (Opsional)
                </label>
                <input
                  placeholder="Authorization atau X-API-Key"
                  value={apiAuthHeaderName}
                  onChange={(e) => setApiAuthHeaderName(e.target.value)}
                  className="w-full rounded-lg border border-gray-200 bg-white px-3 py-1.5 text-xs dark:border-neutral-700 dark:bg-neutral-900"
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] font-medium text-gray-600">
                  Token / API Key {editingDbSourceId ? '(Kosongkan jika tetap)' : '(Opsional)'}
                </label>
                <PasswordInput
                  placeholder={editingDbSourceId ? 'Tetap pakai token lama' : 'Bearer ... atau api_key'}
                  value={apiAuthToken}
                  onChange={(e) => setApiAuthToken(e.target.value)}
                  className="w-full rounded-lg border border-gray-200 bg-white px-3 py-1.5 text-xs dark:border-neutral-700 dark:bg-neutral-900"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label className="mb-1 block text-[11px] font-medium text-gray-600">
                  JSON Data Path (Opsional)
                </label>
                <input
                  placeholder="Misal: data.items (kosong = otomatis)"
                  value={apiDataPath}
                  onChange={(e) => setApiDataPath(e.target.value)}
                  className="w-full rounded-lg border border-gray-200 bg-white px-3 py-1.5 text-xs dark:border-neutral-700 dark:bg-neutral-900"
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] font-medium text-gray-600">
                  Parameter Cari API (Opsional)
                </label>
                <input
                  placeholder="Misal: q atau search"
                  value={apiSearchParam}
                  onChange={(e) => setApiSearchParam(e.target.value)}
                  className="w-full rounded-lg border border-gray-200 bg-white px-3 py-1.5 text-xs dark:border-neutral-700 dark:bg-neutral-900"
                />
              </div>
            </div>
          </div>
        ) : (
          <>
        <div className="grid grid-cols-3 gap-2.5">
          <div className="col-span-2">
            <label className="mb-1 block text-[11px] font-medium text-gray-600">Host name</label>
            <input
              required
              value={dbHost}
              onChange={(e) => setDbHost(e.target.value)}
              className="w-full rounded-lg border border-gray-200 bg-white px-3 py-1.5 text-xs dark:border-neutral-700 dark:bg-neutral-900"
            />
          </div>
          <div>
            <label className="mb-1 block text-[11px] font-medium text-gray-600">Port</label>
            <input
              required
              type="number"
              value={dbPort}
              onChange={(e) => setDbPort(e.target.value)}
              className="w-full rounded-lg border border-gray-200 bg-white px-3 py-1.5 text-xs dark:border-neutral-700 dark:bg-neutral-900"
            />
          </div>
        </div>

        <div className="grid grid-cols-2 gap-2.5">
          <div>
            <label className="mb-1 block text-[11px] font-medium text-gray-600">User name</label>
            <input
              required
              value={dbUser}
              onChange={(e) => setDbUser(e.target.value)}
              className="w-full rounded-lg border border-gray-200 bg-white px-3 py-1.5 text-xs dark:border-neutral-700 dark:bg-neutral-900"
            />
          </div>
          <div>
            <label className="mb-1 block text-[11px] font-medium text-gray-600">
              Password {editingDbSourceId ? '(Kosongkan jika tetap)' : ''}
            </label>
            <PasswordInput
              placeholder={editingDbSourceId ? 'Tetap pakai password lama' : '••••••••'}
              value={dbPassword}
              onChange={(e) => setDbPassword(e.target.value)}
              className="w-full rounded-lg border border-gray-200 bg-white px-3 py-1.5 text-xs dark:border-neutral-700 dark:bg-neutral-900"
            />
          </div>
        </div>

        <div className="grid grid-cols-2 gap-2.5">
          <div>
            <label className="mb-1 block text-[11px] font-medium text-gray-600">
              Database name
            </label>
            <input
              required
              placeholder="sma_20260923"
              value={dbDatabase}
              onChange={(e) => setDbDatabase(e.target.value)}
              className="w-full rounded-lg border border-gray-200 bg-white px-3 py-1.5 text-xs dark:border-neutral-700 dark:bg-neutral-900"
            />
          </div>
          <div>
            <label className="mb-1 block text-[11px] font-medium text-gray-600">
              Database alias
            </label>
            <input
              placeholder={dbDatabase ? `${dbDatabase} on ${dbHost}:${dbPort}` : 'Alias Koneksi'}
              value={dbAlias}
              onChange={(e) => setDbAlias(e.target.value)}
              className="w-full rounded-lg border border-gray-200 bg-white px-3 py-1.5 text-xs dark:border-neutral-700 dark:bg-neutral-900"
            />
          </div>
        </div>
          </>
        )}

        <div className="flex items-center gap-2 pt-1">
          <button
            type="button"
            onClick={handleTestConnectionOnly}
            disabled={(dbType === 'rest_api' ? !apiUrl.trim() : !dbDatabase || !dbHost) || dbConnTesting}
            className="rounded-lg border border-gray-300 bg-white px-3 py-1.5 text-xs font-semibold text-gray-700 hover:bg-gray-100 disabled:opacity-50"
          >
            {dbConnTesting ? 'Menguji...' : 'Test Koneksi'}
          </button>
          {dbConnStatus && (
            <span
              className={`text-xs font-medium ${
                dbConnStatus.ok ? 'text-emerald-700' : 'text-rose-600'
              }`}
            >
              {dbConnStatus.msg}
            </span>
          )}
        </div>
      </div>

      {dbType !== 'rest_api' && (
        <div className="flex items-center justify-between">
          <span className="text-xs font-semibold text-gray-700 dark:text-neutral-300">
            Mode Query Builder
          </span>
          <div className="inline-flex rounded-lg bg-gray-100 p-0.5 text-xs dark:bg-neutral-800">
            <button
              type="button"
              onClick={() => setQueryMode('sql')}
              className={`rounded-md px-2.5 py-1 font-medium ${
                queryMode === 'sql'
                  ? 'bg-white text-gray-900 shadow-sm dark:bg-neutral-700 dark:text-white'
                  : 'text-gray-600'
              }`}
            >
              SQL Query Editor (JOIN)
            </button>
            <button
              type="button"
              onClick={() => setQueryMode('simple')}
              className={`rounded-md px-2.5 py-1 font-medium ${
                queryMode === 'simple'
                  ? 'bg-white text-gray-900 shadow-sm dark:bg-neutral-700 dark:text-white'
                  : 'text-gray-600'
              }`}
            >
              Form Cepat (1 Tabel)
            </button>
          </div>
        </div>
      )}

      {dbType === 'rest_api' || queryMode === 'sql' ? (
        <div className="space-y-3">
          <div className="overflow-hidden rounded-xl border border-slate-700 bg-[#1E1E1E] text-slate-100">
            <div className="flex items-center justify-between border-b border-slate-700 bg-[#252526] px-2 pt-1.5">
              <div className="flex items-center gap-1 text-xs">
                {(dbType === 'rest_api'
                  ? (['results', 'logs'] as const)
                  : (['query', 'results', 'logs'] as const)
                ).map((t) => (
                  <button
                    key={t}
                    type="button"
                    onClick={() => setSqlEditorTab(t)}
                    className={`rounded-t-md px-3 py-1.5 font-medium capitalize ${
                      sqlEditorTab === t
                        ? 'bg-[#1E1E1E] text-white'
                        : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    {t === 'query'
                      ? 'Query'
                      : t === 'results'
                        ? `Results${dbPreviewRows ? ` (${dbPreviewRows.length})` : ''}`
                        : `Logs${dbQueryLogs.length > 0 ? ` (${dbQueryLogs.length})` : ''}`}
                  </button>
                ))}
              </div>
              <div className="flex items-center gap-2 pb-1">
                <button
                  type="button"
                  onClick={handlePreviewDb}
                  disabled={
                    (dbType === 'rest_api' ? !apiUrl.trim() : !dbDatabase || !dbHost) || dbTesting
                  }
                  className="inline-flex items-center gap-1 rounded-md bg-primary px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-primary-hover disabled:opacity-50"
                >
                  <Play className="h-3 w-3 fill-current" />
                  {dbTesting ? 'Running...' : 'Play'}
                </button>
              </div>
            </div>

            {dbType !== 'rest_api' && sqlEditorTab === 'query' && (
              <textarea
                rows={7}
                spellCheck={false}
                value={customSql}
                onChange={(e) => setCustomSql(e.target.value)}
                className="w-full resize-y bg-[#1E1E1E] p-3 font-mono text-xs leading-relaxed text-sky-200 outline-none"
              />
            )}

            {sqlEditorTab === 'results' && (
              <div className="max-h-52 overflow-auto p-3">
                {!dbPreviewRows || dbPreviewRows.length === 0 ? (
                  <p className="text-xs text-slate-400">
                    Belum ada hasil. Klik tombol Play untuk menjalankan query.
                  </p>
                ) : (
                  <table className="w-full text-left font-mono text-xs">
                    <thead>
                      <tr className="border-b border-slate-700 text-emerald-400">
                        {dbPreviewCols.map((col) => (
                          <th key={col} className="px-2 py-1.5">
                            {col}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-800">
                      {dbPreviewRows.map((row, idx) => (
                        <tr key={idx}>
                          {dbPreviewCols.map((col) => (
                            <td key={col} className="px-2 py-1.5 text-slate-200">
                              {row[col] !== null && row[col] !== undefined
                                ? String(row[col])
                                : '-'}
                            </td>
                          ))}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </div>
            )}

            {sqlEditorTab === 'logs' && (
              <div className="max-h-52 space-y-1 overflow-auto p-3 font-mono text-xs">
                {dbQueryLogs.length === 0 ? (
                  <p className="text-slate-400">Belum ada log eksekusi query.</p>
                ) : (
                  dbQueryLogs.map((l, i) => (
                    <div
                      key={i}
                      className={l.includes('ERROR') ? 'text-rose-400' : 'text-emerald-400'}
                    >
                      {l}
                    </div>
                  ))
                )}
              </div>
            )}
          </div>

          <div className="rounded-xl border border-emerald-200/80 bg-emerald-50/40 p-3 dark:border-emerald-800/40 dark:bg-emerald-950/20">
            <div className="mb-2 flex items-center justify-between">
              <div className="text-xs font-semibold text-emerald-900 dark:text-emerald-300">
                Terjemahan Arti Kolom untuk Bot
              </div>
              <button
                type="button"
                onClick={() =>
                  setColumnMappings((prev) => [
                    ...prev,
                    { column: '', label: '', isSearchable: false, format: 'text' },
                  ])
                }
                className="rounded-lg bg-white px-2.5 py-1 text-[11px] font-semibold text-emerald-700 shadow-sm"
              >
                + Tambah Kolom
              </button>
            </div>
            <div className="space-y-2">
              {columnMappings.map((m, idx) => (
                <div key={idx} className="grid grid-cols-12 items-center gap-1.5">
                  <input
                    placeholder="Kolom SQL"
                    list="detected-sql-cols"
                    value={m.column}
                    onChange={(e) => {
                      const next = [...columnMappings];
                      next[idx] = { ...m, column: e.target.value };
                      setColumnMappings(next);
                    }}
                    className="col-span-4 rounded-lg border border-gray-200 bg-white px-2 py-1 font-mono text-xs dark:border-neutral-700 dark:bg-neutral-900"
                  />
                  <input
                    placeholder="Arti (misal: Nama Barang)"
                    value={m.label}
                    onChange={(e) => {
                      const next = [...columnMappings];
                      next[idx] = { ...m, label: e.target.value };
                      setColumnMappings(next);
                    }}
                    className="col-span-4 rounded-lg border border-gray-200 bg-white px-2 py-1 text-xs dark:border-neutral-700 dark:bg-neutral-900"
                  />
                  <select
                    value={m.format}
                    onChange={(e) => {
                      const next = [...columnMappings];
                      next[idx] = { ...m, format: e.target.value as 'text' | 'currency' };
                      setColumnMappings(next);
                    }}
                    className="col-span-2 rounded-lg border border-gray-200 bg-white px-1.5 py-1 text-[11px] dark:border-neutral-700 dark:bg-neutral-900"
                  >
                    <option value="text">Teks</option>
                    <option value="currency">Rp</option>
                  </select>
                  <label className="col-span-1 flex items-center justify-center gap-1 text-[10px] text-gray-600">
                    <input
                      type="checkbox"
                      checked={m.isSearchable}
                      onChange={(e) => {
                        const next = [...columnMappings];
                        next[idx] = { ...m, isSearchable: e.target.checked };
                        setColumnMappings(next);
                      }}
                    />
                    Cari
                  </label>
                  <button
                    type="button"
                    onClick={() => setColumnMappings((prev) => prev.filter((_, i) => i !== idx))}
                    className="col-span-1 flex justify-center text-gray-400 hover:text-rose-600"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              ))}
            </div>
            <datalist id="detected-sql-cols">
              {dbPreviewCols.map((c) => (
                <option key={c} value={c} />
              ))}
            </datalist>
          </div>
        </div>
      ) : (
        <div className="space-y-3">
          <input
            placeholder="Nama Tabel (misal: products)"
            value={dbTable}
            onChange={(e) => setDbTable(e.target.value)}
            className="w-full rounded-lg border border-gray-200 px-3 py-2 text-xs dark:border-neutral-700 dark:bg-neutral-900"
          />
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            <input
              placeholder="Kolom Nama"
              value={dbNameCol}
              onChange={(e) => setDbNameCol(e.target.value)}
              className="rounded-lg border border-gray-200 px-2.5 py-1.5 text-xs"
            />
            <input
              placeholder="Kolom Harga"
              value={dbPriceCol}
              onChange={(e) => setDbPriceCol(e.target.value)}
              className="rounded-lg border border-gray-200 px-2.5 py-1.5 text-xs"
            />
            <input
              placeholder="Kolom Stok"
              value={dbStockCol}
              onChange={(e) => setDbStockCol(e.target.value)}
              className="rounded-lg border border-gray-200 px-2.5 py-1.5 text-xs"
            />
            <input
              placeholder="Deskripsi"
              value={dbDescCol}
              onChange={(e) => setDbDescCol(e.target.value)}
              className="rounded-lg border border-gray-200 px-2.5 py-1.5 text-xs"
            />
          </div>
        </div>
      )}

      {dbError && <div className="rounded-xl bg-rose-50 p-3 text-xs text-rose-700">{dbError}</div>}
    </div>
  );

  const renderGalleryContent = (scopeBotRole?: string) => {
    const visibleMedia = scopeBotRole
      ? mediaItems.filter((m) => m.botRole === scopeBotRole || m.botRole === 'all')
      : mediaItems;

    return (
      <div className="space-y-4">
        <div className="flex items-center justify-between gap-3">
          <div>
            <div className="text-sm font-semibold text-gray-900 dark:text-white">
              Galeri File &amp; Gambar (Kirim Otomatis via Chat)
            </div>
            <p className="text-xs text-gray-500">
              File bertanda <span className="font-semibold text-emerald-700">Universal (Semua Bot)</span> bisa dipakai oleh seluruh bot. Nonaktifkan katalog lama (misal 2024) agar bot hanya membaca &amp; mengirim katalog aktif (misal 2026).
            </p>
          </div>
          <button
            type="button"
            onClick={() => {
              setMediaScope('all');
              setShowAddMediaInBrain(!showAddMediaInBrain);
            }}
            className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-primary px-3 py-1.5 text-xs font-semibold text-white hover:bg-primary-hover"
          >
            <Plus className="h-3.5 w-3.5" />
            {showAddMediaInBrain ? 'Tutup Form' : 'Tambah File / Gambar'}
          </button>
        </div>

        {showAddMediaInBrain && (
          <form
            onSubmit={handleUploadMediaInBrain}
            className="space-y-3 rounded-xl border border-emerald-200 bg-emerald-50/40 p-4"
          >
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <div>
                <label className="mb-1 block text-xs font-semibold text-gray-700">
                  Judul File / Katalog
                </label>
                <input
                  required
                  placeholder="Contoh: Katalog Lengkap Quran Syaamil"
                  value={mediaTitle}
                  onChange={(e) => setMediaTitle(e.target.value)}
                  className="w-full rounded-lg border border-gray-200 bg-white px-3 py-2 text-xs"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-gray-700">
                  Berlaku Untuk Bot
                </label>
                <select
                  value={mediaScope}
                  onChange={(e) => setMediaScope(e.target.value)}
                  className="w-full rounded-lg border border-gray-200 bg-white px-3 py-2 text-xs"
                >
                  <option value="all">Universal (Semua Bot)</option>
                  {configs.map((b) => (
                    <option key={b.botRole} value={b.botRole}>
                      Khusus {b.displayName || b.botRole}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-gray-700">
                  Kata Kunci Pemicu (Opsional)
                </label>
                <input
                  placeholder="Contoh: quran mina, katalog, gambar"
                  value={mediaKeywords}
                  onChange={(e) => setMediaKeywords(e.target.value)}
                  className="w-full rounded-lg border border-gray-200 bg-white px-3 py-2 text-xs"
                />
              </div>
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-gray-700">
                Deskripsi Isi File (Agar Bot Paham Kapan Menawarkan File Ini)
              </label>
              <input
                placeholder="Contoh: Berisi foto, spesifikasi, dan harga lengkap Quran Mina serta seri Al-Quran lainnya"
                value={mediaDesc}
                onChange={(e) => setMediaDesc(e.target.value)}
                className="w-full rounded-lg border border-gray-200 bg-white px-3 py-2 text-xs"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-gray-700">
                Link Lengkap (Opsional — Disertakan Saat Mengirim File)
              </label>
              <input
                type="url"
                placeholder="https://katalog.tokoanda.com"
                value={mediaFallbackUrl}
                onChange={(e) => setMediaFallbackUrl(e.target.value)}
                className="w-full rounded-lg border border-gray-200 bg-white px-3 py-2 text-xs"
              />
            </div>
            <div className="flex flex-wrap items-center gap-3">
              <input
                required
                type="file"
                accept=".pdf,image/png,image/jpeg,image/webp"
                onChange={(e) => setMediaFile(e.target.files?.[0] ?? null)}
                className="flex-1 text-xs"
              />
              <button
                type="submit"
                disabled={mediaUploading || !mediaFile || !mediaTitle.trim()}
                className="inline-flex items-center gap-1.5 rounded-lg bg-primary px-4 py-2 text-xs font-semibold text-white hover:bg-primary-hover disabled:opacity-50"
              >
                <Upload className="h-3.5 w-3.5" />
                {mediaUploading ? 'Mengunggah...' : 'Simpan ke Galeri'}
              </button>
            </div>
          </form>
        )}

        {visibleMedia.length === 0 ? (
          <EmptyState
            icon={ImageIcon}
            title="Galeri File & Gambar Masih Kosong"
            description="Unggah PDF katalog atau foto produk agar bot bisa mengirimkannya otomatis saat pelanggan meminta."
            actionLabel="+ Tambah File / Gambar"
            onAction={() => {
              setMediaScope('all');
              setShowAddMediaInBrain(true);
            }}
          />
        ) : (
          <div className="grid grid-cols-1 gap-3.5 md:grid-cols-2">
            {visibleMedia.map((item) => (
              <div
                key={item.id}
                className="flex flex-col justify-between rounded-xl border border-gray-200 bg-white p-4 shadow-sm transition hover:border-emerald-300 dark:border-neutral-700 dark:bg-neutral-800/80"
              >
                <div>
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex min-w-0 items-center gap-2.5">
                      <div
                        className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl ${
                          item.mediaType === 'image'
                            ? 'bg-emerald-50 text-emerald-600'
                            : 'bg-blue-50 text-blue-600'
                        }`}
                      >
                        {item.mediaType === 'image' ? (
                          <ImageIcon className="h-4 w-4" />
                        ) : (
                          <FileText className="h-4 w-4" />
                        )}
                      </div>
                      <div className="min-w-0">
                        <h4 className="truncate text-sm font-semibold text-gray-900 dark:text-white">
                          {item.title}
                        </h4>
                        <div className="truncate text-[11px] text-gray-500">{item.fileName}</div>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleToggleMediaActive(item)}
                      className={`shrink-0 rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                        item.isActive
                          ? 'bg-emerald-100 text-emerald-700'
                          : 'bg-gray-100 text-gray-600'
                      }`}
                    >
                      {item.isActive ? 'Aktif' : 'Nonaktif'}
                    </button>
                  </div>

                  <div className="mt-3 flex flex-wrap items-center gap-1.5">
                    <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-medium text-slate-600">
                      {item.mediaType === 'image' ? 'Gambar' : 'PDF'}
                    </span>
                    <span
                      className={`rounded-full px-2 py-0.5 text-[10px] font-medium ${
                        item.botRole === 'all'
                          ? 'bg-emerald-50 text-emerald-700'
                          : 'bg-indigo-50 text-indigo-700'
                      }`}
                    >
                      {item.botRole === 'all' ? 'Universal (Semua Bot)' : `Khusus ${item.botRole}`}
                    </span>
                    <span
                      className={`rounded-full px-2 py-0.5 text-[10px] font-medium ${
                        item.aiSummary
                          ? 'bg-blue-50 text-blue-700'
                          : 'bg-amber-50 text-amber-700'
                      }`}
                    >
                      {item.aiSummary ? '✓ Dipelajari AI' : 'Belum Dipelajari'}
                    </span>
                  </div>

                  {item.description && (
                    <p className="mt-2 line-clamp-2 text-[11px] text-gray-500">
                      {item.description}
                    </p>
                  )}
                </div>

                <div className="mt-4 flex items-center justify-between gap-2 border-t border-gray-100 pt-3 dark:border-neutral-700">
                  <button
                    type="button"
                    onClick={() => setDetailMediaItem(item)}
                    className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg border border-blue-200 bg-blue-50 px-3 py-1.5 text-[11px] font-semibold text-blue-700 hover:bg-blue-100"
                  >
                    <Eye className="h-3.5 w-3.5" />
                    Lihat Detail AI
                  </button>
                  <button
                    type="button"
                    onClick={() => handleRelearnMedia(item.id)}
                    className="rounded-lg bg-gray-100 px-2.5 py-1.5 text-[11px] font-medium text-gray-700 hover:bg-gray-200 dark:bg-neutral-700 dark:text-neutral-200"
                  >
                    Pelajari Ulang
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDeleteMedia(item.id)}
                    title="Hapus File"
                    className="rounded-lg p-1.5 text-gray-400 hover:bg-rose-50 hover:text-rose-600"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    );
  };

  return (
    <AppShell
      title="Otak AI (Bot Studio)"
      action={
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => {
              setShowAddMediaInBrain(false);
              setMediaScope('all');
              setShowGlobalGallery(true);
            }}
            className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-gray-200 bg-white px-3 text-xs font-medium text-gray-700 hover:bg-gray-50 dark:border-neutral-700 dark:bg-neutral-800 dark:text-neutral-200"
          >
            <ImageIcon className="h-4 w-4 text-emerald-600" />
            Galeri Universal ({mediaItems.length})
          </button>
          <button
            type="button"
            onClick={() => setShowIntentsModal(true)}
            className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-border bg-card px-3 text-xs font-medium text-foreground hover:bg-muted"
          >
            <Route className="h-4 w-4 text-primary" strokeWidth={1.75} />
            Aturan Intent ({intentRules.length})
          </button>
          <button
            type="button"
            onClick={() => setShowSessionsDrawer(true)}
            className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-border bg-card px-3 text-xs font-medium text-foreground hover:bg-muted"
          >
            <Activity className="h-4 w-4 text-primary" strokeWidth={1.75} />
            Sesi Aktif
          </button>
          <button
            type="button"
            onClick={() => setShowSandboxModal(true)}
            className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-border bg-card px-3 text-xs font-medium text-foreground hover:bg-muted"
          >
            <FlaskConical className="h-4 w-4 text-primary" strokeWidth={1.75} />
            Uji Sandbox
          </button>
          <button
            type="button"
            onClick={() => {
              setShowWizard(true);
              setWizardStep(1);
              setWizError('');
            }}
            className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-primary px-3.5 text-xs font-semibold text-white shadow-sm hover:bg-primary-hover"
          >
            <Plus className="h-4 w-4" />
            Buat Bot Baru
          </button>
        </div>
      }
    >
      {notice && (
        <div className="mb-5 flex items-center justify-between rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">
          <span>{notice}</span>
          <button onClick={() => setNotice('')} className="text-emerald-700 hover:underline text-xs">
            Tutup
          </button>
        </div>
      )}

      {/* Clean Grid of Bot Cards ONLY */}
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
              className="flex flex-col justify-between rounded-2xl border border-gray-200/80 bg-white p-5 shadow-sm transition duration-200 hover:-translate-y-0.5 hover:border-emerald-300 hover:shadow-md dark:border-neutral-800 dark:bg-neutral-800"
            >
              <div>
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-center gap-3">
                    <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-emerald-50 text-emerald-600 dark:bg-emerald-500/10 dark:text-emerald-400">
                      <Bot className="h-5 w-5" />
                    </div>
                    <div>
                      <h3 className="text-base font-semibold text-gray-900 dark:text-neutral-100">
                        {bot.displayName || bot.botRole}
                      </h3>
                      <div className="mt-0.5 flex items-center gap-1 text-xs text-gray-500 dark:text-neutral-400">
                        <Smartphone className="h-3 w-3" />
                        <span>{linkedChannel}</span>
                      </div>
                    </div>
                  </div>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={bot.isActive}
                    onClick={() => handleToggleBotActive(bot)}
                    title="Klik untuk mengaktifkan atau menonaktifkan bot ini"
                    className={`inline-flex items-center gap-2 rounded-full border px-2.5 py-1 text-xs font-semibold transition ${
                      bot.isActive
                        ? 'border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-100'
                        : 'border-gray-200 bg-gray-100 text-gray-600 hover:bg-gray-200'
                    }`}
                  >
                    <span
                      className={`relative inline-flex h-4 w-7 items-center rounded-full transition-colors ${
                        bot.isActive ? 'bg-primary' : 'bg-gray-300'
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
                  <p className="mt-3 line-clamp-2 text-xs text-gray-500 dark:text-neutral-400">
                    {bot.description}
                  </p>
                )}

                <div className="mt-4 flex flex-wrap gap-2">
                  <span className="inline-flex items-center gap-1.5 rounded-lg bg-gray-50 px-2.5 py-1 text-xs font-medium text-gray-700 ring-1 ring-gray-200/80 dark:bg-neutral-900 dark:text-neutral-300 dark:ring-neutral-700">
                    <FileText className="h-3.5 w-3.5 text-blue-600" />
                    {docCount} Dokumen
                  </span>
                  <span className="inline-flex items-center gap-1.5 rounded-lg bg-gray-50 px-2.5 py-1 text-xs font-medium text-gray-700 ring-1 ring-gray-200/80 dark:bg-neutral-900 dark:text-neutral-300 dark:ring-neutral-700">
                    <Database className="h-3.5 w-3.5 text-indigo-600" />
                    {dbCount} Koneksi DB
                  </span>
                  <span className="inline-flex items-center gap-1.5 rounded-lg bg-gray-50 px-2.5 py-1 text-xs font-medium text-gray-700 ring-1 ring-gray-200/80 dark:bg-neutral-900 dark:text-neutral-300 dark:ring-neutral-700">
                    <ImageIcon className="h-3.5 w-3.5 text-emerald-600" />
                    {mediaCount} Galeri
                  </span>
                </div>
              </div>

              <div className="mt-5 flex items-center gap-2 border-t border-gray-100 pt-4 dark:border-neutral-700">
                <button
                  type="button"
                  onClick={() => {
                    setBrainBot(bot);
                    setBrainTab('docs');
                    setShowAddDocInBrain(false);
                    setShowAddMediaInBrain(false);
                    setShowAddDbInBrain(false);
                    setShowAddApiInBrain(false);
                    setUploadMsg('');
                    setSimThread([]);
                  }}
                  className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg bg-primary px-3 py-2 text-xs font-semibold text-white hover:bg-primary-hover"
                >
                  <Brain className="h-3.5 w-3.5" />
                  Isi Otak &amp; Tes
                </button>
                <Link
                  href={liveChatHref}
                  className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-blue-200 bg-blue-50 px-3 py-2 text-xs font-semibold text-blue-700 hover:bg-blue-100"
                  title="Buka jendela Live Chat pelanggan yang ditangani bot ini"
                >
                  <MessageSquare className="h-3.5 w-3.5" />
                  Live Chat
                </Link>
                <button
                  type="button"
                  onClick={() => {
                    setEditingBot({
                      ...bot,
                      channelIds: botChannelIds,
                      toolsConfig: bot.toolsConfig ?? {},
                    });
                    setEditTab('persona');
                    setEditApiKey('');
                    setClearEditApiKey(false);
                  }}
                  className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-gray-200 bg-white px-3 py-2 text-xs font-medium text-gray-700 hover:bg-gray-50 dark:border-neutral-700 dark:bg-neutral-900 dark:text-neutral-200"
                >
                  <Pencil className="h-3.5 w-3.5" />
                  Edit
                </button>
              </div>
            </div>
          );
        })}
      </div>

      {/* MODAL 1: Buat Bot Baru (4-Step Wizard) */}
      {showWizard && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-900/60 p-4 backdrop-blur-[2px]">
          <div className="flex max-h-[90vh] w-full max-w-4xl flex-col overflow-hidden rounded-2xl bg-white shadow-2xl dark:bg-neutral-900">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-gray-100 px-6 py-4 dark:border-neutral-800">
              <div>
                <h2 className="text-lg font-bold text-gray-900 dark:text-white">
                  Buat Bot Baru
                </h2>
                <p className="text-xs text-gray-500">
                  Buat asisten AI khusus dalam 4 langkah mudah.
                </p>
              </div>
              <div className="flex items-center gap-2">
                <div className="hidden flex-wrap gap-1.5 text-xs font-medium sm:flex">
                  {[
                    '1. Nama & Nomor WA',
                    '2. Unggah Dokumen',
                    '3. Koneksi Database',
                    '4. Simpan Bot',
                  ].map((label, idx) => (
                    <button
                      key={label}
                      type="button"
                      onClick={() => setWizardStep(idx + 1)}
                      className={`rounded-full px-3 py-1.5 ${
                        wizardStep === idx + 1
                          ? 'bg-primary text-white'
                          : 'bg-gray-100 text-gray-600 dark:bg-neutral-800 dark:text-neutral-300'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
                <button
                  type="button"
                  onClick={() => setShowWizard(false)}
                  className="rounded-xl p-2 text-gray-400 hover:bg-gray-100"
                >
                  <X className="h-5 w-5" />
                </button>
              </div>
            </div>

            <div className="flex-1 overflow-y-auto p-6">
              {wizardStep === 1 && (
                <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                  <div>
                    <label className="mb-1 block text-xs font-semibold text-gray-700 dark:text-neutral-300">
                      Nama Bot
                    </label>
                    <input
                      required
                      placeholder="Misal: HRD, Admin Gudang, Finance"
                      value={wizName}
                      onChange={(e) => setWizName(e.target.value)}
                      className="w-full rounded-xl border border-gray-200 px-3.5 py-2.5 text-sm outline-none focus:border-emerald-500 dark:border-neutral-700 dark:bg-neutral-800"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-semibold text-gray-700 dark:text-neutral-300">
                      Koneksi Nomor WhatsApp (Bisa Pilih Lebih dari 1)
                    </label>
                    <div className="max-h-36 space-y-1.5 overflow-y-auto rounded-xl border border-gray-200 bg-white p-2.5 dark:border-neutral-700 dark:bg-neutral-800">
                      {channels.length === 0 ? (
                        <p className="text-xs text-gray-400">
                          Belum ada nomor WA terdaftar (mengikuti Router Utama).
                        </p>
                      ) : (
                        channels.map((ch) => {
                          const checked = wizChannelIds.includes(ch.id);
                          return (
                            <label
                              key={ch.id}
                              className="flex cursor-pointer items-center gap-2 rounded-lg px-2 py-1 text-xs text-gray-700 hover:bg-gray-50 dark:text-neutral-200 dark:hover:bg-neutral-700/50"
                            >
                              <input
                                type="checkbox"
                                checked={checked}
                                onChange={() =>
                                  setWizChannelIds((prev) =>
                                    checked
                                      ? prev.filter((id) => id !== ch.id)
                                      : [...prev, ch.id],
                                  )
                                }
                                className="h-3.5 w-3.5 rounded border-gray-300 text-emerald-600"
                              />
                              <span className="font-medium">{ch.name}</span>
                              {ch.phoneNumber && (
                                <span className="text-gray-400">({ch.phoneNumber})</span>
                              )}
                            </label>
                          );
                        })
                      )}
                    </div>
                    <p className="mt-1 text-[11px] text-gray-500">
                      Kosongkan jika mengikuti Router Utama, atau centang nomor WA khusus untuk bot ini.
                    </p>
                  </div>
                  <div className="md:col-span-2">
                    <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2">
                      <label className="block text-xs font-semibold text-gray-700 dark:text-neutral-300">
                        Karakter, Behavior &amp; Aturan Bot (Persona)
                      </label>
                      <div className="flex flex-wrap gap-1">
                        {PERSONA_PRESETS.map((preset) => (
                          <button
                            key={preset.label}
                            type="button"
                            onClick={() => setWizPrompt(preset.prompt)}
                            className="rounded-full bg-emerald-50 px-2.5 py-0.5 text-[11px] font-medium text-emerald-700 hover:bg-emerald-100"
                          >
                            + {preset.label}
                          </button>
                        ))}
                      </div>
                    </div>
                    <textarea
                      rows={4}
                      placeholder="Contoh: Anda adalah seorang muslimah usia 20-30 tahun yang taat, bermartabat, dan Sales profesional. Gunakan bahasa yang santun, hangat, dan solutif..."
                      value={wizPrompt}
                      onChange={(e) => setWizPrompt(e.target.value)}
                      className="w-full rounded-xl border border-gray-200 p-3 text-sm outline-none focus:border-emerald-500 dark:border-neutral-700 dark:bg-neutral-800"
                    />
                  </div>
                </div>
              )}

              {wizardStep === 2 && (
                <div className="space-y-4">
                  <div className="text-sm font-semibold text-gray-900 dark:text-white">
                    Unggah Dokumen Pengetahuan untuk Bot &ldquo;{wizName || 'Baru'}&rdquo; (Opsional)
                  </div>
                  <label className="flex cursor-pointer flex-col items-center justify-center rounded-2xl border-2 border-dashed border-gray-200 p-6 hover:border-emerald-500 dark:border-neutral-700">
                    <Upload className="h-7 w-7 text-gray-400" />
                    <span className="mt-2 text-xs font-medium text-gray-700 dark:text-neutral-300">
                      Pilih satu atau beberapa file PDF/TXT
                    </span>
                    <input
                      type="file"
                      multiple
                      accept=".pdf,.txt,.md"
                      onChange={(e) => {
                        const list = Array.from(e.target.files ?? []);
                        setWizFiles((prev) => [...prev, ...list]);
                      }}
                      className="hidden"
                    />
                  </label>
                  {wizFiles.length > 0 && (
                    <div className="space-y-1.5">
                      {wizFiles.map((f, idx) => (
                        <div
                          key={`${f.name}-${idx}`}
                          className="flex items-center justify-between rounded-xl bg-emerald-50/70 px-3 py-2 text-xs text-emerald-900"
                        >
                          <span className="font-medium">{f.name}</span>
                          <button
                            type="button"
                            onClick={() => setWizFiles((prev) => prev.filter((_, i) => i !== idx))}
                            className="text-rose-600 hover:underline"
                          >
                            Hapus
                          </button>
                        </div>
                      ))}
                      {simLoading && (
                        <div className="flex justify-start">
                          <div className="inline-flex items-center gap-1.5 rounded-xl border border-gray-200 bg-white px-3.5 py-2.5 text-xs text-gray-500 dark:border-neutral-700 dark:bg-neutral-900">
                            <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-emerald-500" />
                            <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-emerald-500 [animation-delay:120ms]" />
                            <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-emerald-500 [animation-delay:240ms]" />
                            <span className="ms-1 text-[11px]">
                              {brainBot?.displayName || brainBot?.botRole || 'Bot'} sedang mengetik...
                            </span>
                          </div>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              )}

              {wizardStep === 3 && (
                <div className="space-y-4">
                  <div className="rounded-xl bg-gray-50 p-4 dark:bg-neutral-800">
                    <div className="text-sm font-semibold text-gray-900 dark:text-white">
                      Apakah bot ini akan diintegrasikan dengan koneksi database?
                    </div>
                    <div className="mt-3 flex gap-3">
                      <button
                        type="button"
                        onClick={() => setWizUseDb('no')}
                        className={`rounded-xl px-4 py-2 text-xs font-semibold ${
                          wizUseDb === 'no'
                            ? 'bg-slate-900 text-white'
                            : 'border border-gray-200 bg-white text-gray-700'
                        }`}
                      >
                        Tidak, Cukup Dokumen Saja
                      </button>
                      <button
                        type="button"
                        onClick={() => setWizUseDb('yes')}
                        className={`rounded-xl px-4 py-2 text-xs font-semibold ${
                          wizUseDb === 'yes'
                            ? 'bg-primary text-white'
                            : 'border border-gray-200 bg-white text-gray-700'
                        }`}
                      >
                        Ya, Hubungkan ke Database
                      </button>
                    </div>
                  </div>

                  {wizUseDb === 'yes' && (
                    <div className="space-y-3">
                      <div>
                        <label className="mb-1 block text-xs font-semibold text-gray-700">
                          Judul Tugas Database
                        </label>
                        <input
                          placeholder="Misal: Nama Karyawan"
                          value={dbTaskTitle}
                          onChange={(e) => setDbTaskTitle(e.target.value)}
                          className="w-full rounded-xl border border-gray-200 px-3 py-2 text-xs font-medium"
                        />
                      </div>
                      {renderSqlEditorBlock()}
                    </div>
                  )}
                </div>
              )}

              {wizardStep === 4 && (
                <div className="space-y-4">
                  <div className="space-y-2 rounded-2xl bg-gray-50 p-4 text-sm dark:bg-neutral-800">
                    <div>
                      <strong>Nama Bot:</strong> {wizName || '-'}
                    </div>
                    <div>
                      <strong>Koneksi Nomor WA:</strong>{' '}
                      {wizChannelIds.length > 0
                        ? wizChannelIds
                            .map((id) => channels.find((c) => c.id === id)?.name)
                            .filter(Boolean)
                            .join(', ')
                        : 'Otomatis (Router Utama)'}
                    </div>
                    <div>
                      <strong>Dokumen Pengetahuan:</strong> {wizFiles.length} file siap dipelajari
                    </div>
                    <div>
                      <strong>Integrasi Database:</strong>{' '}
                      {wizUseDb === 'yes' ? `Ya (${dbTaskTitle} — ${dbDatabase})` : 'Tidak'}
                    </div>
                  </div>
                  {wizError && (
                    <div className="rounded-xl bg-rose-50 p-3 text-xs text-rose-700">
                      {wizError}
                    </div>
                  )}
                  <button
                    type="button"
                    onClick={handleCreateBotWizard}
                    disabled={!wizName.trim() || wizSaving}
                    className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-primary py-3 text-sm font-semibold text-white hover:bg-primary-hover disabled:opacity-50"
                  >
                    {wizSaving && <Loader2 className="h-4 w-4 animate-spin" />}
                    {wizSaving ? 'Membuat Bot & Mempelajari Data...' : 'Simpan & Aktifkan Bot'}
                  </button>
                </div>
              )}
            </div>

            <div className="flex justify-between border-t border-gray-100 bg-gray-50/60 px-6 py-4 dark:border-neutral-800 dark:bg-neutral-800/40">
              <button
                type="button"
                disabled={wizardStep === 1}
                onClick={() => setWizardStep((s) => Math.max(1, s - 1))}
                className="rounded-xl border border-gray-200 bg-white px-4 py-2 text-xs font-medium text-gray-600 disabled:opacity-40"
              >
                Sebelumnya
              </button>
              {wizardStep < 4 && (
                <button
                  type="button"
                  onClick={() => setWizardStep((s) => Math.min(4, s + 1))}
                  className="rounded-xl bg-slate-900 px-4 py-2 text-xs font-semibold text-white"
                >
                  Lanjut
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* MODAL 2: Edit Bot */}
      {editingBot && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-900/60 p-4">
          <form
            onSubmit={handleSaveEditBot}
            className="flex max-h-[90vh] w-full max-w-xl flex-col overflow-hidden rounded-2xl bg-white shadow-2xl dark:bg-neutral-900"
          >
            <div className="flex items-center justify-between border-b border-gray-100 px-6 py-4 dark:border-neutral-800">
              <div>
                <h3 className="text-base font-bold text-gray-900 dark:text-white">
                  Edit Pengaturan — {editingBot.displayName || editingBot.botRole}
                </h3>
                <p className="text-xs text-gray-500">
                  Atur persona, gaya jawaban WhatsApp, batasan handover, dan model AI.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setEditingBot(null)}
                className="rounded-lg p-1.5 text-gray-400 hover:bg-gray-100"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="flex flex-wrap gap-2 border-b border-border bg-muted/40 px-6 py-2.5 text-xs font-semibold">
              {[
                { id: 'persona', label: '1. Profil & Persona' },
                { id: 'behavior', label: '2. Gaya & Batasan' },
                { id: 'guardrails', label: '3. Guardrail & Jam Kerja' },
                { id: 'model', label: '4. Model AI & API Key' },
              ].map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() =>
                    setEditTab(t.id as 'persona' | 'behavior' | 'guardrails' | 'model')
                  }
                  className={`rounded-lg px-3 py-1.5 transition ${
                    editTab === t.id
                      ? 'bg-primary text-primary-foreground'
                      : 'text-muted-foreground hover:bg-muted'
                  }`}
                >
                  {t.label}
                </button>
              ))}
            </div>

            <div className="flex-1 space-y-3.5 overflow-y-auto px-6 py-4">
              {editTab === 'persona' && (
                <>
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <div>
                      <label className="mb-1 block text-xs font-medium text-gray-700 dark:text-neutral-300">
                        Nama Bot
                      </label>
                      <input
                        required
                        value={editingBot.displayName ?? editingBot.botRole}
                        onChange={(e) =>
                          setEditingBot({ ...editingBot, displayName: e.target.value })
                        }
                        className="w-full rounded-xl border border-gray-200 px-3 py-2 text-sm dark:border-neutral-700 dark:bg-neutral-800"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-xs font-medium text-gray-700 dark:text-neutral-300">
                        Koneksi Nomor WhatsApp (Bisa Pilih Lebih dari 1)
                      </label>
                      <div className="max-h-36 space-y-1.5 overflow-y-auto rounded-xl border border-gray-200 bg-white p-2.5 dark:border-neutral-700 dark:bg-neutral-800">
                        {channels.length === 0 ? (
                          <p className="text-xs text-gray-400">
                            Belum ada nomor WA terdaftar (mengikuti Router Utama).
                          </p>
                        ) : (
                          channels.map((ch) => {
                            const currentIds =
                              editingBot.channelIds && editingBot.channelIds.length > 0
                                ? editingBot.channelIds
                                : editingBot.channelId
                                  ? [editingBot.channelId]
                                  : [];
                            const checked = currentIds.includes(ch.id);
                            return (
                              <label
                                key={ch.id}
                                className="flex cursor-pointer items-center gap-2 rounded-lg px-2 py-1 text-xs text-gray-700 hover:bg-gray-50 dark:text-neutral-200 dark:hover:bg-neutral-700/50"
                              >
                                <input
                                  type="checkbox"
                                  checked={checked}
                                  onChange={() => {
                                    const nextIds = checked
                                      ? currentIds.filter((id) => id !== ch.id)
                                      : [...currentIds, ch.id];
                                    setEditingBot({
                                      ...editingBot,
                                      channelIds: nextIds,
                                      channelId: nextIds[0] ?? null,
                                    });
                                  }}
                                  className="h-3.5 w-3.5 rounded border-gray-300 text-emerald-600"
                                />
                                <span className="font-medium">{ch.name}</span>
                                {ch.phoneNumber && (
                                  <span className="text-gray-400">({ch.phoneNumber})</span>
                                )}
                              </label>
                            );
                          })
                        )}
                      </div>
                    </div>
                  </div>

                  <div>
                    <label className="mb-1 block text-xs font-medium text-gray-700 dark:text-neutral-300">
                      Deskripsi Singkat (Catatan Tim)
                    </label>
                    <input
                      placeholder="Misal: Sales utama produk Al-Quran & paket grosir"
                      value={editingBot.description ?? ''}
                      onChange={(e) =>
                        setEditingBot({ ...editingBot, description: e.target.value })
                      }
                      className="w-full rounded-xl border border-gray-200 px-3 py-2 text-xs dark:border-neutral-700 dark:bg-neutral-800"
                    />
                  </div>

                  <div className="flex items-center justify-between rounded-xl bg-gray-50 px-3.5 py-2.5 dark:bg-neutral-800">
                    <div>
                      <span className="block text-xs font-semibold text-gray-800 dark:text-neutral-200">
                        Status Bot
                      </span>
                      <span className="text-[11px] text-gray-500">
                        Nonaktifkan sementara jika chat ingin ditangani penuh oleh admin.
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        setEditingBot({ ...editingBot, isActive: !editingBot.isActive })
                      }
                      className={`rounded-full px-3.5 py-1 text-xs font-semibold ${
                        editingBot.isActive
                          ? 'bg-primary text-white'
                          : 'bg-gray-200 text-gray-600'
                      }`}
                    >
                      {editingBot.isActive ? 'Aktif' : 'Nonaktif'}
                    </button>
                  </div>

                  <div>
                    <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2">
                      <label className="block text-xs font-medium text-gray-700 dark:text-neutral-300">
                        Karakter, Behavior &amp; Aturan Bot (Persona)
                      </label>
                      <div className="flex flex-wrap gap-1">
                        {PERSONA_PRESETS.map((preset) => (
                          <button
                            key={preset.label}
                            type="button"
                            onClick={() =>
                              setEditingBot({ ...editingBot, systemPrompt: preset.prompt })
                            }
                            className="rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-medium text-emerald-700 hover:bg-emerald-100"
                          >
                            + {preset.label}
                          </button>
                        ))}
                      </div>
                    </div>
                    <textarea
                      rows={6}
                      placeholder="Contoh: Anda adalah Jasmin (Mine), muslimah usia 20-30 tahun yang ramah, taat, bermartabat, dan Sales profesional..."
                      value={editingBot.systemPrompt}
                      onChange={(e) =>
                        setEditingBot({ ...editingBot, systemPrompt: e.target.value })
                      }
                      className="w-full rounded-xl border border-gray-200 p-3 text-xs leading-relaxed dark:border-neutral-700 dark:bg-neutral-800"
                    />
                  </div>
                </>
              )}

              {editTab === 'behavior' && (
                <div className="space-y-3.5">
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <div>
                      <label className="mb-1 block text-xs font-semibold text-gray-700 dark:text-neutral-300">
                        Panjang Jawaban WhatsApp
                      </label>
                      <select
                        value={editingBot.toolsConfig?.replyLength ?? 'normal'}
                        onChange={(e) =>
                          setEditingBot({
                            ...editingBot,
                            toolsConfig: {
                              ...editingBot.toolsConfig,
                              replyLength: e.target.value as 'short' | 'normal' | 'detailed',
                            },
                          })
                        }
                        className="w-full rounded-xl border border-gray-200 bg-white px-3 py-2 text-xs dark:border-neutral-700 dark:bg-neutral-800"
                      >
                        <option value="short">Singkat &amp; Padat (2–3 kalimat)</option>
                        <option value="normal">Normal &amp; Seimbang (Rekomendasi)</option>
                        <option value="detailed">Detail &amp; Lengkap (Poin-poin)</option>
                      </select>
                    </div>
                    <div>
                      <label className="mb-1 block text-xs font-semibold text-gray-700 dark:text-neutral-300">
                        Gaya Bahasa &amp; Emotikon
                      </label>
                      <select
                        value={editingBot.toolsConfig?.toneStyle ?? 'warm_emoji'}
                        onChange={(e) =>
                          setEditingBot({
                            ...editingBot,
                            toolsConfig: {
                              ...editingBot.toolsConfig,
                              toneStyle: e.target.value as 'warm_emoji' | 'formal' | 'casual',
                            },
                          })
                        }
                        className="w-full rounded-xl border border-gray-200 bg-white px-3 py-2 text-xs dark:border-neutral-700 dark:bg-neutral-800"
                      >
                        <option value="warm_emoji">Hangat, Sopan + Emotikon Wajar</option>
                        <option value="formal">Formal &amp; Rapi (Minim Emotikon)</option>
                        <option value="casual">Santai &amp; Akrab</option>
                      </select>
                    </div>
                  </div>

                  <div>
                    <label className="mb-1 block text-xs font-semibold text-gray-700 dark:text-neutral-300">
                      Kalimat Pengaman Jika Data Belum Ada di Katalog / Dokumen
                    </label>
                    <textarea
                      rows={3}
                      placeholder="Contoh: Mohon maaf kak, untuk produk tersebut Mine cek dulu ke tim gudang ya. Boleh ditunggu sebentar kak?"
                      value={editingBot.toolsConfig?.fallbackMessage ?? ''}
                      onChange={(e) =>
                        setEditingBot({
                          ...editingBot,
                          toolsConfig: {
                            ...editingBot.toolsConfig,
                            fallbackMessage: e.target.value,
                          },
                        })
                      }
                      className="w-full rounded-xl border border-gray-200 p-3 text-xs dark:border-neutral-700 dark:bg-neutral-800"
                    />
                  </div>

                  <div className="flex items-center justify-between rounded-xl border border-gray-200 p-3.5 dark:border-neutral-700">
                    <div>
                      <div className="text-xs font-semibold text-gray-800 dark:text-neutral-200">
                        Auto Handover ke Admin Manusia
                      </div>
                      <div className="text-[11px] text-gray-500">
                        Bot otomatis mengalihkan chat ke Admin saat pelanggan komplain berat atau minta bicara dengan CS manusia.
                      </div>
                    </div>
                    <input
                      type="checkbox"
                      checked={editingBot.toolsConfig?.autoHandover !== false}
                      onChange={(e) =>
                        setEditingBot({
                          ...editingBot,
                          toolsConfig: {
                            ...editingBot.toolsConfig,
                            autoHandover: e.target.checked,
                          },
                        })
                      }
                      className="h-4 w-4 accent-emerald-600"
                    />
                  </div>

                  <div className="grid grid-cols-1 gap-3 rounded-xl border border-indigo-100 bg-indigo-50/40 p-3.5 sm:grid-cols-2 dark:border-indigo-900/40 dark:bg-indigo-950/20">
                    <div>
                      <label className="mb-1 block text-xs font-semibold text-gray-700 dark:text-neutral-300">
                        Nama PIC / Divisi Bot (Opsional)
                      </label>
                      <input
                        value={editingBot.toolsConfig?.picName ?? ''}
                        onChange={(e) =>
                          setEditingBot({
                            ...editingBot,
                            toolsConfig: {
                              ...editingBot.toolsConfig,
                              picName: e.target.value,
                            },
                          })
                        }
                        placeholder="Misal: Tim Sales / Budi / HC"
                        className="w-full rounded-lg border border-gray-200 bg-white px-3 py-2 text-xs dark:border-neutral-700 dark:bg-neutral-800"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-xs font-semibold text-gray-700 dark:text-neutral-300">
                        Nomor WA PIC Bot Ini (Eskalasi &amp; Kontak)
                      </label>
                      <input
                        value={editingBot.toolsConfig?.picWaPhone ?? ''}
                        onChange={(e) =>
                          setEditingBot({
                            ...editingBot,
                            toolsConfig: {
                              ...editingBot.toolsConfig,
                              picWaPhone: e.target.value,
                            },
                          })
                        }
                        placeholder="Misal: 628123456789"
                        className="w-full rounded-lg border border-gray-200 bg-white px-3 py-2 text-xs dark:border-neutral-700 dark:bg-neutral-800"
                      />
                    </div>
                    <p className="text-[11px] text-slate-600 sm:col-span-2 dark:text-neutral-400">
                      Jika diisi, notifikasi eskalasi dari bot ini dikirim ke nomor PIC tersebut, dan bot akan membagikan nomor/link WA ini saat pelanggan meminta kontak langsung divisi ini.
                    </p>
                  </div>

                  <div>
                    <label className="mb-1 block text-xs font-semibold text-gray-700 dark:text-neutral-300">
                      WhatsApp Flow Order Tujuan (Opsional)
                    </label>
                    <select
                      value={editingBot.toolsConfig?.preferredFlowId ?? ''}
                      onChange={(e) =>
                        setEditingBot({
                          ...editingBot,
                          toolsConfig: {
                            ...editingBot.toolsConfig,
                            preferredFlowId: e.target.value,
                          },
                        })
                      }
                      className="w-full rounded-xl border border-gray-200 px-3 py-2 text-xs dark:border-neutral-700 dark:bg-neutral-800"
                    >
                      <option value="">Otomatis (Pilih Flow Order Aktif yang Cocok)</option>
                      {waFlows
                        .filter((f) => f.isActive)
                        .map((f) => (
                          <option key={f.id} value={f.id}>
                            {f.name}
                          </option>
                        ))}
                    </select>
                    <p className="mt-1 text-[11px] text-gray-500">
                      Jika pelanggan ingin order standar setelah ngobrol katalog, bot menggeser ke Flow ini. Jika pelanggan meminta hal khusus di luar Flow (diskon grosir/custom), bot tetap menanganinya via AI &amp; eskalasi PIC.
                    </p>
                  </div>
                </div>
              )}

              {editTab === 'guardrails' && (
                <BotGuardrailsPanel
                  toolsConfig={editingBot.toolsConfig ?? {}}
                  onChange={(nextTools: BotToolsConfig) =>
                    setEditingBot({ ...editingBot, toolsConfig: nextTools })
                  }
                />
              )}

              {editTab === 'model' && (
                <div className="space-y-3.5">
                  <div>
                    <label className="mb-1 block text-xs font-semibold text-gray-700 dark:text-neutral-300">
                      Model AI (Gemini)
                    </label>
                    <select
                      value={editingBot.modelName || 'gemini-3.5-flash-lite'}
                      onChange={(e) =>
                        setEditingBot({ ...editingBot, modelName: e.target.value })
                      }
                      className="w-full rounded-xl border border-gray-200 bg-white px-3 py-2 text-xs dark:border-neutral-700 dark:bg-neutral-800"
                    >
                      <option value="gemini-3.5-flash-lite">
                        Gemini 3.5 Flash-Lite (Cepat, Natural &amp; Hemat Kuota)
                      </option>
                      <option value="gemini-2.5-pro">
                        Gemini 2.5 Pro (Penalaran Kompleks)
                      </option>
                    </select>
                  </div>

                  <div>
                    <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2">
                      <label className="block text-xs font-semibold text-foreground">
                        Gemini API Key Khusus Bot Ini (Opsional)
                      </label>
                      {editingBot.hasApiKey && !clearEditApiKey && (
                        <span className="rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[10px] font-semibold text-emerald-700 dark:border-emerald-900/60 dark:bg-emerald-950/40 dark:text-emerald-300">
                          Tersimpan Terenkripsi ({editingBot.apiKeyMasked || ''})
                        </span>
                      )}
                      {editingBot.apiKeyInvalid && !clearEditApiKey && (
                        <span className="rounded-full border border-rose-200 bg-rose-50 px-2 py-0.5 text-[10px] font-semibold text-rose-700 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-300">
                          Key lama tidak dapat dibaca  silakan ganti
                        </span>
                      )}
                      {clearEditApiKey && (
                        <span className="rounded-full border border-amber-200 bg-amber-50 px-2 py-0.5 text-[10px] font-semibold text-amber-700">
                          Akan dihapus saat disimpan
                        </span>
                      )}
                    </div>
                    <PasswordInput
                      placeholder={
                        editingBot.hasApiKey
                          ? 'Isi key baru hanya jika ingin mengganti key tersimpan...'
                          : 'Kosongkan untuk memakai GEMINI_API_KEY utama'
                      }
                      value={editApiKey}
                      onChange={(e) => {
                        setEditApiKey(e.target.value);
                        if (e.target.value.trim()) setClearEditApiKey(false);
                      }}
                      className="w-full rounded-xl border border-border bg-background px-3 py-2 text-xs text-foreground"
                    />
                    <div className="mt-1.5 flex flex-wrap items-center justify-between gap-2">
                      <p className="text-[11px] text-muted-foreground">
                        Demi keamanan, key asli tidak pernah dikirim kembali ke browser (disimpan terenkripsi AES-256-GCM di server).
                      </p>
                      {(editingBot.hasApiKey || editingBot.apiKeyInvalid) && (
                        <button
                          type="button"
                          onClick={() => {
                            setClearEditApiKey((prev) => !prev);
                            setEditApiKey('');
                          }}
                          className="text-[11px] font-semibold text-rose-600 hover:underline dark:text-rose-400"
                        >
                          {clearEditApiKey ? 'Batalkan Hapus Key' : 'Hapus API Key Tersimpan'}
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              )}
            </div>

            <div className="flex items-center justify-between border-t border-gray-100 px-6 py-4 dark:border-neutral-800">
              {!['bot_sales', 'bot_marketing', 'bot_cs'].includes(editingBot.botRole) ? (
                <button
                  type="button"
                  onClick={() => handleDeleteBot(editingBot.botRole)}
                  className="inline-flex items-center gap-1 rounded-xl bg-rose-50 px-3 py-2 text-xs font-semibold text-rose-700 hover:bg-rose-100"
                >
                  <Trash2 className="h-3.5 w-3.5" /> Hapus Bot
                </button>
              ) : (
                <div />
              )}

              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => setEditingBot(null)}
                  className="rounded-xl border border-gray-200 px-4 py-2 text-xs font-medium text-gray-600"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={editSaving}
                  className="rounded-xl bg-primary px-4 py-2 text-xs font-semibold text-white hover:bg-primary-hover"
                >
                  {editSaving ? 'Menyimpan...' : 'Simpan Perubahan'}
                </button>
              </div>
            </div>
          </form>
        </div>
      )}

      {/* MODAL 3: Isi Otak Bot (Lihat & Tambah PDF + Koneksi DB + Tes Chat) */}
      {brainBot && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-900/60 p-4 backdrop-blur-[2px]">
          <div className="flex max-h-[90vh] w-full max-w-4xl flex-col overflow-hidden rounded-2xl bg-white shadow-2xl dark:bg-neutral-900">
            <div className="flex items-center justify-between border-b border-gray-100 px-6 py-4 dark:border-neutral-800">
              <div>
                <h2 className="text-lg font-bold text-gray-900 dark:text-white">
                  Isi Otak — {brainBot.displayName || brainBot.botRole}
                </h2>
                <p className="text-xs text-gray-500">
                  Lihat dokumen PDF, koneksi database, atau tambah pengetahuan baru untuk bot ini.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setBrainBot(null)}
                className="rounded-xl p-2 text-gray-400 hover:bg-gray-100"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="flex gap-2 border-b border-gray-100 bg-gray-50/70 px-6 py-2.5 text-xs font-semibold dark:border-neutral-800 dark:bg-neutral-800/50">
              <button
                type="button"
                onClick={() => setBrainTab('docs')}
                className={`rounded-lg px-3.5 py-1.5 ${
                  brainTab === 'docs'
                    ? 'bg-primary text-white'
                    : 'text-gray-600 hover:bg-gray-200/60 dark:text-neutral-300'
                }`}
              >
                Dokumen PDF / TXT (
                {documents.filter((d) => d.botRole === brainBot.botRole).length})
              </button>
              <button
                type="button"
                onClick={() => setBrainTab('media')}
                className={`rounded-lg px-3.5 py-1.5 ${
                  brainTab === 'media'
                    ? 'bg-primary text-white'
                    : 'text-gray-600 hover:bg-gray-200/60 dark:text-neutral-300'
                }`}
              >
                Library File &amp; Gambar (
                {
                  mediaItems.filter(
                    (m) => m.botRole === brainBot.botRole || m.botRole === 'all',
                  ).length
                }
                )
              </button>
              <button
                type="button"
                onClick={() => setBrainTab('db')}
                className={`rounded-lg px-3.5 py-1.5 ${
                  brainTab === 'db'
                    ? 'bg-primary text-white'
                    : 'text-gray-600 hover:bg-gray-200/60 dark:text-neutral-300'
                }`}
              >
                Koneksi Database (
                {
                  dbSources.filter(
                    (s) =>
                      s.dbType !== 'rest_api' &&
                      (s.botRole === brainBot.botRole || s.botRole === 'all'),
                  ).length
                }
                )
              </button>
              <button
                type="button"
                onClick={() => setBrainTab('api')}
                className={`rounded-lg px-3.5 py-1.5 ${
                  brainTab === 'api'
                    ? 'bg-primary text-white'
                    : 'text-gray-600 hover:bg-gray-200/60 dark:text-neutral-300'
                }`}
              >
                Endpoint API (
                {
                  dbSources.filter(
                    (s) =>
                      s.dbType === 'rest_api' &&
                      (s.botRole === brainBot.botRole || s.botRole === 'all'),
                  ).length
                }
                )
              </button>
              <button
                type="button"
                onClick={() => setBrainTab('test')}
                className={`rounded-lg px-3.5 py-1.5 ${
                  brainTab === 'test'
                    ? 'bg-primary text-white'
                    : 'text-gray-600 hover:bg-gray-200/60 dark:text-neutral-300'
                }`}
              >
                Simulasi Tes Chat
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-6">
              {brainTab === 'docs' && (
                <div className="space-y-4">
                  <div className="flex items-center justify-between">
                    <div className="text-sm font-semibold text-gray-900 dark:text-white">
                      Daftar Dokumen yang Dipelajari
                    </div>
                    <button
                      type="button"
                      onClick={() => setShowAddDocInBrain(!showAddDocInBrain)}
                      className="inline-flex items-center gap-1 rounded-lg bg-primary px-3 py-1.5 text-xs font-semibold text-white hover:bg-primary-hover"
                    >
                      <Plus className="h-3.5 w-3.5" />
                      {showAddDocInBrain ? 'Tutup Form' : 'Tambah Dokumen'}
                    </button>
                  </div>

                  {uploadMsg && (
                    <div className="flex items-center gap-2 rounded-xl bg-emerald-50 p-3 text-xs text-emerald-800">
                      <CheckCircle2 className="h-4 w-4 text-emerald-600" />
                      <span>{uploadMsg}</span>
                    </div>
                  )}

                  {showAddDocInBrain && (
                    <form
                      onSubmit={handleUploadDocInBrain}
                      className="space-y-3 rounded-xl border border-emerald-200 bg-emerald-50/30 p-4"
                    >
                      <label className="flex cursor-pointer flex-col items-center justify-center rounded-xl border-2 border-dashed border-gray-300 bg-white p-5 hover:border-emerald-500">
                        <Upload className="h-6 w-6 text-gray-400" />
                        <span className="mt-1.5 text-xs font-medium text-gray-700">
                          {selectedFile
                            ? selectedFile.name
                            : 'Pilih file PDF, TXT, atau Markdown'}
                        </span>
                        <input
                          type="file"
                          accept=".pdf,.txt,.md"
                          onChange={(e) => setSelectedFile(e.target.files?.[0] ?? null)}
                          className="hidden"
                        />
                      </label>
                      <button
                        type="submit"
                        disabled={!selectedFile || uploading}
                        className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-primary py-2 text-xs font-semibold text-white disabled:opacity-50"
                      >
                        {uploading && <Loader2 className="h-4 w-4 animate-spin" />}
                        {uploading ? 'Mempelajari Dokumen...' : 'Unggah & Tambahkan ke Otak Bot'}
                      </button>
                    </form>
                  )}

                  {documents.filter((d) => d.botRole === brainBot.botRole).length === 0 ? (
                    <EmptyState
                      icon={FileText}
                      title="Belum Ada Dokumen"
                      description="Tambahkan dokumen PDF/TXT agar bot ini dapat menjawab pertanyaan dari dokumen."
                      actionLabel="+ Tambah Dokumen"
                      onAction={() => setShowAddDocInBrain(true)}
                    />
                  ) : (
                    <div className="divide-y divide-gray-100 rounded-xl border border-gray-200 dark:divide-neutral-800 dark:border-neutral-800">
                      {documents
                        .filter((d) => d.botRole === brainBot.botRole)
                        .map((doc) => (
                          <div
                            key={doc.key}
                            className="flex items-center justify-between p-3.5 hover:bg-gray-50 dark:hover:bg-neutral-800/50"
                          >
                            <button
                              type="button"
                              onClick={() => setViewingDoc(doc)}
                              className="flex items-center gap-2.5 text-left"
                            >
                              <FileText className="h-4 w-4 text-emerald-600" />
                              <div>
                                <div className="text-sm font-medium text-emerald-700 hover:underline">
                                  {doc.sourceName}
                                </div>
                                <div className="text-xs text-gray-500">
                                  {doc.chunkCount} bagian siap digunakan
                                </div>
                              </div>
                            </button>
                            <div className="flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => setViewingDoc(doc)}
                                className="inline-flex items-center gap-1 rounded-lg bg-gray-100 px-2.5 py-1 text-xs font-medium text-gray-700 hover:bg-gray-200"
                              >
                                <Eye className="h-3.5 w-3.5" /> Baca
                              </button>
                              <button
                                type="button"
                                onClick={() => handleDeleteDocument(doc)}
                                className="rounded-lg p-1.5 text-gray-400 hover:bg-rose-50 hover:text-rose-600"
                              >
                                <Trash2 className="h-4 w-4" />
                              </button>
                            </div>
                          </div>
                        ))}
                      {simLoading && (
                        <div className="flex justify-start">
                          <div className="inline-flex items-center gap-1.5 rounded-xl border border-gray-200 bg-white px-3.5 py-2.5 text-xs text-gray-500 dark:border-neutral-700 dark:bg-neutral-900">
                            <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-emerald-500" />
                            <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-emerald-500 [animation-delay:120ms]" />
                            <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-emerald-500 [animation-delay:240ms]" />
                            <span className="ms-1 text-[11px]">
                              {brainBot?.displayName || brainBot?.botRole || 'Bot'} sedang mengetik...
                            </span>
                          </div>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              )}

              {brainTab === 'db' && (
                <div className="space-y-4">
                  <div className="flex items-center justify-between">
                    <div className="text-sm font-semibold text-gray-900 dark:text-white">
                      Koneksi Database &amp; Query Aktif
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setEditingDbSourceId(null);
                        if (dbType === 'rest_api') handleDbTypeChange('postgresql');
                        setShowAddDbInBrain(!showAddDbInBrain);
                      }}
                      className="inline-flex items-center gap-1 rounded-lg bg-primary px-3 py-1.5 text-xs font-semibold text-white hover:bg-primary-hover"
                    >
                      <Plus className="h-3.5 w-3.5" />
                      {showAddDbInBrain ? 'Tutup Form' : 'Tambah Koneksi DB'}
                    </button>
                  </div>

                  {showAddDbInBrain && (
                    <form
                      onSubmit={handleSaveDbInBrain}
                      className="space-y-3 rounded-xl border border-gray-200 p-4 dark:border-neutral-700"
                    >
                      <div>
                        <label className="mb-1 block text-xs font-semibold text-gray-700">
                          Judul Tugas / Query
                        </label>
                        <input
                          required
                          placeholder="Contoh: Jawab Harga Produk"
                          value={dbTaskTitle}
                          onChange={(e) => setDbTaskTitle(e.target.value)}
                          className="w-full rounded-lg border border-gray-200 px-3 py-2 text-xs font-medium"
                        />
                        <div className="mt-1.5 flex flex-wrap gap-1.5">
                          {TITLE_SUGGESTIONS.map((s) => (
                            <button
                              key={s}
                              type="button"
                              onClick={() => setDbTaskTitle(s)}
                              className="rounded-full bg-gray-100 px-2.5 py-0.5 text-[11px] text-gray-600 hover:bg-emerald-50 hover:text-emerald-700"
                            >
                              {s}
                            </button>
                          ))}
                        </div>
                      </div>
                      {renderSqlEditorBlock()}
                      <button
                        type="submit"
                        disabled={
                          (dbType === 'rest_api' ? !apiUrl.trim() : !dbDatabase || !dbHost) ||
                          dbSaving
                        }
                        className="w-full rounded-xl bg-primary py-2.5 text-xs font-semibold text-white hover:bg-primary-hover disabled:opacity-50"
                      >
                        {dbSaving ? 'Menyimpan...' : 'Simpan & Tambahkan ke Otak Bot'}
                      </button>
                    </form>
                  )}

                  {dbSources.filter(
                    (s) =>
                      s.dbType !== 'rest_api' &&
                      (s.botRole === brainBot.botRole || s.botRole === 'all'),
                  ).length === 0 ? (
                    <EmptyState
                      icon={Database}
                      title="Belum Ada Koneksi Database"
                      description="Hubungkan bot ini ke database PostgreSQL, MySQL, atau MariaDB untuk menjawab data live."
                      actionLabel="+ Tambah Koneksi DB"
                      onAction={() => {
                        setEditingDbSourceId(null);
                        if (dbType === 'rest_api') handleDbTypeChange('postgresql');
                        setShowAddDbInBrain(true);
                      }}
                    />
                  ) : (
                    <div className="space-y-2.5">
                      {dbSources
                        .filter(
                          (s) =>
                            s.dbType !== 'rest_api' &&
                            (s.botRole === brainBot.botRole || s.botRole === 'all'),
                        )
                        .map((src) => {
                          const [titlePart, subPart] = src.name.includes(' — ')
                            ? src.name.split(' — ')
                            : [src.name, null];
                          return (
                            <div
                              key={src.id}
                              className="flex items-center justify-between rounded-xl border border-gray-200 p-4 dark:border-neutral-700"
                            >
                              <div>
                                <div className="text-sm font-semibold text-gray-900 dark:text-white">
                                  {titlePart}
                                </div>
                                <div className="mt-0.5 text-xs text-gray-500">
                                  {subPart ? `${subPart} • ` : ''}
                                  <span className="uppercase">{src.dbType}</span> &bull;{' '}
                                  {src.customSql ? 'Custom SQL (JOIN)' : `Tabel: ${src.tableName}`}
                                </div>
                              </div>
                              <div className="flex items-center gap-1.5">
                                <button
                                  type="button"
                                  onClick={() => openEditDbSource(src)}
                                  className="inline-flex items-center gap-1 rounded-lg bg-gray-100 px-2.5 py-1 text-xs font-medium text-gray-700 hover:bg-gray-200"
                                >
                                  <Pencil className="h-3.5 w-3.5" /> Edit
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleDeleteDbSource(src.id)}
                                  className="rounded-lg p-1.5 text-gray-400 hover:bg-rose-50 hover:text-rose-600"
                                >
                                  <Trash2 className="h-4 w-4" />
                                </button>
                              </div>
                            </div>
                          );
                        })}
                    </div>
                  )}
                </div>
              )}

              {brainTab === 'api' && (
                <div className="space-y-4">
                  <div className="flex items-center justify-between">
                    <div>
                      <div className="text-sm font-semibold text-gray-900 dark:text-white">
                        Koneksi Endpoint API (REST / JSON)
                      </div>
                      <p className="text-xs text-gray-500">
                        Hubungkan bot langsung ke endpoint API toko, ERP, atau sistem eksternal Anda.
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setEditingDbSourceId(null);
                        handleDbTypeChange('rest_api');
                        setShowAddApiInBrain(!showAddApiInBrain);
                      }}
                      className="inline-flex items-center gap-1 rounded-lg bg-primary px-3 py-1.5 text-xs font-semibold text-white hover:bg-primary-hover"
                    >
                      <Plus className="h-3.5 w-3.5" />
                      {showAddApiInBrain ? 'Tutup Form' : 'Tambah Endpoint API'}
                    </button>
                  </div>

                  {showAddApiInBrain && (
                    <form
                      onSubmit={handleSaveDbInBrain}
                      className="space-y-3 rounded-xl border border-gray-200 p-4 dark:border-neutral-700"
                    >
                      <div>
                        <label className="mb-1 block text-xs font-semibold text-gray-700">
                          Judul Tugas API
                        </label>
                        <input
                          required
                          placeholder="Contoh: Cek Harga Produk API atau Cek Status Kiriman"
                          value={dbTaskTitle}
                          onChange={(e) => setDbTaskTitle(e.target.value)}
                          className="w-full rounded-lg border border-gray-200 px-3 py-2 text-xs font-medium"
                        />
                        <div className="mt-1.5 flex flex-wrap gap-1.5">
                          {TITLE_SUGGESTIONS.map((s) => (
                            <button
                              key={s}
                              type="button"
                              onClick={() => setDbTaskTitle(s)}
                              className="rounded-full bg-gray-100 px-2.5 py-0.5 text-[11px] text-gray-600 hover:bg-emerald-50 hover:text-emerald-700"
                            >
                              {s}
                            </button>
                          ))}
                        </div>
                      </div>
                      {renderSqlEditorBlock()}
                      <button
                        type="submit"
                        disabled={!apiUrl.trim() || dbSaving}
                        className="w-full rounded-xl bg-primary py-2.5 text-xs font-semibold text-white hover:bg-primary-hover disabled:opacity-50"
                      >
                        {dbSaving ? 'Menyimpan...' : 'Simpan Endpoint API ke Otak Bot'}
                      </button>
                    </form>
                  )}

                  {dbSources.filter(
                    (s) =>
                      s.dbType === 'rest_api' &&
                      (s.botRole === brainBot.botRole || s.botRole === 'all'),
                  ).length === 0 ? (
                    <EmptyState
                      icon={Globe}
                      title="Belum Ada Endpoint API"
                      description="Tambahkan URL Endpoint API (GET/POST JSON) agar bot bisa mengambil data produk, stok, atau status kiriman langsung dari API."
                      actionLabel="+ Tambah Endpoint API"
                      onAction={() => {
                        setEditingDbSourceId(null);
                        handleDbTypeChange('rest_api');
                        setShowAddApiInBrain(true);
                      }}
                    />
                  ) : (
                    <div className="space-y-2.5">
                      {dbSources
                        .filter(
                          (s) =>
                            s.dbType === 'rest_api' &&
                            (s.botRole === brainBot.botRole || s.botRole === 'all'),
                        )
                        .map((src) => {
                          const [titlePart, subPart] = src.name.includes(' — ')
                            ? src.name.split(' — ')
                            : [src.name, null];
                          return (
                            <div
                              key={src.id}
                              className="flex items-center justify-between rounded-xl border border-gray-200 p-4 dark:border-neutral-700"
                            >
                              <div>
                                <div className="text-sm font-semibold text-gray-900 dark:text-white">
                                  {titlePart}
                                </div>
                                <div className="mt-0.5 text-xs text-gray-500">
                                  {subPart ? `${subPart} • ` : ''}
                                  <span className="font-medium text-emerald-700">
                                    {src.connectionMeta?.apiMethod || 'GET'} JSON API
                                  </span>
                                </div>
                              </div>
                              <div className="flex items-center gap-1.5">
                                <button
                                  type="button"
                                  onClick={() => openEditDbSource(src)}
                                  className="inline-flex items-center gap-1 rounded-lg bg-gray-100 px-2.5 py-1 text-xs font-medium text-gray-700 hover:bg-gray-200"
                                >
                                  <Pencil className="h-3.5 w-3.5" /> Edit
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleDeleteDbSource(src.id)}
                                  className="rounded-lg p-1.5 text-gray-400 hover:bg-rose-50 hover:text-rose-600"
                                >
                                  <Trash2 className="h-4 w-4" />
                                </button>
                              </div>
                            </div>
                          );
                        })}
                    </div>
                  )}
                </div>
              )}

              {brainTab === 'media' && renderGalleryContent(brainBot.botRole)}

              {brainTab === 'test' && (
                <div className="space-y-4">
                  {simThread.length > 0 && (
                    <div className="max-h-72 space-y-2.5 overflow-y-auto rounded-xl border border-gray-200 bg-gray-50/70 p-3.5 dark:border-neutral-700 dark:bg-neutral-800/50">
                      {simThread.map((msg, idx) => (
                        <div
                          key={idx}
                          className={`flex ${msg.role === 'user' ? 'justify-end' : 'justify-start'}`}
                        >
                          <div
                            className={`max-w-[85%] rounded-xl px-3.5 py-2.5 text-xs leading-relaxed ${
                              msg.role === 'user'
                                ? 'bg-primary text-white'
                                : 'border border-gray-200 bg-white text-gray-800 dark:border-neutral-700 dark:bg-neutral-900 dark:text-neutral-200'
                            }`}
                          >
                            <WhatsAppText text={msg.text} />
                            {msg.attachments && msg.attachments.length > 0 && (
                              <div className="mt-2 space-y-1.5 border-t border-border pt-2">
                                {msg.attachments.map((att) => (
                                  <div
                                    key={att.id}
                                    className="flex items-center gap-2 rounded-lg bg-emerald-50 px-2.5 py-1.5 text-[11px] font-medium text-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300"
                                  >
                                    <FileText className="h-3.5 w-3.5 shrink-0" />
                                    <span>
                                      [{att.mediaType === 'image' ? 'Gambar' : 'PDF'} Terkirim]{' '}
                                      {att.title} ({att.fileName})
                                    </span>
                                  </div>
                                ))}
                              </div>
                            )}
                            {msg.role === 'model' && msg.sandboxMeta && (
                              <div className="mt-2 flex flex-wrap gap-1 border-t border-border pt-1.5 text-[10px] text-muted-foreground">
                                <span>Rule: <strong className="text-foreground">{msg.sandboxMeta.triggeredRule}</strong></span>
                                <span className="tabular-nums"> Token: {(msg.tokensUsed ?? 0).toLocaleString('id-ID')}</span>
                                {msg.sandboxMeta.strictGroundingActive && (
                                  <span className="inline-flex items-center gap-0.5 text-emerald-700 dark:text-emerald-300">
                                     <ShieldCheck className="h-2.5 w-2.5" /> Strict
                                  </span>
                                )}
                                {msg.sandboxMeta.wouldTriggerHandover && (
                                  <span className="font-semibold text-rose-600 dark:text-rose-400">
                                     Akan Handover
                                  </span>
                                )}
                              </div>
                            )}
                          </div>
                        </div>
                      ))}
                      {simLoading && (
                        <div className="flex justify-start">
                          <div className="inline-flex items-center gap-1.5 rounded-xl border border-gray-200 bg-white px-3.5 py-2.5 text-xs text-gray-500 dark:border-neutral-700 dark:bg-neutral-900">
                            <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-emerald-500" />
                            <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-emerald-500 [animation-delay:120ms]" />
                            <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-emerald-500 [animation-delay:240ms]" />
                            <span className="ms-1 text-[11px]">
                              {brainBot?.displayName || brainBot?.botRole || 'Bot'} sedang mengetik...
                            </span>
                          </div>
                        </div>
                      )}
                    </div>
                  )}

                  <label className="inline-flex items-center gap-2 text-[11px] font-medium text-muted-foreground cursor-pointer">
                    <input
                      type="checkbox"
                      checked={simOutsideHours}
                      onChange={(e) => setSimOutsideHours(e.target.checked)}
                      className="h-3.5 w-3.5 accent-primary"
                    />
                    Simulasi di luar jam kerja (uji pesan Out-of-Office)
                  </label>
                  <form onSubmit={handleSimulateInBrain} className="flex gap-2">
                    <input
                      value={simMessage}
                      onChange={(e) => setSimMessage(e.target.value)}
                      placeholder={`Chat dengan ${brainBot.displayName || brainBot.botRole} (mendukung percakapan berlanjut)...`}
                      className="flex-1 rounded-xl border border-gray-200 px-3.5 py-2.5 text-sm outline-none focus:border-emerald-500 dark:border-neutral-700 dark:bg-neutral-800"
                    />
                    <button
                      type="submit"
                      disabled={simLoading}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-primary px-4 py-2 text-sm font-semibold text-white hover:bg-primary-hover disabled:opacity-50"
                    >
                      <Send className="h-4 w-4" /> {simLoading ? '...' : 'Kirim'}
                    </button>
                    {simThread.length > 0 && (
                      <button
                        type="button"
                        onClick={() => setSimThread([])}
                        className="rounded-xl border border-gray-200 px-3 py-2 text-xs font-medium text-gray-600 hover:bg-gray-100"
                      >
                        Reset
                      </button>
                    )}
                  </form>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      <BotSessionsDrawer
        open={showSessionsDrawer}
        onOpenChange={setShowSessionsDrawer}
      />

      <BotSandboxModal
        open={showSandboxModal}
        onClose={() => setShowSandboxModal(false)}
        bots={configs}
      />

      {/* MODAL 5: Galeri Universal (Semua Bot) */}
      {showGlobalGallery && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-900/60 p-4">
          <div className="flex max-h-[88vh] w-full max-w-3xl flex-col overflow-hidden rounded-2xl bg-white shadow-2xl dark:bg-neutral-900">
            <div className="flex items-center justify-between border-b border-gray-100 px-6 py-4 dark:border-neutral-800">
              <div>
                <h3 className="text-base font-bold text-gray-900 dark:text-white">
                  Galeri Universal — Semua Bot
                </h3>
                <p className="text-xs text-gray-500">
                  Kelola katalog PDF, brosur, dan foto produk yang dapat dikirim otomatis oleh semua bot.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowGlobalGallery(false)}
                className="rounded-xl p-2 text-gray-400 hover:bg-gray-100"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <div className="flex-1 overflow-y-auto p-6">{renderGalleryContent()}</div>
          </div>
        </div>
      )}

      {/* MODAL 4: Pembaca Isi Dokumen */}
      {viewingDoc && (
        <div className="fixed inset-0 z-[102] flex items-center justify-center bg-slate-900/60 p-4">
          <div className="flex max-h-[85vh] w-full max-w-3xl flex-col rounded-2xl bg-white shadow-xl dark:bg-neutral-900">
            <div className="flex items-center justify-between border-b border-gray-100 px-6 py-4 dark:border-neutral-800">
              <div>
                <h3 className="text-base font-semibold text-gray-900 dark:text-white">
                  {viewingDoc.sourceName}
                </h3>
                <p className="mt-0.5 text-xs text-gray-500">
                  {viewingDoc.chunkCount} bagian pengetahuan
                </p>
              </div>
              <button
                type="button"
                onClick={() => setViewingDoc(null)}
                className="rounded-xl p-2 text-gray-400 hover:bg-gray-100"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <div className="flex-1 space-y-4 overflow-y-auto bg-gray-50 p-6 dark:bg-neutral-800/50">
              {viewingDoc.chunks.map((chunk, idx) => (
                <div
                  key={chunk.id}
                  className="rounded-xl border border-gray-200/80 bg-white p-4 shadow-sm dark:border-neutral-700 dark:bg-neutral-900"
                >
                  <div className="mb-1.5 text-[11px] font-semibold uppercase tracking-wide text-emerald-700">
                    Bagian #{idx + 1}
                  </div>
                  <p className="whitespace-pre-wrap text-sm leading-relaxed text-gray-800 dark:text-neutral-200">
                    {chunk.content}
                  </p>
                </div>
              ))}
            </div>
            <div className="flex justify-end border-t border-gray-100 px-6 py-3 dark:border-neutral-800">
              <button
                type="button"
                onClick={() => setViewingDoc(null)}
                className="rounded-xl bg-slate-900 px-4 py-2 text-sm font-medium text-white"
              >
                Tutup
              </button>
            </div>
          </div>
        </div>
      )}
      {/* MODAL 5: Aturan Intent & Sikap Bot (Cekat AI Style) */}
      {showIntentsModal && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-900/60 p-4 backdrop-blur-[2px]">
          <div className="flex max-h-[90vh] w-full max-w-4xl flex-col overflow-hidden rounded-2xl bg-white shadow-2xl dark:bg-neutral-900">
            <div className="flex items-center justify-between border-b border-gray-100 px-6 py-4 dark:border-neutral-800">
              <div>
                <h2 className="text-lg font-bold text-gray-900 dark:text-white">
                  Aturan Intent &amp; Sikap Bot
                </h2>
                <p className="text-xs text-gray-500">
                  Arahkan kata kunci tertentu ke bot yang tepat lengkap dengan sikap jawabnya agar
                  bot tidak pernah salah sikap.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowIntentsModal(false)}
                className="rounded-xl p-2 text-gray-400 hover:bg-gray-100"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="flex-1 space-y-5 overflow-y-auto p-6">
              <form
                onSubmit={handleCreateIntentRule}
                className="space-y-3 rounded-xl border border-gray-200 bg-gray-50 p-4 dark:border-neutral-700 dark:bg-neutral-800/50"
              >
                <div className="text-xs font-semibold uppercase tracking-wider text-gray-500">
                  Tambah Aturan Intent Baru
                </div>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                  <input
                    required
                    placeholder="Nama Intent (misal: Cek Kiriman SO)"
                    value={intentName}
                    onChange={(e) => setIntentName(e.target.value)}
                    className="rounded-lg border border-gray-200 bg-white px-3 py-2 text-xs dark:border-neutral-700 dark:bg-neutral-900"
                  />
                  <select
                    value={intentTargetRole}
                    onChange={(e) => setIntentTargetRole(e.target.value)}
                    className="rounded-lg border border-gray-200 bg-white px-3 py-2 text-xs dark:border-neutral-700 dark:bg-neutral-900"
                  >
                    {configs.map((b) => (
                      <option key={b.botRole} value={b.botRole}>
                        Arahkan ke: {b.displayName || b.botRole}
                      </option>
                    ))}
                    <option value="human">Langsung ke Admin Manusia</option>
                  </select>
                  <input
                    type="number"
                    placeholder="Prioritas (10)"
                    value={intentPriority}
                    onChange={(e) => setIntentPriority(Number(e.target.value))}
                    className="rounded-lg border border-gray-200 bg-white px-3 py-2 text-xs dark:border-neutral-700 dark:bg-neutral-900"
                  />
                </div>
                <div className="space-y-1.5">
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-4">
                    <select
                      aria-label="Mode pencocokan kata kunci"
                      value={intentMatchType}
                      onChange={(e) =>
                        setIntentMatchType(e.target.value as 'contains' | 'exact' | 'regex')
                      }
                      className="h-9 rounded-lg border border-border bg-background px-3 text-xs font-medium text-foreground focus:border-primary focus:outline-none"
                    >
                      <option value="contains">Mengandung (Contains)</option>
                      <option value="exact">Persis Sama (Exact)</option>
                      <option value="regex">Pola Regex (Aman)</option>
                    </select>
                    {intentMatchType === 'regex' ? (
                      <textarea
                        required
                        rows={2}
                        placeholder="Satu pola regex per baris (misal: ^(cek|lacak)\s+resi\b)"
                        value={intentKeywords}
                        onChange={(e) => setIntentKeywords(e.target.value)}
                        className="rounded-lg border border-border bg-background px-3 py-2 font-mono text-xs text-foreground focus:border-primary focus:outline-none sm:col-span-3"
                      />
                    ) : (
                      <input
                        required
                        placeholder={
                          intentMatchType === 'exact'
                            ? 'Kalimat persis sama, pisahkan dengan koma (misal: halo, cek poin, menu)'
                            : 'Kata kunci pemicu, pisahkan dengan koma (misal: kirim, so, resi, status pesanan)'
                        }
                        value={intentKeywords}
                        onChange={(e) => setIntentKeywords(e.target.value)}
                        className="h-9 rounded-lg border border-border bg-background px-3 text-xs text-foreground focus:border-primary focus:outline-none sm:col-span-3"
                      />
                    )}
                  </div>
                  <p className="text-[11px] text-muted-foreground">
                    {intentMatchType === 'regex'
                      ? 'Case-insensitive, 1 pola per baris (agar koma pada quantifier seperti {3,5} tetap aman). Maks. 120 karakter dan tanpa nested quantifier.'
                      : intentMatchType === 'exact'
                        ? 'Cocok hanya jika seluruh pesan pelanggan persis sama dengan salah satu kata kunci (mengabaikan huruf besar/kecil).'
                        : 'Cocok jika pesan pelanggan mengandung salah satu kata kunci di posisi mana pun.'}
                  </p>
                </div>
                <textarea
                  required
                  rows={2}
                  placeholder="Sikap & arahan jawaban bot (misal: Jawab dengan empati dan langsung sebutkan status pengiriman & nomor resinya.)"
                  value={intentAttitude}
                  onChange={(e) => setIntentAttitude(e.target.value)}
                  className="w-full rounded-lg border border-gray-200 bg-white p-3 text-xs dark:border-neutral-700 dark:bg-neutral-900"
                />
                <div>
                  <textarea
                    rows={2}
                    placeholder="Jawaban Instan Hemat Token (Opsional — 0 Token AI). Kosongkan jika ingin tetap dijawab AI. Bisa pakai: {{company_name}}, {{company_address}}, {{company_phone}}, {{company_website}}, {{customer_name}}"
                    value={intentAutoReply}
                    onChange={(e) => setIntentAutoReply(e.target.value)}
                    className="w-full rounded-lg border border-emerald-200 bg-emerald-50/40 p-3 text-xs dark:border-neutral-700 dark:bg-neutral-900"
                  />
                </div>
                <button
                  type="submit"
                  className="rounded-lg bg-primary px-4 py-2 text-xs font-semibold text-white hover:bg-primary-hover"
                >
                  + Simpan Aturan Intent
                </button>
              </form>

              <div className="space-y-2.5">
                {intentRules.length === 0 ? (
                  <p className="text-center text-xs text-gray-500">
                    Belum ada aturan intent khusus. Tambahkan aturan di atas agar routing &amp;
                    sikap bot makin akurat.
                  </p>
                ) : (
                  intentRules.map((rule) => (
                    <div
                      key={rule.id}
                      className="flex items-start justify-between gap-3 rounded-xl border border-gray-200 p-4 dark:border-neutral-700"
                    >
                      <div>
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-sm font-semibold text-gray-900 dark:text-white">
                            {rule.intentName}
                          </span>
                          <span className="rounded-full bg-indigo-50 px-2.5 py-0.5 text-[11px] font-medium text-indigo-700">
                            {rule.targetBotRole === 'human'
                              ? 'Admin Manusia'
                              : configs.find((c) => c.botRole === rule.targetBotRole)?.displayName ||
                                rule.targetBotRole}
                          </span>
                          <span
                            className={`rounded-full border px-2 py-0.5 text-[11px] font-semibold ${
                              rule.matchType === 'regex'
                                ? 'border-amber-200 bg-amber-50 text-amber-700 dark:border-amber-900/60 dark:bg-amber-950/40 dark:text-amber-300'
                                : rule.matchType === 'exact'
                                  ? 'border-sky-200 bg-sky-50 text-sky-700 dark:border-sky-900/60 dark:bg-sky-950/40 dark:text-sky-300'
                                  : 'border-border bg-muted text-muted-foreground'
                            }`}
                          >
                            {rule.matchType === 'regex'
                              ? 'Regex'
                              : rule.matchType === 'exact'
                                ? 'Exact'
                                : 'Contains'}
                          </span>
                          {rule.autoReplyTemplate && (
                            <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-semibold text-emerald-700">
                              0-Token Instan
                            </span>
                          )}
                        </div>
                        <div className="mt-1 text-xs text-gray-500 dark:text-neutral-400">
                          {rule.matchType === 'regex' ? 'Pola regex: ' : 'Kata kunci: '}
                          <span className={rule.matchType === 'regex' ? 'font-mono text-[11px]' : ''}>
                            {rule.triggerKeywords.join(rule.matchType === 'regex' ? ' | ' : ', ')}
                          </span>
                        </div>
                        <div className="mt-1 text-xs text-gray-700 dark:text-neutral-300">
                          <strong>Sikap:</strong> {rule.attitudePrompt}
                        </div>
                        {rule.autoReplyTemplate && (
                          <div className="mt-1 text-xs text-emerald-700 dark:text-emerald-400">
                            <strong>Jawaban Instan:</strong> {rule.autoReplyTemplate}
                          </div>
                        )}
                      </div>
                      <button
                        type="button"
                        onClick={() => handleDeleteIntentRule(rule.id)}
                        className="rounded-lg p-1.5 text-gray-400 hover:bg-rose-50 hover:text-rose-600"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  ))
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* MODAL: Detail Hasil Pembelajaran / Ekstrak AI untuk File Galeri */}
      {detailMediaItem && (
        <div className="fixed inset-0 z-[102] flex items-center justify-center bg-slate-900/60 p-4 backdrop-blur-[2px]">
          <div className="flex max-h-[88vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl dark:border-neutral-800 dark:bg-neutral-900">
            <div className="flex items-start justify-between gap-3 border-b border-slate-100 px-6 py-4 dark:border-neutral-800">
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <h3 className="text-base font-bold text-slate-900 dark:text-white">
                    {detailMediaItem.title}
                  </h3>
                  <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-semibold text-slate-600">
                    {detailMediaItem.mediaType === 'image' ? 'Gambar' : 'PDF'}
                  </span>
                  <span
                    className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                      detailMediaItem.isActive
                        ? 'bg-emerald-50 text-emerald-700'
                        : 'bg-gray-100 text-gray-600'
                    }`}
                  >
                    {detailMediaItem.isActive ? 'Aktif' : 'Nonaktif'}
                  </span>
                </div>
                <p className="mt-0.5 text-xs text-slate-500">
                  {detailMediaItem.fileName}
                  {detailMediaItem.fallbackUrl ? ` • Link: ${detailMediaItem.fallbackUrl}` : ''}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setDetailMediaItem(null)}
                className="rounded-xl p-1.5 text-slate-400 hover:bg-slate-100"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="flex-1 space-y-4 overflow-y-auto p-6 text-xs">
              {detailMediaItem.description && (
                <div className="rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-slate-700 dark:border-neutral-700 dark:bg-neutral-800 dark:text-neutral-200">
                  <span className="font-semibold">Keterangan: </span>
                  {detailMediaItem.description}
                </div>
              )}

              <div>
                <div className="mb-1.5 text-xs font-bold text-slate-800 dark:text-neutral-200">
                  Hasil Pembelajaran &amp; Ekstraksi AI:
                </div>
                {detailMediaItem.aiSummary ? (
                  <div className="whitespace-pre-wrap rounded-xl border border-emerald-200 bg-emerald-50/60 p-4 leading-relaxed text-emerald-950 dark:border-emerald-900/40 dark:bg-emerald-950/20 dark:text-emerald-100">
                    {detailMediaItem.aiSummary}
                  </div>
                ) : (
                  <div className="rounded-xl border border-dashed border-slate-300 p-6 text-center text-slate-500">
                    File ini belum memiliki ringkasan ekstraksi AI. Klik &quot;Pelajari Ulang&quot;
                    untuk mengekstrak isi dokumen secara multimodal.
                  </div>
                )}
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 border-t border-slate-100 px-6 py-3.5 dark:border-neutral-800">
              <button
                type="button"
                onClick={() => {
                  void handleRelearnMedia(detailMediaItem.id);
                  setDetailMediaItem(null);
                }}
                className="rounded-xl border border-slate-200 px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                Pelajari Ulang AI
              </button>
              <button
                type="button"
                onClick={() => setDetailMediaItem(null)}
                className="rounded-xl bg-primary px-4 py-2 text-xs font-semibold text-white hover:bg-primary-hover"
              >
                Tutup
              </button>
            </div>
          </div>
        </div>
      )}
    </AppShell>
  );
}