'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  CheckCircle2,
  Mic,
  Paperclip,
  Plus,
  Send,
  Square,
  Trash2,
  X,
  Zap,
} from 'lucide-react';
import { useUiFeedback } from '@/components/UiFeedback';
import type { AgentItem, QuickReplyItem } from '../types';

export type ComposerTab = 'reply' | 'note' | 'bot_relay';

const ALLOWED_EXTENSIONS = [
  '.jpg',
  '.jpeg',
  '.png',
  '.webp',
  '.gif',
  '.pdf',
  '.doc',
  '.docx',
  '.xls',
  '.xlsx',
  '.csv',
  '.txt',
  '.ogg',
  '.mp3',
  '.m4a',
  '.webm',
  '.wav',
  '.aac',
];

function validateClientFile(file: File): string | null {
  const mime = file.type.split(';')[0].trim().toLowerCase();
  const isImage = mime.startsWith('image/');
  const isAudio = mime.startsWith('audio/');
  const isDoc =
    mime === 'application/pdf' ||
    mime === 'application/msword' ||
    mime === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' ||
    mime === 'application/vnd.ms-excel' ||
    mime === 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' ||
    mime === 'text/csv' ||
    mime === 'text/plain';

  if (!isImage && !isAudio && !isDoc) {
    return 'Format file tidak didukung. Gunakan gambar (JPG/PNG/WEBP/GIF), suara (OGG/MP3/M4A/WEBM/WAV), atau dokumen (PDF/Word/Excel/CSV/TXT).';
  }
  if (isImage && file.size > 5 * 1024 * 1024) {
    return 'Ukuran gambar melebihi batas maksimal 5 MB.';
  }
  if (isAudio && file.size > 10 * 1024 * 1024) {
    return 'Ukuran audio/voice note melebihi batas maksimal 10 MB.';
  }
  if (isDoc && file.size > 15 * 1024 * 1024) {
    return 'Ukuran dokumen melebihi batas maksimal 15 MB.';
  }
  return null;
}

