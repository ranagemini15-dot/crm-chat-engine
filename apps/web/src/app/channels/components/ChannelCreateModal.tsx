'use client';

import { useEffect, useState, type FormEvent } from 'react';
import { ArrowLeft, ArrowRight, CheckCircle2, Loader2, QrCode, Shield, Smartphone, X } from 'lucide-react';
import { PasswordInput } from '@/components/PasswordInput';
import { createChannelAction } from '../actions';
import { DEFAULT_ROUTING_CONFIG, type AgentOption, type ChannelItem, type ChannelRoutingConfig } from '../types';

export interface ChannelCreateModalProps {
  open: boolean;
  agents: AgentOption[];
  onClose: () => void;
  onCreated: (channel: ChannelItem, openQrNow: boolean) => void;
}

export function ChannelCreateModal({
  open,
  agents,
  onClose,
  onCreated,
}: ChannelCreateModalProps) {
  const [step, setStep] = useState<1 | 2>(1);
  const [engineType, setEngineType] = useState<'WHATSAPP_BAILEYS' | 'WHATSAPP_CLOUD'>('WHATSAPP_BAILEYS');
  const [name, setName] = useState('');
  const [phoneNumber, setPhoneNumber] = useState('');
  const [poolGroup, setPoolGroup] = useState('');
  const [warmupDailyLimit, setWarmupDailyLimit] = useState(100);
  const [cloudToken, setCloudToken] = useState('');
  const [cloudNumberId, setCloudNumberId] = useState('');
  const [cloudBusinessId, setCloudBusinessId] = useState('');
  const [routingMode, setRoutingMode] = useState<ChannelRoutingConfig['assignmentMode']>('bot_ai');
  const [defaultAgentId, setDefaultAgentId] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [createdChannel, setCreatedChannel] = useState<ChannelItem | null>(null);

  const resetForm = () => {
    setStep(1);
    setEngineType('WHATSAPP_BAILEYS');
    setName('');
    setPhoneNumber('');
    setPoolGroup('');
    setWarmupDailyLimit(100);
    setCloudToken('');
    setCloudNumberId('');
    setCloudBusinessId('');
    setRoutingMode('bot_ai');
    setDefaultAgentId('');
    setSubmitting(false);
    setError(null);
    setCreatedChannel(null);
  };

  useEffect(() => {
    if (!open) {
      resetForm();
      return;
    }
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !submitting) onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, submitting, onClose]);

  if (!open) return null;

  const handleNext = () => {
    if (!name.trim()) {
      setError('Nama nomor WhatsApp wajib diisi.');
      return;
    }
    setError(null);
    setStep(2);
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);

    if (engineType === 'WHATSAPP_CLOUD') {
      if (!cloudToken.trim() || !cloudNumberId.trim()) {
        setError('Access Token dan Phone Number ID wajib diisi untuk Meta Cloud API.');
        return;
      }
    }

    setSubmitting(true);
    try {
      const routingConfig: ChannelRoutingConfig = {
        ...DEFAULT_ROUTING_CONFIG,
        assignmentMode: routingMode,
        defaultAgentId: routingMode === 'specific_agent' ? defaultAgentId || null : null,
      };

      const res = await createChannelAction({
        name: name.trim(),
        phoneNumber: phoneNumber.trim() || undefined,
        engineType,
        poolGroup: poolGroup.trim() || undefined,
        warmupDailyLimit: Number(warmupDailyLimit) || 100,
        routingConfig,
        cloudCredentials:
          engineType === 'WHATSAPP_CLOUD'
            ? {
                token: cloudToken.trim(),
                numberId: cloudNumberId.trim(),
                businessId: cloudBusinessId.trim() || undefined,
              }
            : undefined,
      });

      if (!res.ok || !res.data) {
        setError(res.error || 'Gagal menambahkan nomor WhatsApp baru.');
        return;
      }

      // Bersihkan kredensial sensitif segera dari memory/state
      setCloudToken('');
      setCloudNumberId('');
      setCloudBusinessId('');

      if (engineType === 'WHATSAPP_BAILEYS') {
        setCreatedChannel(res.data);
      } else {
        const created = res.data;
        resetForm();
        onCreated(created, false);
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="create-channel-title"
      onClick={() => {
        if (!submitting) onClose();
      }}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-lg rounded-2xl border border-slate-200 bg-white p-6 shadow-2xl dark:border-neutral-800 dark:bg-neutral-900"
      >
        {/* Header */}
        <div className="flex items-start justify-between gap-3">
          <div>
            <h3
              id="create-channel-title"
              className="font-heading text-lg font-bold text-slate-900 dark:text-white"
            >
              Tambah Nomor WhatsApp Baru
            </h3>
            {!createdChannel && (
              <p className="mt-0.5 text-xs text-slate-500 dark:text-neutral-400">
                Langkah {step} dari 2 —{' '}
                {step === 1 ? 'Identitas & Tipe Koneksi' : 'Kredensial & Penugasan Awal'}
              </p>
            )}
          </div>
          <button
            type="button"
            disabled={submitting}
            onClick={onClose}
            aria-label="Tutup"
            className="rounded-lg p-1 text-slate-400 transition hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-neutral-800"
          >
            <X className="h-4 w-4" strokeWidth={1.75} />
          </button>
        </div>

        {/* Stepper bar */}
        {!createdChannel && (
          <div className="mt-4 flex gap-2">
            <div className="h-1.5 flex-1 rounded-full bg-primary" />
            <div
              className={`h-1.5 flex-1 rounded-full transition-colors ${
                step === 2 ? 'bg-primary' : 'bg-slate-200 dark:bg-neutral-800'
              }`}
            />
          </div>
        )}

        {/* Success prompt for Baileys -> offer instant QR Scan */}
        {createdChannel ? (
          <div className="mt-6 space-y-5 text-center">
            <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-emerald-50 text-emerald-600 ring-8 ring-emerald-50/70">
              <CheckCircle2 className="h-8 w-8" strokeWidth={1.75} />
            </div>
            <div>
              <h4 className="font-heading text-base font-bold text-slate-900 dark:text-white">
                Nomor &ldquo;{createdChannel.name}&rdquo; Berhasil Dibuat!
              </h4>
              <p className="mt-1 text-xs text-slate-500 dark:text-neutral-400">
                Tautkan perangkat sekarang dengan Scan QR agar nomor langsung aktif menerima pesan.
              </p>
            </div>
            <div className="flex items-center justify-center gap-2.5">
              <button
                type="button"
                onClick={() => {
                  const ch = createdChannel;
                  resetForm();
                  onCreated(ch, false);
                }}
                className="rounded-lg border border-slate-200 px-4 py-2 text-xs font-semibold text-slate-700 transition hover:bg-slate-50 dark:border-neutral-700 dark:text-neutral-200"
              >
                Nanti Saja
              </button>
              <button
                type="button"
                onClick={() => {
                  const ch = createdChannel;
                  resetForm();
                  onCreated(ch, true);
                }}
                className="inline-flex items-center gap-1.5 rounded-lg bg-primary px-4 py-2 text-xs font-semibold text-primary-foreground shadow-sm transition hover:bg-primary-hover"
              >
                <QrCode className="h-4 w-4" strokeWidth={1.75} />
                Scan QR Sekarang
              </button>
            </div>
          </div>
        ) : (
          <form onSubmit={(e) => void handleSubmit(e)} className="mt-5 space-y-4">
            {step === 1 ? (
              <>
                <div className="grid grid-cols-2 gap-2.5">
                  <button
                    type="button"
                    onClick={() => setEngineType('WHATSAPP_BAILEYS')}
                    className={`rounded-xl border p-3.5 text-left transition ${
                      engineType === 'WHATSAPP_BAILEYS'
                        ? 'border-primary bg-primary/5 ring-1 ring-primary/20'
                        : 'border-slate-200 hover:bg-slate-50 dark:border-neutral-700 dark:hover:bg-neutral-800/60'
                    }`}
                  >
                    <Smartphone
                      className={`h-5 w-5 ${
                        engineType === 'WHATSAPP_BAILEYS' ? 'text-primary' : 'text-slate-400'
                      }`}
                      strokeWidth={1.75}
                    />
                    <div className="mt-2 text-xs font-bold text-slate-900 dark:text-white">
                      Personal (Scan QR)
                    </div>
                    <p className="mt-0.5 text-[11px] text-slate-500">
                      Cepat aktif lewat HP seperti WhatsApp Web.
                    </p>
                  </button>
                  <button
                    type="button"
                    onClick={() => setEngineType('WHATSAPP_CLOUD')}
                    className={`rounded-xl border p-3.5 text-left transition ${
                      engineType === 'WHATSAPP_CLOUD'
                        ? 'border-primary bg-primary/5 ring-1 ring-primary/20'
                        : 'border-slate-200 hover:bg-slate-50 dark:border-neutral-700 dark:hover:bg-neutral-800/60'
                    }`}
                  >
                    <Shield
                      className={`h-5 w-5 ${
                        engineType === 'WHATSAPP_CLOUD' ? 'text-primary' : 'text-slate-400'
                      }`}
                      strokeWidth={1.75}
                    />
                    <div className="mt-2 text-xs font-bold text-slate-900 dark:text-white">
                      Resmi (Cloud API)
                    </div>
                    <p className="mt-0.5 text-[11px] text-slate-500">
                      API resmi Meta untuk volume tinggi & OTP.
                    </p>
                  </button>
                </div>

                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700 dark:text-neutral-300">
                    Nama Label Nomor <span className="text-rose-500">*</span>
                  </label>
                  <input
                    required
                    autoFocus
                    placeholder="Contoh: CS Utama, Sales Bandung, Kasir Cabang 1"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/20 dark:border-neutral-700 dark:bg-neutral-950 dark:text-white"
                  />
                </div>

                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700 dark:text-neutral-300">
                    Nomor Telepon (Opsional)
                  </label>
                  <input
                    type="tel"
                    placeholder="Contoh: 628123456789"
                    value={phoneNumber}
                    onChange={(e) => setPhoneNumber(e.target.value)}
                    className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 tabular-nums focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/20 dark:border-neutral-700 dark:bg-neutral-950 dark:text-white"
                  />
                  <p className="mt-1 text-[11px] text-slate-400">
                    Format 08... akan otomatis diubah menjadi 628...
                  </p>
                </div>
              </>
            ) : (
              <>
                {engineType === 'WHATSAPP_CLOUD' && (
                  <div className="space-y-3 rounded-xl border border-sky-200/80 bg-sky-50/50 p-3.5 dark:border-sky-900/50 dark:bg-sky-950/20">
                    <p className="text-[11px] font-semibold text-sky-800 dark:text-sky-300">
                      Kredensial Meta Cloud API (dienkripsi otomatis di server)
                    </p>
                    <div>
                      <label className="mb-1 block text-xs font-medium text-slate-700 dark:text-neutral-300">
                        Meta Access Token <span className="text-rose-500">*</span>
                      </label>
                      <PasswordInput
                        required
                        placeholder="Tempel token akses permanen dari Meta"
                        value={cloudToken}
                        onChange={(e) => setCloudToken(e.target.value)}
                        className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/20 dark:border-neutral-700 dark:bg-neutral-950 dark:text-white"
                      />
                    </div>
                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                      <div>
                        <label className="mb-1 block text-xs font-medium text-slate-700 dark:text-neutral-300">
                          Phone Number ID <span className="text-rose-500">*</span>
                        </label>
                        <input
                          required
                          placeholder="Contoh: 109876543210"
                          value={cloudNumberId}
                          onChange={(e) => setCloudNumberId(e.target.value)}
                          className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 tabular-nums focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/20 dark:border-neutral-700 dark:bg-neutral-950 dark:text-white"
                        />
                      </div>
                      <div>
                        <label className="mb-1 block text-xs font-medium text-slate-700 dark:text-neutral-300">
                          Business ID (Opsional)
                        </label>
                        <input
                          placeholder="WABA ID"
                          value={cloudBusinessId}
                          onChange={(e) => setCloudBusinessId(e.target.value)}
                          className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 tabular-nums focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/20 dark:border-neutral-700 dark:bg-neutral-950 dark:text-white"
                        />
                      </div>
                    </div>
                  </div>
                )}

                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700 dark:text-neutral-300">
                    Penerima Pesan Masuk Default
                  </label>
                  <select
                    value={routingMode}
                    onChange={(e) =>
                      setRoutingMode(e.target.value as ChannelRoutingConfig['assignmentMode'])
                    }
                    className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/20 dark:border-neutral-700 dark:bg-neutral-950 dark:text-white"
                  >
                    <option value="bot_ai">Dijawab Bot AI Otomatis</option>
                    <option value="round_robin">Bagi Rata ke Tim (Round-Robin)</option>
                    <option value="specific_agent">Tetapkan ke Agen Spesifik</option>
                    <option value="unassigned">Masuk Antrean Umum</option>
                  </select>
                </div>

                {routingMode === 'specific_agent' && (
                  <div>
                    <label className="mb-1 block text-xs font-medium text-slate-700 dark:text-neutral-300">
                      Pilih Agen Penanggung Jawab
                    </label>
                    <select
                      value={defaultAgentId}
                      onChange={(e) => setDefaultAgentId(e.target.value)}
                      className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/20 dark:border-neutral-700 dark:bg-neutral-950 dark:text-white"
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

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="mb-1 block text-xs font-medium text-slate-700 dark:text-neutral-300">
                      Grup Nomor (Opsional)
                    </label>
                    <input
                      placeholder="Misal: cs / sales"
                      value={poolGroup}
                      onChange={(e) => setPoolGroup(e.target.value)}
                      className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/20 dark:border-neutral-700 dark:bg-neutral-950 dark:text-white"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-medium text-slate-700 dark:text-neutral-300">
                      Batas Pesan Harian
                    </label>
                    <input
                      type="number"
                      min={1}
                      max={10000}
                      value={warmupDailyLimit}
                      onChange={(e) => setWarmupDailyLimit(Number(e.target.value) || 100)}
                      className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 tabular-nums focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/20 dark:border-neutral-700 dark:bg-neutral-950 dark:text-white"
                    />
                  </div>
                </div>
              </>
            )}

            {error && (
              <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700 dark:border-rose-900/50 dark:bg-rose-950/30 dark:text-rose-200">
                {error}
              </div>
            )}

            <div className="flex items-center justify-between gap-2 pt-2">
              {step === 1 ? (
                <button
                  type="button"
                  onClick={onClose}
                  className="rounded-lg border border-slate-200 px-4 py-2 text-xs font-semibold text-slate-700 transition hover:bg-slate-50 dark:border-neutral-700 dark:text-neutral-200"
                >
                  Batal
                </button>
              ) : (
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => {
                    setError(null);
                    setStep(1);
                  }}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-4 py-2 text-xs font-semibold text-slate-700 transition hover:bg-slate-50 disabled:opacity-50 dark:border-neutral-700 dark:text-neutral-200"
                >
                  <ArrowLeft className="h-3.5 w-3.5" strokeWidth={1.75} />
                  Kembali
                </button>
              )}

              {step === 1 ? (
                <button
                  type="button"
                  onClick={handleNext}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-primary px-4 py-2 text-xs font-semibold text-primary-foreground shadow-sm transition hover:bg-primary-hover"
                >
                  Lanjut
                  <ArrowRight className="h-3.5 w-3.5" strokeWidth={1.75} />
                </button>
              ) : (
                <button
                  type="submit"
                  disabled={submitting}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-primary px-4 py-2 text-xs font-semibold text-primary-foreground shadow-sm transition hover:bg-primary-hover disabled:opacity-50"
                >
                  {submitting && <Loader2 className="h-3.5 w-3.5 animate-spin" strokeWidth={1.75} />}
                  {submitting ? 'Menyimpan...' : 'Simpan Nomor'}
                </button>
              )}
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
