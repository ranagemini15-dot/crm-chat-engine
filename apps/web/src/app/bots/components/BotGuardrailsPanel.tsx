'use client';

import { Clock, ShieldCheck, Zap } from 'lucide-react';
import type { BotToolsConfig } from '../types';

interface BotGuardrailsPanelProps {
  toolsConfig: BotToolsConfig;
  onChange: (next: BotToolsConfig) => void;
}

const DAY_OPTIONS = [
  { value: 1, label: 'Sen' },
  { value: 2, label: 'Sel' },
  { value: 3, label: 'Rab' },
  { value: 4, label: 'Kam' },
  { value: 5, label: 'Jum' },
  { value: 6, label: 'Sab' },
  { value: 0, label: 'Min' },
];

export function BotGuardrailsPanel({ toolsConfig, onChange }: BotGuardrailsPanelProps) {
  const workDays = Array.isArray(toolsConfig.workDays) ? toolsConfig.workDays : [];

  const toggleDay = (dayVal: number) => {
    const exists = workDays.includes(dayVal);
    const nextDays = exists
      ? workDays.filter((d) => d !== dayVal)
      : [...workDays, dayVal].sort((a, b) => a - b);
    onChange({ ...toolsConfig, workDays: nextDays });
  };

  return (
    <div className="space-y-4">
      {/* Bagian 1: Anti-Halusinasi & Guardrail AI */}
      <div className="rounded-xl border border-border bg-card p-4 space-y-3">
        <div className="flex items-center gap-2">
          <ShieldCheck className="h-4 w-4 text-primary" strokeWidth={1.75} />
          <h4 className="text-xs font-semibold text-foreground">
            Guardrail Anti-Halusinasi &amp; Eskalasi Aman
          </h4>
        </div>

        <label className="flex items-start justify-between gap-3 cursor-pointer">
          <div>
            <div className="text-xs font-medium text-foreground">
              Mode Jawaban Ketat (Strict Grounding)
            </div>
            <p className="text-[11px] text-muted-foreground">
              Bot hanya boleh menjawab berdasarkan data dokumen, katalog produk, promo, dan informasi resmi yang aktif. Mencegah bot mengarang harga atau kebijakan.
            </p>
          </div>
          <input
            type="checkbox"
            checked={toolsConfig.strictGrounding !== false}
            onChange={(e) => onChange({ ...toolsConfig, strictGrounding: e.target.checked })}
            className="mt-0.5 h-4 w-4 accent-primary"
          />
        </label>

        <label className="flex items-start justify-between gap-3 border-t border-border pt-3 cursor-pointer">
          <div>
            <div className="text-xs font-medium text-foreground">
              Tawarkan Handover Otomatis Saat Bot Tidak Yakin
            </div>
            <p className="text-[11px] text-muted-foreground">
              Jika pertanyaan benar-benar di luar konteks bisnis, bot menandai agar percakapan otomatis diteruskan ke Admin/CS manusia.
            </p>
          </div>
          <input
            type="checkbox"
            checked={toolsConfig.lowConfidenceHandover === true}
            onChange={(e) =>
              onChange({ ...toolsConfig, lowConfidenceHandover: e.target.checked })
            }
            className="mt-0.5 h-4 w-4 accent-primary"
          />
        </label>
      </div>

      {/* Bagian 2: Batas Sesi, Token & Anti-Loop */}
      <div className="rounded-xl border border-border bg-card p-4 space-y-3">
        <div className="flex items-center gap-2">
          <Zap className="h-4 w-4 text-primary" strokeWidth={1.75} />
          <h4 className="text-xs font-semibold text-foreground">
            Batas Sesi, Kuota Token &amp; Proteksi Anti-Loop
          </h4>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div>
            <label className="mb-1 block text-xs font-medium text-foreground">
              Batas Token AI per Sesi
            </label>
            <input
              type="number"
              min={1000}
              max={200000}
              step={1000}
              value={toolsConfig.maxTokensPerSession ?? 15000}
              onChange={(e) =>
                onChange({
                  ...toolsConfig,
                  maxTokensPerSession: Math.max(1000, Number(e.target.value) || 15000),
                })
              }
              className="w-full rounded-lg border border-border bg-background px-3 py-2 text-xs text-foreground tabular-nums focus:border-primary focus:outline-none"
            />
            <p className="mt-1 text-[11px] text-muted-foreground">
              Default 15.000 token. Saat habis, bot memberi fallback sopan dan menyambungkan ke CS.
            </p>
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium text-foreground">
              Timeout Sesi Flow (Menit)
            </label>
            <input
              type="number"
              min={5}
              max={240}
              step={5}
              value={toolsConfig.sessionTimeoutMinutes ?? 30}
              onChange={(e) =>
                onChange({
                  ...toolsConfig,
                  sessionTimeoutMinutes: Math.max(5, Number(e.target.value) || 30),
                })
              }
              className="w-full rounded-lg border border-border bg-background px-3 py-2 text-xs text-foreground tabular-nums focus:border-primary focus:outline-none"
            />
            <p className="mt-1 text-[11px] text-muted-foreground">
              Default 30 menit agar pelanggan tidak terjebak di alur formulir lama.
            </p>
          </div>
        </div>

        <div className="rounded-lg border border-border bg-muted/40 px-3 py-2 text-[11px] text-muted-foreground space-y-1">
          <p>
            Proteksi aktif otomatis: maksimal <span className="font-semibold text-foreground tabular-nums">5</span> node otomatis per pesan, <span className="font-semibold text-foreground tabular-nums">30</span> langkah/sesi, <span className="font-semibold text-foreground tabular-nums">3x</span> retry validasi, rate-limit responsif (jeda <span className="font-semibold text-foreground tabular-nums">1–2 dtk</span>), dan jeda mengetik alami.
          </p>
          <p>
            <span className="font-semibold text-foreground">Auto-Pause Takeover Manusia:</span> Bot otomatis berhenti seketika saat agen menekan <em>Ambil Alih Chat</em>, membalas dari Inbox, atau membalas langsung dari HP WhatsApp. Bot aktif kembali saat tiket di-<em>Resolve</em> atau setelah melewati batas waktu idle.
          </p>
        </div>
      </div>

      {/* Bagian 3: Jam Kerja & Auto-Reply Out-of-Office */}
      <div className="rounded-xl border border-border bg-card p-4 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Clock className="h-4 w-4 text-primary" strokeWidth={1.75} />
            <h4 className="text-xs font-semibold text-foreground">
              Jam Kerja &amp; Balasan Di Luar Jam Operasional
            </h4>
          </div>
          <label className="inline-flex items-center gap-2 text-xs font-medium text-foreground cursor-pointer">
            <input
              type="checkbox"
              checked={toolsConfig.outOfOfficeEnabled === true}
              onChange={(e) =>
                onChange({ ...toolsConfig, outOfOfficeEnabled: e.target.checked })
              }
              className="h-4 w-4 accent-primary"
            />
            Aktifkan
          </label>
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="mb-1 block text-xs font-medium text-foreground">
              Jam Mulai (WIB / Lokal)
            </label>
            <input
              type="number"
              min={0}
              max={23}
              value={toolsConfig.businessHoursStart ?? 8}
              onChange={(e) =>
                onChange({
                  ...toolsConfig,
                  businessHoursStart: Math.min(23, Math.max(0, Number(e.target.value) || 0)),
                })
              }
              className="w-full rounded-lg border border-border bg-background px-3 py-2 text-xs text-foreground tabular-nums focus:border-primary focus:outline-none"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-foreground">
              Jam Selesai (WIB / Lokal)
            </label>
            <input
              type="number"
              min={0}
              max={23}
              value={toolsConfig.businessHoursEnd ?? 20}
              onChange={(e) =>
                onChange({
                  ...toolsConfig,
                  businessHoursEnd: Math.min(23, Math.max(0, Number(e.target.value) || 0)),
                })
              }
              className="w-full rounded-lg border border-border bg-background px-3 py-2 text-xs text-foreground tabular-nums focus:border-primary focus:outline-none"
            />
          </div>
        </div>

        <div>
          <label className="mb-1.5 block text-xs font-medium text-foreground">
            Hari Kerja Aktif <span className="font-normal text-muted-foreground">(kosongkan = setiap hari)</span>
          </label>
          <div className="flex flex-wrap gap-1.5">
            {DAY_OPTIONS.map((d) => {
              const active = workDays.includes(d.value);
              return (
                <button
                  key={d.value}
                  type="button"
                  onClick={() => toggleDay(d.value)}
                  className={`rounded-lg border px-2.5 py-1 text-[11px] font-semibold transition ${
                    active
                      ? 'border-primary bg-primary text-primary-foreground'
                      : 'border-border bg-background text-muted-foreground hover:bg-muted'
                  }`}
                >
                  {d.label}
                </button>
              );
            })}
          </div>
        </div>

        <div>
          <label className="mb-1 block text-xs font-medium text-foreground">
            Pesan Otomatis Di Luar Jam Kerja
          </label>
          <textarea
            rows={3}
            placeholder="Contoh: Terima kasih sudah menghubungi kami. Saat ini layanan admin sedang tutup (buka 08.00–20.00 WIB). Pesan Kakak sudah kami terima dan akan segera kami balas saat jam operasional."
            value={toolsConfig.outOfOfficeMessage ?? ''}
            onChange={(e) => onChange({ ...toolsConfig, outOfOfficeMessage: e.target.value })}
            className="w-full rounded-lg border border-border bg-background p-3 text-xs text-foreground focus:border-primary focus:outline-none"
          />
          <p className="mt-1 text-[11px] text-muted-foreground">
            Dikirim maksimal 1x per 4 jam per percakapan agar pelanggan tidak menerima pesan berulang.
          </p>
        </div>

        <label className="flex items-start justify-between gap-3 cursor-pointer">
          <div>
            <div className="text-xs font-medium text-foreground">
              Heningkan AI Setelah Pesan Luar Jam Terkirim
            </div>
            <p className="text-[11px] text-muted-foreground">
              Jika dicentang, pesan lanjutan pelanggan di luar jam kerja tidak memanggil AI sampai jam operasional kembali buka.
            </p>
          </div>
          <input
            type="checkbox"
            checked={toolsConfig.outOfOfficePauseBot === true}
            onChange={(e) =>
              onChange({ ...toolsConfig, outOfOfficePauseBot: e.target.checked })
            }
            className="mt-0.5 h-4 w-4 accent-primary"
          />
        </label>
      </div>
    </div>
  );
}
