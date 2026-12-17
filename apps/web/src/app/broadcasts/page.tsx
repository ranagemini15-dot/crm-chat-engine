'use client';

import { useEffect, useState } from 'react';
import { AlertTriangle, Plus, RefreshCw, Send, Sparkles } from 'lucide-react';
import type { CtaAction, CtaFallbackMode, CtaType } from '@crm/shared';
import { AppShell } from '@/components/AppShell';
import { CampaignStatusBadge } from '@/components/StatusPill';
import { apiFetch } from '@/lib/api';

interface CampaignItem {
  id: string;
  name: string;
  status: string;
  totalTargets: number;
  sentCount: number;
  failedCount: number;
}

interface ChannelOption {
  id: string;
  name: string;
  engineType: string;
  status: string;
}

export default function BroadcastsPage() {
  const [campaigns, setCampaigns] = useState<CampaignItem[]>([]);
  const [channels, setChannels] = useState<ChannelOption[]>([]);
  const [showWizard, setShowWizard] = useState(false);
  const [step, setStep] = useState(1);

  // Wizard state
  const [name, setName] = useState('');
  const [channelId, setChannelId] = useState('');
  const [message, setMessage] = useState(
    '{Halo|Hai|Selamat pagi} {{name}}, ada promo spesial minggu ini untuk Anda!',
  );
  const [ctas, setCtas] = useState<CtaAction[]>([]);
  const [fallbackMode, setFallbackMode] = useState<CtaFallbackMode>('NUMBERED_TEXT');
  const [minDelaySec, setMinDelaySec] = useState(15);
  const [maxDelaySec, setMaxDelaySec] = useState(45);
  const [notice, setNotice] = useState('');

  const loadData = async () => {
    const [cRes, chRes] = await Promise.all([
      apiFetch<CampaignItem[]>('/broadcasts'),
      apiFetch<ChannelOption[]>('/channels'),
    ]);
    setCampaigns(cRes);
    setChannels(chRes);
    if (!channelId && chRes.length > 0) setChannelId(chRes[0].id);
  };

  useEffect(() => {
    void loadData();
  }, []);

  const selectedChannel = channels.find((c) => c.id === channelId);
  const isBaileysSelected = selectedChannel?.engineType === 'WHATSAPP_BAILEYS';

  const addCta = (type: CtaType) => {
    setCtas((prev) => [
      ...prev,
      {
        id: `act_${prev.length + 1}`,
        type,
        label:
          type === 'cta_url'
            ? 'Lihat Promo'
            : type === 'cta_copy'
              ? 'Salin Kode'
              : type === 'cta_call'
                ? 'Hubungi Kami'
                : 'Saya Tertarik',
        url: type === 'cta_url' ? 'https://tokoanda.com/promo' : undefined,
        copyCode: type === 'cta_copy' ? 'PROMO20' : undefined,
        phoneNumber: type === 'cta_call' ? '628123456789' : undefined,
      },
    ]);
  };

  const handleLaunchCampaign = async () => {
    const created = await apiFetch<{ id: string }>('/broadcasts', {
      method: 'POST',
      body: JSON.stringify({
        name,
        channelId: channelId || undefined,
        templateContent: message,
        ctas,
        ctaFallbackMode: fallbackMode,
        throttleConfig: {
          minDelayMs: minDelaySec * 1000,
          maxDelayMs: maxDelaySec * 1000,
          batchPauseEvery: 50,
          batchPauseMs: 60000,
        },
      }),
    });

    await apiFetch(`/broadcasts/${created.id}/launch`, { method: 'POST' });
    setShowWizard(false);
    setStep(1);
    setName('');
    setNotice('Kampanye broadcast berhasil dijadwalkan ke antrean pengiriman!');
    await loadData();
  };

  const handleRetryFailed = async (id: string) => {
    await apiFetch(`/broadcasts/${id}/retry-failed`, { method: 'POST' });
    setNotice('Pesan yang gagal telah dimasukkan ulang ke antrean.');
    await loadData();
  };

  const previewText = message
    .replace(/\{([^{}|]+)\|[^}]+\}/g, '$1')
    .replace(/\{\{name\}\}/g, 'Budi');

  return (
    <AppShell
      title="Broadcast / Blast"
      action={
        <button
          onClick={() => setShowWizard(!showWizard)}
          className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2 text-sm font-medium text-white hover:bg-emerald-700"
        >
          <Plus className="h-4 w-4" />
          {showWizard ? 'Tutup Wizard' : 'Buat Broadcast'}
        </button>
      }
    >
      {notice && (
        <div className="mb-4 rounded-xl bg-emerald-50 px-4 py-3 text-sm text-emerald-800">
          {notice}
        </div>
      )}

      {showWizard ? (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          {/* Left: 4-Step Wizard */}
          <div className="rounded-2xl border border-slate-200/80 bg-white p-6 lg:col-span-7">
            <div className="mb-6 flex items-center gap-2 text-xs font-medium">
              {[
                '1. Target',
                '2. Pengirim',
                '3. Pesan & Tombol CTA',
                '4. Jeda & Kirim',
              ].map((label, idx) => (
                <button
                  key={label}
                  onClick={() => setStep(idx + 1)}
                  className={`rounded-full px-3 py-1.5 ${
                    step === idx + 1
                      ? 'bg-emerald-600 text-white'
                      : 'bg-slate-100 text-slate-600'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>

            {step === 1 && (
              <div className="space-y-4">
                <h3 className="text-base font-semibold text-slate-900">
                  Langkah 1: Nama Kampanye & Target Kontak
                </h3>
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700">
                    Nama Kampanye
                  </label>
                  <input
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="Misal: Promo Akhir Bulan"
                    className="w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm"
                  />
                </div>
                <p className="rounded-xl bg-slate-50 p-3 text-xs text-slate-600">
                  Sistem otomatis hanya mengirim ke kontak yang mengizinkan broadcast (Opt-In
                  aktif).
                </p>
              </div>
            )}

            {step === 2 && (
              <div className="space-y-4">
                <h3 className="text-base font-semibold text-slate-900">
                  Langkah 2: Pilih Nomor Pengirim
                </h3>
                <select
                  value={channelId}
                  onChange={(e) => setChannelId(e.target.value)}
                  className="w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm"
                >
                  {channels.map((ch) => (
                    <option key={ch.id} value={ch.id}>
                      {ch.name} ({ch.engineType === 'WHATSAPP_CLOUD' ? 'Cloud API Resmi' : 'Personal QR'})
                    </option>
                  ))}
                </select>
                {isBaileysSelected && (
                  <div className="flex items-start gap-2.5 rounded-xl bg-amber-50 p-3.5 text-xs text-amber-800">
                    <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                    <span>
                      Anda memilih nomor <strong>Personal (Scan QR)</strong>. Untuk broadcast
                      skala besar disarankan memakai <strong>Cloud API Resmi</strong> agar lebih
                      aman dari blokir dan tombol CTA tampil native.
                    </span>
                  </div>
                )}
              </div>
            )}

            {step === 3 && (
              <div className="space-y-4">
                <div className="flex items-center justify-between">
                  <h3 className="text-base font-semibold text-slate-900">
                    Langkah 3: Tulis Pesan & Tombol CTA
                  </h3>
                  <button
                    type="button"
                    onClick={() =>
                      setMessage((m) => `{Halo|Hai|Selamat pagi} {{name}}, ${m}`)
                    }
                    className="inline-flex items-center gap-1 rounded-lg bg-indigo-50 px-2.5 py-1 text-xs font-medium text-indigo-700"
                  >
                    <Sparkles className="h-3.5 w-3.5" /> Sisipkan Variasi Kalimat
                  </button>
                </div>

                <textarea
                  rows={4}
                  value={message}
                  onChange={(e) => setMessage(e.target.value)}
                  className="w-full rounded-xl border border-slate-200 p-3 text-sm"
                />

                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => addCta('cta_url')}
                    className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium hover:bg-slate-50"
                  >
                    + Tombol Link URL
                  </button>
                  <button
                    type="button"
                    onClick={() => addCta('quick_reply')}
                    className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium hover:bg-slate-50"
                  >
                    + Balasan Cepat
                  </button>
                  <button
                    type="button"
                    onClick={() => addCta('cta_copy')}
                    className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium hover:bg-slate-50"
                  >
                    + Salin Kode Promo
                  </button>
                  <button
                    type="button"
                    onClick={() => addCta('cta_call')}
                    className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium hover:bg-slate-50"
                  >
                    + Tombol Telepon
                  </button>
                </div>

                {ctas.length > 0 && (
                  <div className="space-y-2">
                    {ctas.map((c, idx) => (
                      <div key={c.id} className="flex items-center gap-2 rounded-xl bg-slate-50 p-2.5 text-xs">
                        <span className="font-semibold">{c.type}</span>
                        <input
                          value={c.label}
                          onChange={(e) => {
                            const next = [...ctas];
                            next[idx] = { ...c, label: e.target.value };
                            setCtas(next);
                          }}
                          className="flex-1 rounded-lg border border-slate-200 bg-white px-2 py-1"
                        />
                        {c.type === 'cta_url' && (
                          <input
                            value={c.url ?? ''}
                            onChange={(e) => {
                              const next = [...ctas];
                              next[idx] = { ...c, url: e.target.value };
                              setCtas(next);
                            }}
                            placeholder="https://..."
                            className="flex-1 rounded-lg border border-slate-200 bg-white px-2 py-1"
                          />
                        )}
                      </div>
                    ))}

                    {isBaileysSelected && (
                      <div className="flex items-center gap-2 text-xs text-slate-600">
                        <span>Mode Fallback Quick Reply (Baileys):</span>
                        <select
                          value={fallbackMode}
                          onChange={(e) => setFallbackMode(e.target.value as CtaFallbackMode)}
                          className="rounded-lg border border-slate-200 px-2 py-1"
                        >
                          <option value="NUMBERED_TEXT">Balasan Angka (1, 2, 3)</option>
                          <option value="POLL">Polling WhatsApp</option>
                        </select>
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}

            {step === 4 && (
              <div className="space-y-4">
                <h3 className="text-base font-semibold text-slate-900">
                  Langkah 4: Atur Jeda Aman & Kirim
                </h3>
                <div className="grid grid-cols-2 gap-4">
                  <div>
                    <label className="mb-1 block text-xs font-medium text-slate-700">
                      Jeda Minimal (detik)
                    </label>
                    <input
                      type="number"
                      value={minDelaySec}
                      onChange={(e) => setMinDelaySec(Number(e.target.value))}
                      className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-medium text-slate-700">
                      Jeda Maksimal (detik)
                    </label>
                    <input
                      type="number"
                      value={maxDelaySec}
                      onChange={(e) => setMaxDelaySec(Number(e.target.value))}
                      className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
                    />
                  </div>
                </div>
                <button
                  onClick={handleLaunchCampaign}
                  disabled={!name.trim()}
                  className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-emerald-600 py-3 text-sm font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
                >
                  <Send className="h-4 w-4" />
                  Kirim Broadcast Sekarang
                </button>
              </div>
            )}

            <div className="mt-6 flex justify-between border-t border-slate-100 pt-4">
              <button
                disabled={step === 1}
                onClick={() => setStep((s) => Math.max(1, s - 1))}
                className="rounded-xl border border-slate-200 px-4 py-2 text-xs font-medium text-slate-600 disabled:opacity-40"
              >
                Sebelumnya
              </button>
              {step < 4 && (
                <button
                  onClick={() => setStep((s) => Math.min(4, s + 1))}
                  className="rounded-xl bg-slate-900 px-4 py-2 text-xs font-medium text-white"
                >
                  Lanjut
                </button>
              )}
            </div>
          </div>

          {/* Right: Live WhatsApp Preview */}
          <div className="rounded-2xl border border-slate-200/80 bg-white p-6 lg:col-span-5">
            <h3 className="text-sm font-semibold text-slate-900">
              Pratinjau Langsung di WhatsApp ({isBaileysSelected ? 'Format Fallback Baileys' : 'Native Cloud API'})
            </h3>
            <div className="mt-4 rounded-2xl bg-[#ECE5DD] p-4">
              <div className="max-w-xs rounded-2xl bg-white p-3.5 text-sm text-slate-800 shadow-sm">
                <p className="whitespace-pre-wrap">{previewText}</p>
                {ctas.length > 0 && (
                  <div className="mt-3 space-y-1.5 border-t border-slate-100 pt-2">
                    {ctas.map((c, idx) =>
                      isBaileysSelected ? (
                        <div key={c.id} className="text-xs text-slate-700">
                          {c.type === 'cta_url' && `🔗 ${c.label}: https://go.../c/...`}
                          {c.type === 'cta_copy' && `🏷️ ${c.label}: \`${c.copyCode}\``}
                          {c.type === 'cta_call' && `📞 ${c.label}: wa.me/${c.phoneNumber}`}
                          {c.type === 'quick_reply' && `${idx + 1}. ${c.label}`}
                        </div>
                      ) : (
                        <div
                          key={c.id}
                          className="rounded-lg bg-slate-50 py-1.5 text-center text-xs font-semibold text-emerald-700"
                        >
                          {c.label}
                        </div>
                      ),
                    )}
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      ) : (
        <div className="rounded-2xl border border-slate-200/80 bg-white p-5">
          <table className="w-full text-left text-sm">
            <thead>
              <tr className="border-b border-slate-100 text-xs text-slate-500">
                <th className="pb-3">Nama Kampanye</th>
                <th className="pb-3">Terkirim / Target</th>
                <th className="pb-3">Status</th>
                <th className="pb-3 text-right">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {campaigns.map((c) => (
                <tr key={c.id}>
                  <td className="py-3 font-medium text-slate-900">{c.name}</td>
                  <td className="py-3 text-slate-600">
                    {c.sentCount}/{c.totalTargets} (Gagal: {c.failedCount})
                  </td>
                  <td className="py-3">
                    <CampaignStatusBadge status={c.status} />
                  </td>
                  <td className="py-3 text-right">
                    {c.failedCount > 0 && (
                      <button
                        onClick={() => handleRetryFailed(c.id)}
                        className="inline-flex items-center gap-1 rounded-lg bg-amber-50 px-2.5 py-1 text-xs font-medium text-amber-700"
                      >
                        <RefreshCw className="h-3 w-3" /> Kirim Ulang Gagal
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </AppShell>
  );
}
