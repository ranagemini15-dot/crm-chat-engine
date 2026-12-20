export type WorkflowTriggerType =
  | 'message_received'
  | 'keyword_match'
  | 'first_greeting'
  | 'out_of_office'
  | 'ctwa_lead'
  | 'flow_completed'
  | 'ticket_escalated'
  | 'contact_created'
  | 'tag_added'
  | 'tag_removed'
  | 'order_created'
  | 'order_paid'
  | 'abandoned_cart'
  | 'no_reply_timeout'
  | 'loyalty_tier_upgraded'
  | 'scheduled'
  | 'webhook_trigger';

export type WorkflowActionType =
  | 'add_tag'
  | 'remove_tag'
  | 'update_contact_field'
  | 'set_ticket_priority'
  | 'assign_agent'
  | 'create_deal'
  | 'send_whatsapp'
  | 'call_webhook'
  | 'delay'
  | 'condition'
  | 'add_loyalty_points'
  | 'redeem_loyalty_points';

export type KeywordMatchType = 'contains' | 'exact' | 'regex';

export interface WorkflowAction {
  id?: string;
  label?: string;
  type: WorkflowActionType;
  config: Record<string, unknown>;
  thenActions?: WorkflowAction[];
  elseActions?: WorkflowAction[];
}

export interface WorkflowExitCondition {
  type: 'on_contact_reply' | 'on_order_paid' | 'on_tag_added' | 'on_handover' | 'on_opt_out';
  tag?: string;
}

export interface WorkflowQuietHoursSettings {
  enabled?: boolean;
  useTenantHours?: boolean;
  startHour?: number;
  endHour?: number;
  workDays?: number[];
}

export interface WorkflowSettings {
  allowReEntry?: boolean;
  reEntryCooldownMinutes?: number;
  maxExecutionsPerContact?: number;
  quietHours?: WorkflowQuietHoursSettings;
}

export interface WorkflowSummaryStats {
  totalEnrolled: number;
  activeWaiting: number;
  goalExitedCount: number;
  failedCount: number;
  conversionRatePct: number;
}

export interface AutomationWorkflow {
  id: string;
  name: string;
  description: string | null;
  triggerType: WorkflowTriggerType;
  triggerConfig: Record<string, unknown>;
  actions: WorkflowAction[];
  exitConditions?: WorkflowExitCondition[];
  settings?: WorkflowSettings;
  runsCount: number;
  activeWaitingCount?: number;
  stats?: WorkflowSummaryStats;
  lastRunAt: string | null;
  isActive: boolean;
  hasWebhookSecrets?: boolean;
  hasWebhookTriggerToken?: boolean;
  webhookTriggerToken?: string;
}

export interface WorkflowLog {
  id: string;
  status: string;
  summary: string | null;
  createdAt: string;
  contactName: string | null;
  contactPhone: string | null;
}

export interface WorkflowExecutionItem {
  id: string;
  workflowId: string;
  contactId: string;
  conversationId: string | null;
  triggerType: string;
  status:
    | 'queued'
    | 'running'
    | 'waiting'
    | 'completed'
    | 'exited'
    | 'failed'
    | 'cancelled'
    | string;
  exitReason: string | null;
  scheduledAt: string | null;
  attemptCount: number;
  executionDepth: number;
  startedAt: string;
  completedAt: string | null;
  createdAt: string;
  contactName: string | null;
  contactPhone: string | null;
}

export interface WorkflowExecutionStepItem {
  id: string;
  executionId: string;
  stepId: string;
  stepType: string;
  stepLabel: string | null;
  status: 'waiting' | 'running' | 'executed' | 'skipped' | 'failed' | 'exited' | string;
  waitReason?: string | null;
  providerMessageId?: string | null;
  scheduledAt: string | null;
  executedAt: string | null;
  durationMs: number | null;
  inputSummary: Record<string, unknown>;
  outputSummary: Record<string, unknown>;
  errorMessage: string | null;
  createdAt: string;
}

export interface WorkflowValidationIssue {
  severity: 'error' | 'warning';
  code: string;
  stepId?: string;
  message: string;
}

export interface WorkflowValidationResult {
  valid: boolean;
  errors: WorkflowValidationIssue[];
  warnings: WorkflowValidationIssue[];
}

export interface WorkflowStepFunnelItem {
  stepId: string;
  stepType: string;
  stepLabel: string;
  totalReached: number;
  executed: number;
  waiting: number;
  skipped: number;
  failed: number;
  exited: number;
}

export interface WorkflowAnalytics {
  totalEnrolled: number;
  activeWaiting: number;
  completed: number;
  goalExited: number;
  optOutExited: number;
  failed: number;
  cancelled: number;
  conversionRatePct: number;
  optOutRatePct: number;
  failureRatePct: number;
  messagesSent: number;
  messagesSkipped: number;
  messagesDeferredQuietHours: number;
  messagesDeferredThrottle: number;
  stepFunnel: WorkflowStepFunnelItem[];
}

export interface WaFlowOption {
  id: string;
  name: string;
  isActive?: boolean;
}
