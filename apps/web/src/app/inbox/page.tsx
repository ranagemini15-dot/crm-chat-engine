'use client';

import { useEffect, useState } from 'react';
import { Bot, CheckCheck, Send, UserCheck } from 'lucide-react';
import { io } from 'socket.io-client';
import { AppShell } from '@/components/AppShell';
import { HandlerBadge } from '@/components/StatusPill';
import { API_BASE_URL, apiFetch, getAuthToken } from '@/lib/api';

interface ConversationItem {
  id: string;
  contactId: string;
  contactName: string | null;
  contactPhone: string;
  contactTags: string[];
  leadScore: number;
  optInBroadcast: boolean;
  channelId: string;
  channelName: string;
  activeHandler: string;
  handoverReason: string | null;
  unreadCount: number;
  status: string;
  lastMessageAt: string | null;
}

interface MessageItem {
  id: string;
  conversationId: string;
  direction: 'inbound' | 'outbound';
  senderType: string;
  content: string | null;
  createdAt: string;
}

export default function InboxPage() {
  const [filter, setFilter] = useState<'all' | 'handover' | 'ai' | 'closed'>('all');
  const [conversations, setConversations] = useState<ConversationItem[]>([]);
  const [selected, setSelected] = useState<ConversationItem | null>(null);
  const [messages, setMessages] = useState<MessageItem[]>([]);
  const [replyText, setReplyText] = useState('');

  const loadConversations = async (activeFilter = filter) => {
    const q = activeFilter === 'all' ? '' : `?filter=${activeFilter}`;
    const res = await apiFetch<ConversationItem[]>(`/inbox/conversations${q}`);
    setConversations(res);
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

  return (
    <AppShell title="Live Chat & AI">
      <div className="grid h-[calc(100vh-8.5rem)] grid-cols-1 overflow-hidden rounded-2xl border border-slate-200/80 bg-white lg:grid-cols-12">
        {/* Column 1: Conversation List */}
        <div className="flex flex-col border-r border-slate-200/80 lg:col-span-3">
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

          <div className="flex-1 divide-y divide-slate-100 overflow-y-auto">
            {conversations.length === 0 && (
              <div className="p-6 text-center text-xs text-slate-500">
                Belum ada percakapan di filter ini.
              </div>
            )}
            {conversations.map((conv) => (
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
            ))}
          </div>
        </div>

        {/* Column 2: Chat Room */}
        <div className="flex flex-col border-r border-slate-200/80 lg:col-span-6">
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

                {selected.activeHandler === 'human' ? (
                  <button
                    onClick={handleReturnToBot}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-sky-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-sky-700"
                  >
                    <Bot className="h-4 w-4" />
                    Kembalikan ke AI Bot
                  </button>
                ) : (
                  <button
                    onClick={handleTakeover}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-amber-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-amber-700"
                  >
                    <UserCheck className="h-4 w-4" />
                    Ambil Alih Chat (Matikan AI)
                  </button>
                )}
              </div>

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
                        <p className="whitespace-pre-wrap">{msg.content}</p>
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
              </div>

              <form
                onSubmit={handleSendReply}
                className="flex items-center gap-2 border-t border-slate-100 bg-white p-3"
              >
                <input
                  value={replyText}
                  onChange={(e) => setReplyText(e.target.value)}
                  placeholder="Ketik balasan untuk pelanggan..."
                  className="flex-1 rounded-xl border border-slate-200 px-4 py-2.5 text-sm outline-none focus:border-emerald-500"
                />
                <button
                  type="submit"
                  className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-emerald-700"
                >
                  <Send className="h-4 w-4" />
                  Kirim
                </button>
              </form>
            </>
          ) : (
            <div className="flex flex-1 items-center justify-center text-sm text-slate-500">
              Pilih percakapan di sebelah kiri untuk mulai membalas.
            </div>
          )}
        </div>

        {/* Column 3: Contact Summary */}
        <div className="hidden flex-col p-5 lg:col-span-3 lg:flex">
          <h3 className="text-sm font-semibold text-slate-900">Info Pelanggan</h3>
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
              {selected.handoverReason && (
                <div className="rounded-xl bg-amber-50 p-3 text-xs text-amber-800">
                  <strong>Alasan Handover:</strong> {selected.handoverReason}
                </div>
              )}
            </div>
          ) : (
            <p className="mt-4 text-xs text-slate-400">Belum ada pelanggan dipilih.</p>
          )}
        </div>
      </div>
    </AppShell>
  );
}
