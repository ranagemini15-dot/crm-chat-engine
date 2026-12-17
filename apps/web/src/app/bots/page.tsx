'use client';

import { useEffect, useState } from 'react';
import { Bot, Send, Upload } from 'lucide-react';
import { AppShell } from '@/components/AppShell';
import { apiFetch } from '@/lib/api';

interface BotConfigItem {
  botRole: string;
  isActive: boolean;
  systemPrompt: string;
  modelName: string;
}

const BOT_CARDS = [
  {
    role: 'bot_sales',
    title: 'Bot Sales',
    desc: 'Menjawab harga & katalog produk dari dokumen, serta mencatat prospek otomatis.',
    defaultPrompt: 'Anda adalah staf Sales yang ramah, bantu jelaskan produk dan arahkan ke pembelian.',
  },
  {
    role: 'bot_marketing',
    title: 'Bot Marketing',
    desc: 'Menangani balasan promo/broadcast, memberi tag pelanggan, dan menaikkan lead score.',
    defaultPrompt: 'Anda adalah staf Marketing yang antusias menjelaskan promo terbaru.',
  },
  {
    role: 'bot_cs',
    title: 'Bot Customer Service',
    desc: 'Menjawab FAQ/SOP dan otomatis menyambungkan ke Admin jika pelanggan butuh bantuan manusia.',
    defaultPrompt: 'Anda adalah Customer Service yang sopan, sabar, dan solutif.',
  },
];

