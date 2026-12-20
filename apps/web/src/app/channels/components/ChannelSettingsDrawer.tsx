'use client';

import { useEffect, useState } from 'react';
import {
  Clock,
  KeyRound,
  Loader2,
  MessageSquare,
  RefreshCw,
  ShieldCheck,
  SlidersHorizontal,
  Users,
} from 'lucide-react';
import { PasswordInput } from '@/components/PasswordInput';
import { useUiFeedback } from '@/components/UiFeedback';
import { CopyableKeyChip, DetailDrawer } from '@/components/shared';
import { rotateWebhookSecretAction, updateChannelAction } from '../actions';
import {
  DAY_LABELS_ID,
  DAY_ORDER,
  DEFAULT_AUTO_REPLY_CONFIG,
  DEFAULT_BUSINESS_HOURS,
  DEFAULT_ROUTING_CONFIG,
  DELAY_PRESETS,
  isWithinBusinessHours,
  type AgentOption,
  type ChannelAutoReplyConfig,
  type ChannelBusinessHours,
  type ChannelDelayConfig,
  type ChannelItem,
  type ChannelRoutingConfig,
} from '../types';

export type SettingsTabId = 'general' | 'routing' | 'autoreply' | 'security';

export interface ChannelSettingsDrawerProps {
  channel: ChannelItem | null;
  initialTab?: SettingsTabId;
  agents: AgentOption[];
  onClose: () => void;
  onSaved: () => void;
}

