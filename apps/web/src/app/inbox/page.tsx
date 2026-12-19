'use client';

import { useEffect, useRef, useState } from 'react';
import {
  Bot,
  CheckCheck,
  FileText,
  PanelRightClose,
  PanelRightOpen,
  Paperclip,
  Plus,
  Send,
  Sparkles,
  UserCheck,
  Zap,
} from 'lucide-react';
import { io } from 'socket.io-client';
import { AppShell } from '@/components/AppShell';
import { HandlerBadge } from '@/components/StatusPill';
import { WhatsAppText } from '@/components/WhatsAppText';
import { API_BASE_URL, apiFetch, getAuthToken } from '@/lib/api';

interface ConversationItem {
  id: string;
  contactId: string;
  contactName: string | null;
  contactPhone: string;
  contactTags: string[];
  contactMetadata?: {
    aiAnalysis?: {
      interestLevel: 'high' | 'medium' | 'low';
      sentiment: string;
      behaviorSummary: string;
      lastAnalyzedAt?: string;
    };
  };
  leadScore: number;
  optInBroadcast: boolean;
  followUpStatus?: string;
  followUpDueAt?: string | null;
  channelId: string;
  channelName: string;
  activeHandler: string;
  handoverReason: string | null;
  assignedAgentId?: string | null;
  assignedAgentName?: string | null;
  ticketStatus?: 'open' | 'pending' | 'resolved';
  internalNotes?: Array<{ id: string; authorName: string; text: string; createdAt: string }>;
  unreadCount: number;
  status: string;
  lastMessageAt: string | null;
}

interface MessageItem {
  id: string;
  conversationId: string;
  direction: 'inbound' | 'outbound';
  senderType: string;
  messageType?: string;
  mediaUrl?: string | null;
  content: string | null;
  createdAt: string;
}

interface QuickReplyItem {
  id: string;
  shortcut: string;
  title: string;
  text: string;
}

