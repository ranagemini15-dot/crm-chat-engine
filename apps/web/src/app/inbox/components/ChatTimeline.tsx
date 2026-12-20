'use client';

import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  Bot,
  Check,
  CheckCheck,
  Clock,
  Eye,
  FileText,
  Loader2,
  Lock,
  PanelRightClose,
  PanelRightOpen,
  RotateCcw,
  Sparkles,
  Trash2,
  UserCheck,
  UserPlus,
} from 'lucide-react';
import { SectionSkeleton } from '@/components/shared';
import { WhatsAppText } from '@/components/WhatsAppText';
import {
  TEAM_OPTIONS,
  detectMediaCategoryFromUrl,
  formatClockTime,
  resolveInboxMediaUrl,
  type AgentItem,
  type AgentViewer,
  type ConversationItem,
  type InternalNoteItem,
  type MessageItem,
  type TicketStatus,
} from '../types';

interface ChatTimelineProps {
  conversation: ConversationItem;
  messages: MessageItem[];
  agents: AgentItem[];
  currentUserId?: string;
  otherViewers: AgentViewer[];
  loadingMessages: boolean;
  loadingOlder: boolean;
  hasMoreMessages: boolean;
  showCustomerPanel: boolean;
  trainNotice: string;
  onLoadOlder: () => void;
  onUpdateTicket: (patch: {
    ticketStatus?: TicketStatus;
    assignedAgentId?: string | null;
    assignedTeam?: string | null;
    snoozedUntil?: string | null;
  }) => void;
  onTakeover: () => void;
  onReturnToBot: () => void;
  onTrainBot: () => void;
  onToggleCustomerPanel: () => void;
  onRetryMessage: (msg: MessageItem) => void;
  onRemoveFailedMessage: (msgId: string) => void;
}

type TimelineEntry =
  | { kind: 'message'; id: string; createdAt: string; data: MessageItem }
  | { kind: 'note'; id: string; createdAt: string; data: InternalNoteItem };

function renderNoteTextWithMentions(text: string): React.ReactNode {
  const parts = text.split(/(@[A-Za-z0-9._-]+)/g);
  return parts.map((part, idx) => {
    if (part.startsWith('@') && part.length > 1) {
      return (
        <span
          key={idx}
          className="rounded bg-amber-200/80 px-1 py-0.5 font-semibold text-amber-950"
        >
          {part}
        </span>
      );
    }
    return <React.Fragment key={idx}>{part}</React.Fragment>;
  });
}

function buildSnoozeIso(hoursFromNow: number): string {
  return new Date(Date.now() + hoursFromNow * 3600 * 1000).toISOString();
}

function buildTomorrowNineIso(): string {
  const d = new Date();
  d.setDate(d.getDate() + 1);
  d.setHours(9, 0, 0, 0);
  return d.toISOString();
}

