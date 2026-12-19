'use client';

import { useMemo, useState } from 'react';
import { BookOpen, CheckCircle2, Keyboard, Lightbulb, Search } from 'lucide-react';
import { AppShell } from '@/components/AppShell';
import { HELP_TOPICS, type HelpTopic } from '@/lib/help-manual';

const CATEGORIES: Array<'Semua' | HelpTopic['category']> = [
  'Semua',
  'Memulai',
  'Saluran & Broadcast',
  'AI & Otomatisasi',
  'CRM & Integrasi',
];

export default function HelpManualPage() {
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState<'Semua' | HelpTopic['category']>('Semua');
  const [selectedId, setSelectedId] = useState<string>(HELP_TOPICS[0].id);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return HELP_TOPICS.filter((t) => {
      const catOk = category === 'Semua' || t.category === category;
      if (!catOk) return false;
      if (!q) return true;
      return (
        t.title.toLowerCase().includes(q) ||
        t.summary.toLowerCase().includes(q) ||
        t.steps.some((s) => s.toLowerCase().includes(q))
      );
    });
  }, [query, category]);

  const activeTopic =
    filtered.find((t) => t.id === selectedId) ?? filtered[0] ?? HELP_TOPICS[0];

  return (
    <AppShell title="Buku Panduan Pengguna (Manual Book)">
      <div className="space-y-6">
        {/* Banner */}
        <div className="rounded-2xl bg-gradient-to-r from-blue-600 to-indigo-700 p-6 text-white shadow-sm">
          <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <div className="inline-flex items-center gap-2 rounded-full bg-white/15 px-3 py-1 text-xs font-medium">
                <BookOpen className="h-3.5 w-3.5" />
                Manual Book & Pusat Bantuan
              </div>
              <h1 className="mt-2 text-2xl font-bold">
                Panduan Lengkap CRMChatEngineBroadcast
              </h1>
              <p className="mt-1 text-sm text-blue-100">
                Pelajari cara menyambungkan WhatsApp, membuat Broadcast anti-ban, melacak iklan
                CTWA, menyusun WhatsApp Flows, dan melatih AI Bot.
              </p>
            </div>
            <div className="flex items-center gap-2 rounded-xl bg-white/15 px-4 py-2.5 text-xs font-medium">
              <Keyboard className="h-4 w-4" />
              <span>
                Tekan <kbd className="rounded bg-white/25 px-1.5 py-0.5 font-bold">F1</kbd> di
                halaman mana saja untuk bantuan cepat
              </span>
            </div>
          </div>
        </div>

        {/* Search & Category Filter */}
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="relative flex-1 max-w-md">
            <Search className="absolute left-3.5 top-2.5 h-4 w-4 text-slate-400" />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Cari panduan (misal: Scan QR, Broadcast, Flow, API)..."
              className="w-full rounded-xl border border-slate-200 bg-white py-2 pl-10 pr-4 text-sm outline-none focus:border-emerald-500"
            />
          </div>
          <div className="flex flex-wrap gap-2">
            {CATEGORIES.map((cat) => (
              <button
                key={cat}
                onClick={() => setCategory(cat)}
                className={`rounded-xl px-3 py-1.5 text-xs font-semibold transition ${
                  category === cat
                    ? 'bg-emerald-600 text-white'
                    : 'border border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                }`}
              >
                {cat}
              </button>
            ))}
          </div>
        </div>

        {/* 2-Column Manual Layout */}
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          <div className="space-y-2 lg:col-span-4">
            {filtered.map((topic) => (
              <button
                key={topic.id}
                onClick={() => setSelectedId(topic.id)}
                className={`w-full rounded-2xl border p-4 text-left transition ${
                  activeTopic.id === topic.id
                    ? 'border-blue-500 bg-blue-50/70 shadow-sm'
                    : 'border-slate-200/80 bg-white hover:border-slate-300'
                }`}
              >
                <span className="text-[11px] font-semibold uppercase tracking-wide text-blue-600">
                  {topic.category}
                </span>
                <h3 className="mt-0.5 text-sm font-bold text-slate-900">{topic.title}</h3>
                <p className="mt-1 line-clamp-2 text-xs text-slate-500">{topic.summary}</p>
              </button>
            ))}
          </div>

          <div className="lg:col-span-8">
            <div className="rounded-2xl border border-slate-200/80 bg-white p-6 shadow-sm">
              <span className="inline-flex rounded-full bg-blue-50 px-3 py-1 text-xs font-semibold text-blue-700">
                {activeTopic.category}
              </span>
              <h2 className="mt-3 text-xl font-bold text-slate-900">{activeTopic.title}</h2>
              <p className="mt-1.5 text-sm text-slate-600">{activeTopic.summary}</p>

              <div className="mt-6">
                <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500">
                  Langkah Penggunaan
                </h3>
                <ol className="mt-3 space-y-3">
                  {activeTopic.steps.map((step, idx) => (
                    <li
                      key={idx}
                      className="flex items-start gap-3 rounded-xl border border-slate-100 bg-slate-50/70 p-3.5 text-sm text-slate-700"
                    >
                      <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-emerald-600 text-xs font-bold text-white">
                        {idx + 1}
                      </span>
                      <span className="leading-relaxed">{step}</span>
                    </li>
                  ))}
                </ol>
              </div>

              {activeTopic.tips && activeTopic.tips.length > 0 && (
                <div className="mt-6 rounded-xl border border-amber-200 bg-amber-50/70 p-4">
                  <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wide text-amber-800">
                    <Lightbulb className="h-4 w-4" />
                    Tips Penting
                  </div>
                  <ul className="mt-2 space-y-1.5 text-xs text-amber-900">
                    {activeTopic.tips.map((tip, i) => (
                      <li key={i} className="flex items-start gap-2">
                        <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-700" />
                        <span>{tip}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    </AppShell>
  );
}
