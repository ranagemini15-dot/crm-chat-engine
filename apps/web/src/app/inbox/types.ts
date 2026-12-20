export type TicketStatus = 'open' | 'pending' | 'snoozed' | 'resolved';

export type DeliveryStatus = 'sending' | 'sent' | 'delivered' | 'read' | 'failed';

export type InboxQuickFilter = 'all' | 'handover' | 'ai' | 'snoozed' | 'closed';

export type AssignedToFilter = 'all' | 'me' | 'unassigned';

export const TEAM_OPTIONS = [
  'Umum',
  'Sales',
  'Customer Service',
  'Finance',
  'Operasional',
] as const;

export interface ActionSuccess<T> {
  ok: true;
  data: T;
}

export interface ActionFailure {
  ok: false;
  error: string;
  unauthorized?: boolean;
}

export type ActionResult<T> = ActionSuccess<T> | ActionFailure;

export interface PaginatedResponse<T> {
  items: T[];
  nextCursor: string | null;
  hasMore: boolean;
}

export interface InternalNoteItem {
  id: string;
  authorId?: string;
  authorName: string;
  text: string;
  mentionedUserIds?: string[];
  createdAt: string;
}

export interface ContactMetadata {
  customerNote?: string;
  aiAnalysis?: {
    interestLevel: 'high' | 'medium' | 'low';
    sentiment: string;
    behaviorSummary: string;
    lastAnalyzedAt?: string;
  };
  [key: string]: unknown;
}

export interface ConversationItem {
  id: string;
  contactId: string;
  contactName: string | null;
  contactPhone: string;
  contactTags: string[];
  contactMetadata?: ContactMetadata;
  leadScore: number;
  optInBroadcast: boolean;
  loyaltyPoints?: number;
  loyaltyTier?: string;
  loyaltyLifetimePoints?: number;
  loyaltyTotalSpend?: number;
  followUpStatus?: string;
  followUpDueAt?: string | null;
  snoozedUntil?: string | null;
  channelId: string;
  channelName: string;
  channelPhone?: string | null;
  channelEngineType?: string | null;
  channelStatus?: string | null;
  activeHandler: string;
  handoverReason: string | null;
  assignedAgentId?: string | null;
  assignedAgentName?: string | null;
  assignedTeam?: string | null;
  ticketStatus?: TicketStatus;
  ticketSubject?: string | null;
  internalNotes?: InternalNoteItem[];
  unreadCount: number;
  status: string;
  lastMessageAt: string | null;
  lastMessagePreview?: string;
  createdAt?: string;
}

export interface RetryPayload {
  kind: 'text' | 'media';
  text?: string;
  file?: File;
  caption?: string;
}

export interface MessageItem {
  id: string;
  conversationId: string;
  direction: 'inbound' | 'outbound';
  senderType: string;
  messageType?: 'image' | 'audio' | 'document' | 'text' | string;
  mediaUrl?: string | null;
  content: string | null;
  status?: DeliveryStatus | string;
  clientMessageId?: string;
  localError?: string;
  retryPayload?: RetryPayload;
  createdAt: string;
}

export interface AgentItem {
  id: string;
  fullName: string;
  email?: string;
  role?: string;
  isActive?: boolean;
}

export interface ChannelOption {
  id: string;
  name: string;
  phoneNumber?: string | null;
  engineType?: string;
  status?: string;
}

export interface QuickReplyItem {
  id: string;
  shortcut: string;
  title: string;
  text: string;
}

export interface PartnerOfferItem {
  id: string;
  offerType: string;
  agingStatus: string;
  reasoningSummary: string | null;
  suggestedMessage: string | null;
  recommendedSkus: Array<{
    productCode: string;
    productName: string;
    qtyAvailable: number;
    basePrice: number;
  }>;
}

export interface AgentViewer {
  userId: string;
  fullName: string;
  isTyping: boolean;
}

export interface InboxFilters {
  filter: InboxQuickFilter;
  search?: string;
  ticketStatus?: '' | TicketStatus;
  channelId?: string;
  unreadOnly?: boolean;
  tag?: string;
  assignedTo?: AssignedToFilter;
}

export interface InboxBootstrapData {
  conversationsPage: PaginatedResponse<ConversationItem>;
  agents: AgentItem[];
  channels: ChannelOption[];
  quickReplies: QuickReplyItem[];
}

export function resolveInboxMediaUrl(raw?: string | null): string | null {
  if (!raw) return null;
  if (raw.startsWith('blob:') || raw.startsWith('data:') || raw.startsWith('http://') || raw.startsWith('https://')) {
    return raw;
  }
  const prefix = '/inbox/media/';
  if (raw.startsWith(prefix)) {
    const fileName = raw.slice(prefix.length);
    return `/api/inbox/media/${encodeURIComponent(fileName)}`;
  }
  if (raw.startsWith('/api/inbox/media/')) {
    return raw;
  }
  return raw;
}

export function detectMediaCategoryFromUrl(url?: string | null, messageType?: string): 'image' | 'audio' | 'document' {
  if (messageType === 'image' || messageType === 'audio' || messageType === 'document') {
    return messageType;
  }
  const lower = (url ?? '').toLowerCase();
  if (/\.(jpe?g|png|webp|gif)(\?|$)/.test(lower)) return 'image';
  if (/\.(ogg|mp3|m4a|mp4|webm|wav|aac)(\?|$)/.test(lower)) return 'audio';
  return 'document';
}

export function formatRelativeTime(iso?: string | null): string {
  if (!iso) return '';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  const diffMs = Date.now() - date.getTime();
  const diffMin = Math.floor(diffMs / 60000);
  if (diffMin < 1) return 'Baru saja';
  if (diffMin < 60) return `${diffMin}m`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}j`;
  return date.toLocaleDateString('id-ID', { day: '2-digit', month: 'short' });
}

export function formatClockTime(iso?: string | null): string {
  if (!iso) return '';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' });
}
