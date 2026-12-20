'use server';

import { serverApiFetch } from './inbox-server';
import type {
  ActionResult,
  AgentItem,
  ChannelOption,
  ConversationItem,
  InboxBootstrapData,
  InboxFilters,
  InternalNoteItem,
  MessageItem,
  PaginatedResponse,
  PartnerOfferItem,
  QuickReplyItem,
  TicketStatus,
} from './types';

function buildConversationsQuery(
  params: InboxFilters & { cursor?: string | null; limit?: number },
): string {
  const sp = new URLSearchParams();
  sp.set('paginated', 'true');
  sp.set('limit', String(params.limit ?? 25));

  if (params.filter && params.filter !== 'all') {
    sp.set('filter', params.filter);
  }
  if (params.cursor) {
    sp.set('cursor', params.cursor);
  }
  if (params.search?.trim()) {
    sp.set('search', params.search.trim());
  }
  if (params.ticketStatus) {
    sp.set('ticketStatus', params.ticketStatus);
  }
  if (params.channelId) {
    sp.set('channelId', params.channelId);
  }
  if (params.unreadOnly) {
    sp.set('unreadOnly', 'true');
  }
  if (params.tag?.trim()) {
    sp.set('tag', params.tag.trim());
  }
  if (params.assignedTo && params.assignedTo !== 'all') {
    sp.set('assignedTo', params.assignedTo);
  }

  return `/inbox/conversations?${sp.toString()}`;
}

export async function fetchInboxBootstrapAction(): Promise<ActionResult<InboxBootstrapData>> {
  const [convRes, usersRes, channelsRes, quickRepliesRes] = await Promise.all([
    serverApiFetch<PaginatedResponse<ConversationItem>>(
      buildConversationsQuery({ filter: 'all', limit: 25 }),
    ),
    serverApiFetch<AgentItem[]>('/users'),
    serverApiFetch<ChannelOption[]>('/channels'),
    serverApiFetch<QuickReplyItem[]>('/inbox/quick-replies'),
  ]);

  if (!convRes.ok) {
    return convRes;
  }

  const agents = usersRes.ok && Array.isArray(usersRes.data)
    ? usersRes.data.filter((u) => u.isActive !== false)
    : [];
  const channels = channelsRes.ok && Array.isArray(channelsRes.data)
    ? channelsRes.data
    : [];
  const quickReplies = quickRepliesRes.ok && Array.isArray(quickRepliesRes.data)
    ? quickRepliesRes.data
    : [];

  return {
    ok: true,
    data: {
      conversationsPage: convRes.data,
      agents,
      channels,
      quickReplies,
    },
  };
}

export async function fetchConversationsAction(
  params: InboxFilters & { cursor?: string | null; limit?: number },
): Promise<ActionResult<PaginatedResponse<ConversationItem>>> {
  return serverApiFetch<PaginatedResponse<ConversationItem>>(
    buildConversationsQuery(params),
  );
}

export async function fetchMessagesAction(
  conversationId: string,
  cursor?: string | null,
  limit = 40,
): Promise<ActionResult<PaginatedResponse<MessageItem>>> {
  if (!conversationId) {
    return { ok: false, error: 'ID percakapan tidak valid.' };
  }
  const sp = new URLSearchParams();
  sp.set('paginated', 'true');
  sp.set('limit', String(limit));
  if (cursor) sp.set('cursor', cursor);

  return serverApiFetch<PaginatedResponse<MessageItem>>(
    `/inbox/conversations/${encodeURIComponent(conversationId)}/messages?${sp.toString()}`,
  );
}

export async function sendTextMessageAction(input: {
  conversationId: string;
  text: string;
  clientMessageId: string;
}): Promise<ActionResult<MessageItem>> {
  const cleanText = input.text.trim();
  if (!cleanText) {
    return { ok: false, error: 'Isi pesan tidak boleh kosong.' };
  }
  if (cleanText.length > 4096) {
    return { ok: false, error: 'Pesan terlalu panjang (maksimal 4.096 karakter).' };
  }

  return serverApiFetch<MessageItem>(
    `/inbox/conversations/${encodeURIComponent(input.conversationId)}/messages`,
    {
      method: 'POST',
      idempotencyKey: input.clientMessageId,
      body: JSON.stringify({
        text: cleanText,
        clientMessageId: input.clientMessageId,
      }),
    },
  );
}

export async function updateTicketAction(input: {
  conversationId: string;
  ticketStatus?: TicketStatus;
  assignedAgentId?: string | null;
  assignedTeam?: string | null;
  snoozedUntil?: string | null;
}): Promise<
  ActionResult<{
    id: string;
    ticketStatus: TicketStatus;
    status: string;
    assignedAgentId: string | null;
    assignedAgentName: string | null;
    assignedTeam: string | null;
    snoozedUntil: string | null;
  }>
