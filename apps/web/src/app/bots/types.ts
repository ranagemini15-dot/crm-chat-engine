export interface BotToolsConfig {
  replyLength?: 'short' | 'normal' | 'detailed';
  toneStyle?: 'warm_emoji' | 'formal' | 'casual';
  fallbackMessage?: string;
  autoHandover?: boolean;
  picName?: string;
  picWaPhone?: string;
  preferredFlowId?: string;
  strictGrounding?: boolean;
  lowConfidenceHandover?: boolean;
  maxTokensPerSession?: number;
  sessionTimeoutMinutes?: number;
  outOfOfficeEnabled?: boolean;
  outOfOfficePauseBot?: boolean;
  outOfOfficeMessage?: string;
  businessHoursStart?: number;
  businessHoursEnd?: number;
  workDays?: number[];
}

export interface BotConfigItem {
  id?: string;
  botRole: string;
  displayName?: string | null;
  description?: string | null;
  channelId?: string | null;
  channelIds?: string[];
  channelName?: string | null;
  channelNames?: string[];
  isActive: boolean;
  systemPrompt: string;
  modelName: string;
  apiKey?: string | null;
  hasApiKey?: boolean;
  apiKeyMasked?: string | null;
  apiKeyInvalid?: boolean;
  toolsConfig?: BotToolsConfig;
}

export type BotSessionStatus =
  | 'active'
  | 'completed'
  | 'paused'
  | 'handover'
  | 'expired'
  | 'reset';

export interface BotSessionItem {
  id: string;
  tenantId: string;
  conversationId: string;
  contactId: string | null;
  botRole: string | null;
  flowId: string | null;
  currentNode: string | null;
  collectedVariables: Record<string, unknown>;
  stepCount: number;
  retryCount: number;
  tokensUsed: number;
  status: BotSessionStatus;
  lastInteractionAt: string;
  expiresAt: string;
}

export interface SandboxAttachment {
  id: string;
  title: string;
  mediaType: string;
  fileName: string;
  fallbackUrl: string | null;
}

export interface SandboxMeta {
  triggeredRule: string;
  matchedIntent: string | null;
  isOutsideHours: boolean;
  wouldTriggerHandover: boolean;
  strictGroundingActive: boolean;
  maxTokensPerSession: number;
  sessionTimeoutMinutes: number;
}

export interface SandboxSimResult {
  botRole: string;
  reply: string;
  attachments?: SandboxAttachment[];
  tokensUsed?: number;
  sandboxMeta?: SandboxMeta;
}

export interface ChannelOption {
  id: string;
  name: string;
  phoneNumber: string | null;
}

export interface KnowledgeChunkItem {
  id: string;
  botRole: string;
  sourceName: string;
  content: string;
  createdAt: string;
}

export interface GroupedDocument {
  key: string;
  sourceName: string;
  botRole: string;
  chunkCount: number;
  chunkIds: string[];
  chunks: Array<{ id: string; content: string }>;
  createdAt: string;
}

export interface DbColumnMapping {
  column: string;
  label: string;
  isSearchable: boolean;
  format: 'text' | 'currency';
}

export type DbSourceType = 'postgresql' | 'mysql' | 'mariadb' | 'rest_api';

export interface DbSourceItem {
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

export interface DbSourceDraftState {
  taskTitle: string;
  dbType: DbSourceType;
  apiUrl: string;
  apiMethod: 'GET' | 'POST';
  apiAuthHeaderName: string;
  apiAuthToken: string;
  apiDataPath: string;
  apiSearchParam: string;
  dbHost: string;
  dbPort: string;
  dbUser: string;
  dbPassword: string;
  dbDatabase: string;
  dbAlias: string;
  queryMode: 'sql' | 'simple';
  customSql: string;
  dbTable: string;
  dbNameCol: string;
  dbPriceCol: string;
  dbStockCol: string;
  dbDescCol: string;
  columnMappings: DbColumnMapping[];
}

export interface BotMediaItem {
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

export interface IntentRuleItem {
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

export interface WaFlowOption {
  id: string;
  name: string;
  isActive: boolean;
}