export default function InboxPage() {
  const [filter, setFilter] = useState<'all' | 'handover' | 'ai' | 'closed'>('all');
  const [botRoleFilter, setBotRoleFilter] = useState<string>('');
  const [botNameFilter, setBotNameFilter] = useState<string>('');
  const [channelIdsFilter, setChannelIdsFilter] = useState<string[]>([]);
  const [conversations, setConversations] = useState<ConversationItem[]>([]);
  const [selected, setSelected] = useState<ConversationItem | null>(null);
  const [messages, setMessages] = useState<MessageItem[]>([]);
  const [replyText, setReplyText] = useState('');
  const [composerTab, setComposerTab] = useState<'reply' | 'note' | 'bot_relay'>('reply');
  const [noteText, setNoteText] = useState('');
  const [relayText, setRelayText] = useState('');
  const [relaying, setRelaying] = useState(false);
  const [showCustomerPanel, setShowCustomerPanel] = useState(true);
  const [agents, setAgents] = useState<Array<{ id: string; fullName: string }>>([]);
  const [quickReplies, setQuickReplies] = useState<QuickReplyItem[]>([]);
  const [showAddQuickReply, setShowAddQuickReply] = useState(false);
  const [qrShortcut, setQrShortcut] = useState('');
  const [qrTitle, setQrTitle] = useState('');
  const [qrText, setQrText] = useState('');
  const [mediaSending, setMediaSending] = useState(false);
  const [trainNotice, setTrainNotice] = useState('');
  const [targetContactId, setTargetContactId] = useState<string | null>(null);
  const [partnerOffer, setPartnerOffer] = useState<{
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
  } | null>(null);
  const messagesEndRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages.length, selected?.id]);

  useEffect(() => {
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
          // ignore
        } finally {
          sessionStorage.removeItem('crm_advisor_inbox_draft');
        }
      }
    }
    void apiFetch<Array<{ id: string; fullName: string; isActive: boolean }>>('/users')
      .then((list) => setAgents(list.filter((u) => u.isActive)))
      .catch(() => undefined);
    void apiFetch<QuickReplyItem[]>('/inbox/quick-replies')
      .then(setQuickReplies)
      .catch(() => undefined);
  }, []);

  const loadConversations = async (activeFilter = filter) => {
    const q = activeFilter === 'all' ? '' : `?filter=${activeFilter}`;
    const res = await apiFetch<ConversationItem[]>(`/inbox/conversations${q}`);
    setConversations(res);
    if (targetContactId) {
      const matched = res.find((c) => c.contactId === targetContactId);
      if (matched) {
        setSelected(matched);
        setTargetContactId(null);
        return;
      }
    }
    if (!selected && res.length > 0) {
      setSelected(res[0]);
    }
  };

  const loadMessages = async (convId: string) => {
    const res = await apiFetch<MessageItem[]>(`/inbox/conversations/${convId}/messages`);
    setMessages(res);
  };

  useEffect(() => {
    void loadConversations(filter);
  }, [filter]);

  useEffect(() => {
    if (selected) {
      void loadMessages(selected.id);
      void apiFetch<typeof partnerOffer>(`/partner-offers/by-contact/${selected.contactId}`)
        .then((res) => setPartnerOffer(res ?? null))
        .catch(() => setPartnerOffer(null));
    } else {
      setPartnerOffer(null);
    }
  }, [selected?.id]);

  useEffect(() => {
    const token = getAuthToken();
    if (!token) return;
    const wsUrl = API_BASE_URL.replace(/\/api\/v1$/, '');
    const socket = io(`${wsUrl}/inbox`, { auth: { token } });

    socket.on('message:new', (evt: { conversationId: string; message: MessageItem }) => {
      if (selected?.id === evt.conversationId) {
        setMessages((prev) =>
          prev.some((m) => m.id === evt.message.id) ? prev : [...prev, evt.message],
        );
      }
      void loadConversations(filter);
    });

    socket.on('handover:requested', () => {
      void loadConversations(filter);
    });

    return () => {
      socket.disconnect();
    };
  }, [selected?.id, filter]);

  const handleSendReply = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selected || !replyText.trim()) return;
    const msg = await apiFetch<MessageItem>(`/inbox/conversations/${selected.id}/messages`, {
      method: 'POST',
      body: JSON.stringify({ text: replyText }),
    });
    setReplyText('');
    setMessages((prev) => [...prev, msg]);
  };

  const handleRelayViaBot = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selected || !relayText.trim() || relaying) return;
    setRelaying(true);
    try {
      const res = await apiFetch<{ ok: boolean; replyText: string; botRole: string }>(
        `/inbox/conversations/${selected.id}/relay-via-bot`,
        {
          method: 'POST',
          body: JSON.stringify({ text: relayText.trim() }),
        },
      );
      setRelayText('');
      setSelected({ ...selected, activeHandler: res.botRole, handoverReason: null });
      const refreshedMsgs = await apiFetch<MessageItem[]>(
        `/inbox/conversations/${selected.id}/messages`,
      );
      setMessages(refreshedMsgs);
      await loadConversations(filter);
    } finally {
      setRelaying(false);
    }
  };

  const handleTakeover = async () => {
    if (!selected) return;
    await apiFetch(`/inbox/conversations/${selected.id}/takeover`, { method: 'POST' });
    setSelected({ ...selected, activeHandler: 'human' });
    await loadConversations(filter);
  };

  const handleReturnToBot = async () => {
    if (!selected) return;
    await apiFetch(`/inbox/conversations/${selected.id}/return-to-bot`, {
      method: 'POST',
      body: JSON.stringify({ botRole: 'bot_cs' }),
    });
    setSelected({ ...selected, activeHandler: 'bot_cs' });
    await loadConversations(filter);
  };

  const handleTrainBotFromChat = async () => {
    if (!selected) return;
    const res = await apiFetch<{ message: string }>(
      `/inbox/conversations/${selected.id}/train-bot`,
      {
        method: 'POST',
        body: JSON.stringify({
          botRole:
            selected.activeHandler !== 'human' ? selected.activeHandler : 'bot_sales',
        }),
      },
    );
    setTrainNotice(res.message);
    setTimeout(() => setTrainNotice(''), 3500);
  };

  const handleUpdateTicket = async (patch: {
    ticketStatus?: 'open' | 'pending' | 'resolved';
    assignedAgentId?: string | null;
  }) => {
    if (!selected) return;
    await apiFetch(`/inbox/conversations/${selected.id}/ticket`, {
      method: 'PATCH',
      body: JSON.stringify(patch),
    });
    const agentName =
      patch.assignedAgentId !== undefined
        ? agents.find((a) => a.id === patch.assignedAgentId)?.fullName ?? null
        : selected.assignedAgentName;
    setSelected({
      ...selected,
      ...patch,
      assignedAgentName: agentName,
    });
    await loadConversations(filter);
  };

  const handleAddInternalNote = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selected || !noteText.trim()) return;
    const res = await apiFetch<{
      internalNotes: Array<{ id: string; authorName: string; text: string; createdAt: string }>;
    }>(`/inbox/conversations/${selected.id}/notes`, {
      method: 'POST',
      body: JSON.stringify({ text: noteText.trim() }),
    });
    setNoteText('');
    setSelected({ ...selected, internalNotes: res.internalNotes });
  };

  const handleSendMedia = async (file: File) => {
    if (!selected) return;
    setMediaSending(true);
    try {
      const form = new FormData();
      form.append('file', file);
      if (replyText.trim()) form.append('caption', replyText.trim());
      const saved = await apiFetch<MessageItem>(
        `/inbox/conversations/${selected.id}/messages-media`,
        { method: 'POST', body: form },
      );
      setReplyText('');
      setMessages((prev) =>
        prev.some((m) => m.id === saved.id) ? prev : [...prev, saved],
      );
    } finally {
      setMediaSending(false);
    }
  };

  const handleCreateQuickReply = async (e: React.FormEvent) => {
    e.preventDefault();
    const list = await apiFetch<QuickReplyItem[]>('/inbox/quick-replies', {
      method: 'POST',
      body: JSON.stringify({ shortcut: qrShortcut, title: qrTitle, text: qrText }),
    });
    setQuickReplies(list);
    setQrShortcut('');
    setQrTitle('');
    setQrText('');
    setShowAddQuickReply(false);
  };

  return (
    <AppShell title="Live Chat & AI">
      <div className="grid h-[calc(100vh-7.5rem)] grid-cols-1 overflow-hidden rounded-xl border border-slate-200/80 bg-white shadow-[0_1px_2px_rgba(15,23,42,0.04)] lg:grid-cols-12">
        {/* Column 1: Conversation List */}
        <div className="flex min-h-0 flex-col overflow-hidden border-r border-slate-200/80 lg:col-span-3">
          <div className="flex flex-wrap gap-1 border-b border-slate-100 p-3">
            {[
              { id: 'all', label: 'Semua' },
              { id: 'handover', label: 'Butuh Admin' },
              { id: 'ai', label: 'Ditangani AI' },
              { id: 'closed', label: 'Selesai' },
            ].map((t) => (
              <button
                key={t.id}
                onClick={() => setFilter(t.id as typeof filter)}
                className={`rounded-lg px-2.5 py-1 text-xs font-medium ${
                  filter === t.id
                    ? 'bg-emerald-600 text-white'
                    : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>
          {(botRoleFilter || channelIdsFilter.length > 0) && (
            <div className="flex items-center justify-between gap-2 border-b border-blue-100 bg-blue-50 px-3 py-2 text-xs text-blue-800">
              <span className="truncate font-medium">
                Filter Bot: {botNameFilter || botRoleFilter}
              </span>
              <button
                type="button"
                onClick={() => {
                  setBotRoleFilter('');
                  setBotNameFilter('');
                  setChannelIdsFilter([]);
                }}
                className="shrink-0 font-semibold text-blue-700 hover:underline"
              >
                Tampilkan Semua
              </button>
            </div>
          )}

          <div className="flex-1 divide-y divide-slate-100 overflow-y-auto">
            {(() => {
              const visibleConvs = conversations.filter((conv) => {
                if (!botRoleFilter && channelIdsFilter.length === 0) return true;
                const matchRole = botRoleFilter && conv.activeHandler === botRoleFilter;
                const matchChannel =
                  channelIdsFilter.length > 0 && channelIdsFilter.includes(conv.channelId);
                return matchRole || matchChannel;
              });
              if (visibleConvs.length === 0) {
                return (
                  <div className="p-6 text-center text-xs text-slate-500">
                    Belum ada percakapan di filter ini.
                  </div>
                );
              }
              return visibleConvs.map((conv) => (
                <button
                  key={conv.id}
                  onClick={() => setSelected(conv)}
                  className={`w-full p-3.5 text-left transition hover:bg-slate-50 ${
                    selected?.id === conv.id ? 'bg-emerald-50/60' : ''
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="truncate text-sm font-semibold text-slate-900">
                      {conv.contactName || conv.contactPhone}
                    </span>
                    <HandlerBadge handler={conv.activeHandler} />
                  </div>
                  <div className="mt-1 flex items-center justify-between text-xs text-slate-500">
                    <span>{conv.channelName}</span>
                    {conv.unreadCount > 0 && (
                      <span className="rounded-full bg-emerald-600 px-1.5 py-0.5 text-[10px] font-bold text-white">
                        {conv.unreadCount}
                      </span>
                    )}
                  </div>
                </button>
              ));
            })()}
          </div>
        </div>

        {/* Column 2: Chat Room */}
        <div
          className={`flex min-h-0 flex-col overflow-hidden border-r border-slate-200/80 ${
            showCustomerPanel ? 'lg:col-span-6' : 'lg:col-span-9'
          }`}
        >
          {selected ? (
            <>
              <div className="flex items-center justify-between border-b border-slate-100 px-5 py-3">
                <div>
                  <div className="text-sm font-semibold text-slate-900">
                    {selected.contactName || selected.contactPhone}
                  </div>
                  <div className="text-xs text-slate-500">
                    {selected.contactPhone} &bull; via {selected.channelName}
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <select
                    value={selected.ticketStatus ?? 'open'}
                    onChange={(e) =>
                      handleUpdateTicket({
                        ticketStatus: e.target.value as 'open' | 'pending' | 'resolved',
                      })
                    }
                    className="rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700"
                  >
                    <option value="open">Tiket: Open</option>
                    <option value="pending">Tiket: Pending</option>
                    <option value="resolved">Tiket: Resolved</option>
                  </select>
                  <select
                    value={selected.assignedAgentId ?? ''}
                    onChange={(e) =>
                      handleUpdateTicket({ assignedAgentId: e.target.value || null })
                    }
                    className="rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-700"
                  >
                    <option value="">Agen: Belum Ditentukan</option>
                    {agents.map((a) => (
                      <option key={a.id} value={a.id}>
                        Agen: {a.fullName}
                      </option>
                    ))}
                  </select>
                  <button
                    onClick={handleTrainBotFromChat}
                    title="Simpan percakapan ini sebagai contoh gaya bahasa manusiawi untuk Bot"
                    className="inline-flex items-center gap-1 rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs font-semibold text-emerald-700 hover:bg-emerald-100"
                  >
                    <Sparkles className="h-3.5 w-3.5" />
                    Latih Bot
                  </button>
                  {selected.activeHandler === 'human' ? (
                    <button
                      onClick={handleReturnToBot}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-emerald-700"
                    >
                      <Bot className="h-4 w-4" strokeWidth={1.75} />
                      Kembalikan ke AI
                    </button>
                  ) : (
                    <button
                      onClick={handleTakeover}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-amber-600 px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-amber-700"
                    >
                      <UserCheck className="h-4 w-4" strokeWidth={1.75} />
                      Ambil Alih Chat
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setShowCustomerPanel((prev) => !prev)}
                    title={showCustomerPanel ? 'Tutup Panel Customer 360°' : 'Buka Panel Customer 360°'}
                    className="hidden h-8 w-8 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-600 transition hover:bg-slate-50 lg:inline-flex"
                  >
                    {showCustomerPanel ? (
                      <PanelRightClose className="h-4 w-4" strokeWidth={1.75} />
                    ) : (
                      <PanelRightOpen className="h-4 w-4" strokeWidth={1.75} />
                    )}
                  </button>
                </div>
              </div>
              {trainNotice && (
                <div className="bg-emerald-50 px-5 py-2 text-xs font-medium text-emerald-800">
                  {trainNotice}
                </div>
              )}

              <div className="flex-1 space-y-3 overflow-y-auto bg-slate-50 p-5">
                {messages.map((msg) => {
                  const isOutbound = msg.direction === 'outbound';
                  return (
                    <div
                      key={msg.id}
                      className={`flex ${isOutbound ? 'justify-end' : 'justify-start'}`}
                    >
                      <div
                        className={`max-w-[75%] rounded-2xl px-4 py-2.5 text-sm shadow-sm ${
                          isOutbound
                            ? 'bg-emerald-600 text-white'
                            : 'border border-slate-200 bg-white text-slate-800'
                        }`}
                      >
                        {msg.mediaUrl && (
                          <div
                            className={`mb-2 flex items-center gap-2 rounded-xl px-3 py-2 text-xs ${
                              isOutbound
                                ? 'bg-emerald-700/60 text-white'
                                : 'bg-slate-100 text-slate-700'
                            }`}
                          >
                            <FileText className="h-4 w-4 shrink-0" />
                            <a
                              href={`${API_BASE_URL}${msg.mediaUrl}`}
                              target="_blank"
                              rel="noreferrer"
                              className="underline"
                            >
                              {msg.mediaUrl.toLowerCase().endsWith('.pdf')
                                ? 'Lihat Dokumen PDF'
                                : 'Lihat Gambar'}
                            </a>
                          </div>
                        )}
                        <WhatsAppText text={msg.content || ''} />
                        <div
                          className={`mt-1 flex items-center justify-end gap-1 text-[10px] ${
                            isOutbound ? 'text-emerald-100' : 'text-slate-400'
                          }`}
                        >
                          <span>{msg.senderType}</span>
                          {isOutbound && <CheckCheck className="h-3 w-3" />}
                        </div>
                      </div>
                    </div>
                  );
                })}
                <div ref={messagesEndRef} />
              </div>

              {/* Quick Replies Bar */}
              <div className="border-t border-slate-100 bg-slate-50/80 px-3 py-2">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-500">
                    <Zap className="h-3 w-3 text-amber-500" /> Balas Cepat:
                  </span>
                  {quickReplies.map((qr) => (
                    <button
                      key={qr.id}
                      type="button"
                      onClick={() => setReplyText(qr.text)}
                      title={qr.text}
                      className="rounded-full border border-slate-200 bg-white px-2.5 py-0.5 text-[11px] font-medium text-slate-700 hover:border-emerald-300 hover:bg-emerald-50 hover:text-emerald-700"
                    >
                      {qr.shortcut}
                    </button>
                  ))}
                  <button
                    type="button"
                    onClick={() => setShowAddQuickReply(!showAddQuickReply)}
                    className="inline-flex items-center gap-0.5 rounded-full bg-slate-200/70 px-2 py-0.5 text-[11px] font-medium text-slate-600 hover:bg-slate-200"
                  >
                    <Plus className="h-3 w-3" /> Template
                  </button>
                </div>

                {showAddQuickReply && (
                  <form
                    onSubmit={handleCreateQuickReply}
                    className="mt-2 grid grid-cols-1 gap-2 rounded-xl border border-slate-200 bg-white p-2.5 sm:grid-cols-4"
                  >
                    <input
                      required
                      placeholder="/promo"
                      value={qrShortcut}
                      onChange={(e) => setQrShortcut(e.target.value)}
                      className="rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs"
                    />
                    <input
                      required
                      placeholder="Judul"
                      value={qrTitle}
                      onChange={(e) => setQrTitle(e.target.value)}
                      className="rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs"
                    />
                    <input
                      required
                      placeholder="Isi template pesan..."
                      value={qrText}
                      onChange={(e) => setQrText(e.target.value)}
                      className="rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs sm:col-span-2"
                    />
                    <button
                      type="submit"
                      className="rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700 sm:col-span-4"
                    >
                      Simpan Template Balas Cepat
                    </button>
                  </form>
                )}
              </div>

              {/* Qontak-Style 2-Tab Composer: Balas WA vs Catatan Internal */}
              <div className="border-t border-slate-200 bg-white">
                <div className="flex items-center justify-between border-b border-slate-100 px-3 pt-2">
                  <div className="flex gap-1 text-xs font-semibold">
                    <button
                      type="button"
                      onClick={() => setComposerTab('reply')}
                      className={`rounded-t-lg px-3 py-1.5 transition ${
                        composerTab === 'reply'
                          ? 'border-b-2 border-blue-600 text-blue-700'
                          : 'text-slate-500 hover:text-slate-800'
                      }`}
                    >
                      Balas WhatsApp
                    </button>
                    <button
                      type="button"
                      onClick={() => setComposerTab('note')}
                      className={`rounded-t-lg px-3 py-1.5 transition ${
                        composerTab === 'note'
                          ? 'border-b-2 border-amber-500 bg-amber-50/70 text-amber-800'
                          : 'text-slate-500 hover:text-slate-800'
                      }`}
                    >
                      Catatan Internal (Privat)
                    </button>
                    <button
                      type="button"
                      onClick={() => setComposerTab('bot_relay')}
                      className={`rounded-t-lg px-3 py-1.5 transition ${
                        composerTab === 'bot_relay'
                          ? 'border-b-2 border-indigo-600 bg-indigo-50/70 text-indigo-700'
                          : 'text-slate-500 hover:text-slate-800'
                      }`}
                    >
                      🤖 Jawab via Bot
                    </button>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleUpdateTicket({ ticketStatus: 'resolved' })}
                    className="mb-1 rounded-lg bg-emerald-50 px-2.5 py-1 text-[11px] font-semibold text-emerald-700 hover:bg-emerald-100"
                  >
                    ✓ Resolve Tiket
                  </button>
                </div>

                {composerTab === 'reply' ? (
                  <form onSubmit={handleSendReply} className="flex items-center gap-2 p-3">
                    <label
                      title="Kirim Gambar atau PDF"
                      className="inline-flex h-10 w-10 cursor-pointer items-center justify-center rounded-xl border border-slate-200 text-slate-500 hover:bg-slate-50 hover:text-blue-600"
                    >
                      <Paperclip className="h-4 w-4" />
                      <input
                        type="file"
                        accept="image/*,.pdf"
                        disabled={mediaSending}
                        onChange={(e) => {
                          const f = e.target.files?.[0];
                          if (f) void handleSendMedia(f);
                          e.target.value = '';
                        }}
                        className="hidden"
                      />
                    </label>
                    <input
                      value={replyText}
                      onChange={(e) => setReplyText(e.target.value)}
                      placeholder="Ketik balasan untuk pelanggan atau pilih Balas Cepat di atas..."
                      className="flex-1 rounded-lg border border-slate-200 px-3.5 py-2 text-sm outline-none focus:border-emerald-500"
                    />
                    <button
                      type="submit"
                      className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-4 py-2 text-sm font-semibold text-white transition hover:bg-emerald-700"
                    >
                      <Send className="h-4 w-4" strokeWidth={1.75} />
                      Kirim
                    </button>
                  </form>
                ) : composerTab === 'note' ? (
                  <form
                    onSubmit={handleAddInternalNote}
                    className="flex items-center gap-2 bg-amber-50/70 p-3"
                  >
                    <input
                      value={noteText}
                      onChange={(e) => setNoteText(e.target.value)}
                      placeholder="Tulis catatan internal tim (tidak terkirim ke WhatsApp pelanggan)..."
                      className="flex-1 rounded-xl border border-amber-200 bg-white px-4 py-2.5 text-sm outline-none focus:border-amber-500"
                    />
                    <button
                      type="submit"
                      className="inline-flex items-center gap-1.5 rounded-xl bg-amber-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-amber-700"
                    >
                      Simpan Catatan
                    </button>
                  </form>
                ) : (
                  <form
                    onSubmit={handleRelayViaBot}
                    className="flex flex-col gap-2 bg-indigo-50/60 p-3"
                  >
                    <p className="text-[11px] font-medium text-indigo-800">
                      Tulis keputusan singkat (misal: &quot;kasih diskon 20% jadi Rp 79.200/eks, free ongkir&quot;). Bot akan merangkai bahasa yang ramah, mengirim ke WA pelanggan, dan otomatis melanjutkan chat.
                    </p>
                    <div className="flex items-center gap-2">
                      <input
                        value={relayText}
                        onChange={(e) => setRelayText(e.target.value)}
                        disabled={relaying}
                        placeholder="Ketik keputusan pengelola untuk diteruskan oleh Bot..."
                        className="flex-1 rounded-xl border border-indigo-200 bg-white px-4 py-2.5 text-sm outline-none focus:border-indigo-500"
                      />
                      <button
                        type="submit"
                        disabled={relaying || !relayText.trim()}
                        className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
                      >
                        <Send className="h-4 w-4" />
                        {relaying ? 'Bot Mengirim...' : 'Teruskan via Bot'}
                      </button>
                    </div>
                  </form>
                )}
              </div>
            </>
          ) : (
            <div className="flex flex-1 flex-col items-center justify-center p-6 text-center">
              <div className="max-w-md space-y-4">
                <div className="text-sm font-semibold text-slate-800">
                  Belum ada percakapan dipilih
                </div>
                <p className="text-xs text-slate-500">
                  Pilih percakapan di sebelah kiri saat ada chat masuk untuk membalas dengan teks,
                  gambar/PDF, status tiket, atau catatan internal.
                </p>
                <div className="rounded-xl border border-slate-200 bg-slate-50/80 p-4 text-left">
                  <div className="mb-2 flex items-center justify-between">
                    <span className="inline-flex items-center gap-1 text-xs font-semibold text-slate-700">
                      <Zap className="h-3.5 w-3.5 text-amber-500" />
                      Template Balas Cepat Aktif ({quickReplies.length})
                    </span>
                    <button
                      type="button"
                      onClick={() => setShowAddQuickReply(!showAddQuickReply)}
                      className="inline-flex items-center gap-0.5 rounded-full bg-emerald-50 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-700 hover:bg-emerald-100"
                    >
                      <Plus className="h-3 w-3" /> Tambah Template
                    </button>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {quickReplies.map((qr) => (
                      <span
                        key={qr.id}
                        title={qr.text}
                        className="rounded-full border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-medium text-slate-700"
                      >
                        {qr.shortcut} — {qr.title}
                      </span>
                    ))}
                  </div>
                  {showAddQuickReply && (
                    <form
                      onSubmit={handleCreateQuickReply}
                      className="mt-3 grid grid-cols-1 gap-2 rounded-xl border border-slate-200 bg-white p-2.5 sm:grid-cols-2"
                    >
                      <input
                        required
                        placeholder="/promo"
                        value={qrShortcut}
                        onChange={(e) => setQrShortcut(e.target.value)}
                        className="rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs"
                      />
                      <input
                        required
                        placeholder="Judul"
                        value={qrTitle}
                        onChange={(e) => setQrTitle(e.target.value)}
                        className="rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs"
                      />
                      <input
                        required
                        placeholder="Isi template pesan..."
                        value={qrText}
                        onChange={(e) => setQrText(e.target.value)}
                        className="rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs sm:col-span-2"
                      />
                      <button
                        type="submit"
                        className="rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700 sm:col-span-2"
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

        {/* Column 3: Contact Summary */}
        {showCustomerPanel && (
          <div className="hidden min-h-0 flex-col overflow-y-auto p-5 lg:col-span-3 lg:flex">
            <h3 className="font-heading text-sm font-semibold text-slate-900">Customer 360°</h3>
          {selected ? (
            <div className="mt-4 space-y-4 text-sm">
              <div className="rounded-xl bg-slate-50 p-3">
                <div className="text-xs text-slate-500">Nomor WhatsApp</div>
                <div className="font-semibold text-slate-900">{selected.contactPhone}</div>
              </div>
              <div className="rounded-xl bg-slate-50 p-3">
                <div className="text-xs text-slate-500">Lead Score & Izin Promo</div>
                <div className="mt-1 flex items-center justify-between">
                  <span className="font-semibold text-indigo-700">
                    Skor: {selected.leadScore}
                  </span>
                  <span
                    className={`rounded-full px-2 py-0.5 text-xs ${
                      selected.optInBroadcast
                        ? 'bg-emerald-50 text-emerald-700'
                        : 'bg-rose-50 text-rose-700'
                    }`}
                  >
                    {selected.optInBroadcast ? 'Opt-In Aktif' : 'Opt-Out'}
                  </span>
                </div>
              </div>
              <div>
                <div className="mb-1.5 text-xs text-slate-500">Label / Tag</div>
                <div className="flex flex-wrap gap-1.5">
                  {selected.contactTags.length === 0 && (
                    <span className="text-xs text-slate-400">Belum ada label</span>
                  )}
                  {selected.contactTags.map((t) => (
                    <span
                      key={t}
                      className="rounded-full bg-slate-100 px-2.5 py-0.5 text-xs text-slate-700"
                    >
                      {t}
                    </span>
                  ))}
                </div>
              </div>
              {selected.contactMetadata?.aiAnalysis && (
                <div className="rounded-xl border border-indigo-100 bg-indigo-50/50 p-3 text-xs">
                  <div className="mb-1 flex items-center justify-between font-semibold text-indigo-900">
                    <span>Analisa Perilaku AI</span>
                    <span
                      className={`rounded-full px-2 py-0.5 text-[10px] uppercase ${
                        selected.contactMetadata.aiAnalysis.interestLevel === 'high'
                          ? 'bg-emerald-100 text-emerald-800'
                          : selected.contactMetadata.aiAnalysis.interestLevel === 'medium'
                            ? 'bg-amber-100 text-amber-800'
                            : 'bg-slate-200 text-slate-700'
                      }`}
                    >
                      Minat: {selected.contactMetadata.aiAnalysis.interestLevel}
                    </span>
                  </div>
                  <p className="text-slate-700">
                    {selected.contactMetadata.aiAnalysis.behaviorSummary}
                  </p>
                  <div className="mt-1.5 text-[11px] text-indigo-700">
                    Sentimen: <strong>{selected.contactMetadata.aiAnalysis.sentiment}</strong>
                  </div>
                </div>
              )}
              {selected.followUpStatus === 'pending' && selected.followUpDueAt && (
                <div className="rounded-xl bg-emerald-50 p-3 text-xs text-emerald-800">
                  <strong>Follow-Up Otomatis Terjadwal:</strong>{' '}
                  {new Date(selected.followUpDueAt).toLocaleString('id-ID')}
                </div>
              )}
              {selected.handoverReason && (
                <div className="rounded-xl bg-amber-50 p-3 text-xs text-amber-800">
                  <strong>Alasan Handover:</strong> {selected.handoverReason}
                </div>
              )}

              {/* Rekomendasi Penawaran Partner (SYSPRO) */}
              {partnerOffer && (
                <div
                  className={`rounded-xl border p-3 text-xs ${
                    partnerOffer.offerType === 'HOLD_AGING'
                      ? 'border-rose-200 bg-rose-50/70'
                      : 'border-blue-200 bg-blue-50/50'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-slate-900">Rekomendasi Penawaran</span>
                    <span
                      className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                        partnerOffer.offerType === 'HOLD_AGING'
                          ? 'bg-rose-100 text-rose-700'
                          : 'bg-blue-100 text-blue-700'
                      }`}
                    >
                      {partnerOffer.offerType === 'RESTOCK'
                        ? 'Waktunya Restock'
                        : partnerOffer.offerType === 'CROSS_SELL'
                          ? 'Cross-Sell'
                          : partnerOffer.offerType === 'WIN_BACK'
                            ? 'Win-Back'
                            : partnerOffer.offerType === 'UP_SELL'
                              ? 'Up-Sell'
                              : partnerOffer.offerType === 'SUBSTITUTION'
                                ? 'Substitusi'
                                : partnerOffer.offerType === 'HOLD_AGING'
                                  ? 'Tahan Kredit — Piutang Menunggak'
                                  : 'Produk Baru'}
                    </span>
                  </div>
                  {partnerOffer.reasoningSummary && (
                    <p className="mt-1.5 text-[11px] leading-relaxed text-slate-700">
                      {partnerOffer.reasoningSummary}
                    </p>
                  )}
                  {partnerOffer.recommendedSkus?.length > 0 && (
                    <div className="mt-2 space-y-1">
                      {partnerOffer.recommendedSkus.slice(0, 3).map((sku) => (
                        <div
                          key={sku.productCode}
                          className="flex items-center justify-between rounded-lg bg-white/80 px-2 py-1 text-[11px]"
                        >
                          <span className="truncate font-medium text-slate-800">
                            {sku.productName}
                          </span>
                          <span className="shrink-0 font-semibold text-slate-600 tabular-nums">
                            Stok: {sku.qtyAvailable}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                  {partnerOffer.suggestedMessage && (
                    <button
                      type="button"
                      onClick={() => {
                        setComposerTab('reply');
                        setReplyText(partnerOffer.suggestedMessage || '');
                      }}
                      className="mt-2.5 w-full rounded-lg bg-blue-600 px-3 py-1.5 text-[11px] font-semibold text-white hover:bg-blue-700"
                    >
                      Gunakan Draf Pesan
                    </button>
                  )}
                </div>
              )}

              {/* Internal Notes (Not sent to customer WA) */}
              <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3">
                <div className="mb-2 text-xs font-semibold text-slate-800">
                  Catatan Internal Tim (Privat)
                </div>
                <div className="max-h-36 space-y-1.5 overflow-y-auto">
                  {(selected.internalNotes ?? []).length === 0 ? (
                    <p className="text-[11px] text-slate-400">
                      Belum ada catatan internal. Catatan ini tidak terkirim ke WhatsApp pelanggan.
                    </p>
                  ) : (
                    (selected.internalNotes ?? []).map((n) => (
                      <div
                        key={n.id}
                        className="rounded-lg border border-amber-200/70 bg-amber-50/70 p-2 text-[11px] text-slate-700"
                      >
                        <div className="font-semibold text-amber-900">{n.authorName}</div>
                        <div>{n.text}</div>
                      </div>
                    ))
                  )}
                </div>
                <form onSubmit={handleAddInternalNote} className="mt-2 flex gap-1.5">
                  <input
                    value={noteText}
                    onChange={(e) => setNoteText(e.target.value)}
                    placeholder="Tulis catatan untuk tim..."
                    className="flex-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs outline-none focus:border-emerald-500"
                  />
                  <button
                    type="submit"
                    className="rounded-lg bg-slate-800 px-2.5 py-1.5 text-[11px] font-semibold text-white hover:bg-slate-700"
                  >
                    Catat
                  </button>
                </form>
              </div>
            </div>
          ) : (
            <p className="mt-4 text-xs text-slate-400">Belum ada pelanggan dipilih.</p>
          )}
          </div>
        )}
      </div>
    </AppShell>
  );
}
