'use client';

import { useEffect, useState } from 'react';
import {
  ChevronDown,
  ChevronUp,
  KeyRound,
  Loader2,
  RefreshCw,
  ShieldCheck,
  Zap,
} from 'lucide-react';
import { CopyableKeyChip, DetailDrawer, StatusBadge } from '@/components/shared';
import { PasswordInput } from '@/components/PasswordInput';
import { useUiFeedback } from '@/components/UiFeedback';
import { apiFetch } from '@/lib/api';
import { ChannelBrandIcon } from './ChannelBrandIcon';
import { WebChatLivePreview } from './WebChatLivePreview';
import type { ConnectorRow, TelegramTestResult } from '../types';

const HEX_COLOR_RE = /^#[0-9a-fA-F]{6}$/;
const DEFAULT_GREETING = 'Halo Kak! Ada yang bisa kami bantu hari ini?';
const DEFAULT_COLOR = '#059669';

export function ConnectorDrawer({
  open,
  channelType,
  editing,
  apiBase,
  onClose,
  onSaved,
}: {
  open: boolean;
  channelType: 'web_chat' | 'telegram';
  editing: ConnectorRow | null;
  apiBase: string;
  onClose: () => void;
  onSaved: (updated?: ConnectorRow) => Promise<void> | void;
}) {
  const { alertDialog, confirmDialog, toast } = useUiFeedback();

  const [name, setName] = useState('');
  const [isActive, setIsActive] = useState(true);

  // Web Chat states
  const [greeting, setGreeting] = useState(DEFAULT_GREETING);
  const [primaryColor, setPrimaryColor] = useState(DEFAULT_COLOR);
  const [allowedOriginsText, setAllowedOriginsText] = useState('');
  const [showAdvanced, setShowAdvanced] = useState(false);

  // Telegram states
  const [botToken, setBotToken] = useState('');
  const [webhookBaseUrl, setWebhookBaseUrl] = useState('');
  const [testingTelegram, setTestingTelegram] = useState(false);
  const [telegramResult, setTelegramResult] = useState<TelegramTestResult | null>(null);

  // Operation states
  const [saving, setSaving] = useState(false);
  const [rotatingKey, setRotatingKey] = useState(false);
  const [currentPublicKey, setCurrentPublicKey] = useState<string | null>(null);

  const isWebChat = channelType === 'web_chat';
  const isEditing = Boolean(editing);

  useEffect(() => {
    if (!open) return;

    if (editing) {
      setName(editing.name);
      setIsActive(editing.isActive);
      setCurrentPublicKey(editing.publicKey);
      setGreeting(
        typeof editing.config?.greeting === 'string' && editing.config.greeting.trim()
          ? editing.config.greeting
          : DEFAULT_GREETING,
      );
      setPrimaryColor(
        typeof editing.config?.primaryColor === 'string' &&
          HEX_COLOR_RE.test(editing.config.primaryColor.trim())
          ? editing.config.primaryColor.trim()
          : DEFAULT_COLOR,
      );
      const origins = Array.isArray(editing.config?.allowedOrigins)
        ? (editing.config.allowedOrigins as string[])
        : [];
      setAllowedOriginsText(origins.join('\n'));
      setShowAdvanced(origins.length > 0);
      setBotToken('');
      setWebhookBaseUrl('');
      setTelegramResult(null);
    } else {
      setName(isWebChat ? 'Live Chat Website' : 'Bot Telegram');
      setIsActive(true);
      setCurrentPublicKey(null);
      setGreeting(DEFAULT_GREETING);
      setPrimaryColor(DEFAULT_COLOR);
      setAllowedOriginsText('');
      setShowAdvanced(false);
      setBotToken('');
      setWebhookBaseUrl('');
      setTelegramResult(null);
    }
  }, [open, editing, isWebChat]);

  const embedCode =
    isWebChat && currentPublicKey
      ? `<script src="${apiBase}/widget/embed.js?key=${currentPublicKey}" async></script>`
      : null;

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    const trimmedName = name.trim();
    if (trimmedName.length < 2) {
      await alertDialog({
        title: 'Nama Saluran Kurang Lengkap',
        message: 'Masukkan nama saluran minimal 2 karakter agar mudah dikenali tim.',
        variant: 'warning',
      });
      return;
    }

    if (isWebChat && !HEX_COLOR_RE.test(primaryColor.trim())) {
      await alertDialog({
        title: 'Format Warna Tidak Valid',
        message: 'Gunakan kode warna hex 6 digit, misalnya #059669 atau #2563EB.',
        variant: 'warning',
      });
      return;
    }

    if (!isWebChat && !isEditing && !botToken.trim()) {
      await alertDialog({
        title: 'Token Bot Wajib Diisi',
        message: 'Salin Bot Token lengkap dari @BotFather sebelum menyimpan.',
        variant: 'warning',
      });
      return;
    }

    setSaving(true);
    try {
      let config: Record<string, unknown> = {};
      if (isWebChat) {
        const origins = allowedOriginsText
          .split(/[\r\n,]+/)
          .map((item) => item.trim())
          .filter(Boolean);
        config = {
          greeting: greeting.trim() || DEFAULT_GREETING,
          primaryColor: primaryColor.trim(),
          allowedOrigins: origins,
        };
      } else {
        config = botToken.trim() ? { botToken: botToken.trim() } : {};
      }

      let savedRow: ConnectorRow;
      if (editing) {
        savedRow = await apiFetch<ConnectorRow>(`/omnichannel/${editing.id}`, {
          method: 'PATCH',
          body: JSON.stringify({
            name: trimmedName,
            isActive,
            config,
          }),
        });
        toast('Perubahan saluran berhasil disimpan.', 'success');
      } else {
        savedRow = await apiFetch<ConnectorRow>('/omnichannel', {
          method: 'POST',
          body: JSON.stringify({
            channelType,
            name: trimmedName,
            isActive,
            config,
          }),
        });
        toast(
          isWebChat
            ? 'Widget Live Chat berhasil dibuat dan aktif!'
            : 'Bot Telegram berhasil terhubung!',
          'success',
        );
      }

      await onSaved(savedRow);
      onClose();
    } catch (err) {
      await alertDialog({
        title: 'Gagal Menyimpan Saluran',
        message:
          err instanceof Error
            ? err.message
            : 'Terjadi kendala saat menyimpan saluran. Coba beberapa saat lagi.',
        variant: 'error',
      });
    } finally {
      setSaving(false);
    }
  }

  async function handleRotateKey() {
    if (!editing || !isWebChat) return;
    const confirmed = await confirmDialog({
      title: 'Buat Ulang Kunci Widget?',
      message:
        'Kode pasang lama di website Anda akan langsung berhenti bekerja setelah kunci diganti. Pastikan Anda memperbarui script di website.',
      confirmLabel: 'Buat Ulang Kunci',
      danger: true,
    });
    if (!confirmed) return;

    setRotatingKey(true);
    try {
      const updated = await apiFetch<ConnectorRow>(`/omnichannel/${editing.id}/rotate-key`, {
        method: 'POST',
      });
      setCurrentPublicKey(updated.publicKey);
      toast('Kunci widget baru berhasil dibuat.', 'success');
      await onSaved(updated);
    } catch (err) {
      await alertDialog({
        title: 'Gagal Mengganti Kunci',
        message:
          err instanceof Error
            ? err.message
            : 'Tidak dapat mengganti kunci widget saat ini.',
        variant: 'error',
      });
    } finally {
      setRotatingKey(false);
    }
  }

  async function handleTestTelegram() {
    if (!editing) return;
    setTestingTelegram(true);
    setTelegramResult(null);
    try {
      const res = await apiFetch<TelegramTestResult>(
        `/omnichannel/${editing.id}/test-telegram`,
        {
          method: 'POST',
          body: JSON.stringify({
            webhookBaseUrl: webhookBaseUrl.trim() || undefined,
          }),
        },
      );
      setTelegramResult(res);
      toast(
        res.webhookSet
          ? `Bot @${res.botUsername} aktif & alamat penerima pesan terdaftar!`
          : `Bot @${res.botUsername} terhubung normal!`,
        'success',
      );
      await onSaved();
    } catch (err) {
      await alertDialog({
        title: 'Tes Koneksi Telegram Gagal',
        message:
          err instanceof Error
            ? err.message
            : 'Tidak dapat terhubung ke server Telegram. Periksa token bot Anda.',
        variant: 'error',
      });
    } finally {
      setTestingTelegram(false);
    }
  }

  const formId = 'omnichannel-connector-form';

  return (
    <DetailDrawer
      open={open}
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
      title={
        isEditing
          ? isWebChat
            ? 'Atur Live Chat Website'
            : 'Atur Bot Telegram'
          : isWebChat
            ? 'Tambah Live Chat Website'
            : 'Hubungkan Bot Telegram'
      }
      description={
        isWebChat
          ? 'Sesuaikan tampilan widget chat yang akan muncul di website Anda.'
          : 'Gunakan token dari @BotFather agar pesan Telegram masuk ke Inbox & AI Bot.'
      }
      footer={
        <div className="flex items-center justify-end gap-2.5">
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-700 transition hover:bg-slate-50"
          >
            Batal
          </button>
          <button
            type="submit"
            form={formId}
            disabled={saving}
            className="inline-flex items-center gap-1.5 rounded-lg bg-primary px-4 py-2 text-xs font-semibold text-primary-foreground transition hover:bg-primary-hover disabled:opacity-50"
          >
            {saving ? <Loader2 className="h-3.5 w-3.5 animate-spin" strokeWidth={1.75} /> : null}
            {saving ? 'Menyimpan...' : isEditing ? 'Simpan Perubahan' : 'Simpan & Aktifkan'}
          </button>
        </div>
      }
    >
      <form id={formId} onSubmit={handleSubmit} className="space-y-5">
        <div className="flex items-center gap-3 rounded-xl border border-slate-200/80 bg-slate-50/70 p-3.5">
          <ChannelBrandIcon type={channelType} size="md" />
          <div className="min-w-0 flex-1">
            <p className="text-sm font-semibold text-slate-900">
              {isWebChat ? 'Live Chat Website' : 'Telegram Bot'}
            </p>
            <p className="text-xs text-slate-500">
              Terhubung otomatis ke Inbox &amp; asisten AI yang sama.
            </p>
          </div>
          <StatusBadge tone={isActive ? 'emerald' : 'slate'}>
            {isActive ? 'Aktif' : 'Nonaktif'}
          </StatusBadge>
        </div>

        <div className="space-y-1.5">
          <label className="block text-xs font-semibold text-slate-700">
            Nama Saluran
          </label>
          <input
            required
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder={isWebChat ? 'Contoh: Chat Toko Utama' : 'Contoh: Bot CS Telegram'}
            className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 outline-none transition focus:border-primary focus:ring-2 focus:ring-primary/20"
          />
        </div>

        <div className="flex items-center justify-between rounded-xl border border-slate-200/80 px-3.5 py-3">
          <div>
            <p className="text-xs font-semibold text-slate-800">Status Saluran</p>
            <p className="text-[11px] text-slate-500">
              Nonaktifkan sementara jika belum ingin menerima pesan masuk.
            </p>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={isActive}
            onClick={() => setIsActive((v) => !v)}
            className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer items-center rounded-full border-2 border-transparent transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/30 ${
              isActive ? 'bg-primary' : 'bg-slate-200'
            }`}
          >
            <span
              className={`pointer-events-none inline-block h-5 w-5 rounded-full bg-white shadow transition-transform ${
                isActive ? 'translate-x-5' : 'translate-x-0'
              }`}
            />
          </button>
        </div>

        {isWebChat ? (
          <>
            <div className="space-y-1.5">
              <label className="block text-xs font-semibold text-slate-700">
                Pesan Sapaan Awal
              </label>
              <textarea
                rows={2}
                maxLength={300}
                value={greeting}
                onChange={(e) => setGreeting(e.target.value)}
                placeholder={DEFAULT_GREETING}
                className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 outline-none transition focus:border-primary focus:ring-2 focus:ring-primary/20"
              />
              <p className="text-[11px] text-slate-400">
                Muncul otomatis saat pengunjung pertama kali membuka jendela chat.
              </p>
            </div>

            <div className="space-y-1.5">
              <label className="block text-xs font-semibold text-slate-700">
                Warna Utama Widget
              </label>
              <div className="flex items-center gap-2.5">
                <input
                  type="color"
                  value={HEX_COLOR_RE.test(primaryColor) ? primaryColor : DEFAULT_COLOR}
                  onChange={(e) => setPrimaryColor(e.target.value.toUpperCase())}
                  className="h-10 w-14 cursor-pointer rounded-lg border border-slate-200 bg-white p-0.5"
                />
                <input
                  value={primaryColor}
                  onChange={(e) => setPrimaryColor(e.target.value)}
                  placeholder="#059669"
                  maxLength={7}
                  className="w-32 rounded-lg border border-slate-200 bg-white px-3 py-2 font-mono text-xs uppercase text-slate-900 outline-none transition focus:border-primary focus:ring-2 focus:ring-primary/20"
                />
              </div>
            </div>

            <WebChatLivePreview
              title={name}
              greeting={greeting}
              primaryColor={primaryColor}
            />

            {isEditing && embedCode ? (
              <div className="space-y-2.5 rounded-xl border border-slate-200/80 bg-slate-50/70 p-4">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-xs font-semibold text-slate-800">
                    Kode Pasang di Website
                  </p>
                  <button
                    type="button"
                    disabled={rotatingKey}
                    onClick={handleRotateKey}
                    className="inline-flex items-center gap-1 rounded-lg border border-rose-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-rose-600 transition hover:bg-rose-50 disabled:opacity-50"
                  >
                    {rotatingKey ? (
                      <RefreshCw className="h-3 w-3 animate-spin" strokeWidth={1.75} />
                    ) : (
                      <KeyRound className="h-3 w-3" strokeWidth={1.75} />
                    )}
                    Ganti Kunci
                  </button>
                </div>
                <p className="text-[11px] text-slate-500">
                  Tempel 1 baris kode ini tepat sebelum tag <code className="rounded bg-slate-200/70 px-1">&lt;/body&gt;</code> di website Anda.
                </p>
                <div className="rounded-lg bg-slate-900 p-2.5 font-mono text-[11px] text-emerald-300 break-all">
                  {embedCode}
                </div>
                <CopyableKeyChip
                  value={embedCode}
                  label="Salin Kode Pasang"
                  masked={false}
                  className="w-full justify-center bg-white"
                  onCopied={() => toast('Kode pasang widget berhasil disalin!', 'success')}
                />
              </div>
            ) : null}

            <div className="rounded-xl border border-slate-200/80 bg-white">
              <button
                type="button"
                onClick={() => setShowAdvanced((v) => !v)}
                className="flex w-full items-center justify-between px-4 py-3 text-left text-xs font-semibold text-slate-700 transition hover:bg-slate-50"
              >
                <span>Pengaturan Lanjutan (Keamanan Domain)</span>
                {showAdvanced ? (
                  <ChevronUp className="h-4 w-4 text-slate-400" strokeWidth={1.75} />
                ) : (
                  <ChevronDown className="h-4 w-4 text-slate-400" strokeWidth={1.75} />
                )}
              </button>
              {showAdvanced ? (
                <div className="space-y-2 border-t border-slate-100 px-4 py-3">
                  <label className="block text-xs font-medium text-slate-700">
                    Daftar Website yang Diizinkan
                  </label>
                  <textarea
                    rows={3}
                    value={allowedOriginsText}
                    onChange={(e) => setAllowedOriginsText(e.target.value)}
                    placeholder={'https://tokoanda.com\nhttps://www.tokoanda.com'}
                    className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 font-mono text-xs text-slate-900 outline-none transition focus:border-primary focus:ring-2 focus:ring-primary/20"
                  />
                  <p className="text-[11px] text-slate-500">
                    Tulis satu alamat website per baris. Kosongkan jika widget boleh dipakai di semua website Anda.
                  </p>
                </div>
              ) : null}
            </div>
          </>
        ) : (
          <>
            <div className="space-y-1.5">
              <label className="block text-xs font-semibold text-slate-700">
                Bot Token dari @BotFather
              </label>
              <PasswordInput
                required={!isEditing}
                value={botToken}
                onChange={(e) => setBotToken(e.target.value)}
                placeholder={
                  isEditing
                    ? 'Biarkan kosong jika tidak ingin mengganti token'
                    : '123456789:ABCdefGHIjklMNO...'
                }
                className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 outline-none transition focus:border-primary focus:ring-2 focus:ring-primary/20"
              />
              <p className="text-[11px] text-slate-500">
                {isEditing
                  ? `Token tersimpan aman (${String(editing?.config?.botToken || '••••')}). Isi hanya jika ingin mengganti dengan token baru.`
                  : 'Buka Telegram, cari @BotFather, ketik /newbot, lalu salin token yang diberikan.'}
              </p>
            </div>

            {isEditing ? (
              <div className="space-y-3 rounded-xl border border-slate-200/80 bg-slate-50/70 p-4">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <p className="text-xs font-semibold text-slate-800">
                      Tes Koneksi &amp; Terima Pesan Otomatis
                    </p>
                    <p className="text-[11px] text-slate-500">
                      Sistem akan mengamankan jalur masuk pesan Telegram secara otomatis.
                    </p>
                  </div>
                  {editing?.hasWebhookSecret ? (
                    <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-medium text-emerald-700 ring-1 ring-emerald-600/15">
                      <ShieldCheck className="h-3 w-3" strokeWidth={1.75} />
                      Aman
                    </span>
                  ) : null}
                </div>

                <div className="space-y-1.5">
                  <label className="block text-[11px] font-medium text-slate-600">
                    Alamat Publik HTTPS Server (opsional)
                  </label>
                  <input
                    value={webhookBaseUrl}
                    onChange={(e) => setWebhookBaseUrl(e.target.value)}
                    placeholder="https://crm.domainanda.com"
                    className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-900 outline-none transition focus:border-primary focus:ring-2 focus:ring-primary/20"
                  />
                </div>

                <button
                  type="button"
                  disabled={testingTelegram}
                  onClick={handleTestTelegram}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-sky-600 px-3.5 py-2 text-xs font-semibold text-white transition hover:bg-sky-700 disabled:opacity-50"
                >
                  {testingTelegram ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" strokeWidth={1.75} />
                  ) : (
                    <Zap className="h-3.5 w-3.5" strokeWidth={1.75} />
                  )}
                  {testingTelegram ? 'Menguji Koneksi...' : 'Tes Koneksi & Pasang Jalur Pesan'}
                </button>

                {telegramResult ? (
                  <div className="rounded-lg border border-emerald-200 bg-emerald-50/80 p-3 text-xs text-emerald-900 space-y-1">
                    <p className="font-semibold">
                      Terhubung ke @{telegramResult.botUsername}
                      {telegramResult.botName ? ` (${telegramResult.botName})` : ''}
                    </p>
                    <p className="text-[11px] text-emerald-800">
                      {telegramResult.webhookSet
                        ? 'Jalur pesan masuk berhasil dipasang & dilindungi token rahasia.'
                        : telegramResult.webhookUrl
                          ? `Alamat aktif saat ini: ${telegramResult.webhookUrl}`
                          : 'Belum ada alamat publik terdaftar. Isi alamat HTTPS di atas untuk mengaktifkan penerimaan pesan otomatis.'}
                    </p>
                    {typeof telegramResult.pendingUpdateCount === 'number' ? (
                      <p className="text-[11px] text-emerald-700 tabular-nums">
                        Antrean pesan tertunda: {telegramResult.pendingUpdateCount}
                      </p>
                    ) : null}
                  </div>
                ) : null}
              </div>
            ) : null}
          </>
        )}
      </form>
    </DetailDrawer>
  );
}