export default function BotsStudioPage() {
  const [configs, setConfigs] = useState<Record<string, BotConfigItem>>({});
  const [notice, setNotice] = useState('');

  // Upload Knowledge
  const [uploadRole, setUploadRole] = useState('bot_sales');
  const [selectedFile, setSelectedFile] = useState<File | null>(null);

  // Simulator
  const [simRole, setSimRole] = useState('bot_sales');
  const [simMessage, setSimMessage] = useState('');
  const [simReply, setSimReply] = useState('');

  const loadConfigs = async () => {
    const res = await apiFetch<BotConfigItem[]>('/bots');
    const map: Record<string, BotConfigItem> = {};
    for (const item of res) {
      map[item.botRole] = item;
    }
    setConfigs(map);
  };

  useEffect(() => {
    void loadConfigs();
  }, []);

  const handleSaveBot = async (role: string, patch: Partial<BotConfigItem>) => {
    const current = configs[role] ?? {
      botRole: role,
      isActive: true,
      systemPrompt: BOT_CARDS.find((b) => b.role === role)?.defaultPrompt ?? '',
      modelName: 'gemini-2.5-flash',
    };
    const merged = { ...current, ...patch };
    await apiFetch(`/bots/${role}`, {
      method: 'PATCH',
      body: JSON.stringify({
        isActive: merged.isActive,
        systemPrompt: merged.systemPrompt,
        modelName: merged.modelName,
      }),
    });
    setNotice(`Pengaturan ${role} berhasil disimpan!`);
    await loadConfigs();
  };

  const handleUploadDoc = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedFile) return;
    const form = new FormData();
    form.append('file', selectedFile);
    form.append('botRole', uploadRole);
    const res = await apiFetch<{ chunksCreated: number }>('/knowledge/upload', {
      method: 'POST',
      body: form,
    });
    setSelectedFile(null);
    setNotice(`Dokumen berhasil diproses menjadi ${res.chunksCreated} potongan pengetahuan!`);
  };

  const handleSimulate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!simMessage.trim()) return;
    const res = await apiFetch<{ reply: string; tokensUsed: number }>(
      `/bots/${simRole}/test-chat`,
      {
        method: 'POST',
        body: JSON.stringify({ message: simMessage }),
      },
    );
    setSimReply(res.reply);
  };

  return (
    <AppShell title="Otak AI (3 Bot)">
      {notice && (
        <div className="mb-4 rounded-xl bg-emerald-50 px-4 py-3 text-sm text-emerald-800">
          {notice}
        </div>
      )}

      {/* 3 Bot Cards */}
      <div className="mb-6 grid grid-cols-1 gap-5 lg:grid-cols-3">
        {BOT_CARDS.map((card) => {
          const cfg = configs[card.role];
          const isActive = cfg?.isActive ?? true;
          const prompt = cfg?.systemPrompt ?? card.defaultPrompt;

          return (
            <div
              key={card.role}
              className="flex flex-col justify-between rounded-2xl border border-slate-200/80 bg-white p-5"
            >
              <div>
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <Bot className="h-5 w-5 text-emerald-600" />
                    <h3 className="font-semibold text-slate-900">{card.title}</h3>
                  </div>
                  <button
                    onClick={() => handleSaveBot(card.role, { isActive: !isActive })}
                    className={`rounded-full px-3 py-1 text-xs font-medium ${
                      isActive
                        ? 'bg-emerald-50 text-emerald-700'
                        : 'bg-slate-100 text-slate-500'
                    }`}
                  >
                    {isActive ? 'Aktif' : 'Nonaktif'}
                  </button>
                </div>
                <p className="mt-1.5 text-xs text-slate-500">{card.desc}</p>

                <label className="mt-4 block text-xs font-medium text-slate-700">
                  Instruksi Bahasa Manusia
                </label>
                <textarea
                  rows={4}
                  value={prompt}
                  onChange={(e) =>
                    setConfigs((prev) => ({
                      ...prev,
                      [card.role]: {
                        botRole: card.role,
                        isActive,
                        modelName: cfg?.modelName ?? 'gemini-2.5-flash',
                        systemPrompt: e.target.value,
                      },
                    }))
                  }
                  className="mt-1 w-full rounded-xl border border-slate-200 p-3 text-xs"
                />
              </div>

              <button
                onClick={() => handleSaveBot(card.role, { systemPrompt: prompt })}
                className="mt-4 w-full rounded-xl bg-slate-900 py-2 text-xs font-semibold text-white hover:bg-slate-800"
              >
                Simpan Instruksi
              </button>
            </div>
          );
        })}
      </div>

      {/* Bottom: Knowledge Upload + Simulator */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <form
          onSubmit={handleUploadDoc}
          className="rounded-2xl border border-slate-200/80 bg-white p-5"
        >
          <h3 className="font-semibold text-slate-900">Unggah Katalog Harga / SOP (PDF / TXT)</h3>
          <p className="mt-1 text-xs text-slate-500">
            Bot akan membaca dokumen ini otomatis saat menjawab pertanyaan pelanggan.
          </p>
          <div className="mt-4 space-y-3">
            <select
              value={uploadRole}
              onChange={(e) => setUploadRole(e.target.value)}
              className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
            >
              <option value="bot_sales">Untuk Bot Sales (Katalog & Harga)</option>
              <option value="bot_cs">Untuk Bot CS (SOP & FAQ)</option>
            </select>
            <label className="flex cursor-pointer flex-col items-center justify-center rounded-2xl border-2 border-dashed border-slate-200 p-6 hover:border-emerald-500">
              <Upload className="h-6 w-6 text-slate-400" />
              <span className="mt-2 text-xs text-slate-600">
                {selectedFile ? selectedFile.name : 'Klik untuk pilih file PDF, TXT, atau Markdown'}
              </span>
              <input
                type="file"
                accept=".pdf,.txt,.md"
                onChange={(e) => setSelectedFile(e.target.files?.[0] ?? null)}
                className="hidden"
              />
            </label>
            <button
              type="submit"
              disabled={!selectedFile}
              className="w-full rounded-xl bg-emerald-600 py-2.5 text-sm font-semibold text-white disabled:opacity-50"
            >
              Unggah & Pelajari Dokumen
            </button>
          </div>
        </form>

        <form
          onSubmit={handleSimulate}
          className="rounded-2xl border border-slate-200/80 bg-white p-5"
        >
          <h3 className="font-semibold text-slate-900">Simulasi Tes Bot</h3>
          <p className="mt-1 text-xs text-slate-500">
            Uji coba jawaban bot sebelum aktif melayani pelanggan asli.
          </p>
          <div className="mt-4 space-y-3">
            <select
              value={simRole}
              onChange={(e) => setSimRole(e.target.value)}
              className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
            >
              <option value="bot_sales">Bot Sales</option>
              <option value="bot_marketing">Bot Marketing</option>
              <option value="bot_cs">Bot Customer Service</option>
            </select>
            <div className="flex gap-2">
              <input
                value={simMessage}
                onChange={(e) => setSimMessage(e.target.value)}
                placeholder="Ketik pertanyaan simulasi pelanggan..."
                className="flex-1 rounded-xl border border-slate-200 px-3 py-2 text-sm"
              />
              <button
                type="submit"
                className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2 text-sm font-semibold text-white"
              >
                <Send className="h-4 w-4" /> Tes
              </button>
            </div>
            {simReply && (
              <div className="rounded-xl bg-slate-50 p-4 text-sm text-slate-800">
                <div className="mb-1 text-xs font-semibold text-emerald-700">Balasan Bot:</div>
                {simReply}
              </div>
            )}
          </div>
        </form>
      </div>
    </AppShell>
  );
}
