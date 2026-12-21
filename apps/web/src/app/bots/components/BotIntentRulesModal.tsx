'use client';

import { useState } from 'react';
import { Trash2, X } from 'lucide-react';
import { useUiFeedback } from '@/components/UiFeedback';
import { apiFetch } from '@/lib/api';
import type { BotConfigItem, IntentRuleItem } from '../types';

interface BotIntentRulesModalProps {
  open: boolean;
  onClose: () => void;
  configs: BotConfigItem[];
  intentRules: IntentRuleItem[];
  onChanged: () => Promise<void>;
}

export function BotIntentRulesModal({
  open,
  onClose,
  configs,
  intentRules,
  onChanged,
}: BotIntentRulesModalProps) {
  const { toast, confirmDialog } = useUiFeedback();
  const [intentName, setIntentName] = useState('');
  const [intentKeywords, setIntentKeywords] = useState('');
  const [intentMatchType, setIntentMatchType] = useState<'contains' | 'exact' | 'regex'>(
    'contains',
  );
  const [intentTargetRole, setIntentTargetRole] = useState('bot_sales');
  const [intentAttitude, setIntentAttitude] = useState('');
  const [intentAutoReply, setIntentAutoReply] = useState('');
  const [intentPriority, setIntentPriority] = useState(10);
  const [saving, setSaving] = useState(false);

  if (!open) return null;

  const handleCreateIntentRule = async (e: React.FormEvent) => {
    e.preventDefault();
    const keywords = (
      intentMatchType === 'regex' ? intentKeywords.split(/\r?\n/) : intentKeywords.split(',')
    )
      .map((k) => k.trim())
      .filter(Boolean);

    if (keywords.length === 0) {
      toast('Isi minimal satu kata kunci atau pola pemicu.', 'info');
      return;
    }

    if (intentMatchType === 'regex') {
      for (const pattern of keywords) {
        if (pattern.length > 120) {
          toast('Pola regex maksimal 120 karakter.', 'info');
          return;
        }
        if (/(\([^)]*[+*][^)]*\))[+*]/.test(pattern) || /\.\*\.\*/.test(pattern)) {
          toast(`Pola regex berisiko lambat (ReDoS): ${pattern}`, 'info');
          return;
        }
        try {
          new RegExp(pattern, 'i');
        } catch {
          toast(`Pola regex tidak valid: ${pattern}`, 'info');
          return;
        }
      }
    }

    setSaving(true);
    try {
      await apiFetch('/bots/intents', {
        method: 'POST',
        body: JSON.stringify({
          intentName,
          triggerKeywords: keywords,
          matchType: intentMatchType,
          targetBotRole: intentTargetRole,
          attitudePrompt: intentAttitude,
          autoReplyTemplate: intentAutoReply.trim() || undefined,
          priority: intentPriority,
        }),
      });
      setIntentName('');
      setIntentKeywords('');
      setIntentMatchType('contains');
      setIntentAttitude('');
      setIntentAutoReply('');
      toast('Aturan intent berhasil ditambahkan.', 'success');
      await onChanged();
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Gagal menyimpan aturan intent.', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteIntentRule = async (rule: IntentRuleItem) => {
    const ok = await confirmDialog({
      title: 'Hapus Aturan Intent?',
      message: `Hapus aturan intent "${rule.intentName}"?`,
      confirmLabel: 'Ya, Hapus',
      cancelLabel: 'Batal',
      danger: true,
    });
    if (!ok) return;

    try {
      await apiFetch(`/bots/intents/${rule.id}`, { method: 'DELETE' });
      toast('Aturan intent berhasil dihapus.', 'success');
      await onChanged();
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Gagal menghapus aturan intent.', 'error');
    }
  };

  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-900/60 p-4 backdrop-blur-[2px]">
      <div className="flex max-h-[90vh] w-full max-w-4xl flex-col overflow-hidden rounded-2xl border border-border bg-card shadow-2xl">
        <div className="flex items-center justify-between border-b border-border px-6 py-4">
          <div>
            <h2 className="text-lg font-bold text-foreground">Aturan Intent &amp; Sikap Bot</h2>
            <p className="text-xs text-muted-foreground">
              Arahkan kata kunci tertentu ke bot yang tepat lengkap dengan sikap jawabnya agar bot
              tidak pernah salah sikap.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl p-2 text-muted-foreground transition hover:bg-muted"
          >
            <X className="h-5 w-5" strokeWidth={1.75} />
          </button>
        </div>

        <div className="flex-1 space-y-5 overflow-y-auto p-6">
          <form
            onSubmit={(e) => void handleCreateIntentRule(e)}
            className="space-y-3 rounded-xl border border-border bg-muted/40 p-4"
          >
            <div className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
              Tambah Aturan Intent Baru
            </div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <input
                required
                placeholder="Nama Intent (misal: Cek Kiriman SO)"
                value={intentName}
                onChange={(e) => setIntentName(e.target.value)}
                className="rounded-lg border border-border bg-background px-3 py-2 text-xs text-foreground focus:border-primary focus:outline-none"
              />
              <select
                value={intentTargetRole}
                onChange={(e) => setIntentTargetRole(e.target.value)}
                className="rounded-lg border border-border bg-background px-3 py-2 text-xs text-foreground focus:border-primary focus:outline-none"
              >
                {configs.map((b) => (
                  <option key={b.botRole} value={b.botRole}>
                    Arahkan ke: {b.displayName || b.botRole}
                  </option>
                ))}
                <option value="human">Langsung ke Admin Manusia</option>
              </select>
              <input
                type="number"
                placeholder="Prioritas (10)"
                value={intentPriority}
                onChange={(e) => setIntentPriority(Number(e.target.value))}
                className="rounded-lg border border-border bg-background px-3 py-2 text-xs text-foreground tabular-nums focus:border-primary focus:outline-none"
              />
            </div>

            <div className="space-y-1.5">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-4">
                <select
                  aria-label="Mode pencocokan kata kunci"
                  value={intentMatchType}
                  onChange={(e) =>
                    setIntentMatchType(e.target.value as 'contains' | 'exact' | 'regex')
                  }
                  className="h-9 rounded-lg border border-border bg-background px-3 text-xs font-medium text-foreground focus:border-primary focus:outline-none"
                >
                  <option value="contains">Mengandung (Contains)</option>
                  <option value="exact">Persis Sama (Exact)</option>
                  <option value="regex">Pola Regex (Aman)</option>
                </select>
                {intentMatchType === 'regex' ? (
                  <textarea
                    required
                    rows={2}
                    placeholder="Satu pola regex per baris (misal: ^(cek|lacak)\s+resi\b)"
                    value={intentKeywords}
                    onChange={(e) => setIntentKeywords(e.target.value)}
                    className="rounded-lg border border-border bg-background px-3 py-2 font-mono text-xs text-foreground focus:border-primary focus:outline-none sm:col-span-3"
                  />
                ) : (
                  <input
                    required
                    placeholder={
                      intentMatchType === 'exact'
                        ? 'Kalimat persis sama, pisahkan dengan koma (misal: halo, cek poin, menu)'
                        : 'Kata kunci pemicu, pisahkan dengan koma (misal: kirim, so, resi, status pesanan)'
                    }
                    value={intentKeywords}
                    onChange={(e) => setIntentKeywords(e.target.value)}
                    className="h-9 rounded-lg border border-border bg-background px-3 text-xs text-foreground focus:border-primary focus:outline-none sm:col-span-3"
                  />
                )}
              </div>
              <p className="text-[11px] text-muted-foreground">
                {intentMatchType === 'regex'
                  ? 'Case-insensitive, 1 pola per baris (agar koma pada quantifier seperti {3,5} tetap aman). Maks. 120 karakter dan tanpa nested quantifier.'
                  : intentMatchType === 'exact'
                    ? 'Cocok hanya jika seluruh pesan pelanggan persis sama dengan salah satu kata kunci (mengabaikan huruf besar/kecil).'
                    : 'Cocok jika pesan pelanggan mengandung salah satu kata kunci di posisi mana pun.'}
              </p>
            </div>

            <textarea
              required
              rows={2}
              placeholder="Sikap & arahan jawaban bot (misal: Jawab dengan empati dan langsung sebutkan status pengiriman & nomor resinya.)"
              value={intentAttitude}
              onChange={(e) => setIntentAttitude(e.target.value)}
              className="w-full rounded-lg border border-border bg-background p-3 text-xs text-foreground focus:border-primary focus:outline-none"
            />
            <div>
              <textarea
                rows={2}
                placeholder="Jawaban Instan Hemat Token (Opsional — 0 Token AI). Kosongkan jika ingin tetap dijawab AI. Bisa pakai: {{company_name}}, {{company_address}}, {{company_phone}}, {{company_website}}, {{customer_name}}"
                value={intentAutoReply}
                onChange={(e) => setIntentAutoReply(e.target.value)}
                className="w-full rounded-lg border border-emerald-200 bg-emerald-50/40 p-3 text-xs text-foreground focus:border-primary focus:outline-none dark:border-emerald-900/50 dark:bg-emerald-950/20"
              />
            </div>
            <button
              type="submit"
              disabled={saving}
              className="rounded-lg bg-primary px-4 py-2 text-xs font-semibold text-primary-foreground transition hover:bg-primary-hover disabled:opacity-50"
            >
              {saving ? 'Menyimpan...' : '+ Simpan Aturan Intent'}
            </button>
          </form>

          <div className="space-y-2.5">
            {intentRules.length === 0 ? (
              <p className="py-6 text-center text-xs text-muted-foreground">
                Belum ada aturan intent khusus. Tambahkan aturan di atas agar routing &amp; sikap
                bot makin akurat.
              </p>
            ) : (
              intentRules.map((rule) => (
                <div
                  key={rule.id}
                  className="flex items-start justify-between gap-3 rounded-xl border border-border bg-card p-4"
                >
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-semibold text-foreground">
                        {rule.intentName}
                      </span>
                      <span className="rounded-full bg-indigo-50 px-2.5 py-0.5 text-[11px] font-medium text-indigo-700 dark:bg-indigo-500/15 dark:text-indigo-300">
                        {rule.targetBotRole === 'human'
                          ? 'Admin Manusia'
                          : configs.find((c) => c.botRole === rule.targetBotRole)?.displayName ||
                            rule.targetBotRole}
                      </span>
                      <span
                        className={`rounded-full border px-2 py-0.5 text-[11px] font-semibold ${
                          rule.matchType === 'regex'
                            ? 'border-amber-200 bg-amber-50 text-amber-700 dark:border-amber-900/60 dark:bg-amber-950/40 dark:text-amber-300'
                            : rule.matchType === 'exact'
                              ? 'border-sky-200 bg-sky-50 text-sky-700 dark:border-sky-900/60 dark:bg-sky-950/40 dark:text-sky-300'
                              : 'border-border bg-muted text-muted-foreground'
                        }`}
                      >
                        {rule.matchType === 'regex'
                          ? 'Regex'
                          : rule.matchType === 'exact'
                            ? 'Exact'
                            : 'Contains'}
                      </span>
                      <span className="rounded-full bg-muted px-2 py-0.5 text-[10px] font-medium text-muted-foreground tabular-nums">
                        Prioritas {rule.priority}
                      </span>
                      {rule.autoReplyTemplate && (
                        <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-semibold text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300">
                          0-Token Instan
                        </span>
                      )}
                    </div>
                    <div className="mt-1 text-xs text-muted-foreground">
                      {rule.matchType === 'regex' ? 'Pola regex: ' : 'Kata kunci: '}
                      <span className={rule.matchType === 'regex' ? 'font-mono text-[11px]' : ''}>
                        {rule.triggerKeywords.join(rule.matchType === 'regex' ? ' | ' : ', ')}
                      </span>
                    </div>
                    <div className="mt-1 text-xs text-foreground">
                      <strong>Sikap:</strong> {rule.attitudePrompt}
                    </div>
                    {rule.autoReplyTemplate && (
                      <div className="mt-1 text-xs text-emerald-700 dark:text-emerald-400">
                        <strong>Jawaban Instan:</strong> {rule.autoReplyTemplate}
                      </div>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() => void handleDeleteIntentRule(rule)}
                    className="rounded-lg p-1.5 text-muted-foreground transition hover:bg-rose-50 hover:text-rose-600 dark:hover:bg-rose-950/40"
                    title="Hapus aturan intent"
                  >
                    <Trash2 className="h-4 w-4" strokeWidth={1.75} />
                  </button>
                </div>
              ))
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
