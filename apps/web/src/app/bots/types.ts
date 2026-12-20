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