> {
  return serverApiFetch(
    `/inbox/conversations/${encodeURIComponent(input.conversationId)}/ticket`,
    {
      method: 'PATCH',
      body: JSON.stringify({
        ticketStatus: input.ticketStatus,
        assignedAgentId: input.assignedAgentId,
        assignedTeam: input.assignedTeam,
        snoozedUntil: input.snoozedUntil,
      }),
    },
  );
}

export async function addInternalNoteAction(input: {
  conversationId: string;
  text: string;
  mentionedUserIds?: string[];
}): Promise<ActionResult<{ note: InternalNoteItem; internalNotes: InternalNoteItem[] }>> {
  const cleanText = input.text.trim();
  if (!cleanText) {
    return { ok: false, error: 'Isi catatan internal tidak boleh kosong.' };
  }

  return serverApiFetch(
    `/inbox/conversations/${encodeURIComponent(input.conversationId)}/notes`,
    {
      method: 'POST',
      body: JSON.stringify({
        text: cleanText,
        mentionedUserIds: input.mentionedUserIds ?? [],
      }),
    },
  );
}

export async function takeoverConversationAction(
  conversationId: string,
): Promise<ActionResult<Record<string, unknown>>> {
  return serverApiFetch(
    `/inbox/conversations/${encodeURIComponent(conversationId)}/takeover`,
    { method: 'POST' },
  );
}

export async function returnToBotAction(
  conversationId: string,
  botRole = 'bot_cs',
): Promise<ActionResult<Record<string, unknown>>> {
  return serverApiFetch(
    `/inbox/conversations/${encodeURIComponent(conversationId)}/return-to-bot`,
    {
      method: 'POST',
      body: JSON.stringify({ botRole }),
    },
  );
}

export async function relayViaBotAction(
  conversationId: string,
  text: string,
): Promise<ActionResult<{ ok: boolean; replyText: string; botRole: string }>> {
  const cleanText = text.trim();
  if (!cleanText) {
    return { ok: false, error: 'Isi keputusan untuk diteruskan oleh bot wajib diisi.' };
  }

  return serverApiFetch(
    `/inbox/conversations/${encodeURIComponent(conversationId)}/relay-via-bot`,
    {
      method: 'POST',
      body: JSON.stringify({ text: cleanText }),
    },
  );
}

export async function trainBotFromChatAction(
  conversationId: string,
  botRole: string,
): Promise<ActionResult<{ ok: boolean; botRole: string; message: string }>> {
  return serverApiFetch(
    `/inbox/conversations/${encodeURIComponent(conversationId)}/train-bot`,
    {
      method: 'POST',
      body: JSON.stringify({ botRole }),
    },
  );
}

export async function createQuickReplyAction(input: {
  shortcut: string;
  title: string;
  text: string;
}): Promise<ActionResult<QuickReplyItem[]>> {
  if (!input.shortcut.trim() || !input.title.trim() || !input.text.trim()) {
    return { ok: false, error: 'Shortcut, judul, dan isi template wajib diisi.' };
  }

  return serverApiFetch<QuickReplyItem[]>('/inbox/quick-replies', {
    method: 'POST',
    body: JSON.stringify({
      shortcut: input.shortcut.trim(),
      title: input.title.trim(),
      text: input.text.trim(),
    }),
  });
}

export async function deleteQuickReplyAction(
  id: string,
): Promise<ActionResult<QuickReplyItem[]>> {
  return serverApiFetch<QuickReplyItem[]>(
    `/inbox/quick-replies/${encodeURIComponent(id)}`,
    { method: 'DELETE' },
  );
}

export async function fetchPartnerOfferAction(
  contactId: string,
): Promise<ActionResult<PartnerOfferItem | null>> {
  return serverApiFetch<PartnerOfferItem | null>(
    `/partner-offers/by-contact/${encodeURIComponent(contactId)}`,
  );
}

export async function updateContactQuickInfoAction(input: {
  conversationId: string;
  tags?: string[];
  customerNote?: string;
}): Promise<
  ActionResult<{
    contactId: string;
    contactTags: string[];
    contactMetadata: Record<string, unknown>;
  }>
> {
  return serverApiFetch(
    `/inbox/conversations/${encodeURIComponent(input.conversationId)}/contact`,
    {
      method: 'PATCH',
      body: JSON.stringify({
        tags: input.tags,
        customerNote: input.customerNote,
      }),
    },
  );
}