export function ChannelSettingsDrawer({
  channel,
  initialTab = 'general',
  agents,
  onClose,
  onSaved,
}: ChannelSettingsDrawerProps) {
  const { confirmDialog, toast } = useUiFeedback();
  const [tab, setTab] = useState<SettingsTabId>(initialTab);
  const [saving, setSaving] = useState(false);
  const [rotatingSecret, setRotatingSecret] = useState(false);
  const [newSecretOnce, setNewSecretOnce] = useState<string | null>(null);
  const [showCustomDelay, setShowCustomDelay] = useState(false);

  // Tab 1: General & Cloud API
  const [name, setName] = useState('');
  const [phoneNumber, setPhoneNumber] = useState('');
  const [poolGroup, setPoolGroup] = useState('');
  const [warmupDailyLimit, setWarmupDailyLimit] = useState(100);
  const [cloudToken, setCloudToken] = useState('');
  const [cloudNumberId, setCloudNumberId] = useState('');
  const [cloudBusinessId, setCloudBusinessId] = useState('');

  // Tab 2: Routing
  const [routing, setRouting] = useState<ChannelRoutingConfig>(DEFAULT_ROUTING_CONFIG);

  // Tab 3: Auto-Reply & Business Hours
  const [autoReply, setAutoReply] = useState<ChannelAutoReplyConfig>(DEFAULT_AUTO_REPLY_CONFIG);
  const [businessHours, setBusinessHours] = useState<ChannelBusinessHours>(DEFAULT_BUSINESS_HOURS);

  // Tab 4: Security & Delay
  const [delayConfig, setDelayConfig] = useState<ChannelDelayConfig>(DELAY_PRESETS[0].config);
  const [webhookForwardUrl, setWebhookForwardUrl] = useState('');

  useEffect(() => {
    if (!channel) return;
    setTab(initialTab);
    setNewSecretOnce(null);
    setShowCustomDelay(false);

    setName(channel.name);
    setPhoneNumber(channel.phoneNumber ?? '');
    setPoolGroup(channel.poolGroup ?? '');
    setWarmupDailyLimit(channel.warmupDailyLimit ?? 100);
    setCloudToken('');
    setCloudNumberId('');
    setCloudBusinessId('');

    setRouting({
      ...DEFAULT_ROUTING_CONFIG,
      ...(channel.routingConfig ?? {}),
    });
    setAutoReply({
      ...DEFAULT_AUTO_REPLY_CONFIG,
      ...(channel.autoReplyConfig ?? {}),
    });
    setBusinessHours({
      enabled: channel.businessHours?.enabled ?? false,
      timezone: channel.businessHours?.timezone ?? 'Asia/Jakarta',
      schedule: {
        ...DEFAULT_BUSINESS_HOURS.schedule,
        ...(channel.businessHours?.schedule ?? {}),
      },
    });
    setDelayConfig(channel.delayConfig ?? DELAY_PRESETS[0].config);
    setWebhookForwardUrl(channel.webhookForwardUrl ?? '');
  }, [channel, initialTab]);

  if (!channel) return null;

  const isCloud = channel.engineType === 'WHATSAPP_CLOUD';
  const openNow = isWithinBusinessHours(businessHours);

  const handleSave = async () => {
    setSaving(true);
    try {
      const hasCloudUpdate =
        isCloud &&
        Boolean(cloudToken.trim() || cloudNumberId.trim() || cloudBusinessId.trim());

      const res = await updateChannelAction(channel.id, {
        name: name.trim() || channel.name,
        phoneNumber: phoneNumber.trim() || undefined,
        poolGroup: poolGroup.trim() || null,
        warmupDailyLimit: Number(warmupDailyLimit) || 100,
        routingConfig: routing,
        autoReplyConfig: autoReply,
        businessHours,
        delayConfig,
        webhookForwardUrl: webhookForwardUrl.trim() || null,
        ...(hasCloudUpdate
          ? {
              cloudCredentials: {
                ...(cloudToken.trim() ? { token: cloudToken.trim() } : {}),
                ...(cloudNumberId.trim() ? { numberId: cloudNumberId.trim() } : {}),
                ...(cloudBusinessId.trim() ? { businessId: cloudBusinessId.trim() } : {}),
              },
            }
          : {}),
      });

      if (!res.ok) {
        toast(res.error || 'Gagal menyimpan pengaturan nomor.', 'error');
        return;
      }

      // Bersihkan token dari state segera
      setCloudToken('');
      setCloudNumberId('');
      setCloudBusinessId('');
      toast(`Pengaturan "${name.trim() || channel.name}" berhasil disimpan.`, 'success');
      onSaved();
      onClose();
    } finally {
      setSaving(false);
    }
  };

  const handleRotateSecret = async () => {
    const ok = await confirmDialog({
      title: 'Putar Kunci Rahasia Webhook',
      message:
        'Kunci rahasia lama tidak akan berlaku lagi setelah diputar. Pastikan Anda memperbarui kunci di sistem ERP/POS tujuan.',
      confirmLabel: 'Buat Kunci Baru',
      danger: false,
    });
    if (!ok) return;

    setRotatingSecret(true);
    try {
      const res = await rotateWebhookSecretAction(channel.id);
      if (!res.ok || !res.data) {
        toast(res.error || 'Gagal membuat kunci rahasia baru.', 'error');
        return;
      }
      setNewSecretOnce(res.data.secret);
      toast('Kunci rahasia baru berhasil dibuat. Segera salin sekarang!', 'success');
      onSaved();
    } finally {
      setRotatingSecret(false);
    }
  };

  const tabs: Array<{ id: SettingsTabId; label: string; Icon: typeof SlidersHorizontal }> = [
    { id: 'general', label: 'Umum', Icon: SlidersHorizontal },
    { id: 'routing', label: 'Routing', Icon: Users },
    { id: 'autoreply', label: 'Otomatis', Icon: MessageSquare },
    { id: 'security', label: 'Jeda & Webhook', Icon: ShieldCheck },
  ];

  return (
    <DetailDrawer
      open={Boolean(channel)}
      onOpenChange={(open) => {
        if (!open && !saving) onClose();
      }}
      title={`Pengaturan — ${channel.name}`}
      description="Konfigurasi ini terisolasi khusus untuk nomor ini dan tidak memengaruhi nomor lain."
      footer={
        <div className="flex items-center justify-end gap-2">
          <button
            type="button"
            disabled={saving}
            onClick={onClose}
            className="rounded-lg border border-border bg-background px-4 py-2 text-xs font-semibold text-foreground transition hover:bg-muted disabled:opacity-50"
          >
            Batal
          </button>
          <button
            type="button"
            disabled={saving}
            onClick={() => void handleSave()}
            className="inline-flex items-center gap-1.5 rounded-lg bg-primary px-4 py-2 text-xs font-semibold text-primary-foreground shadow-sm transition hover:bg-primary-hover disabled:opacity-50"
          >
            {saving && <Loader2 className="h-3.5 w-3.5 animate-spin" strokeWidth={1.75} />}
            {saving ? 'Menyimpan...' : 'Simpan Pengaturan'}
          </button>
        </div>
      }
    >
      {/* Tabs */}
      <div className="mb-5 grid grid-cols-4 gap-1 rounded-lg border border-border bg-muted/60 p-1">
        {tabs.map(({ id, label, Icon }) => (
          <button
            key={id}
            type="button"
            onClick={() => setTab(id)}
            className={`inline-flex items-center justify-center gap-1 rounded-md px-1.5 py-2 text-[11px] font-semibold transition ${
              tab === id
                ? 'bg-primary text-primary-foreground shadow-sm'
                : 'text-muted-foreground hover:text-foreground'
            }`}
          >
            <Icon className="h-3.5 w-3.5 shrink-0" strokeWidth={1.75} />
            <span className="truncate">{label}</span>
          </button>
        ))}
      </div>

      {/* Tab 1: Umum & Cloud API */}
      {tab === 'general' && (
        <div className="space-y-4">
          <div>
            <label className="mb-1 block text-xs font-medium text-foreground">
              Nama Label Nomor
            </label>
            <input
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm text-foreground focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/20"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-foreground">
              Nomor Telepon WhatsApp
            </label>
            <input
              type="tel"
              placeholder="628123456789"
              value={phoneNumber}
              onChange={(e) => setPhoneNumber(e.target.value)}
              className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm text-foreground tabular-nums focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/20"
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="mb-1 block text-xs font-medium text-foreground">
                Grup Nomor (Pool)
              </label>
              <input
                placeholder="Contoh: cs / sales"
                value={poolGroup}
                onChange={(e) => setPoolGroup(e.target.value)}
                className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm text-foreground focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/20"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-foreground">
                Batas Harian Warmup
              </label>
              <input
                type="number"
                min={1}
                max={10000}
                value={warmupDailyLimit}
                onChange={(e) => setWarmupDailyLimit(Number(e.target.value) || 100)}
                className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm text-foreground tabular-nums focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/20"
              />
            </div>
          </div>

          {isCloud && (
            <div className="space-y-3 rounded-xl border border-sky-200 bg-sky-50/50 p-4 dark:border-sky-900/50 dark:bg-sky-950/20">
              <div className="flex items-center justify-between">
                <h4 className="text-xs font-bold text-sky-900 dark:text-sky-200">
                  Kredensial Meta Cloud API
                </h4>
                <span className="rounded-md bg-white px-2 py-0.5 text-[10px] font-semibold text-sky-700 ring-1 ring-sky-200 dark:bg-neutral-900 dark:text-sky-300">
                  {channel.hasCloudCredentials ? 'Tersimpan Terenkripsi' : 'Belum Diisi'}
                </span>
              </div>
              {channel.cloudNumberIdMasked && (
                <p className="text-[11px] text-sky-800/80 tabular-nums dark:text-sky-300/80">
                  Phone Number ID aktif: <code className="font-mono">{channel.cloudNumberIdMasked}</code>
                </p>
              )}
              <div>
                <label className="mb-1 block text-xs font-medium text-foreground">
                  Ganti Meta Access Token (Opsional)
                </label>
                <PasswordInput
                  placeholder="Biarkan kosong jika tidak ingin mengubah token"
                  value={cloudToken}
                  onChange={(e) => setCloudToken(e.target.value)}
                  className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm text-foreground focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/20"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="mb-1 block text-xs font-medium text-foreground">
                    Phone Number ID Baru
                  </label>
                  <input
                    placeholder="Opsional"
                    value={cloudNumberId}
                    onChange={(e) => setCloudNumberId(e.target.value)}
                    className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm text-foreground tabular-nums focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/20"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-foreground">
                    Business ID Baru
                  </label>
                  <input
                    placeholder="Opsional"
                    value={cloudBusinessId}
                    onChange={(e) => setCloudBusinessId(e.target.value)}
                    className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm text-foreground tabular-nums focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/20"
                  />
                </div>
              </div>
            </div>
          )}

          <div className="rounded-xl border border-border bg-muted/40 p-3.5 text-[11px] text-muted-foreground">
            <div className="flex items-center justify-between gap-2">
              <span>Nama Sesi Gateway:</span>
              <span className="font-mono font-semibold text-foreground">
                {channel.instanceName}
              </span>
            </div>
            <div className="mt-1.5 flex items-center justify-between gap-2">
              <span>Terakhir Cek Kesehatan:</span>
              <span className="tabular-nums text-foreground">
                {channel.lastHealthCheckAt
                  ? new Date(channel.lastHealthCheckAt).toLocaleString('id-ID')
                  : 'Belum pernah'}
              </span>
            </div>
          </div>
        </div>
      )}

      {/* Tab 2: Routing & Multi-Agen */}
      {tab === 'routing' && (
        <div className="space-y-4">
          <p className="text-xs text-muted-foreground">
            Atur ke mana pesan masuk pertama kali diarahkan khusus untuk nomor{' '}
            <strong>{channel.name}</strong>.
          </p>
          <div className="space-y-2">
            {(
              [
                {
                  id: 'bot_ai',
                  title: 'Bot AI Otomatis',
                  desc: 'Pesan dijawab otomatis oleh Bot CS/Sales/Marketing AI sebelum diteruskan ke admin.',
                },
                {
                  id: 'round_robin',
                  title: 'Bagi Rata ke Tim (Round-Robin)',
                  desc: 'Chat baru dibagi merata secara bergantian ke agen yang sedang aktif.',
                },
                {
                  id: 'specific_agent',
                  title: 'Agen Spesifik',
                  desc: 'Seluruh chat masuk diarahkan langsung ke 1 penanggung jawab utama.',
                },
                {
                  id: 'unassigned',
                  title: 'Antrean Umum',
                  desc: 'Masuk ke daftar chat belum bertuan agar bisa diambil bebas oleh admin.',
                },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setRouting((prev) => ({ ...prev, assignmentMode: opt.id }))}
                className={`w-full rounded-xl border p-3.5 text-left transition ${
                  routing.assignmentMode === opt.id
                    ? 'border-primary bg-primary/5 ring-1 ring-primary/20'
                    : 'border-border hover:bg-muted/50'
                }`}
              >
                <div className="text-xs font-bold text-foreground">{opt.title}</div>
                <p className="mt-0.5 text-[11px] text-muted-foreground">{opt.desc}</p>
              </button>
            ))}
          </div>

          {routing.assignmentMode === 'specific_agent' && (
            <div>
              <label className="mb-1 block text-xs font-medium text-foreground">
                Pilih Agen Utama
              </label>
              <select
                value={routing.defaultAgentId ?? ''}
                onChange={(e) =>
                  setRouting((prev) => ({ ...prev, defaultAgentId: e.target.value || null }))
                }
                className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm text-foreground focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/20"
              >
                <option value="">-- Pilih Agen --</option>
                {agents
                  .filter((a) => a.isActive)
                  .map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.fullName} ({a.role})
                    </option>
                  ))}
              </select>
            </div>
          )}

          <div>
            <label className="mb-1 block text-xs font-medium text-foreground">
              Label Tim / Divisi (Opsional)
            </label>
            <input
              placeholder="Contoh: Tim Sales Jakarta, Support Tier 1"
              value={routing.defaultTeam ?? ''}
              onChange={(e) =>
                setRouting((prev) => ({ ...prev, defaultTeam: e.target.value || null }))
              }
              className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm text-foreground focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/20"
            />
          </div>

          <label className="flex cursor-pointer items-start gap-2.5 rounded-xl border border-border bg-muted/30 p-3.5">
            <input
              type="checkbox"
              checked={routing.fallbackToHumanOnOffline !== false}
              onChange={(e) =>
                setRouting((prev) => ({
                  ...prev,
                  fallbackToHumanOnOffline: e.target.checked,
                }))
              }
              className="mt-0.5 h-4 w-4 rounded border-border accent-primary"
            />
            <div>
              <div className="text-xs font-semibold text-foreground">
                Alihkan ke Admin bila AI/Agen sedang tidak tersedia
              </div>
              <p className="text-[11px] text-muted-foreground">
                Mencegah pesan pelanggan tidak terbalas saat kuota AI habis atau agen offline.
              </p>
            </div>
          </label>
        </div>
      )}

      {/* Tab 3: Auto-Reply & Business Hours */}
      {tab === 'autoreply' && (
        <div className="space-y-5">
          {/* Greeting */}
          <div className="space-y-2.5 rounded-xl border border-border p-4">
            <label className="flex cursor-pointer items-center justify-between gap-2">
              <div>
                <div className="text-xs font-bold text-foreground">Pesan Sapaan (Greeting)</div>
                <p className="text-[11px] text-muted-foreground">
                  Dikirim otomatis saat kontak baru mengirim pesan pertama.
                </p>
              </div>
              <input
                type="checkbox"
                checked={autoReply.greetingEnabled}
                onChange={(e) =>
                  setAutoReply((prev) => ({ ...prev, greetingEnabled: e.target.checked }))
                }
                className="h-4 w-4 rounded border-border accent-primary"
              />
            </label>
            {autoReply.greetingEnabled && (
              <textarea
                rows={3}
                value={autoReply.greetingMessage ?? ''}
                onChange={(e) =>
                  setAutoReply((prev) => ({ ...prev, greetingMessage: e.target.value }))
                }
                placeholder="Tulis pesan sambutan ramah..."
                className="w-full rounded-lg border border-border bg-background px-3 py-2 text-xs text-foreground focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/20"
              />
            )}
          </div>

          {/* Away */}
          <div className="space-y-2.5 rounded-xl border border-border p-4">
            <label className="flex cursor-pointer items-center justify-between gap-2">
              <div>
                <div className="text-xs font-bold text-foreground">
                  Pesan Di Luar Jam Kerja (Away)
                </div>
                <p className="text-[11px] text-muted-foreground">
                  Otomatis membalas saat pelanggan chat di luar jam operasional.
                </p>
              </div>
              <input
                type="checkbox"
                checked={autoReply.awayEnabled}
                onChange={(e) =>
                  setAutoReply((prev) => ({ ...prev, awayEnabled: e.target.checked }))
                }
                className="h-4 w-4 rounded border-border accent-primary"
              />
            </label>
            {autoReply.awayEnabled && (
              <>
                <textarea
                  rows={3}
                  value={autoReply.awayMessage ?? ''}
                  onChange={(e) =>
                    setAutoReply((prev) => ({ ...prev, awayMessage: e.target.value }))
                  }
                  placeholder="Tulis pesan balasan di luar jam operasional..."
                  className="w-full rounded-lg border border-border bg-background px-3 py-2 text-xs text-foreground focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/20"
                />
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] text-muted-foreground">
                    Jeda ulang ke kontak yang sama (menit):
                  </span>
                  <input
                    type="number"
                    min={0}
                    max={1440}
                    value={autoReply.cooldownMinutes ?? 60}
                    onChange={(e) =>
                      setAutoReply((prev) => ({
                        ...prev,
                        cooldownMinutes: Math.max(0, Number(e.target.value) || 0),
                      }))
                    }
                    className="w-24 rounded-lg border border-border bg-background px-2.5 py-1 text-right text-xs tabular-nums"
                  />
                </div>
              </>
            )}
          </div>

          {/* Business Hours */}
          <div className="space-y-3 rounded-xl border border-border p-4">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Clock className="h-4 w-4 text-primary" strokeWidth={1.75} />
                <div>
                  <div className="text-xs font-bold text-foreground">
                    Jam Operasional Nomor Ini
                  </div>
                  {businessHours.enabled && (
                    <span
                      className={`inline-block rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                        openNow
                          ? 'bg-emerald-50 text-emerald-700'
                          : 'bg-amber-50 text-amber-700'
                      }`}
                    >
                      Status sekarang: {openNow ? 'Buka' : 'Di Luar Jam Kerja'}
                    </span>
                  )}
                </div>
              </div>
              <input
                type="checkbox"
                checked={businessHours.enabled}
                onChange={(e) =>
                  setBusinessHours((prev) => ({ ...prev, enabled: e.target.checked }))
                }
                className="h-4 w-4 rounded border-border accent-primary"
              />
            </div>

            {businessHours.enabled && (
              <div className="space-y-2.5 pt-1">
                <div>
                  <label className="mb-1 block text-[11px] font-medium text-muted-foreground">
                    Zona Waktu
                  </label>
                  <select
                    value={businessHours.timezone}
                    onChange={(e) =>
                      setBusinessHours((prev) => ({ ...prev, timezone: e.target.value }))
                    }
                    className="w-full rounded-lg border border-border bg-background px-2.5 py-1.5 text-xs"
                  >
                    <option value="Asia/Jakarta">WIB (GMT+07:00) — Jakarta</option>
                    <option value="Asia/Makassar">WITA (GMT+08:00) — Makassar</option>
                    <option value="Asia/Jayapura">WIT (GMT+09:00) — Jayapura</option>
                  </select>
                </div>

                <div className="divide-y divide-border rounded-lg border border-border">
                  {DAY_ORDER.map((day) => {
                    const slot = businessHours.schedule[day];
                    return (
                      <div
                        key={day}
                        className="flex items-center justify-between gap-2 px-3 py-2 text-xs"
                      >
                        <label className="flex w-24 cursor-pointer items-center gap-2 font-medium text-foreground">
                          <input
                            type="checkbox"
                            checked={slot.active}
                            onChange={(e) =>
                              setBusinessHours((prev) => ({
                                ...prev,
                                schedule: {
                                  ...prev.schedule,
                                  [day]: { ...prev.schedule[day], active: e.target.checked },
                                },
                              }))
                            }
                            className="h-3.5 w-3.5 accent-primary"
                          />
                          {DAY_LABELS_ID[day]}
                        </label>
                        {slot.active ? (
                          <div className="flex items-center gap-1.5 tabular-nums">
                            <input
                              type="time"
                              value={slot.start}
                              onChange={(e) =>
                                setBusinessHours((prev) => ({
                                  ...prev,
                                  schedule: {
                                    ...prev.schedule,
                                    [day]: { ...prev.schedule[day], start: e.target.value },
                                  },
                                }))
                              }
                              className="rounded border border-border bg-background px-1.5 py-1 text-[11px]"
                            />
                            <span className="text-muted-foreground">–</span>
                            <input
                              type="time"
                              value={slot.end}
                              onChange={(e) =>
                                setBusinessHours((prev) => ({
                                  ...prev,
                                  schedule: {
                                    ...prev.schedule,
                                    [day]: { ...prev.schedule[day], end: e.target.value },
                                  },
                                }))
                              }
                              className="rounded border border-border bg-background px-1.5 py-1 text-[11px]"
                            />
                          </div>
                        ) : (
                          <span className="text-[11px] italic text-muted-foreground">Libur</span>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Tab 4: Delay & Webhook Security */}
      {tab === 'security' && (
        <div className="space-y-5">
          {/* Delay Presets */}
          <div className="space-y-2.5">
            <h4 className="text-xs font-bold text-foreground">Jeda Pengiriman Aman (Anti-Blokir)</h4>
            <p className="text-[11px] text-muted-foreground">
              Pilih ritme pengiriman pesan untuk nomor ini agar tetap aman.
            </p>
            <div className="space-y-2">
              {DELAY_PRESETS.map((preset) => {
                const isSelected =
                  delayConfig.minDelayMs === preset.config.minDelayMs &&
                  delayConfig.maxDelayMs === preset.config.maxDelayMs &&
                  delayConfig.restEveryCount === preset.config.restEveryCount;
                return (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() => setDelayConfig(preset.config)}
                    className={`w-full rounded-xl border p-3 text-left transition ${
                      isSelected
                        ? 'border-primary bg-primary/5 ring-1 ring-primary/20'
                        : 'border-border hover:bg-muted/50'
                    }`}
                  >
                    <div className="text-xs font-bold text-foreground">{preset.label}</div>
                    <div className="mt-0.5 text-[11px] text-muted-foreground tabular-nums">
                      {preset.desc}
                    </div>
                  </button>
                );
              })}
            </div>

            <button
              type="button"
              onClick={() => setShowCustomDelay((v) => !v)}
              className="text-[11px] font-semibold text-primary hover:underline"
            >
              {showCustomDelay ? 'Sembunyikan pengaturan lanjutan' : 'Sesuaikan jeda secara manual'}
            </button>

            {showCustomDelay && (
              <div className="grid grid-cols-2 gap-3 rounded-xl border border-border bg-muted/30 p-3.5 text-xs">
                <div>
                  <label className="mb-1 block text-[11px] text-muted-foreground">
                    Jeda Min (detik)
                  </label>
                  <input
                    type="number"
                    min={0}
                    value={Math.round(delayConfig.minDelayMs / 1000)}
                    onChange={(e) =>
                      setDelayConfig((p) => ({
                        ...p,
                        minDelayMs: Math.max(0, Number(e.target.value) || 0) * 1000,
                      }))
                    }
                    className="w-full rounded-lg border border-border bg-background px-2.5 py-1.5 tabular-nums"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[11px] text-muted-foreground">
                    Jeda Maks (detik)
                  </label>
                  <input
                    type="number"
                    min={0}
                    value={Math.round(delayConfig.maxDelayMs / 1000)}
                    onChange={(e) =>
                      setDelayConfig((p) => ({
                        ...p,
                        maxDelayMs: Math.max(0, Number(e.target.value) || 0) * 1000,
                      }))
                    }
                    className="w-full rounded-lg border border-border bg-background px-2.5 py-1.5 tabular-nums"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[11px] text-muted-foreground">
                    Istirahat Tiap (pesan)
                  </label>
                  <input
                    type="number"
                    min={1}
                    value={delayConfig.restEveryCount}
                    onChange={(e) =>
                      setDelayConfig((p) => ({
                        ...p,
                        restEveryCount: Math.max(1, Number(e.target.value) || 1),
                      }))
                    }
                    className="w-full rounded-lg border border-border bg-background px-2.5 py-1.5 tabular-nums"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[11px] text-muted-foreground">
                    Durasi Istirahat (detik)
                  </label>
                  <input
                    type="number"
                    min={0}
                    value={Math.round(delayConfig.restDurationMs / 1000)}
                    onChange={(e) =>
                      setDelayConfig((p) => ({
                        ...p,
                        restDurationMs: Math.max(0, Number(e.target.value) || 0) * 1000,
                      }))
                    }
                    className="w-full rounded-lg border border-border bg-background px-2.5 py-1.5 tabular-nums"
                  />
                </div>
              </div>
            )}
          </div>

          {/* Webhook Forward & Secret */}
          <div className="space-y-3 border-t border-border pt-4">
            <h4 className="text-xs font-bold text-foreground">Penerusan Webhook & Keamanan</h4>
            <div>
              <label className="mb-1 block text-xs font-medium text-foreground">
                Webhook Forward URL (Opsional)
              </label>
              <input
                type="url"
                placeholder="https://erp-anda.com/webhook/wa"
                value={webhookForwardUrl}
                onChange={(e) => setWebhookForwardUrl(e.target.value)}
                className="w-full rounded-lg border border-border bg-background px-3 py-2 text-xs text-foreground focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/20"
              />
              <p className="mt-1 text-[11px] text-muted-foreground">
                Salinan pesan masuk khusus nomor ini akan dikirim ke alamat ERP/POS/n8n Anda.
              </p>
            </div>

            <div className="space-y-2 rounded-xl border border-border bg-muted/30 p-3.5">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 text-xs font-semibold text-foreground">
                  <KeyRound className="h-3.5 w-3.5 text-primary" strokeWidth={1.75} />
                  Kunci Rahasia Webhook (HMAC)
                </div>
                <button
                  type="button"
                  disabled={rotatingSecret}
                  onClick={() => void handleRotateSecret()}
                  className="inline-flex items-center gap-1 rounded-lg border border-border bg-background px-2.5 py-1 text-[11px] font-semibold text-foreground transition hover:bg-muted disabled:opacity-50"
                >
                  <RefreshCw
                    className={`h-3 w-3 ${rotatingSecret ? 'animate-spin' : ''}`}
                    strokeWidth={1.75}
                  />
                  {channel.hasWebhookSecret ? 'Putar Kunci' : 'Buat Kunci'}
                </button>
              </div>

              {newSecretOnce ? (
                <div className="space-y-1.5">
                  <p className="text-[11px] font-medium text-amber-700 dark:text-amber-300">
                    Salin sekarang — kunci ini hanya ditampilkan satu kali demi keamanan:
                  </p>
                  <CopyableKeyChip
                    value={newSecretOnce}
                    masked={false}
                    onCopied={() => toast('Kunci rahasia berhasil disalin!', 'success')}
                    className="w-full justify-between"
                  />
                </div>
              ) : (
                <p className="text-[11px] text-muted-foreground">
                  {channel.hasWebhookSecret ? (
                    <>
                      Aktif: <code className="font-mono font-semibold text-foreground">{channel.webhookSecretMasked}</code>
                    </>
                  ) : (
                    'Belum ada kunci rahasia. Klik "Buat Kunci" untuk mengamankan tanda tangan webhook.'
                  )}
                </p>
              )}
            </div>
          </div>
        </div>
      )}
    </DetailDrawer>
  );
}
