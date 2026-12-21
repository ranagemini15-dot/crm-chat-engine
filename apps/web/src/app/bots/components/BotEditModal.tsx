'use client';

import { useEffect, useState } from 'react';
import { Trash2, X } from 'lucide-react';
import { PasswordInput } from '@/components/PasswordInput';
import { useUiFeedback } from '@/components/UiFeedback';
import { apiFetch } from '@/lib/api';
import { DEFAULT_BOT_ROLES, PERSONA_PRESETS } from '../constants';
import type { BotConfigItem, BotToolsConfig, ChannelOption, WaFlowOption } from '../types';
import { BotGuardrailsPanel } from './BotGuardrailsPanel';

interface BotEditModalProps {
  bot: BotConfigItem | null;
  channels: ChannelOption[];
  waFlows: WaFlowOption[];
  onClose: () => void;
  onSaved: () => Promise<void>;
}

export function BotEditModal({ bot, channels, waFlows, onClose, onSaved }: BotEditModalProps) {
  const { toast, confirmDialog } = useUiFeedback();
  const [editingBot, setEditingBot] = useState<BotConfigItem | null>(null);
  const [editTab, setEditTab] = useState<'persona' | 'behavior' | 'guardrails' | 'model'>('persona');
  const [editApiKey, setEditApiKey] = useState('');
  const [clearEditApiKey, setClearEditApiKey] = useState(false);
  const [editSaving, setEditSaving] = useState(false);

  useEffect(() => {
    if (!bot) {
      setEditingBot(null);
      return;
    }
    const channelIds =
      bot.channelIds && bot.channelIds.length > 0
        ? bot.channelIds
        : bot.channelId
          ? [bot.channelId]
          : [];
    setEditingBot({
      ...bot,
      channelIds,
      toolsConfig: bot.toolsConfig ?? {},
    });
    setEditTab('persona');
    setEditApiKey('');
    setClearEditApiKey(false);
  }, [bot]);

  if (!editingBot) return null;

  const handleSaveEditBot = async (e: React.FormEvent) => {
    e.preventDefault();
    setEditSaving(true);
    try {
      const payload: Record<string, unknown> = {
        displayName: editingBot.displayName ?? editingBot.botRole,
        description: editingBot.description ?? '',
        channelId: editingBot.channelId ?? null,
        channelIds:
          editingBot.channelIds ?? (editingBot.channelId ? [editingBot.channelId] : []),
        isActive: editingBot.isActive,
        systemPrompt: editingBot.systemPrompt,
        modelName: editingBot.modelName || 'gemini-3.5-flash-lite',
        toolsConfig: editingBot.toolsConfig ?? {},
      };
      if (clearEditApiKey) {
        payload.clearApiKey = true;
      } else if (editApiKey.trim()) {
        payload.apiKey = editApiKey.trim();
      }
      await apiFetch(`/bots/${editingBot.botRole}`, {
        method: 'PATCH',
        body: JSON.stringify(payload),
      });
      toast(
        `Pengaturan "${editingBot.displayName || editingBot.botRole}" berhasil disimpan!`,
        'success',
      );
      setEditApiKey('');
      setClearEditApiKey(false);
      onClose();
      await onSaved();
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Gagal menyimpan pengaturan bot.', 'error');
    } finally {
      setEditSaving(false);
    }
  };

  const handleDeleteBot = async () => {
    const label = editingBot.displayName || editingBot.botRole;
    const ok = await confirmDialog({
      title: 'Hapus Bot?',
      message: `Hapus bot "${label}"? Konfigurasi bot ini akan dihapus permanen.`,
      confirmLabel: 'Ya, Hapus Bot',
      cancelLabel: 'Batal',
      danger: true,
    });
    if (!ok) return;

    try {
      await apiFetch(`/bots/${editingBot.botRole}`, { method: 'DELETE' });
      onClose();
      toast('Bot berhasil dihapus.', 'success');
      await onSaved();
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Gagal menghapus bot.', 'error');
    }
  };

  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-900/60 p-4 backdrop-blur-[2px]">
      <form
        onSubmit={(e) => void handleSaveEditBot(e)}
        className="flex max-h-[90vh] w-full max-w-xl flex-col overflow-hidden rounded-2xl border border-border bg-card shadow-2xl"
      >
        <div className="flex items-center justify-between border-b border-border px-6 py-4">
          <div>
            <h3 className="text-base font-bold text-foreground">
              Edit Pengaturan — {editingBot.displayName || editingBot.botRole}
            </h3>
            <p className="text-xs text-muted-foreground">
              Atur persona, gaya jawaban WhatsApp, batasan handover, dan model AI.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-muted-foreground transition hover:bg-muted"
          >
            <X className="h-4 w-4" strokeWidth={1.75} />
          </button>
        </div>

        <div className="flex flex-wrap gap-2 border-b border-border bg-muted/40 px-6 py-2.5 text-xs font-semibold">
          {[
            { id: 'persona', label: '1. Profil & Persona' },
            { id: 'behavior', label: '2. Gaya & Batasan' },
            { id: 'guardrails', label: '3. Guardrail & Jam Kerja' },
            { id: 'model', label: '4. Model AI & API Key' },
          ].map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() =>
                setEditTab(t.id as 'persona' | 'behavior' | 'guardrails' | 'model')
              }
              className={`rounded-lg px-3 py-1.5 transition ${
                editTab === t.id
                  ? 'bg-primary text-primary-foreground'
                  : 'text-muted-foreground hover:bg-muted'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        <div className="flex-1 space-y-3.5 overflow-y-auto px-6 py-4">
          {editTab === 'persona' && (
            <>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs font-medium text-foreground">
                    Nama Bot
                  </label>
                  <input
                    required
                    value={editingBot.displayName ?? editingBot.botRole}
                    onChange={(e) =>
                      setEditingBot({ ...editingBot, displayName: e.target.value })
                    }
                    className="w-full rounded-xl border border-border bg-background px-3 py-2 text-sm text-foreground focus:border-primary focus:outline-none"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-foreground">
                    Koneksi Nomor WhatsApp (Bisa Pilih Lebih dari 1)
                  </label>
                  <div className="max-h-36 space-y-1.5 overflow-y-auto rounded-xl border border-border bg-background p-2.5">
                    {channels.length === 0 ? (
                      <p className="text-xs text-muted-foreground">
                        Belum ada nomor WA terdaftar (mengikuti Router Utama).
                      </p>
                    ) : (
                      channels.map((ch) => {
                        const currentIds =
                          editingBot.channelIds && editingBot.channelIds.length > 0
                            ? editingBot.channelIds
                            : editingBot.channelId
                              ? [editingBot.channelId]
                              : [];
                        const checked = currentIds.includes(ch.id);
                        return (
                          <label
                            key={ch.id}
                            className="flex cursor-pointer items-center gap-2 rounded-lg px-2 py-1 text-xs text-foreground hover:bg-muted/60"
                          >
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={() => {
                                const nextIds = checked
                                  ? currentIds.filter((id) => id !== ch.id)
                                  : [...currentIds, ch.id];
                                setEditingBot({
                                  ...editingBot,
                                  channelIds: nextIds,
                                  channelId: nextIds[0] ?? null,
                                });
                              }}
                              className="h-3.5 w-3.5 rounded border-border accent-primary"
                            />
                            <span className="font-medium">{ch.name}</span>
                            {ch.phoneNumber && (
                              <span className="text-muted-foreground tabular-nums">
                                ({ch.phoneNumber})
                              </span>
                            )}
                          </label>
                        );
                      })
                    )}
                  </div>
                </div>
              </div>

              <div>
                <label className="mb-1 block text-xs font-medium text-foreground">
                  Deskripsi Singkat (Catatan Tim)
                </label>
                <input
                  placeholder="Misal: Sales utama produk Al-Quran & paket grosir"
                  value={editingBot.description ?? ''}
                  onChange={(e) =>
                    setEditingBot({ ...editingBot, description: e.target.value })
                  }
                  className="w-full rounded-xl border border-border bg-background px-3 py-2 text-xs text-foreground focus:border-primary focus:outline-none"
                />
              </div>

              <div className="flex items-center justify-between rounded-xl border border-border bg-muted/40 px-3.5 py-2.5">
                <div>
                  <span className="block text-xs font-semibold text-foreground">Status Bot</span>
                  <span className="text-[11px] text-muted-foreground">
                    Nonaktifkan sementara jika chat ingin ditangani penuh oleh admin.
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() =>
                    setEditingBot({ ...editingBot, isActive: !editingBot.isActive })
                  }
                  className={`rounded-full px-3.5 py-1 text-xs font-semibold transition ${
                    editingBot.isActive
                      ? 'bg-primary text-primary-foreground'
                      : 'bg-muted text-muted-foreground'
                  }`}
                >
                  {editingBot.isActive ? 'Aktif' : 'Nonaktif'}
                </button>
              </div>

              <div>
                <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2">
                  <label className="block text-xs font-medium text-foreground">
                    Karakter, Behavior &amp; Aturan Bot (Persona)
                  </label>
                  <div className="flex flex-wrap gap-1">
                    {PERSONA_PRESETS.map((preset) => (
                      <button
                        key={preset.label}
                        type="button"
                        onClick={() =>
                          setEditingBot({ ...editingBot, systemPrompt: preset.prompt })
                        }
                        className="rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-medium text-emerald-700 transition hover:bg-emerald-100 dark:bg-emerald-500/15 dark:text-emerald-300"
                      >
                        + {preset.label}
                      </button>
                    ))}
                  </div>
                </div>
                <textarea
                  rows={6}
                  placeholder="Contoh: Anda adalah Jasmin (Mine), muslimah usia 20-30 tahun yang ramah, taat, bermartabat, dan Sales profesional..."
                  value={editingBot.systemPrompt}
                  onChange={(e) =>
                    setEditingBot({ ...editingBot, systemPrompt: e.target.value })
                  }
                  className="w-full rounded-xl border border-border bg-background p-3 text-xs leading-relaxed text-foreground focus:border-primary focus:outline-none"
                />
              </div>
            </>
          )}

          {editTab === 'behavior' && (
            <div className="space-y-3.5">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs font-semibold text-foreground">
                    Panjang Jawaban WhatsApp
                  </label>
                  <select
                    value={editingBot.toolsConfig?.replyLength ?? 'normal'}
                    onChange={(e) =>
                      setEditingBot({
                        ...editingBot,
                        toolsConfig: {
                          ...editingBot.toolsConfig,
                          replyLength: e.target.value as 'short' | 'normal' | 'detailed',
                        },
                      })
                    }
                    className="w-full rounded-xl border border-border bg-background px-3 py-2 text-xs text-foreground focus:border-primary focus:outline-none"
                  >
                    <option value="short">Singkat &amp; Padat (2–3 kalimat)</option>
                    <option value="normal">Normal &amp; Seimbang (Rekomendasi)</option>
                    <option value="detailed">Detail &amp; Lengkap (Poin-poin)</option>
                  </select>
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-foreground">
                    Gaya Bahasa &amp; Emotikon
                  </label>
                  <select
                    value={editingBot.toolsConfig?.toneStyle ?? 'warm_emoji'}
                    onChange={(e) =>
                      setEditingBot({
                        ...editingBot,
                        toolsConfig: {
                          ...editingBot.toolsConfig,
                          toneStyle: e.target.value as 'warm_emoji' | 'formal' | 'casual',
                        },
                      })
                    }
                    className="w-full rounded-xl border border-border bg-background px-3 py-2 text-xs text-foreground focus:border-primary focus:outline-none"
                  >
                    <option value="warm_emoji">Hangat, Sopan + Emotikon Wajar</option>
                    <option value="formal">Formal &amp; Rapi (Minim Emotikon)</option>
                    <option value="casual">Santai &amp; Akrab</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="mb-1 block text-xs font-semibold text-foreground">
                  Kalimat Pengaman Jika Data Belum Ada di Katalog / Dokumen
                </label>
                <textarea
                  rows={3}
                  placeholder="Contoh: Mohon maaf kak, untuk produk tersebut Mine cek dulu ke tim gudang ya. Boleh ditunggu sebentar kak?"
                  value={editingBot.toolsConfig?.fallbackMessage ?? ''}
                  onChange={(e) =>
                    setEditingBot({
                      ...editingBot,
                      toolsConfig: {
                        ...editingBot.toolsConfig,
                        fallbackMessage: e.target.value,
                      },
                    })
                  }
                  className="w-full rounded-xl border border-border bg-background p-3 text-xs text-foreground focus:border-primary focus:outline-none"
                />
              </div>

              <div className="flex items-center justify-between gap-3 rounded-xl border border-border bg-muted/30 p-3.5">
                <div>
                  <div className="text-xs font-semibold text-foreground">
                    Auto Handover ke Admin Manusia
                  </div>
                  <div className="text-[11px] text-muted-foreground">
                    Bot otomatis mengalihkan chat ke Admin saat pelanggan komplain berat atau minta
                    bicara dengan CS manusia.
                  </div>
                </div>
                <input
                  type="checkbox"
                  checked={editingBot.toolsConfig?.autoHandover !== false}
                  onChange={(e) =>
                    setEditingBot({
                      ...editingBot,
                      toolsConfig: {
                        ...editingBot.toolsConfig,
                        autoHandover: e.target.checked,
                      },
                    })
                  }
                  className="h-4 w-4 accent-primary"
                />
              </div>

              <div className="grid grid-cols-1 gap-3 rounded-xl border border-indigo-200/70 bg-indigo-50/40 p-3.5 sm:grid-cols-2 dark:border-indigo-900/40 dark:bg-indigo-950/20">
                <div>
                  <label className="mb-1 block text-xs font-semibold text-foreground">
                    Nama PIC / Divisi Bot (Opsional)
                  </label>
                  <input
                    value={editingBot.toolsConfig?.picName ?? ''}
                    onChange={(e) =>
                      setEditingBot({
                        ...editingBot,
                        toolsConfig: {
                          ...editingBot.toolsConfig,
                          picName: e.target.value,
                        },
                      })
                    }
                    placeholder="Misal: Tim Sales / Budi / HC"
                    className="w-full rounded-lg border border-border bg-background px-3 py-2 text-xs text-foreground focus:border-primary focus:outline-none"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-foreground">
                    Nomor WA PIC Bot Ini (Eskalasi &amp; Kontak)
                  </label>
                  <input
                    value={editingBot.toolsConfig?.picWaPhone ?? ''}
                    onChange={(e) =>
                      setEditingBot({
                        ...editingBot,
                        toolsConfig: {
                          ...editingBot.toolsConfig,
                          picWaPhone: e.target.value,
                        },
                      })
                    }
                    placeholder="Misal: 628123456789"
                    className="w-full rounded-lg border border-border bg-background px-3 py-2 text-xs text-foreground tabular-nums focus:border-primary focus:outline-none"
                  />
                </div>
                <p className="text-[11px] text-muted-foreground sm:col-span-2">
                  Jika diisi, notifikasi eskalasi dari bot ini dikirim ke nomor PIC tersebut, dan
                  bot akan membagikan nomor/link WA ini saat pelanggan meminta kontak langsung
                  divisi ini.
                </p>
              </div>

              <div>
                <label className="mb-1 block text-xs font-semibold text-foreground">
                  WhatsApp Flow Order Tujuan (Opsional)
                </label>
                <select
                  value={editingBot.toolsConfig?.preferredFlowId ?? ''}
                  onChange={(e) =>
                    setEditingBot({
                      ...editingBot,
                      toolsConfig: {
                        ...editingBot.toolsConfig,
                        preferredFlowId: e.target.value,
                      },
                    })
                  }
                  className="w-full rounded-xl border border-border bg-background px-3 py-2 text-xs text-foreground focus:border-primary focus:outline-none"
                >
                  <option value="">Otomatis (Pilih Flow Order Aktif yang Cocok)</option>
                  {waFlows
                    .filter((f) => f.isActive)
                    .map((f) => (
                      <option key={f.id} value={f.id}>
                        {f.name}
                      </option>
                    ))}
                </select>
                <p className="mt-1 text-[11px] text-muted-foreground">
                  Jika pelanggan ingin order standar setelah ngobrol katalog, bot menggeser ke Flow
                  ini. Jika pelanggan meminta hal khusus di luar Flow (diskon grosir/custom), bot
                  tetap menanganinya via AI &amp; eskalasi PIC.
                </p>
              </div>
            </div>
          )}

          {editTab === 'guardrails' && (
            <BotGuardrailsPanel
              toolsConfig={editingBot.toolsConfig ?? {}}
              onChange={(nextTools: BotToolsConfig) =>
                setEditingBot({ ...editingBot, toolsConfig: nextTools })
              }
            />
          )}

          {editTab === 'model' && (
            <div className="space-y-3.5">
              <div>
                <label className="mb-1 block text-xs font-semibold text-foreground">
                  Model AI (Gemini)
                </label>
                <select
                  value={editingBot.modelName || 'gemini-3.5-flash-lite'}
                  onChange={(e) =>
                    setEditingBot({ ...editingBot, modelName: e.target.value })
                  }
                  className="w-full rounded-xl border border-border bg-background px-3 py-2 text-xs text-foreground focus:border-primary focus:outline-none"
                >
                  <option value="gemini-3.5-flash-lite">
                    Gemini 3.5 Flash-Lite (Cepat, Natural &amp; Hemat Kuota)
                  </option>
                  <option value="gemini-2.5-pro">Gemini 2.5 Pro (Penalaran Kompleks)</option>
                </select>
              </div>

              <div>
                <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2">
                  <label className="block text-xs font-semibold text-foreground">
                    Gemini API Key Khusus Bot Ini (Opsional)
                  </label>
                  {editingBot.hasApiKey && !clearEditApiKey && (
                    <span className="rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[10px] font-semibold text-emerald-700 dark:border-emerald-900/60 dark:bg-emerald-950/40 dark:text-emerald-300">
                      Tersimpan Terenkripsi ({editingBot.apiKeyMasked || ''})
                    </span>
                  )}
                  {editingBot.apiKeyInvalid && !clearEditApiKey && (
                    <span className="rounded-full border border-rose-200 bg-rose-50 px-2 py-0.5 text-[10px] font-semibold text-rose-700 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-300">
                      Key lama tidak dapat dibaca — silakan ganti
                    </span>
                  )}
                  {clearEditApiKey && (
                    <span className="rounded-full border border-amber-200 bg-amber-50 px-2 py-0.5 text-[10px] font-semibold text-amber-700 dark:border-amber-900/60 dark:bg-amber-950/40 dark:text-amber-300">
                      Akan dihapus saat disimpan
                    </span>
                  )}
                </div>
                <PasswordInput
                  placeholder={
                    editingBot.hasApiKey
                      ? 'Isi key baru hanya jika ingin mengganti key tersimpan...'
                      : 'Kosongkan untuk memakai GEMINI_API_KEY utama'
                  }
                  value={editApiKey}
                  onChange={(e) => {
                    setEditApiKey(e.target.value);
                    if (e.target.value.trim()) setClearEditApiKey(false);
                  }}
                  className="w-full rounded-xl border border-border bg-background px-3 py-2 text-xs text-foreground"
                />
                <div className="mt-1.5 flex flex-wrap items-center justify-between gap-2">
                  <p className="text-[11px] text-muted-foreground">
                    Demi keamanan, key asli tidak pernah dikirim kembali ke browser (disimpan
                    terenkripsi AES-256-GCM di server).
                  </p>
                  {(editingBot.hasApiKey || editingBot.apiKeyInvalid) && (
                    <button
                      type="button"
                      onClick={() => {
                        setClearEditApiKey((prev) => !prev);
                        setEditApiKey('');
                      }}
                      className="text-[11px] font-semibold text-rose-600 hover:underline dark:text-rose-400"
                    >
                      {clearEditApiKey ? 'Batalkan Hapus Key' : 'Hapus API Key Tersimpan'}
                    </button>
                  )}
                </div>
              </div>
            </div>
          )}
        </div>

        <div className="flex items-center justify-between border-t border-border px-6 py-4">
          {!DEFAULT_BOT_ROLES.includes(editingBot.botRole) ? (
            <button
              type="button"
              onClick={() => void handleDeleteBot()}
              className="inline-flex items-center gap-1 rounded-xl bg-rose-50 px-3 py-2 text-xs font-semibold text-rose-700 transition hover:bg-rose-100 dark:bg-rose-950/40 dark:text-rose-300"
            >
              <Trash2 className="h-3.5 w-3.5" strokeWidth={1.75} /> Hapus Bot
            </button>
          ) : (
            <div />
          )}

          <div className="flex gap-2">
            <button
              type="button"
              onClick={onClose}
              className="rounded-xl border border-border bg-background px-4 py-2 text-xs font-medium text-foreground transition hover:bg-muted"
            >
              Batal
            </button>
            <button
              type="submit"
              disabled={editSaving}
              className="rounded-xl bg-primary px-4 py-2 text-xs font-semibold text-primary-foreground transition hover:bg-primary-hover disabled:opacity-50"
            >
              {editSaving ? 'Menyimpan...' : 'Simpan Perubahan'}
            </button>
          </div>
        </div>
      </form>
    </div>
  );
}
