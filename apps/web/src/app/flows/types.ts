export type FlowStepFieldType =
  | 'text'
  | 'number'
  | 'phone'
  | 'select'
  | 'email'
  | 'date'
  | 'buttons'
  | 'list'
  | 'update_contact'
  | 'call_webhook'
  | 'assign_agent';

export type MetaFlowStatus = 'DRAFT' | 'PUBLISHED' | 'DEPRECATED' | 'THROTTLED' | 'BLOCKED';

export interface FlowStep {
  key: string;
  label: string;
  prompt: string;
  fieldType: FlowStepFieldType;
  options?: string[];
  required: boolean;
  validationHint?: string;
  maxRetries?: number;
  headerText?: string;
  buttonText?: string;
  contactField?: 'name' | 'email' | 'companyName' | 'tag';
  webhookUrl?: string;
  webhookMethod?: 'GET' | 'POST';
  assignAgentId?: string;
  assignTeam?: string;
}

export interface WaFlow {
  id: string;
  name: string;
  description: string | null;
  triggerKeywords: string[];
  botId?: string | null;
  mode: 'conversational' | 'native_cloud_flow';
  metaFlowId: string | null;
  flowJson?: Record<string, unknown> | null;
  metaStatus?: MetaFlowStatus;
  metaCategories?: string[];
  dataApiVersion?: string;
  metaValidationErrors?: Array<Record<string, unknown>>;
  metaPreviewUrl?: string | null;
  metaSyncedAt?: string | null;
  steps: FlowStep[];
  completionMessage: string;
  createDeal: boolean;
  dealTitleTemplate?: string | null;
  autoTag: string | null;
  submissionsCount: number;
  isActive: boolean;
  hasWebhookSecrets?: boolean;
  updatedAt?: string;
}

export interface FlowSubmission {
  id: string;
  answers: Record<string, string>;
  dealId: string | null;
  status?: string;
  source?: 'conversational' | 'native_nfm';
  waMessageId?: string | null;
  createdAt: string;
  contactId?: string;
  contactName: string | null;
  contactPhone: string | null;
}

export interface PaginatedFlowSubmissions {
  items: FlowSubmission[];
  nextCursor: string | null;
  hasMore: boolean;
  total: number;
}

export interface MetaFlowConfig {
  wabaId: string | null;
  phoneNumberId: string | null;
  graphApiVersion: string;
  endpointToken: string;
  hasAccessToken: boolean;
  hasAppSecret: boolean;
  hasPrivateKey: boolean;
  hasPassphrase: boolean;
  publicKeyPem: string | null;
  publicKeyUploadedAt: string | null;
  lastPingAt: string | null;
  isEnabled: boolean;
  updatedAt: string;
}

export interface MetaFlowValidationIssue {
  severity: 'error' | 'warning';
  path: string;
  message: string;
}

export interface MetaFlowValidationResult {
  valid: boolean;
  errors: MetaFlowValidationIssue[];
  warnings: MetaFlowValidationIssue[];
  screenCount: number;
  terminalScreens: string[];
}
