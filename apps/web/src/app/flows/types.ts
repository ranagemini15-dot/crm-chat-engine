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
  createdAt: string;
  contactName: string | null;
  contactPhone: string | null;
}