function formatDuration(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

interface ChatComposerProps {
  contactName: string;
  composerTab: ComposerTab;
  replyText: string;
  quickReplies: QuickReplyItem[];
  agents: AgentItem[];
  relaying: boolean;
  onComposerTabChange: (tab: ComposerTab) => void;
  onReplyTextChange: (text: string) => void;
  onSendReply: (text: string) => void;
  onSendMedia: (file: File, caption: string) => void;
  onAddNote: (text: string, mentionedUserIds: string[]) => Promise<boolean>;
  onRelayViaBot: (text: string) => Promise<boolean>;
  onResolveTicket: () => void;
  onCreateQuickReply: (input: { shortcut: string; title: string; text: string }) => Promise<boolean>;
  onDeleteQuickReply: (id: string) => Promise<void>;
  onTypingChange: (isTyping: boolean) => void;
}

export const ChatComposer = React.memo(function ChatComposer({
  contactName,
  composerTab,
  replyText,
  quickReplies,
  agents,
  relaying,
  onComposerTabChange,
  onReplyTextChange,
  onSendReply,
  onSendMedia,
  onAddNote,
  onRelayViaBot,
  onResolveTicket,
  onCreateQuickReply,
  onDeleteQuickReply,
  onTypingChange,
}: ChatComposerProps) {
  const { alertDialog, confirmDialog } = useUiFeedback();

  const [noteText, setNoteText] = useState('');
  const [mentionedIds, setMentionedIds] = useState<string[]>([]);
  const [relayText, setRelayText] = useState('');

  // Quick reply management
  const [showAddQuickReply, setShowAddQuickReply] = useState(false);
  const [qrShortcut, setQrShortcut] = useState('');
  const [qrTitle, setQrTitle] = useState('');
  const [qrText, setQrText] = useState('');
  const [slashIndex, setSlashIndex] = useState(0);
  const [dismissedSlash, setDismissedSlash] = useState(false);

  // @mention popup state
  const [mentionIndex, setMentionIndex] = useState(0);
  const [dismissedMention, setDismissedMention] = useState(false);

  // Voice note recorder
  const [isRecording, setIsRecording] = useState(false);
  const [recordSeconds, setRecordSeconds] = useState(0);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const recordChunksRef = useRef<Blob[]>([]);
  const recordTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const recordCancelledRef = useRef(false);

  // Typing debounce
  const typingTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const isTypingSentRef = useRef(false);

  useEffect(() => {
    return () => {
      if (typingTimerRef.current) clearTimeout(typingTimerRef.current);
      if (recordTimerRef.current) clearInterval(recordTimerRef.current);
      if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
        recordCancelledRef.current = true;
        mediaRecorderRef.current.stop();
      }
      if (isTypingSentRef.current) {
        onTypingChange(false);
      }
    };
  }, [onTypingChange]);

  const notifyTyping = (active: boolean) => {
    if (typingTimerRef.current) {
      clearTimeout(typingTimerRef.current);
      typingTimerRef.current = null;
    }
    if (active) {
      if (!isTypingSentRef.current) {
        isTypingSentRef.current = true;
        onTypingChange(true);
      }
      typingTimerRef.current = setTimeout(() => {
        isTypingSentRef.current = false;
        onTypingChange(false);
      }, 2500);
    } else if (isTypingSentRef.current) {
      isTypingSentRef.current = false;
      onTypingChange(false);
    }
  };

  // Detect `/query` at end or whole input for Quick Replies autocomplete
  const slashQuery = useMemo(() => {
    if (composerTab !== 'reply' || dismissedSlash) return null;
    const match = replyText.match(/(?:^|\s)(\/[^\s]*)$/);
    return match ? match[1].toLowerCase() : null;
  }, [composerTab, replyText, dismissedSlash]);

  const filteredQuickReplies = useMemo(() => {
    if (slashQuery === null) return [];
    const term = slashQuery.slice(1);
    if (!term) return quickReplies;
    return quickReplies.filter(
      (qr) =>
        qr.shortcut.toLowerCase().includes(term) ||
        qr.title.toLowerCase().includes(term),
    );
  }, [slashQuery, quickReplies]);

  // Detect `@query` for internal notes mention autocomplete
  const mentionQuery = useMemo(() => {
    if (composerTab !== 'note' || dismissedMention) return null;
    const match = noteText.match(/(?:^|\s)@([^\s]*)$/);
    return match ? match[1].toLowerCase() : null;
  }, [composerTab, noteText, dismissedMention]);

  const filteredAgents = useMemo(() => {
    if (mentionQuery === null) return [];
    if (!mentionQuery) return agents;
    return agents.filter(
      (a) =>
        a.fullName.toLowerCase().includes(mentionQuery) ||
        (a.email ?? '').toLowerCase().includes(mentionQuery),
    );
  }, [mentionQuery, agents]);

  const applyQuickReply = (qr: QuickReplyItem) => {
    const resolvedText = qr.text.replace(/\{\{\s*nama\s*\}\}/gi, contactName || 'Kak');
    if (slashQuery !== null) {
      const next = replyText.replace(/(?:^|\s)(\/[^\s]*)$/, (full, token: string) => {
        const prefix = full.slice(0, full.length - token.length);
        return `${prefix}${resolvedText}`;
      });
      onReplyTextChange(next);
    } else {
      onReplyTextChange(resolvedText);
    }
    setDismissedSlash(true);
    setSlashIndex(0);
  };

  const applyMention = (agent: AgentItem) => {
    const handle = agent.fullName.split(' ')[0].replace(/[^a-zA-Z0-9._-]/g, '');
    const next = noteText.replace(/(?:^|\s)@([^\s]*)$/, (full, raw: string) => {
      const prefix = full.slice(0, full.length - (raw.length + 1));
      return `${prefix}@${handle} `;
    });
    setNoteText(next);
    setMentionedIds((prev) => (prev.includes(agent.id) ? prev : [...prev, agent.id]));
    setDismissedMention(true);
    setMentionIndex(0);
  };

  const handleReplySubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const clean = replyText.trim();
    if (!clean) return;
    notifyTyping(false);
    onReplyTextChange('');
    setDismissedSlash(false);
    onSendReply(clean);
  };

  const handleReplyKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (filteredQuickReplies.length > 0 && slashQuery !== null) {
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        setSlashIndex((prev) => (prev + 1) % filteredQuickReplies.length);
        return;
      }
      if (e.key === 'ArrowUp') {
        e.preventDefault();
        setSlashIndex(
          (prev) => (prev - 1 + filteredQuickReplies.length) % filteredQuickReplies.length,
        );
        return;
      }
      if (e.key === 'Enter' || e.key === 'Tab') {
        e.preventDefault();
        applyQuickReply(filteredQuickReplies[slashIndex] ?? filteredQuickReplies[0]);
        return;
      }
      if (e.key === 'Escape') {
        e.preventDefault();
        setDismissedSlash(true);
      }
    }
  };

  const handleNoteKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (filteredAgents.length > 0 && mentionQuery !== null) {
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        setMentionIndex((prev) => (prev + 1) % filteredAgents.length);
        return;
      }
      if (e.key === 'ArrowUp') {
        e.preventDefault();
        setMentionIndex((prev) => (prev - 1 + filteredAgents.length) % filteredAgents.length);
        return;
      }
      if (e.key === 'Enter' || e.key === 'Tab') {
        e.preventDefault();
        applyMention(filteredAgents[mentionIndex] ?? filteredAgents[0]);
        return;
      }
      if (e.key === 'Escape') {
        e.preventDefault();
        setDismissedMention(true);
      }
    }
  };

  const handleNoteSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!noteText.trim()) return;
    const ok = await onAddNote(noteText.trim(), mentionedIds);
    if (ok) {
      setNoteText('');
      setMentionedIds([]);
      setDismissedMention(false);
    }
  };

  const handleRelaySubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!relayText.trim() || relaying) return;
    const ok = await onRelayViaBot(relayText.trim());
    if (ok) setRelayText('');
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    const err = validateClientFile(file);
    if (err) {
      await alertDialog({
        title: 'File Tidak Dapat Dikirim',
        message: err,
        variant: 'warning',
      });
      return;
    }

    const caption = replyText.trim();
    if (caption) onReplyTextChange('');
    onSendMedia(file, caption);
  };

  const startVoiceRecording = async () => {
    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
      await alertDialog({
        title: 'Mikrofon Tidak Tersedia',
        message: 'Browser Anda tidak mendukung perekaman suara langsung. Anda tetap dapat mengunggah file audio.',
        variant: 'warning',
      });
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const preferredMime = MediaRecorder.isTypeSupported('audio/ogg;codecs=opus')
        ? 'audio/ogg'
        : MediaRecorder.isTypeSupported('audio/webm;codecs=opus')
          ? 'audio/webm'
          : 'audio/webm';

      const recorder = new MediaRecorder(stream, { mimeType: preferredMime });
      recordChunksRef.current = [];
      recordCancelledRef.current = false;

      recorder.ondataavailable = (ev) => {
        if (ev.data.size > 0) recordChunksRef.current.push(ev.data);
      };

      recorder.onstop = () => {
        stream.getTracks().forEach((t) => t.stop());
        if (recordTimerRef.current) {
          clearInterval(recordTimerRef.current);
          recordTimerRef.current = null;
        }
        setIsRecording(false);
        setRecordSeconds(0);

        if (recordCancelledRef.current || recordChunksRef.current.length === 0) return;
        const ext = preferredMime.includes('ogg') ? 'ogg' : 'webm';
        const blob = new Blob(recordChunksRef.current, { type: preferredMime });
        const file = new File([blob], `voice-note-${Date.now()}.${ext}`, {
          type: preferredMime,
        });
        onSendMedia(file, '[Voice Note]');
      };

      mediaRecorderRef.current = recorder;
      recorder.start();
      setIsRecording(true);
      setRecordSeconds(0);
      recordTimerRef.current = setInterval(() => {
        setRecordSeconds((prev) => prev + 1);
      }, 1000);
    } catch {
      await alertDialog({
        title: 'Izin Mikrofon Ditolak',
        message: 'Aktifkan izin mikrofon di browser Anda untuk merekam Voice Note.',
        variant: 'warning',
      });
    }
  };

  const stopVoiceRecording = (cancel = false) => {
    recordCancelledRef.current = cancel;
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
      mediaRecorderRef.current.stop();
    }
  };

  const handleSaveQuickReply = async (e: React.FormEvent) => {
    e.preventDefault();
    const ok = await onCreateQuickReply({
      shortcut: qrShortcut,
      title: qrTitle,
      text: qrText,
    });
    if (ok) {
      setQrShortcut('');
      setQrTitle('');
      setQrText('');
      setShowAddQuickReply(false);
    }
  };

  const handleDeleteQr = async (qr: QuickReplyItem) => {
    const confirmed = await confirmDialog({
      title: 'Hapus Template Balas Cepat',
      message: `Yakin ingin menghapus template "${qr.shortcut} — ${qr.title}"?`,
      confirmLabel: 'Hapus',
      cancelLabel: 'Batal',
      danger: true,
    });
    if (confirmed) {
      await onDeleteQuickReply(qr.id);
    }
  };

  return (
    <div className="relative border-t border-slate-200 bg-white">
      {/* Quick Replies Bar */}
      <div className="border-b border-slate-100 bg-slate-50/70 px-3 py-2">
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-500">
            <Zap className="h-3 w-3 text-amber-500" strokeWidth={1.75} /> Balas Cepat (ketik /):
          </span>
          {quickReplies.map((qr) => (
            <span
              key={qr.id}
              className="group inline-flex items-center rounded-full border border-slate-200 bg-white text-[11px] font-medium text-slate-700 transition hover:border-primary/40 hover:bg-accent"
            >
              <button
                type="button"
                onClick={() => {
                  onComposerTabChange('reply');
                  applyQuickReply(qr);
                }}
                title={`${qr.title}: ${qr.text}`}
                className="px-2.5 py-0.5 hover:text-accent-foreground"
              >
                {qr.shortcut}
              </button>
              <button
                type="button"
                onClick={() => void handleDeleteQr(qr)}
                title="Hapus template"
                className="hidden pr-1.5 text-slate-400 hover:text-rose-600 group-hover:inline-flex"
              >
                <Trash2 className="h-2.5 w-2.5" strokeWidth={1.75} />
              </button>
            </span>
          ))}
          <button
            type="button"
            onClick={() => setShowAddQuickReply((prev) => !prev)}
            className="inline-flex items-center gap-0.5 rounded-full bg-slate-200/70 px-2 py-0.5 text-[11px] font-medium text-slate-600 hover:bg-slate-200"
          >
            <Plus className="h-3 w-3" strokeWidth={1.75} /> Template
          </button>
        </div>

        {showAddQuickReply && (
          <form
            onSubmit={handleSaveQuickReply}
            className="mt-2 grid grid-cols-1 gap-2 rounded-xl border border-slate-200 bg-white p-2.5 sm:grid-cols-4"
          >
            <input
              required
              placeholder="/promo"
              value={qrShortcut}
              onChange={(e) => setQrShortcut(e.target.value)}
              className="rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs outline-none focus:border-primary"
            />
            <input
              required
              placeholder="Judul template"
              value={qrTitle}
              onChange={(e) => setQrTitle(e.target.value)}
              className="rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs outline-none focus:border-primary"
            />
            <input
              required
              placeholder="Isi pesan (gunakan {{nama}} untuk sapaan)"
              value={qrText}
              onChange={(e) => setQrText(e.target.value)}
              className="rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs outline-none focus:border-primary sm:col-span-2"
            />
            <button
              type="submit"
              className="rounded-lg bg-primary px-3 py-1.5 text-xs font-semibold text-primary-foreground hover:bg-primary-hover sm:col-span-4"
            >
              Simpan Template Balas Cepat
            </button>
          </form>
        )}
      </div>

      {/* Slash Command Autocomplete Popup */}
      {slashQuery !== null && filteredQuickReplies.length > 0 && (
        <div className="absolute bottom-full left-3 right-3 z-30 mb-1 max-h-52 overflow-y-auto rounded-xl border border-slate-200 bg-white p-1.5 shadow-xl">
          <div className="px-2 py-1 text-[10px] font-semibold uppercase tracking-wide text-slate-400">
            Pilih Template Balas Cepat (↑/↓ & Enter)
          </div>
          {filteredQuickReplies.map((qr, idx) => (
            <button
              key={qr.id}
              type="button"
              onClick={() => applyQuickReply(qr)}
              className={`flex w-full items-start justify-between gap-2 rounded-lg px-2.5 py-2 text-left text-xs ${
                idx === slashIndex ? 'bg-accent text-accent-foreground' : 'hover:bg-slate-50'
              }`}
            >
              <div className="min-w-0">
                <div className="font-semibold">
                  {qr.shortcut} <span className="font-normal text-slate-500">&bull; {qr.title}</span>
                </div>
                <div className="truncate text-[11px] text-slate-500">{qr.text}</div>
              </div>
            </button>
          ))}
        </div>
      )}

      {/* @Mention Autocomplete Popup */}
      {mentionQuery !== null && filteredAgents.length > 0 && (
        <div className="absolute bottom-full left-3 right-3 z-30 mb-1 max-h-48 overflow-y-auto rounded-xl border border-amber-200 bg-white p-1.5 shadow-xl">
          <div className="px-2 py-1 text-[10px] font-semibold uppercase tracking-wide text-amber-700">
            Sebut Rekan Tim (@mention)
          </div>
          {filteredAgents.map((agent, idx) => (
            <button
              key={agent.id}
              type="button"
              onClick={() => applyMention(agent)}
              className={`flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-left text-xs ${
                idx === mentionIndex ? 'bg-amber-50 text-amber-900' : 'hover:bg-slate-50'
              }`}
            >
              <span className="font-semibold">{agent.fullName}</span>
              {agent.email && <span className="text-[11px] text-slate-400">{agent.email}</span>}
            </button>
          ))}
        </div>
      )}

      {/* Composer Mode Tabs */}
      <div className="flex items-center justify-between border-b border-slate-100 px-3 pt-2">
        <div className="flex gap-1 text-xs font-semibold">
          <button
            type="button"
            onClick={() => onComposerTabChange('reply')}
            className={`rounded-t-lg px-3 py-1.5 transition ${
              composerTab === 'reply'
                ? 'border-b-2 border-primary text-primary'
                : 'text-slate-500 hover:text-slate-800'
            }`}
          >
            Balas WhatsApp
          </button>
          <button
            type="button"
            onClick={() => onComposerTabChange('note')}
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
            onClick={() => onComposerTabChange('bot_relay')}
            className={`rounded-t-lg px-3 py-1.5 transition ${
              composerTab === 'bot_relay'
                ? 'border-b-2 border-indigo-600 bg-indigo-50/70 text-indigo-700'
                : 'text-slate-500 hover:text-slate-800'
            }`}
          >
            Jawab via Bot
          </button>
        </div>

        <button
          type="button"
          onClick={onResolveTicket}
          className="mb-1 inline-flex items-center gap-1 rounded-lg bg-emerald-50 px-2.5 py-1 text-[11px] font-semibold text-emerald-700 transition hover:bg-emerald-100"
        >
          <CheckCircle2 className="h-3.5 w-3.5" strokeWidth={1.75} />
          Selesaikan Tiket
        </button>
      </div>

      {/* Composer Body */}
      {composerTab === 'reply' ? (
        isRecording ? (
          <div className="flex items-center justify-between gap-3 bg-rose-50/70 p-3">
            <div className="flex items-center gap-2 text-xs font-semibold text-rose-700">
              <span className="h-2.5 w-2.5 animate-pulse rounded-full bg-rose-600" />
              Merekam Voice Note...{' '}
              <span className="tabular-nums">{formatDuration(recordSeconds)}</span>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => stopVoiceRecording(true)}
                className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
              >
                <X className="h-3.5 w-3.5" strokeWidth={1.75} />
                Batal
              </button>
              <button
                type="button"
                onClick={() => stopVoiceRecording(false)}
                className="inline-flex items-center gap-1 rounded-lg bg-primary px-3 py-1.5 text-xs font-semibold text-primary-foreground hover:bg-primary-hover"
              >
                <Square className="h-3 w-3 fill-current" strokeWidth={1.75} />
                Kirim Suara
              </button>
            </div>
          </div>
        ) : (
          <form onSubmit={handleReplySubmit} className="flex items-center gap-2 p-3">
            <label
              title="Lampirkan Gambar, Audio, atau Dokumen (PDF/Word/Excel)"
              className="inline-flex h-10 w-10 shrink-0 cursor-pointer items-center justify-center rounded-lg border border-slate-200 text-slate-500 transition hover:bg-slate-50 hover:text-primary"
            >
              <Paperclip className="h-4 w-4" strokeWidth={1.75} />
              <input
                type="file"
                accept={ALLOWED_EXTENSIONS.join(',')}
                onChange={(e) => void handleFileChange(e)}
                className="hidden"
              />
            </label>

            <button
              type="button"
              onClick={() => void startVoiceRecording()}
              title="Rekam Voice Note"
              className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-slate-200 text-slate-500 transition hover:bg-slate-50 hover:text-primary"
            >
              <Mic className="h-4 w-4" strokeWidth={1.75} />
            </button>

            <input
              value={replyText}
              onChange={(e) => {
                setDismissedSlash(false);
                setSlashIndex(0);
                onReplyTextChange(e.target.value);
                notifyTyping(Boolean(e.target.value.trim()));
              }}
              onKeyDown={handleReplyKeyDown}
              placeholder="Ketik balasan atau ketik / untuk Balas Cepat..."
              className="flex-1 rounded-lg border border-slate-200 px-3.5 py-2 text-sm outline-none transition focus:border-primary focus:ring-2 focus:ring-primary/20"
            />
            <button
              type="submit"
              disabled={!replyText.trim()}
              className="inline-flex items-center gap-1.5 rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground transition hover:bg-primary-hover disabled:opacity-50"
            >
              <Send className="h-4 w-4" strokeWidth={1.75} />
              <span className="hidden sm:inline">Kirim</span>
            </button>
          </form>
        )
      ) : composerTab === 'note' ? (
        <form
          onSubmit={handleNoteSubmit}
          className="flex items-center gap-2 bg-amber-50/70 p-3"
        >
          <input
            value={noteText}
            onChange={(e) => {
              setDismissedMention(false);
              setMentionIndex(0);
              setNoteText(e.target.value);
            }}
            onKeyDown={handleNoteKeyDown}
            placeholder="Tulis catatan internal (ketik @ untuk menyebut rekan tim)..."
            className="flex-1 rounded-lg border border-amber-200 bg-white px-3.5 py-2 text-sm outline-none focus:border-amber-500 focus:ring-2 focus:ring-amber-200/60"
          />
          <button
            type="submit"
            disabled={!noteText.trim()}
            className="inline-flex items-center gap-1.5 rounded-lg bg-amber-600 px-4 py-2 text-sm font-semibold text-white transition hover:bg-amber-700 disabled:opacity-50"
          >
            Simpan Catatan
          </button>
        </form>
      ) : (
        <form
          onSubmit={handleRelaySubmit}
          className="flex flex-col gap-2 bg-indigo-50/60 p-3"
        >
          <p className="text-[11px] font-medium text-indigo-800">
            Tulis keputusan singkat (misal: &quot;kasih diskon 20% jadi Rp 79.200/eks, gratis ongkir&quot;).
            Bot akan merangkai bahasa yang ramah, mengirim ke WA pelanggan, dan melanjutkan chat otomatis.
          </p>
          <div className="flex items-center gap-2">
            <input
              value={relayText}
              onChange={(e) => setRelayText(e.target.value)}
              disabled={relaying}
              placeholder="Ketik keputusan untuk diteruskan oleh Bot..."
              className="flex-1 rounded-lg border border-indigo-200 bg-white px-3.5 py-2 text-sm outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-200/60"
            />
            <button
              type="submit"
              disabled={relaying || !relayText.trim()}
              className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-4 py-2 text-sm font-semibold text-white transition hover:bg-indigo-700 disabled:opacity-50"
            >
              <Send className="h-4 w-4" strokeWidth={1.75} />
              {relaying ? 'Bot Mengirim...' : 'Teruskan via Bot'}
            </button>
          </div>
        </form>
      )}
    </div>
  );
});