export const ChatTimeline = React.memo(function ChatTimeline({
  conversation,
  messages,
  agents,
  currentUserId,
  otherViewers,
  loadingMessages,
  loadingOlder,
  hasMoreMessages,
  showCustomerPanel,
  trainNotice,
  onLoadOlder,
  onUpdateTicket,
  onTakeover,
  onReturnToBot,
  onTrainBot,
  onToggleCustomerPanel,
  onRetryMessage,
  onRemoveFailedMessage,
}: ChatTimelineProps) {
  const [showSnoozeMenu, setShowSnoozeMenu] = useState(false);
  const [customSnoozeValue, setCustomSnoozeValue] = useState('');

  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const topSentinelRef = useRef<HTMLDivElement | null>(null);
  const bottomRef = useRef<HTMLDivElement | null>(null);
  const prevScrollHeightRef = useRef<number>(0);
  const isPrependingRef = useRef<boolean>(false);
  const lastConvIdRef = useRef<string | null>(null);
  const lastMessageIdRef = useRef<string | null>(null);

  const timelineEntries = useMemo<TimelineEntry[]>(() => {
    const items: TimelineEntry[] = messages.map((m) => ({
      kind: 'message',
      id: `msg-${m.id}`,
      createdAt: m.createdAt,
      data: m,
    }));
    for (const note of conversation.internalNotes ?? []) {
      items.push({
        kind: 'note',
        id: `note-${note.id}`,
        createdAt: note.createdAt,
        data: note,
      });
    }
    return items.sort(
      (a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime(),
    );
  }, [messages, conversation.internalNotes]);

  // Preserve scroll position when older messages are prepended
  useLayoutEffect(() => {
    const el = scrollContainerRef.current;
    if (!el) return;

    if (isPrependingRef.current && prevScrollHeightRef.current > 0) {
      const diff = el.scrollHeight - prevScrollHeightRef.current;
      if (diff > 0) {
        el.scrollTop += diff;
      }
      isPrependingRef.current = false;
      prevScrollHeightRef.current = 0;
    }
  }, [messages.length]);

  // Scroll to bottom on conversation change or new appended message
  useEffect(() => {
    const lastId = messages[messages.length - 1]?.id ?? null;
    if (lastConvIdRef.current !== conversation.id) {
      lastConvIdRef.current = conversation.id;
      lastMessageIdRef.current = lastId;
      if (!loadingMessages) {
        bottomRef.current?.scrollIntoView({ behavior: 'auto' });
      }
      return;
    }
    if (lastId && lastId !== lastMessageIdRef.current && !isPrependingRef.current) {
      lastMessageIdRef.current = lastId;
      bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
    }
  }, [conversation.id, messages, loadingMessages]);

  // IntersectionObserver for upward infinite scroll
  useEffect(() => {
    const sentinel = topSentinelRef.current;
    const container = scrollContainerRef.current;
    if (!sentinel || !container || !hasMoreMessages || loadingMessages) return;

    const observer = new IntersectionObserver(
      (entries) => {
        if (entries[0]?.isIntersecting && hasMoreMessages && !loadingOlder) {
          prevScrollHeightRef.current = container.scrollHeight;
          isPrependingRef.current = true;
          onLoadOlder();
        }
      },
      { root: container, threshold: 0.1 },
    );

    observer.observe(sentinel);
    return () => observer.disconnect();
  }, [hasMoreMessages, loadingOlder, loadingMessages, onLoadOlder, conversation.id]);

  const typingAgents = useMemo(
    () => otherViewers.filter((v) => v.isTyping),
    [otherViewers],
  );

  const handleStatusSelect = (value: TicketStatus) => {
    if (value === 'snoozed') {
      setShowSnoozeMenu(true);
      return;
    }
    setShowSnoozeMenu(false);
    onUpdateTicket({ ticketStatus: value, snoozedUntil: null });
  };

  const applySnooze = (iso: string) => {
    setShowSnoozeMenu(false);
    setCustomSnoozeValue('');
    onUpdateTicket({ ticketStatus: 'snoozed', snoozedUntil: iso });
  };

  return (
    <>
      {/* Sticky Conversation Header */}
      <div className="relative flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 bg-white px-4 py-3">
        <div className="min-w-0">
          <div className="truncate text-sm font-semibold text-slate-900">
            {conversation.contactName || conversation.contactPhone}
          </div>
          <div className="flex flex-wrap items-center gap-1.5 text-xs text-slate-500">
            <span className="tabular-nums">{conversation.contactPhone}</span>
            <span>&bull;</span>
            <span>via {conversation.channelName}</span>
            {conversation.assignedTeam && (
              <>
                <span>&bull;</span>
                <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-medium text-slate-700">
                  Tim {conversation.assignedTeam}
                </span>
              </>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {/* Ticket Status Selector */}
          <div className="relative">
            <select
              value={conversation.ticketStatus ?? 'open'}
              onChange={(e) => handleStatusSelect(e.target.value as TicketStatus)}
              className="rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-xs font-semibold text-slate-700 outline-none focus:border-primary"
            >
              <option value="open">Tiket: Open</option>
              <option value="pending">Tiket: Pending</option>
              <option value="snoozed">Tiket: Tunda (Snooze)</option>
              <option value="resolved">Tiket: Selesai</option>
            </select>

            {showSnoozeMenu && (
              <div className="absolute right-0 top-10 z-30 w-64 rounded-xl border border-slate-200 bg-white p-3 shadow-lg">
                <div className="mb-2 flex items-center justify-between">
                  <span className="inline-flex items-center gap-1 text-xs font-semibold text-slate-800">
                    <Clock className="h-3.5 w-3.5 text-sky-600" strokeWidth={1.75} />
                    Tunda Percakapan
                  </span>
                  <button
                    type="button"
                    onClick={() => setShowSnoozeMenu(false)}
                    className="text-xs text-slate-400 hover:text-slate-600"
                  >
                    Tutup
                  </button>
                </div>
                <div className="grid grid-cols-1 gap-1.5">
                  <button
                    type="button"
                    onClick={() => applySnooze(buildSnoozeIso(1))}
                    className="rounded-lg border border-slate-200 px-2.5 py-1.5 text-left text-xs font-medium text-slate-700 hover:bg-slate-50"
                  >
                    1 jam lagi
                  </button>
                  <button
                    type="button"
                    onClick={() => applySnooze(buildSnoozeIso(3))}
                    className="rounded-lg border border-slate-200 px-2.5 py-1.5 text-left text-xs font-medium text-slate-700 hover:bg-slate-50"
                  >
                    3 jam lagi
                  </button>
                  <button
                    type="button"
                    onClick={() => applySnooze(buildTomorrowNineIso())}
                    className="rounded-lg border border-slate-200 px-2.5 py-1.5 text-left text-xs font-medium text-slate-700 hover:bg-slate-50"
                  >
                    Besok pukul 09:00
                  </button>
                  <div className="mt-1 space-y-1.5 border-t border-slate-100 pt-2">
                    <input
                      type="datetime-local"
                      value={customSnoozeValue}
                      onChange={(e) => setCustomSnoozeValue(e.target.value)}
                      className="w-full rounded-lg border border-slate-200 px-2 py-1 text-xs outline-none focus:border-primary"
                    />
                    <button
                      type="button"
                      disabled={!customSnoozeValue}
                      onClick={() => {
                        if (customSnoozeValue) {
                          applySnooze(new Date(customSnoozeValue).toISOString());
                        }
                      }}
                      className="w-full rounded-lg bg-primary px-2.5 py-1.5 text-xs font-semibold text-primary-foreground hover:bg-primary-hover disabled:opacity-50"
                    >
                      Terapkan Jadwal
                    </button>
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* Agent Assignee */}
          <select
            value={conversation.assignedAgentId ?? ''}
            onChange={(e) => onUpdateTicket({ assignedAgentId: e.target.value || null })}
            className="max-w-[140px] rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-xs text-slate-700 outline-none focus:border-primary"
          >
            <option value="">Agen: Belum Ada</option>
            {agents.map((a) => (
              <option key={a.id} value={a.id}>
                {a.fullName}
              </option>
            ))}
          </select>

          {currentUserId && conversation.assignedAgentId !== currentUserId && (
            <button
              type="button"
              onClick={() => onUpdateTicket({ assignedAgentId: currentUserId })}
              title="Tugaskan percakapan ini ke saya"
              className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-xs font-medium text-slate-700 transition hover:bg-slate-50"
            >
              <UserPlus className="h-3.5 w-3.5" strokeWidth={1.75} />
              <span className="hidden xl:inline">Ambil Saya</span>
            </button>
          )}

          {/* Team Selector */}
          <select
            value={conversation.assignedTeam ?? ''}
            onChange={(e) => onUpdateTicket({ assignedTeam: e.target.value || null })}
            className="rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-xs text-slate-700 outline-none focus:border-primary"
          >
            <option value="">Tim: Umum</option>
            {TEAM_OPTIONS.map((team) => (
              <option key={team} value={team}>
                Tim: {team}
              </option>
            ))}
          </select>

          <button
            type="button"
            onClick={onTrainBot}
            title="Simpan percakapan ini sebagai contoh gaya bahasa manusiawi untuk Bot"
            className="inline-flex items-center gap-1 rounded-lg border border-emerald-200 bg-emerald-50 px-2.5 py-1.5 text-xs font-semibold text-emerald-700 transition hover:bg-emerald-100"
          >
            <Sparkles className="h-3.5 w-3.5" strokeWidth={1.75} />
            <span className="hidden xl:inline">Latih Bot</span>
          </button>

          {conversation.activeHandler === 'human' ? (
            <button
              type="button"
              onClick={onReturnToBot}
              className="inline-flex items-center gap-1 rounded-lg bg-primary px-2.5 py-1.5 text-xs font-semibold text-primary-foreground transition hover:bg-primary-hover"
            >
              <Bot className="h-3.5 w-3.5" strokeWidth={1.75} />
              <span>Kembalikan ke AI</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={onTakeover}
              className="inline-flex items-center gap-1 rounded-lg bg-amber-600 px-2.5 py-1.5 text-xs font-semibold text-white transition hover:bg-amber-700"
            >
              <UserCheck className="h-3.5 w-3.5" strokeWidth={1.75} />
              <span>Ambil Alih</span>
            </button>
          )}

          <button
            type="button"
            onClick={onToggleCustomerPanel}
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

      {/* Agent Collision Detection Banner */}
      {otherViewers.length > 0 && (
        <div className="flex items-center gap-2 border-b border-amber-200/80 bg-amber-50/90 px-4 py-1.5 text-xs text-amber-900">
          <Eye className="h-3.5 w-3.5 shrink-0 text-amber-600" strokeWidth={1.75} />
          <span className="truncate">
            {typingAgents.length > 0 ? (
              <>
                <strong>{typingAgents.map((v) => v.fullName).join(', ')}</strong> sedang mengetik
                balasan di percakapan ini.
              </>
            ) : (
              <>
                <strong>{otherViewers.map((v) => v.fullName).join(', ')}</strong> juga sedang
                membuka percakapan ini. Koordinasikan sebelum membalas.
              </>
            )}
          </span>
        </div>
      )}

      {/* Snoozed Banner */}
      {conversation.ticketStatus === 'snoozed' && conversation.snoozedUntil && (
        <div className="flex items-center justify-between gap-2 border-b border-sky-200/70 bg-sky-50 px-4 py-1.5 text-xs text-sky-800">
          <span className="inline-flex items-center gap-1.5">
            <Clock className="h-3.5 w-3.5 shrink-0" strokeWidth={1.75} />
            Percakapan ditunda hingga{' '}
            <strong className="tabular-nums">
              {new Date(conversation.snoozedUntil).toLocaleString('id-ID')}
            </strong>
          </span>
          <button
            type="button"
            onClick={() => onUpdateTicket({ ticketStatus: 'open', snoozedUntil: null })}
            className="shrink-0 font-semibold text-sky-700 hover:underline"
          >
            Buka Kembali
          </button>
        </div>
      )}

      {trainNotice && (
        <div className="border-b border-emerald-200/70 bg-emerald-50 px-4 py-2 text-xs font-medium text-emerald-800">
          {trainNotice}
        </div>
      )}

      {/* Scrollable Timeline */}
      <div
        ref={scrollContainerRef}
        className="flex-1 space-y-3 overflow-y-auto bg-slate-50/80 p-4 sm:p-5"
      >
        {/* Top Sentinel for Infinite Scroll */}
        <div ref={topSentinelRef} className="h-1 w-full" />

        {loadingOlder && (
          <div className="flex items-center justify-center gap-1.5 py-2 text-xs text-slate-500">
            <Loader2 className="h-3.5 w-3.5 animate-spin" strokeWidth={1.75} />
            Memuat pesan sebelumnya...
          </div>
        )}

        {!hasMoreMessages && !loadingMessages && messages.length > 0 && (
          <div className="py-1 text-center text-[11px] text-slate-400">
            Awal riwayat percakapan
          </div>
        )}

        {loadingMessages ? (
          <SectionSkeleton rows={4} variant="list" />
        ) : (
          timelineEntries.map((entry) => {
            if (entry.kind === 'note') {
              const note = entry.data;
              return (
                <div key={entry.id} className="flex justify-center">
                  <div className="w-full max-w-[85%] rounded-xl border border-amber-200/90 bg-amber-50/90 px-3.5 py-2.5 text-xs text-amber-950 shadow-sm">
                    <div className="mb-1 flex items-center justify-between gap-2 text-[10px] font-semibold text-amber-800">
                      <span className="inline-flex items-center gap-1">
                        <Lock className="h-3 w-3" strokeWidth={1.75} />
                        Catatan Internal &bull; {note.authorName} (Privat)
                      </span>
                      <span className="tabular-nums text-amber-700">
                        {formatClockTime(note.createdAt)}
                      </span>
                    </div>
                    <p className="whitespace-pre-wrap leading-relaxed">
                      {renderNoteTextWithMentions(note.text)}
                    </p>
                  </div>
                </div>
              );
            }

            const msg = entry.data;
            const isOutbound = msg.direction === 'outbound';
            const isFailed = msg.status === 'failed';
            const isSending = msg.status === 'sending';
            const resolvedUrl = resolveInboxMediaUrl(msg.mediaUrl);
            const mediaCategory = detectMediaCategoryFromUrl(msg.mediaUrl, msg.messageType);

            return (
              <div
                key={entry.id}
                className={`flex ${isOutbound ? 'justify-end' : 'justify-start'}`}
              >
                <div
                  className={`max-w-[78%] rounded-2xl px-4 py-2.5 text-sm shadow-sm transition ${
                    isOutbound
                      ? isFailed
                        ? 'border border-rose-300 bg-rose-50 text-rose-900'
                        : 'bg-primary text-primary-foreground'
                      : 'border border-slate-200/90 bg-white text-slate-800'
                  } ${isSending ? 'opacity-80' : ''}`}
                >
                  {resolvedUrl && (
                    <div className="mb-2">
                      {mediaCategory === 'image' ? (
                        <a href={resolvedUrl} target="_blank" rel="noreferrer" className="block">
                          <img
                            src={resolvedUrl}
                            alt={msg.content || 'Lampiran gambar'}
                            className="max-h-60 w-auto rounded-xl object-cover"
                            loading="lazy"
                          />
                        </a>
                      ) : mediaCategory === 'audio' ? (
                        <div className="rounded-xl bg-black/10 p-2">
                          <audio controls preload="metadata" src={resolvedUrl} className="h-8 max-w-[240px]" />
                        </div>
                      ) : (
                        <a
                          href={resolvedUrl}
                          target="_blank"
                          rel="noreferrer"
                          className={`flex items-center gap-2 rounded-xl px-3 py-2 text-xs underline ${
                            isOutbound && !isFailed
                              ? 'bg-black/15 text-primary-foreground'
                              : 'bg-slate-100 text-slate-700'
                          }`}
                        >
                          <FileText className="h-4 w-4 shrink-0" strokeWidth={1.75} />
                          <span className="truncate">Buka Dokumen Lampiran</span>
                        </a>
                      )}
                    </div>
                  )}

                  {msg.content && <WhatsAppText text={msg.content} />}

                  <div
                    className={`mt-1 flex items-center justify-end gap-1.5 text-[10px] ${
                      isOutbound
                        ? isFailed
                          ? 'text-rose-700'
                          : 'text-primary-foreground/80'
                        : 'text-slate-400'
                    }`}
                  >
                    <span>{msg.senderType}</span>
                    <span>&bull;</span>
                    <span className="tabular-nums">{formatClockTime(msg.createdAt)}</span>
                    {isOutbound && (
                      <>
                        {isSending && (
                          <span className="inline-flex items-center gap-0.5">
                            <Clock className="h-3 w-3 animate-pulse" strokeWidth={1.75} />
                            Mengirim...
                          </span>
                        )}
                        {msg.status === 'sent' && <Check className="h-3 w-3" strokeWidth={1.75} />}
                        {msg.status === 'delivered' && (
                          <CheckCheck className="h-3 w-3" strokeWidth={1.75} />
                        )}
                        {msg.status === 'read' && (
                          <CheckCheck className="h-3 w-3 text-sky-200" strokeWidth={2} />
                        )}
                        {isFailed && (
                          <AlertCircle className="h-3 w-3 text-rose-600" strokeWidth={1.75} />
                        )}
                        {!msg.status && <CheckCheck className="h-3 w-3" strokeWidth={1.75} />}
                      </>
                    )}
                  </div>

                  {isFailed && (
                    <div className="mt-2 flex flex-wrap items-center justify-between gap-2 border-t border-rose-200 pt-1.5 text-[11px] text-rose-700">
                      <span className="truncate">
                        {msg.localError || 'Gagal mengirim pesan'}
                      </span>
                      <div className="flex shrink-0 items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => onRetryMessage(msg)}
                          className="inline-flex items-center gap-1 rounded-md bg-rose-600 px-2 py-0.5 font-semibold text-white hover:bg-rose-700"
                        >
                          <RotateCcw className="h-3 w-3" strokeWidth={1.75} />
                          Coba Lagi
                        </button>
                        <button
                          type="button"
                          onClick={() => onRemoveFailedMessage(msg.id)}
                          title="Hapus pesan gagal"
                          className="rounded-md p-1 text-rose-600 hover:bg-rose-100"
                        >
                          <Trash2 className="h-3 w-3" strokeWidth={1.75} />
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              </div>
            );
          })
        )}

        {/* Typing Bubble for Other Agents */}
        {typingAgents.length > 0 && (
          <div className="flex justify-end">
            <div className="inline-flex items-center gap-2 rounded-2xl border border-amber-200 bg-amber-50 px-3 py-1.5 text-[11px] text-amber-800">
              <span className="flex gap-0.5">
                <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-amber-500 [animation-delay:-0.2s]" />
                <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-amber-500 [animation-delay:-0.1s]" />
                <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-amber-500" />
              </span>
              {typingAgents.map((v) => v.fullName).join(', ')} sedang mengetik...
            </div>
          </div>
        )}

        <div ref={bottomRef} />
      </div>
    </>
  );
});
