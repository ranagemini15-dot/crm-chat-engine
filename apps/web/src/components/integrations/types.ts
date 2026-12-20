export interface ChannelKeyItem {
  id: string;
  name: string;
  numberKey: string;
  phoneNumber?: string | null;
  engineType?: string;
  status?: string;
}

export interface ExternalLogsSummary {
  total: number;
  sent: number;
  queued: number;
  failed: number;
}

export interface ExternalLogItem {
  id: string;
  endpoint: string;
  channelId: string | null;
  channelName: string | null;
  idempotencyKey: string | null;
  status: string;
  errorMessage: string | null;
  requestPayload: Record<string, unknown>;
  responsePayload: Record<string, unknown> | null;
  createdAt: string;
  phone: string | null;
  invoiceNumber: string | null;
  canRetry: boolean;
}

export interface ExternalLogsResponse {
  summary: ExternalLogsSummary;
  items: ExternalLogItem[];
}

export type IntegrationEndpointId =
  | 'send-invoice'
  | 'send-message'
  | 'tickets'
  | 'contacts-sync';
