export type CatalogCategory =
  | 'Semua'
  | 'Messaging'
  | 'Chat Widget'
  | 'Social Media'
  | 'Commerce'
  | 'Ads';

export type CatalogAvailability = 'native' | 'redirect' | 'roadmap';

export type OmnichannelType =
  | 'whatsapp'
  | 'web_chat'
  | 'telegram'
  | 'meta_capi'
  | 'ticket_api'
  | 'instagram'
  | 'messenger'
  | 'tokopedia'
  | 'shopee'
  | 'email';

export interface ConnectorRow {
  id: string;
  channelType: string;
  name: string;
  channelId: string | null;
  publicKey: string | null;
  config: Record<string, unknown>;
  hasWebhookSecret?: boolean;
  isActive: boolean;
  createdAt: string;
  updatedAt?: string;
}

export interface OmnichannelSummaryCounts {
  whatsappConnected: number;
  whatsappTotal: number;
  webChatActive: number;
  webChatTotal: number;
  telegramActive: number;
  telegramTotal: number;
  metaCapiConfigured: boolean;
  totalActiveChannels: number;
}

export interface OmnichannelSummary {
  connectors: ConnectorRow[];
  counts: OmnichannelSummaryCounts;
}

export interface CatalogItem {
  type: OmnichannelType;
  title: string;
  category: Exclude<CatalogCategory, 'Semua'>;
  description: string;
  availability: CatalogAvailability;
  badge?: string;
  href?: string;
  ctaLabel: string;
  roadmapNote?: string;
}

export interface TelegramTestResult {
  ok: boolean;
  botUsername?: string;
  botName?: string;
  webhookSet?: boolean;
  webhookUrl?: string | null;
  pendingUpdateCount?: number;
}
