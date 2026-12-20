'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { io, type Socket } from 'socket.io-client';
import { Plus, Zap } from 'lucide-react';
import { API_BASE_URL, ensureServerSessionSynced, getAuthToken, getStoredUser } from '@/lib/api';
import { useUiFeedback } from '@/components/UiFeedback';
import {
  addInternalNoteAction,
  createQuickReplyAction,
  deleteQuickReplyAction,
  fetchConversationsAction,
  fetchInboxBootstrapAction,
  fetchMessagesAction,
  fetchPartnerOfferAction,
  relayViaBotAction,
  returnToBotAction,
  sendTextMessageAction,
  takeoverConversationAction,
  trainBotFromChatAction,
  updateContactQuickInfoAction,
  updateTicketAction,
} from '../actions';
import { ChatComposer, type ComposerTab } from './ChatComposer';
import { ChatTimeline } from './ChatTimeline';
import { ConversationList } from './ConversationList';
import { CustomerPanel } from './CustomerPanel';
import type {
  ActionResult,
  AgentItem,
  AgentViewer,
  ChannelOption,
  ConversationItem,
  InboxFilters,
  InternalNoteItem,
  MessageItem,
  PartnerOfferItem,
  QuickReplyItem,
  TicketStatus,
} from '../types';

function makeClientMessageId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `msg_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
}

function sortConversationsByRecent(list: ConversationItem[]): ConversationItem[] {
  return [...list].sort((a, b) => {
    const ta = new Date(a.lastMessageAt ?? a.createdAt ?? 0).getTime();
    const tb = new Date(b.lastMessageAt ?? b.createdAt ?? 0).getTime();
    return tb - ta;
  });
}

async function runWithSessionRetry<T>(
  fn: () => Promise<ActionResult<T>>,
): Promise<ActionResult<T>> {
  const first = await fn();
  if (!first.ok && first.unauthorized && getAuthToken()) {
    await ensureServerSessionSynced();
    return fn();
  }
  return first;
}

export function InboxWorkspace() {
  const { alertDialog, toast } = useUiFeedback();

  const currentUser = useMemo(() => getStoredUser(), []);
  const currentUserId = currentUser?.id;

  const [filters, setFilters] = useState<InboxFilters>({
    filter: 'all',
    search: '',
    ticketStatus: '',
    channelId: '',
    unreadOnly: false,
    tag: '',
    assignedTo: 'all',
  });
  const [botRoleFilter, setBotRoleFilter] = useState('');
  const [botNameFilter, setBotNameFilter] = useState('');
  const [channelIdsFilter, setChannelIdsFilter] = useState<string[]>([]);
  const [targetContactId, setTargetContactId] = useState<string | null>(null);

  const [conversations, setConversations] = useState<ConversationItem[]>([]);
  const [convCursor, setConvCursor] = useState<string | null>(null);
  const [convHasMore, setConvHasMore] = useState(false);
  const [loadingConvs, setLoadingConvs] = useState(true);
  const [loadingMoreConvs, setLoadingMoreConvs] = useState(false);

  const [selected, setSelected] = useState<ConversationItem | null>(null);
  const [messages, setMessages] = useState<MessageItem[]>([]);
  const [msgCursor, setMsgCursor] = useState<string | null>(null);
  const [msgHasMore, setMsgHasMore] = useState(false);
  const [loadingMessages, setLoadingMessages] = useState(false);
  const [loadingOlderMessages, setLoadingOlderMessages] = useState(false);

  const [agents, setAgents] = useState<AgentItem[]>([]);
  const [channels, setChannels] = useState<ChannelOption[]>([]);
  const [quickReplies, setQuickReplies] = useState<QuickReplyItem[]>([]);
  const [partnerOffer, setPartnerOffer] = useState<PartnerOfferItem | null>(null);

  const [composerTab, setComposerTab] = useState<ComposerTab>('reply');
  const [replyText, setReplyText] = useState('');
  const [relaying, setRelaying] = useState(false);
  const [showCustomerPanel, setShowCustomerPanel] = useState(true);
  const [trainNotice, setTrainNotice] = useState('');
  const [presenceMap, setPresenceMap] = useState<Record<string, AgentViewer[]>>({});

  // Empty-state Quick Reply form
  const [showEmptyAddQr, setShowEmptyAddQr] = useState(false);
  const [emptyQrShortcut, setEmptyQrShortcut] = useState('');
  const [emptyQrTitle, setEmptyQrTitle] = useState('');
  const [emptyQrText, setEmptyQrText] = useState('');

  const socketRef = useRef<Socket | null>(null);
  const selectedRef = useRef<ConversationItem | null>(null);
  const filtersRef = useRef<InboxFilters>(filters);
  const bootstrappedRef = useRef(false);
  const joinedConvIdRef = useRef<string | null>(null);

  selectedRef.current = selected;
  filtersRef.current = filters;

  const handleActionError = useCallback(
    async (res: { error: string; unauthorized?: boolean }, title = 'Terjadi Kendala') => {
      if (res.unauthorized) {
        toast(res.error, 'error');
        return;
      }
      await alertDialog({ title, message: res.error, variant: 'error' });
    },
    [alertDialog, toast],
  );

  // Load conversations helper
  const loadConversations = useCallback(
    async (activeFilters: InboxFilters, opts?: { cursor?: string | null; append?: boolean }) => {
      if (opts?.append) {
        setLoadingMoreConvs(true);
      } else {
        setLoadingConvs(true);
      }

      try {
        const res = await runWithSessionRetry(() =>
          fetchConversationsAction({
            ...activeFilters,
            cursor: opts?.cursor ?? null,
            limit: 25,
          }),
        );

        if (!res.ok) {
          toast(res.error, 'error');
          return;
        }

        const page = res.data;
        setConvCursor(page.nextCursor);
        setConvHasMore(page.hasMore);

        if (opts?.append) {
          setConversations((prev) => {
            const seen = new Set(prev.map((c) => c.id));
            return [...prev, ...page.items.filter((item) => !seen.has(item.id))];
          });
        } else {
          setConversations(page.items);
        }
      } finally {
        setLoadingConvs(false);
        setLoadingMoreConvs(false);
      }
    },
    [toast],
  );

  // Bootstrap once on mount
  useEffect(() => {
    let active = true;

    if (typeof window !== 'undefined') {
      const sp = new URLSearchParams(window.location.search);
      const bRole = sp.get('botRole') ?? '';
      const bName = sp.get('botName') ?? '';
      const chIds = (sp.get('channelIds') ?? '')
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
      if (bRole) setBotRoleFilter(bRole);
      if (bName) setBotNameFilter(bName);
      if (chIds.length > 0) setChannelIdsFilter(chIds);

      const advisorContactId = sp.get('contactId');
      if (advisorContactId) setTargetContactId(advisorContactId);

      const rawInboxDraft = sessionStorage.getItem('crm_advisor_inbox_draft');
      if (rawInboxDraft) {
        try {
          const parsed = JSON.parse(rawInboxDraft) as {
            contactId?: string;
            draftMessage?: string;
          };
          if (parsed.contactId && !advisorContactId) {
            setTargetContactId(parsed.contactId);
          }
          if (parsed.draftMessage) {
            setReplyText(parsed.draftMessage);
            setComposerTab('reply');
          }
        } catch {
          // ignore invalid draft
        } finally {
          sessionStorage.removeItem('crm_advisor_inbox_draft');
        }
      }
    }

    void (async () => {
      await ensureServerSessionSynced();
      const res = await runWithSessionRetry(() => fetchInboxBootstrapAction());
      if (!active) return;

      if (!res.ok) {
        setLoadingConvs(false);
        toast(res.error, 'error');
        return;
      }

      const { conversationsPage, agents: agentList, channels: chList, quickReplies: qrList } =
        res.data;
      setAgents(agentList);
      setChannels(chList);
      setQuickReplies(qrList);
      setConversations(conversationsPage.items);
      setConvCursor(conversationsPage.nextCursor);
      setConvHasMore(conversationsPage.hasMore);
      setLoadingConvs(false);
      bootstrappedRef.current = true;

      if (conversationsPage.items.length > 0) {
        setSelected((prev) => prev ?? conversationsPage.items[0]);
      }
    })();

    return () => {
      active = false;
    };
  }, [toast]);

  // Focus conversation coming from AI Advisor deep-link
  useEffect(() => {
    if (!targetContactId || conversations.length === 0) return;
    const matched = conversations.find((c) => c.contactId === targetContactId);
    if (matched) {
      setSelected(matched);
      setTargetContactId(null);
    }
  }, [targetContactId, conversations]);

  // Reload conversations whenever filters change after initial bootstrap
  useEffect(() => {
    if (!bootstrappedRef.current) return;
    void loadConversations(filters);
  }, [filters, loadConversations]);

  // Load initial messages & partner offer when selected conversation changes
  const selectedId = selected?.id ?? null;
  const selectedContactId = selected?.contactId ?? null;

  useEffect(() => {
    if (!selectedId) {
      setMessages([]);
      setMsgCursor(null);
      setMsgHasMore(false);
      setPartnerOffer(null);
      return;
    }

    let cancelled = false;
    setLoadingMessages(true);
    setMessages([]);
    setMsgCursor(null);
    setMsgHasMore(false);

    // Clear unread badge locally for instant UX
    setConversations((prev) =>
      prev.map((c) => (c.id === selectedId ? { ...c, unreadCount: 0 } : c)),
    );

    void (async () => {
      const [msgRes, offerRes] = await Promise.all([
        runWithSessionRetry(() => fetchMessagesAction(selectedId, null, 40)),
        selectedContactId
          ? runWithSessionRetry(() => fetchPartnerOfferAction(selectedContactId))
          : Promise.resolve({ ok: true as const, data: null }),
      ]);
      if (cancelled) return;

      if (msgRes.ok) {
        setMessages(msgRes.data.items);
        setMsgCursor(msgRes.data.nextCursor);
        setMsgHasMore(msgRes.data.hasMore);
      } else {
        toast(msgRes.error, 'error');
      }

      if (offerRes.ok) {
        setPartnerOffer(offerRes.data ?? null);
      } else {
        setPartnerOffer(null);
      }
      setLoadingMessages(false);
    })();

    return () => {
      cancelled = true;
    };
  }, [selectedId, selectedContactId, toast]);

  // Persistent WebSocket connection (never tears down on chat/filter switch!)
  useEffect(() => {
    const token = getAuthToken();
    if (!token) return;

    const wsUrl = API_BASE_URL.replace(/\/api\/v1$/, '');
    const socket = io(`${wsUrl}/inbox`, {
      auth: { token },
      reconnection: true,
      reconnectionAttempts: 10,
      reconnectionDelay: 1500,
    });
    socketRef.current = socket;

    socket.on('connect', () => {
      if (selectedRef.current?.id) {
        socket.emit('conversation:join', { conversationId: selectedRef.current.id });
        joinedConvIdRef.current = selectedRef.current.id;
      }
    });

    socket.on(
      'message:new',
      (evt: { conversationId: string; message: MessageItem; clientMessageId?: string }) => {
        const incomingMsg = evt.message;
        const incomingClientId = evt.clientMessageId ?? incomingMsg.clientMessageId;

        if (selectedRef.current?.id === evt.conversationId) {
          setMessages((prev) => {
            const matchIdx = prev.findIndex(
              (m) =>
                m.id === incomingMsg.id ||
                (incomingClientId &&
                  (m.clientMessageId === incomingClientId || m.id === incomingClientId)),
            );
            if (matchIdx >= 0) {
              const next = [...prev];
              const existingUrl = next[matchIdx].mediaUrl;
              if (existingUrl && existingUrl.startsWith('blob:')) {
                URL.revokeObjectURL(existingUrl);
              }
              next[matchIdx] = {
                ...incomingMsg,
                clientMessageId: incomingClientId,
                localError: undefined,
                retryPayload: undefined,
              };
              return next;
            }
            return [...prev, incomingMsg];
          });
        }

        // Surgical update in conversation list without full refetch
        setConversations((prev) => {
          const idx = prev.findIndex((c) => c.id === evt.conversationId);
          if (idx < 0) {
            void loadConversations(filtersRef.current);
            return prev;
          }
          const target = prev[idx];
          const isCurrent = selectedRef.current?.id === evt.conversationId;
          const preview =
            incomingMsg.content?.trim() ||
            (incomingMsg.mediaUrl ? '[Lampiran Media]' : target.lastMessagePreview);
          const updated: ConversationItem = {
            ...target,
            lastMessageAt: incomingMsg.createdAt || new Date().toISOString(),
            lastMessagePreview: preview,
            unreadCount:
              isCurrent || incomingMsg.direction === 'outbound'
                ? target.unreadCount
                : (target.unreadCount || 0) + 1,
          };
          const nextList = [...prev];
          nextList[idx] = updated;
          return sortConversationsByRecent(nextList);
        });
      },
    );

    socket.on(
      'message:status',
      (evt: { conversationId: string; messageId: string; status: string }) => {
        if (selectedRef.current?.id !== evt.conversationId) return;
        setMessages((prev) =>
          prev.map((m) => (m.id === evt.messageId ? { ...m, status: evt.status } : m)),
        );
      },
    );

    socket.on(
      'presence:update',
      (evt: { conversationId: string; viewers: AgentViewer[] }) => {
        setPresenceMap((prev) => ({
          ...prev,
          [evt.conversationId]: evt.viewers ?? [],
        }));
      },
    );

    socket.on(
      'conversation:updated',
      (evt: {
        conversationId: string;
        ticketStatus?: TicketStatus;
        status?: string;
        assignedAgentId?: string | null;
        assignedAgentName?: string | null;
        assignedTeam?: string | null;
        snoozedUntil?: string | null;
        contactTags?: string[];
        customerNote?: string;
      }) => {
        const patchConv = (c: ConversationItem): ConversationItem => {
          if (c.id !== evt.conversationId) return c;
          return {
            ...c,
            ...(evt.ticketStatus !== undefined ? { ticketStatus: evt.ticketStatus } : {}),
            ...(evt.status !== undefined ? { status: evt.status } : {}),
            ...(evt.assignedAgentId !== undefined
              ? { assignedAgentId: evt.assignedAgentId }
              : {}),
            ...(evt.assignedAgentName !== undefined
              ? { assignedAgentName: evt.assignedAgentName }
              : {}),
            ...(evt.assignedTeam !== undefined ? { assignedTeam: evt.assignedTeam } : {}),
            ...(evt.snoozedUntil !== undefined ? { snoozedUntil: evt.snoozedUntil } : {}),
            ...(evt.contactTags !== undefined ? { contactTags: evt.contactTags } : {}),
            ...(evt.customerNote !== undefined
              ? {
                  contactMetadata: {
                    ...(c.contactMetadata ?? {}),
                    customerNote: evt.customerNote,
                  },
                }
              : {}),
          };
        };
        setConversations((prev) => prev.map(patchConv));
        setSelected((prev) => (prev ? patchConv(prev) : prev));
      },
    );

    socket.on(
      'conversation:note_added',
      (evt: { conversationId: string; internalNotes: InternalNoteItem[] }) => {
        setConversations((prev) =>
          prev.map((c) =>
            c.id === evt.conversationId ? { ...c, internalNotes: evt.internalNotes } : c,
          ),
        );
        setSelected((prev) =>
          prev && prev.id === evt.conversationId
            ? { ...prev, internalNotes: evt.internalNotes }
            : prev,
        );
      },
    );

    socket.on(
      'mention:notify',
      (evt: {
        conversationId: string;
        note: InternalNoteItem;
        mentionedUserIds: string[];
      }) => {
        if (currentUserId && evt.mentionedUserIds.includes(currentUserId)) {
          toast(`${evt.note.authorName} menyebut Anda di catatan internal.`, 'info');
        }
      },
    );

    socket.on('handover:requested', () => {
      toast('Ada percakapan baru yang membutuhkan bantuan Admin!', 'info');
      void loadConversations(filtersRef.current);
    });

    return () => {
      socket.disconnect();
      socketRef.current = null;
      joinedConvIdRef.current = null;
    };
  }, [currentUserId, loadConversations, toast]);

  // Join / leave presence rooms when active conversation changes
  useEffect(() => {
    const socket = socketRef.current;
    const prevId = joinedConvIdRef.current;
    if (socket?.connected && prevId && prevId !== selectedId) {
      socket.emit('conversation:leave', { conversationId: prevId });
      socket.emit('typing:stop', { conversationId: prevId });
    }
    if (socket?.connected && selectedId && prevId !== selectedId) {
      socket.emit('conversation:join', { conversationId: selectedId });
      joinedConvIdRef.current = selectedId;
    } else if (!selectedId) {
      joinedConvIdRef.current = null;
    }
  }, [selectedId]);

  const handleFiltersChange = useCallback((patch: Partial<InboxFilters>) => {
    setFilters((prev) => ({ ...prev, ...patch }));
  }, []);

  const handleLoadMoreConversations = useCallback(() => {
    if (!convHasMore || !convCursor || loadingMoreConvs) return;
    void loadConversations(filtersRef.current, { cursor: convCursor, append: true });
  }, [convHasMore, convCursor, loadingMoreConvs, loadConversations]);

  const handleLoadOlderMessages = useCallback(async () => {
    const activeId = selectedRef.current?.id;
    if (!activeId || !msgHasMore || !msgCursor || loadingOlderMessages) return;

    setLoadingOlderMessages(true);
    try {
      const res = await runWithSessionRetry(() =>
        fetchMessagesAction(activeId, msgCursor, 40),
      );
      if (!res.ok) {
        toast(res.error, 'error');
        return;
      }
      if (selectedRef.current?.id !== activeId) return;

      setMsgCursor(res.data.nextCursor);
      setMsgHasMore(res.data.hasMore);
      setMessages((prev) => {
        const seen = new Set(prev.map((m) => m.id));
        const older = res.data.items.filter((m) => !seen.has(m.id));
        return [...older, ...prev];
      });
    } finally {
      setLoadingOlderMessages(false);
    }
  }, [msgHasMore, msgCursor, loadingOlderMessages, toast]);

  const executeTextSend = useCallback(
    async (convId: string, text: string, clientMessageId: string) => {
      const res = await runWithSessionRetry(() =>
        sendTextMessageAction({ conversationId: convId, text, clientMessageId }),
      );

      if (!res.ok) {
        setMessages((prev) =>
          prev.map((m) =>
            m.clientMessageId === clientMessageId || m.id === clientMessageId
              ? { ...m, status: 'failed', localError: res.error }
              : m,
          ),
        );
        return;
      }

      const saved = res.data;
      setMessages((prev) => {
        const alreadySaved = prev.some((m) => m.id === saved.id);
        if (alreadySaved) {
          return prev.filter(
            (m) => m.id === saved.id || m.clientMessageId !== clientMessageId,
          );
        }
        return prev.map((m) =>
          m.clientMessageId === clientMessageId || m.id === clientMessageId
            ? { ...saved, clientMessageId, localError: undefined, retryPayload: undefined }
            : m,
        );
      });
      setConversations((prev) =>
        sortConversationsByRecent(
          prev.map((c) =>
            c.id === convId
              ? { ...c, lastMessageAt: saved.createdAt, lastMessagePreview: text }
              : c,
          ),
        ),
      );
    },
    [],
  );

  const executeMediaSend = useCallback(
    async (
      convId: string,
      file: File,
      caption: string,
      clientMessageId: string,
      previewUrl: string | null,
    ) => {
      try {
        const upload = async () => {
          const form = new FormData();
          form.append('conversationId', convId);
          form.append('file', file);
          if (caption) form.append('caption', caption);
          form.append('clientMessageId', clientMessageId);
          const response = await fetch('/api/inbox/media/upload', {
            method: 'POST',
            body: form,
          });
          const body = (await response.json().catch(() => ({}))) as ActionResult<MessageItem>;
          return body;
        };

        let result = await upload();
        if (!result.ok && result.unauthorized && getAuthToken()) {
          await ensureServerSessionSynced();
          result = await upload();
        }

        if (!result.ok) {
          setMessages((prev) =>
            prev.map((m) =>
              m.clientMessageId === clientMessageId || m.id === clientMessageId
                ? { ...m, status: 'failed', localError: result.error || 'Gagal mengirim lampiran.' }
                : m,
            ),
          );
          return;
        }

        const saved = result.data;
        if (previewUrl) URL.revokeObjectURL(previewUrl);

        setMessages((prev) => {
          const alreadySaved = prev.some((m) => m.id === saved.id);
          if (alreadySaved) {
            return prev.filter(
              (m) => m.id === saved.id || m.clientMessageId !== clientMessageId,
            );
          }
          return prev.map((m) =>
            m.clientMessageId === clientMessageId || m.id === clientMessageId
              ? { ...saved, clientMessageId, localError: undefined, retryPayload: undefined }
              : m,
          );
        });
      } catch {
        setMessages((prev) =>
          prev.map((m) =>
            m.clientMessageId === clientMessageId || m.id === clientMessageId
              ? { ...m, status: 'failed', localError: 'Koneksi terputus saat mengunggah file.' }
              : m,
          ),
        );
      }
    },
    [],
  );

  const handleSendReply = useCallback(
    (text: string) => {
      const active = selectedRef.current;
      if (!active) return;

      const clientMessageId = makeClientMessageId();
      const optimistic: MessageItem = {
        id: clientMessageId,
        clientMessageId,
        conversationId: active.id,
        direction: 'outbound',
        senderType: 'human',
        messageType: 'text',
        content: text,
        status: 'sending',
        retryPayload: { kind: 'text', text },
        createdAt: new Date().toISOString(),
      };
      setMessages((prev) => [...prev, optimistic]);
      void executeTextSend(active.id, text, clientMessageId);
    },
    [executeTextSend],
  );

  const handleSendMedia = useCallback(
    (file: File, caption: string) => {
      const active = selectedRef.current;
      if (!active) return;

      const clientMessageId = makeClientMessageId();
      const isImage = file.type.startsWith('image/');
      const isAudio = file.type.startsWith('audio/');
      const previewUrl = isImage || isAudio ? URL.createObjectURL(file) : null;
      const displayCaption = caption || (isAudio ? '[Voice Note]' : file.name);

      const optimistic: MessageItem = {
        id: clientMessageId,
        clientMessageId,
        conversationId: active.id,
        direction: 'outbound',
        senderType: 'human',
        messageType: isImage ? 'image' : isAudio ? 'audio' : 'document',
        mediaUrl: previewUrl,
        content: displayCaption,
        status: 'sending',
        retryPayload: { kind: 'media', file, caption: displayCaption },
        createdAt: new Date().toISOString(),
      };
      setMessages((prev) => [...prev, optimistic]);
      void executeMediaSend(active.id, file, displayCaption, clientMessageId, previewUrl);
    },
    [executeMediaSend],
  );

  const handleRetryMessage = useCallback(
    (msg: MessageItem) => {
      if (!msg.retryPayload) return;
      const clientMessageId = msg.clientMessageId || msg.id;

      setMessages((prev) =>
        prev.map((m) =>
          m.id === msg.id ? { ...m, status: 'sending', localError: undefined } : m,
        ),
      );

      if (msg.retryPayload.kind === 'text' && msg.retryPayload.text) {
        void executeTextSend(msg.conversationId, msg.retryPayload.text, clientMessageId);
      } else if (msg.retryPayload.kind === 'media' && msg.retryPayload.file) {
        void executeMediaSend(
          msg.conversationId,
          msg.retryPayload.file,
          msg.retryPayload.caption || '',
          clientMessageId,
          msg.mediaUrl?.startsWith('blob:') ? msg.mediaUrl : null,
        );
      }
    },
    [executeTextSend, executeMediaSend],
  );

  const handleRemoveFailedMessage = useCallback((msgId: string) => {
    setMessages((prev) => {
      const target = prev.find((m) => m.id === msgId);
      if (target?.mediaUrl?.startsWith('blob:')) {
        URL.revokeObjectURL(target.mediaUrl);
      }
      return prev.filter((m) => m.id !== msgId);
    });
  }, []);

  const handleUpdateTicket = useCallback(
    async (patch: {
      ticketStatus?: TicketStatus;
      assignedAgentId?: string | null;
      assignedTeam?: string | null;
      snoozedUntil?: string | null;
    }) => {
      const active = selectedRef.current;
      if (!active) return;

      const res = await runWithSessionRetry(() =>
        updateTicketAction({ conversationId: active.id, ...patch }),
      );
      if (!res.ok) {
        await handleActionError(res, 'Gagal Memperbarui Tiket');
        return;
      }

      const data = res.data;
      const applyPatch = (c: ConversationItem): ConversationItem =>
        c.id === active.id
          ? {
              ...c,
              ticketStatus: data.ticketStatus,
              status: data.status,
              assignedAgentId: data.assignedAgentId,
              assignedAgentName: data.assignedAgentName,
              assignedTeam: data.assignedTeam,
              snoozedUntil: data.snoozedUntil,
            }
          : c;

      setSelected((prev) => (prev ? applyPatch(prev) : prev));
      setConversations((prev) => prev.map(applyPatch));
      if (patch.ticketStatus === 'snoozed') {
        toast('Percakapan berhasil ditunda (snoozed).', 'success');
      } else if (patch.ticketStatus === 'resolved') {
        toast('Tiket ditandai selesai.', 'success');
      }
    },
    [handleActionError, toast],
  );

  const handleAddNote = useCallback(
    async (text: string, mentionedUserIds: string[]): Promise<boolean> => {
      const active = selectedRef.current;
      if (!active) return false;

      const res = await runWithSessionRetry(() =>
        addInternalNoteAction({ conversationId: active.id, text, mentionedUserIds }),
      );
      if (!res.ok) {
        await handleActionError(res, 'Gagal Menyimpan Catatan');
        return false;
      }

      const nextNotes = res.data.internalNotes;
      setSelected((prev) =>
        prev && prev.id === active.id ? { ...prev, internalNotes: nextNotes } : prev,
      );
      setConversations((prev) =>
        prev.map((c) => (c.id === active.id ? { ...c, internalNotes: nextNotes } : c)),
      );
      toast('Catatan internal tersimpan.', 'success');
      return true;
    },
    [handleActionError, toast],
  );

  const handleTakeover = useCallback(async () => {
    const active = selectedRef.current;
    if (!active) return;

    const res = await runWithSessionRetry(() => takeoverConversationAction(active.id));
    if (!res.ok) {
      await handleActionError(res, 'Gagal Mengambil Alih Chat');
      return;
    }

    setSelected((prev) =>
      prev && prev.id === active.id ? { ...prev, activeHandler: 'human' } : prev,
    );
    setConversations((prev) =>
      prev.map((c) => (c.id === active.id ? { ...c, activeHandler: 'human' } : c)),
    );
    toast('Chat sekarang ditangani oleh Admin.', 'success');
  }, [handleActionError, toast]);

  const handleReturnToBot = useCallback(async () => {
    const active = selectedRef.current;
    if (!active) return;

    const res = await runWithSessionRetry(() => returnToBotAction(active.id, 'bot_cs'));
    if (!res.ok) {
      await handleActionError(res, 'Gagal Mengembalikan ke AI');
      return;
    }

    setSelected((prev) =>
      prev && prev.id === active.id ? { ...prev, activeHandler: 'bot_cs' } : prev,
    );
    setConversations((prev) =>
      prev.map((c) => (c.id === active.id ? { ...c, activeHandler: 'bot_cs' } : c)),
    );
    toast('Percakapan dikembalikan ke Bot CS AI.', 'success');
  }, [handleActionError, toast]);

  const handleRelayViaBot = useCallback(
    async (text: string): Promise<boolean> => {
      const active = selectedRef.current;
      if (!active || relaying) return false;

      setRelaying(true);
      try {
        const res = await runWithSessionRetry(() => relayViaBotAction(active.id, text));
        if (!res.ok) {
          await handleActionError(res, 'Gagal Meneruskan via Bot');
          return false;
        }
        setSelected((prev) =>
          prev && prev.id === active.id
            ? { ...prev, activeHandler: res.data.botRole, handoverReason: null }
            : prev,
        );
        setConversations((prev) =>
          prev.map((c) =>
            c.id === active.id
              ? { ...c, activeHandler: res.data.botRole, handoverReason: null }
              : c,
          ),
        );
        const refreshed = await runWithSessionRetry(() => fetchMessagesAction(active.id, null, 40));
        if (refreshed.ok) {
          setMessages(refreshed.data.items);
          setMsgCursor(refreshed.data.nextCursor);
          setMsgHasMore(refreshed.data.hasMore);
        }
        toast('Keputusan berhasil dikirim oleh Bot!', 'success');
        return true;
      } finally {
        setRelaying(false);
      }
    },
    [relaying, handleActionError, toast],
  );

  const handleTrainBot = useCallback(async () => {
    const active = selectedRef.current;
    if (!active) return;

    const targetRole =
      active.activeHandler !== 'human' ? active.activeHandler : 'bot_sales';
    const res = await runWithSessionRetry(() =>
      trainBotFromChatAction(active.id, targetRole),
    );
    if (!res.ok) {
      await handleActionError(res, 'Gagal Melatih Bot');
      return;
    }

    setTrainNotice(res.data.message);
    setTimeout(() => setTrainNotice(''), 3500);
  }, [handleActionError]);

  const handleCreateQuickReply = useCallback(
    async (input: { shortcut: string; title: string; text: string }): Promise<boolean> => {
      const res = await runWithSessionRetry(() => createQuickReplyAction(input));
      if (!res.ok) {
        await handleActionError(res, 'Gagal Menyimpan Template');
        return false;
      }
      setQuickReplies(res.data);
      toast('Template balas cepat berhasil disimpan.', 'success');
      return true;
    },
    [handleActionError, toast],
  );

  const handleDeleteQuickReply = useCallback(
    async (id: string) => {
      const res = await runWithSessionRetry(() => deleteQuickReplyAction(id));
      if (!res.ok) {
        await handleActionError(res, 'Gagal Menghapus Template');
        return;
      }
      setQuickReplies(res.data);
      toast('Template berhasil dihapus.', 'success');
    },
    [handleActionError, toast],
  );

  const handleUpdateContactInfo = useCallback(
    async (patch: { tags?: string[]; customerNote?: string }): Promise<boolean> => {
      const active = selectedRef.current;
      if (!active) return false;

      const res = await runWithSessionRetry(() =>
        updateContactQuickInfoAction({ conversationId: active.id, ...patch }),
      );
      if (!res.ok) {
        await handleActionError(res, 'Gagal Memperbarui Info Kontak');
        return false;
      }

      const applyContact = (c: ConversationItem): ConversationItem =>
        c.id === active.id
          ? {
              ...c,
              contactTags: res.data.contactTags,
              contactMetadata: res.data.contactMetadata as ConversationItem['contactMetadata'],
            }
          : c;

      setSelected((prev) => (prev ? applyContact(prev) : prev));
      setConversations((prev) => prev.map(applyContact));
      toast('Info kontak berhasil diperbarui.', 'success');
      return true;
    },
    [handleActionError, toast],
  );

  const handleTypingChange = useCallback((isTyping: boolean) => {
    const socket = socketRef.current;
    const activeId = selectedRef.current?.id;
    if (!socket?.connected || !activeId) return;
    socket.emit(isTyping ? 'typing:start' : 'typing:stop', { conversationId: activeId });
  }, []);

  const handleUseOfferDraft = useCallback((draft: string) => {
    setComposerTab('reply');
    setReplyText(draft);
  }, []);

  const handleClearBotFilter = useCallback(() => {
    setBotRoleFilter('');
    setBotNameFilter('');
    setChannelIdsFilter([]);
  }, []);

  const handleToggleCustomerPanel = useCallback(() => {
    setShowCustomerPanel((prev) => !prev);
  }, []);

  const handleResolveTicket = useCallback(() => {
    void handleUpdateTicket({ ticketStatus: 'resolved', snoozedUntil: null });
  }, [handleUpdateTicket]);

  const handleCancelSnooze = useCallback(() => {
    void handleUpdateTicket({ ticketStatus: 'open', snoozedUntil: null });
  }, [handleUpdateTicket]);

  const otherViewersForSelected = useMemo(() => {
    if (!selected?.id) return [];
    return (presenceMap[selected.id] ?? []).filter((v) => v.userId !== currentUserId);
  }, [presenceMap, selected?.id, currentUserId]);

  const handleEmptyQrSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const ok = await handleCreateQuickReply({
      shortcut: emptyQrShortcut,
      title: emptyQrTitle,
      text: emptyQrText,
    });
    if (ok) {
      setEmptyQrShortcut('');
      setEmptyQrTitle('');
      setEmptyQrText('');
      setShowEmptyAddQr(false);
    }
  };

  return (
    <div className="grid h-[calc(100vh-7.5rem)] grid-cols-1 overflow-hidden rounded-xl border border-slate-200/80 bg-white shadow-[0_1px_2px_rgba(15,23,42,0.04)] lg:grid-cols-12">
      {/* Column 1: Conversation List */}
      <ConversationList
        conversations={conversations}
        selectedId={selected?.id ?? null}
        filters={filters}
        channels={channels}
        loading={loadingConvs}
        loadingMore={loadingMoreConvs}
        hasMore={convHasMore}
        currentUserId={currentUserId}
        presenceMap={presenceMap}
        botRoleFilter={botRoleFilter}
        botNameFilter={botNameFilter}
        channelIdsFilter={channelIdsFilter}
        onClearBotFilter={handleClearBotFilter}
        onFiltersChange={handleFiltersChange}
        onSelect={setSelected}
        onLoadMore={handleLoadMoreConversations}
      />

      {/* Column 2: Chat Room */}
      <div
        className={`flex min-h-0 flex-col overflow-hidden border-r border-slate-200/80 ${
          showCustomerPanel ? 'lg:col-span-6' : 'lg:col-span-9'
        }`}
      >
        {selected ? (
          <>
            <ChatTimeline
              conversation={selected}
              messages={messages}
              agents={agents}
              currentUserId={currentUserId}
              otherViewers={otherViewersForSelected}
              loadingMessages={loadingMessages}
              loadingOlder={loadingOlderMessages}
              hasMoreMessages={msgHasMore}
              showCustomerPanel={showCustomerPanel}
              trainNotice={trainNotice}
              onLoadOlder={() => void handleLoadOlderMessages()}
              onUpdateTicket={(patch) => void handleUpdateTicket(patch)}
              onTakeover={() => void handleTakeover()}
              onReturnToBot={() => void handleReturnToBot()}
              onTrainBot={() => void handleTrainBot()}
              onToggleCustomerPanel={handleToggleCustomerPanel}
              onRetryMessage={handleRetryMessage}
              onRemoveFailedMessage={handleRemoveFailedMessage}
            />

            <ChatComposer
              contactName={selected.contactName || selected.contactPhone}
              composerTab={composerTab}
              replyText={replyText}
              quickReplies={quickReplies}
              agents={agents}
              relaying={relaying}
              onComposerTabChange={setComposerTab}
              onReplyTextChange={setReplyText}
              onSendReply={handleSendReply}
              onSendMedia={handleSendMedia}
              onAddNote={handleAddNote}
              onRelayViaBot={handleRelayViaBot}
              onResolveTicket={handleResolveTicket}
              onCreateQuickReply={handleCreateQuickReply}
              onDeleteQuickReply={handleDeleteQuickReply}
              onTypingChange={handleTypingChange}
            />
          </>
        ) : (
          <div className="flex flex-1 flex-col items-center justify-center p-6 text-center">
            <div className="max-w-md space-y-4">
              <div className="text-sm font-semibold text-slate-800">
                Belum ada percakapan dipilih
              </div>
              <p className="text-xs text-slate-500">
                Pilih percakapan di sebelah kiri untuk membalas dengan teks, gambar, dokumen,
                voice note, status tiket, atau catatan internal.
              </p>
              <div className="rounded-xl border border-slate-200 bg-slate-50/80 p-4 text-left">
                <div className="mb-2 flex items-center justify-between">
                  <span className="inline-flex items-center gap-1 text-xs font-semibold text-slate-700">
                    <Zap className="h-3.5 w-3.5 text-amber-500" strokeWidth={1.75} />
                    Template Balas Cepat Aktif ({quickReplies.length})
                  </span>
                  <button
                    type="button"
                    onClick={() => setShowEmptyAddQr((prev) => !prev)}
                    className="inline-flex items-center gap-0.5 rounded-full bg-accent px-2.5 py-0.5 text-[11px] font-semibold text-accent-foreground hover:opacity-90"
                  >
                    <Plus className="h-3 w-3" strokeWidth={1.75} /> Tambah Template
                  </button>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {quickReplies.map((qr) => (
                    <span
                      key={qr.id}
                      title={qr.text}
                      className="rounded-full border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-medium text-slate-700"
                    >
                      {qr.shortcut} &mdash; {qr.title}
                    </span>
                  ))}
                </div>
                {showEmptyAddQr && (
                  <form
                    onSubmit={handleEmptyQrSubmit}
                    className="mt-3 grid grid-cols-1 gap-2 rounded-xl border border-slate-200 bg-white p-2.5 sm:grid-cols-2"
                  >
                    <input
                      required
                      placeholder="/promo"
                      value={emptyQrShortcut}
                      onChange={(e) => setEmptyQrShortcut(e.target.value)}
                      className="rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs outline-none focus:border-primary"
                    />
                    <input
                      required
                      placeholder="Judul"
                      value={emptyQrTitle}
                      onChange={(e) => setEmptyQrTitle(e.target.value)}
                      className="rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs outline-none focus:border-primary"
                    />
                    <input
                      required
                      placeholder="Isi template pesan..."
                      value={emptyQrText}
                      onChange={(e) => setEmptyQrText(e.target.value)}
                      className="rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs outline-none focus:border-primary sm:col-span-2"
                    />
                    <button
                      type="submit"
                      className="rounded-lg bg-primary px-3 py-1.5 text-xs font-semibold text-primary-foreground hover:bg-primary-hover sm:col-span-2"
                    >
                      Simpan Template
                    </button>
                  </form>
                )}
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Column 3: Customer 360° */}
      {showCustomerPanel && (
        <CustomerPanel
          conversation={selected}
          partnerOffer={partnerOffer}
          onUseOfferDraft={handleUseOfferDraft}
          onUpdateContactInfo={handleUpdateContactInfo}
          onCancelSnooze={handleCancelSnooze}
        />
      )}
    </div>
  );
}
