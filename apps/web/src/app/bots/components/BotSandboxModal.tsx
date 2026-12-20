'use client';

import { useState } from 'react';
import {
  AlertTriangle,
  Clock,
  FileText,
  FlaskConical,
  RotateCcw,
  Send,
  ShieldCheck,
  X,
} from 'lucide-react';
import { WhatsAppText } from '@/components/WhatsAppText';
import { useUiFeedback } from '@/components/UiFeedback';
import { simulateBotChatApi } from '../bots-api';
import type { BotConfigItem, SandboxAttachment, SandboxMeta } from '../types';

interface BotSandboxModalProps {
  open: boolean;
  onClose: () => void;
  bots: BotConfigItem[];
}

interface SimMsg {
  role: 'user' | 'model';
  text: string;
  attachments?: SandboxAttachment[];
  tokensUsed?: number;
  sandboxMeta?: SandboxMeta;
}

export function BotSandboxModal({ open, onClose, bots }: BotSandboxModalProps) {
  const { toast } = useUiFeedback();
  const [selectedRole, setSelectedRole] = useState(bots[0]?.botRole ?? 'bot_sales');
  const [simulateOutsideHours, setSimulateOutsideHours] = useState(false);
  const [message, setMessage] = useState('');
  const [thread, setThread] = useState<SimMsg[]>([]);
  const [loading, setLoading] = useState(false);

  if (!open) return null;

  const effectiveRole =
    bots.some((b) => b.botRole === selectedRole) ? selectedRole : (bots[0]?.botRole ?? 'bot_sales');
  const activeBot = bots.find((b) => b.botRole === effectiveRole);

  const handleSend = async (e: React.FormEvent) => {
    e.preventDefault();
    const userMsg = message.trim();
    if (!userMsg || loading) return;

    const history = thread.map((m) => ({ role: m.role, text: m.text }));
    setThread((prev) => [...prev, { role: 'user', text: userMsg }]);
    setMessage('');
    setLoading(true);
    try {
      const res = await simulateBotChatApi(effectiveRole, {
        message: userMsg,
        history,
        simulateOutsideHours,
      });
      setThread((prev) => [
        ...prev,
        {
          role: 'model',
          text: res.reply,
          attachments: res.attachments,
          tokensUsed: res.tokensUsed,
          sandboxMeta: res.sandboxMeta,
        },
      ]);
    } catch (err) {
      toast(
        err instanceof Error ? err.message : 'Gagal menjalankan simulasi bot.',
        'info',
      );
    } finally {
      setLoading(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Sandbox Pengujian Bot"
    >
      <div
        className="crm-modal-backdrop fixed inset-0 bg-black/50 backdrop-blur-sm"
        onClick={onClose}
      />
      <div className="crm-modal-panel relative z-10 flex max-h-[88vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-border bg-card shadow-xl">
        <div className="flex items-center justify-between border-b border-border px-5 py-4">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-primary/10 text-primary">
              <FlaskConical className="h-4 w-4" strokeWidth={1.75} />
            </div>
            <div>
              <h3 className="text-sm font-semibold text-foreground">
                Sandbox Pengujian Bot (Tanpa Kirim WA)
              </h3>
              <p className="text-[11px] text-muted-foreground">
                Uji kecocokan intent, guardrail anti-halusinasi, jam kerja (OOO), dan deteksi handover.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-muted-foreground hover:bg-muted"
          >
            <X className="h-4 w-4" strokeWidth={1.75} />
          </button>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border bg-muted/30 px-5 py-2.5">
          <div className="flex items-center gap-2">
            <span className="text-[11px] font-medium text-muted-foreground">Bot:</span>
            <select
              value={effectiveRole}
              onChange={(e) => {
                setSelectedRole(e.target.value);
                setThread([]);
              }}
              className="h-8 rounded-lg border border-border bg-background px-2.5 text-xs font-medium text-foreground focus:border-primary focus:outline-none"
            >
              {bots.map((b) => (
                <option key={b.botRole} value={b.botRole}>
                  {b.displayName || b.botRole}
                </option>
              ))}
            </select>
          </div>

          <label className="inline-flex items-center gap-1.5 text-[11px] font-medium text-foreground cursor-pointer">
            <input
              type="checkbox"
              checked={simulateOutsideHours}
              onChange={(e) => setSimulateOutsideHours(e.target.checked)}
              className="h-3.5 w-3.5 accent-primary"
            />
            <Clock className="h-3.5 w-3.5 text-muted-foreground" strokeWidth={1.75} />
            Simulasi di luar jam kerja
          </label>
        </div>

        <div className="flex-1 space-y-3 overflow-y-auto bg-background/50 p-5">
          {thread.length === 0 ? (
            <div className="rounded-xl border border-dashed border-border bg-card px-4 py-10 text-center text-xs text-muted-foreground">
              Kirim pesan uji di bawah untuk melihat respons {activeBot?.displayName || effectiveRole}, apakah memicu intent khusus, atau mengaktifkan handover ke Admin.
            </div>
          ) : (
            thread.map((msg, idx) => (
              <div
                key={idx}
                className={`flex flex-col ${msg.role === 'user' ? 'items-end' : 'items-start'}`}
              >
                <div
                  className={`max-w-[85%] rounded-2xl px-3.5 py-2.5 text-xs leading-relaxed ${
                    msg.role === 'user'
                      ? 'bg-primary text-primary-foreground'
                      : 'border border-border bg-card text-foreground'
                  }`}
                >
                  <WhatsAppText text={msg.text} />
                  {msg.attachments && msg.attachments.length > 0 && (
                    <div className="mt-2 space-y-1 border-t border-border pt-2">
                      {msg.attachments.map((att) => (
                        <div
                          key={att.id}
                          className="flex items-center gap-1.5 rounded-lg bg-emerald-50 px-2 py-1 text-[11px] font-medium text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300"
                        >
                          <FileText className="h-3.5 w-3.5 shrink-0" strokeWidth={1.75} />
                          <span>
                            [{att.mediaType === 'image' ? 'Gambar' : 'PDF'}] {att.title}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                {msg.role === 'model' && msg.sandboxMeta && (
                  <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[10px]">
                    <span className="rounded-full border border-border bg-card px-2 py-0.5 text-muted-foreground">
                      Sumber: <span className="font-semibold text-foreground">{msg.sandboxMeta.triggeredRule}</span>
                    </span>
                    <span className="rounded-full border border-border bg-card px-2 py-0.5 text-muted-foreground tabular-nums">
                      Token: {(msg.tokensUsed ?? 0).toLocaleString('id-ID')} / {msg.sandboxMeta.maxTokensPerSession.toLocaleString('id-ID')}
                    </span>
                    {msg.sandboxMeta.strictGroundingActive && (
                      <span className="inline-flex items-center gap-0.5 rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 font-medium text-emerald-700 dark:border-emerald-900/60 dark:bg-emerald-950/40 dark:text-emerald-300">
                        <ShieldCheck className="h-2.5 w-2.5" /> Strict Grounding
                      </span>
                    )}
                    {msg.sandboxMeta.isOutsideHours && (
                      <span className="rounded-full border border-amber-200 bg-amber-50 px-2 py-0.5 font-medium text-amber-700 dark:border-amber-900/60 dark:bg-amber-950/40 dark:text-amber-300">
                        Luar Jam Kerja
                      </span>
                    )}
                    {msg.sandboxMeta.wouldTriggerHandover && (
                      <span className="inline-flex items-center gap-0.5 rounded-full border border-rose-200 bg-rose-50 px-2 py-0.5 font-semibold text-rose-700 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-300">
                        <AlertTriangle className="h-2.5 w-2.5" /> Akan Handover ke Admin
                      </span>
                    )}
                  </div>
                )}
              </div>
            ))
          )}
          {loading && (
            <div className="flex justify-start">
              <div className="inline-flex items-center gap-1.5 rounded-2xl border border-border bg-card px-3.5 py-2.5 text-xs text-muted-foreground">
                <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-primary" />
                <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-primary [animation-delay:120ms]" />
                <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-primary [animation-delay:240ms]" />
                <span className="ms-1 text-[11px]">Menyusun balasan sandbox...</span>
              </div>
            </div>
          )}
        </div>

        <form onSubmit={handleSend} className="flex items-center gap-2 border-t border-border bg-card px-5 py-3.5">
          <input
            value={message}
            onChange={(e) => setMessage(e.target.value)}
            placeholder="Ketik pesan uji (mis. harga produk, komplain, bicara admin)..."
            className="flex-1 rounded-xl border border-border bg-background px-3.5 py-2 text-xs text-foreground outline-none focus:border-primary"
          />
          <button
            type="submit"
            disabled={loading || !message.trim()}
            className="inline-flex items-center gap-1.5 rounded-xl bg-primary px-4 py-2 text-xs font-semibold text-primary-foreground hover:bg-primary-hover disabled:opacity-50"
          >
            <Send className="h-3.5 w-3.5" strokeWidth={1.75} />
            Kirim
          </button>
          {thread.length > 0 && (
            <button
              type="button"
              onClick={() => setThread([])}
              className="inline-flex items-center gap-1 rounded-xl border border-border px-3 py-2 text-xs font-medium text-muted-foreground hover:bg-muted"
            >
              <RotateCcw className="h-3.5 w-3.5" strokeWidth={1.75} />
              Reset
            </button>
          )}
        </form>
      </div>
    </div>
  );
}
