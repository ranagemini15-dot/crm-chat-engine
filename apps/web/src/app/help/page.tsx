'use client';

import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import {
  AlertTriangle,
  ArrowRight,
  BookOpen,
  CheckCircle2,
  Keyboard,
  Lightbulb,
  Search,
  ShieldAlert,
  ShieldCheck,
  ThumbsDown,
  ThumbsUp,
  Wrench,
} from 'lucide-react';
import { AppShell } from '@/components/AppShell';
import { getStoredUser } from '@/lib/api';
import { HELP_TOPICS, type HelpCategory, type HelpTopic } from '@/lib/help-manual';

const BASE_CATEGORIES: Array<'Semua' | HelpCategory> = [
  'Semua',
  'Memulai',
  'Saluran & Broadcast',
  'AI & Otomatisasi',
  'CRM & Integrasi',
];

function topicMatchesQuery(topic: HelpTopic, q: string): boolean {
  if (!q) return true;
  if (topic.title.toLowerCase().includes(q)) return true;
  if (topic.summary.toLowerCase().includes(q)) return true;
  if (topic.steps.some((s) => s.toLowerCase().includes(q))) return true;
  if (topic.tips?.some((t) => t.toLowerCase().includes(q))) return true;
  if (topic.dos?.some((d) => d.toLowerCase().includes(q))) return true;
  if (topic.donts?.some((d) => d.toLowerCase().includes(q))) return true;
  if (topic.securityNotes?.some((n) => n.toLowerCase().includes(q))) return true;
  if (
    topic.highlights?.some(
      (h) =>
        h.label.toLowerCase().includes(q) ||
        h.value.toLowerCase().includes(q) ||
        (h.note ?? '').toLowerCase().includes(q),
    )
  ) {
    return true;
  }
  if (
    topic.sections?.some(
      (sec) =>
        sec.title.toLowerCase().includes(q) ||
        (sec.description ?? '').toLowerCase().includes(q) ||
        (sec.items?.some((it) => it.toLowerCase().includes(q)) ?? false) ||
        (sec.table?.rows.some((row) => row.some((cell) => cell.toLowerCase().includes(q))) ?? false),
    )
  ) {
    return true;
  }
  if (
    topic.troubleshooting?.some(
      (tr) =>
        tr.issue.toLowerCase().includes(q) ||
        tr.cause.toLowerCase().includes(q) ||
        tr.fix.toLowerCase().includes(q),
    )
  ) {
    return true;
  }
  return false;
}

export default function HelpManualPage() {
  const [isSuperAdmin, setIsSuperAdmin] = useState(false);
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState<'Semua' | HelpCategory>('Semua');
  const [selectedId, setSelectedId] = useState<string>(HELP_TOPICS[0].id);

  useEffect(() => {
    const user = getStoredUser();
    const superFlag = (user?.role ?? '').toLowerCase() === 'super_admin';
    setIsSuperAdmin(superFlag);

    const params = new URLSearchParams(window.location.search);
    const topicParam = params.get('topic');
    const catParam = params.get('category');

    if (catParam) {
      if (catParam === 'Super Admin' && superFlag) {
        setCategory('Super Admin');
      } else if (BASE_CATEGORIES.includes(catParam as 'Semua' | HelpCategory)) {
        setCategory(catParam as 'Semua' | HelpCategory);
      }
    }

    if (topicParam) {
      const target = HELP_TOPICS.find((t) => t.id === topicParam);
      if (target && (target.roleScope !== 'super_admin' || superFlag)) {
        setSelectedId(target.id);
        if (!catParam) {
          setCategory(target.roleScope === 'super_admin' ? 'Super Admin' : 'Semua');
        }
      }
    }
  }, []);

  const visibleTopics = useMemo(
    () => HELP_TOPICS.filter((t) => t.roleScope !== 'super_admin' || isSuperAdmin),
    [isSuperAdmin],
  );

  const categories = useMemo<Array<'Semua' | HelpCategory>>(
    () => (isSuperAdmin ? [...BASE_CATEGORIES, 'Super Admin'] : BASE_CATEGORIES),
    [isSuperAdmin],
  );

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return visibleTopics.filter((t) => {
      const catOk = category === 'Semua' || t.category === category;
      if (!catOk) return false;
      return topicMatchesQuery(t, q);
    });
  }, [visibleTopics, query, category]);

  const activeTopic =
    filtered.find((t) => t.id === selectedId) ?? filtered[0] ?? null;

  return (
    <AppShell title="Buku Panduan Pengguna (Manual Book)">
      <div className="space-y-6">
        {/* Banner */}
        <div className="rounded-2xl border border-primary/20 bg-gradient-to-r from-blue-600 to-indigo-700 p-6 text-white shadow-sm">
          <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <div className="inline-flex items-center gap-2 rounded-full bg-white/15 px-3 py-1 text-xs font-medium">
                <BookOpen className="h-3.5 w-3.5" strokeWidth={1.75} />
                Manual Book & Pusat Bantuan
              </div>
              <h1 className="mt-2 text-2xl font-bold">
                Panduan Lengkap CRMChatEngineBroadcast
              </h1>
              <p className="mt-1 text-sm text-blue-100">
                Pelajari cara menyambungkan WhatsApp, membuat Broadcast anti-ban, melacak iklan
                CTWA, menyusun WhatsApp Flows, mengelola SLA Jam Kerja & Agent Scorecard, melatih AI Bot
                {isSuperAdmin ? ', serta panduan operasional penuh Super Admin Control Plane.' : '.'}
              </p>
            </div>
            <div className="flex shrink-0 items-center gap-2 rounded-xl bg-white/15 px-4 py-2.5 text-xs font-medium">
              <Keyboard className="h-4 w-4 shrink-0" strokeWidth={1.75} />
              <span>
                Tekan <kbd className="rounded bg-white/25 px-1.5 py-0.5 font-bold">F1</kbd> di
                halaman mana saja untuk bantuan cepat
              </span>
            </div>
          </div>
        </div>

        {/* Search & Category Filter */}
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div className="relative flex-1 lg:max-w-md">
            <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={
                isSuperAdmin
                  ? 'Cari panduan (misal: SLA, Jam Kerja, Agent Scorecard, BullMQ, Impersonation)...'
                  : 'Cari panduan (misal: Scan QR, Broadcast, SLA, Jam Kerja, Scorecard, Export Excel)...'
              }
              className="w-full rounded-xl border border-input bg-card py-2 pl-10 pr-4 text-sm text-foreground placeholder:text-muted-foreground focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/20"
            />
          </div>
          <div className="flex flex-wrap gap-2">
            {categories.map((cat) => {
              const isSaCat = cat === 'Super Admin';
              const isActive = category === cat;
              return (
                <button
                  key={cat}
                  type="button"
                  onClick={() => setCategory(cat)}
                  className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-semibold transition ${
                    isActive
                      ? 'bg-primary text-primary-foreground'
                      : isSaCat
                        ? 'border border-amber-500/35 bg-amber-500/10 text-amber-800 hover:bg-amber-500/20 dark:text-amber-200'
                        : 'border border-border bg-card text-muted-foreground hover:bg-muted hover:text-foreground'
                  }`}
                >
                  {isSaCat ? <ShieldCheck className="h-3.5 w-3.5" strokeWidth={1.75} /> : null}
                  {cat}
                </button>
              );
            })}
          </div>
        </div>

        {/* 2-Column Manual Layout */}
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          <div className="space-y-2 lg:col-span-4">
            {filtered.length === 0 ? (
              <div className="rounded-2xl border border-border bg-card p-6 text-center text-xs text-muted-foreground">
                Tidak ada topik panduan yang cocok dengan pencarian &ldquo;{query}&rdquo;.
              </div>
            ) : (
              filtered.map((topic) => {
                const isSa = topic.roleScope === 'super_admin';
                const selected = activeTopic?.id === topic.id;
                return (
                  <button
                    key={topic.id}
                    type="button"
                    onClick={() => setSelectedId(topic.id)}
                    className={`w-full rounded-2xl border p-4 text-left transition ${
                      selected
                        ? 'border-primary bg-accent/60 shadow-sm'
                        : 'border-border bg-card hover:bg-muted/40'
                    }`}
                  >
                    <div className="flex items-center gap-1.5">
                      <span
                        className={`text-[11px] font-semibold uppercase tracking-wide ${
                          isSa ? 'text-amber-700 dark:text-amber-300' : 'text-primary'
                        }`}
                      >
                        {topic.category}
                      </span>
                      {isSa ? (
                        <ShieldCheck
                          className="h-3 w-3 text-amber-600 dark:text-amber-400"
                          strokeWidth={1.75}
                        />
                      ) : null}
                    </div>
                    <h3 className="mt-0.5 text-sm font-bold text-foreground">{topic.title}</h3>
                    <p className="mt-1 line-clamp-2 text-xs text-muted-foreground">
                      {topic.summary}
                    </p>
                  </button>
                );
              })
            )}
          </div>

          <div className="lg:col-span-8">
            {!activeTopic ? (
              <div className="rounded-2xl border border-border bg-card p-8 text-center text-sm text-muted-foreground">
                Pilih salah satu topik di sebelah kiri atau ubah kata kunci pencarian Anda.
              </div>
            ) : (
              <div className="space-y-6 rounded-2xl border border-border bg-card p-6 shadow-sm">
                {/* Header */}
                <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                  <div>
                    <span
                      className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-semibold ${
                        activeTopic.roleScope === 'super_admin'
                          ? 'border-amber-500/30 bg-amber-500/10 text-amber-800 dark:text-amber-200'
                          : 'border-primary/20 bg-accent text-accent-foreground'
                      }`}
                    >
                      {activeTopic.roleScope === 'super_admin' ? (
                        <ShieldCheck className="h-3.5 w-3.5" strokeWidth={1.75} />
                      ) : null}
                      {activeTopic.category}
                      {activeTopic.roleScope === 'super_admin' ? ' • Khusus Internal' : ''}
                    </span>
                    <h2 className="mt-3 text-xl font-bold text-foreground">{activeTopic.title}</h2>
                    <p className="mt-1.5 text-sm leading-relaxed text-muted-foreground">
                      {activeTopic.summary}
                    </p>
                  </div>

                  {activeTopic.actionLink ? (
                    <Link
                      href={activeTopic.actionLink.href}
                      className="inline-flex shrink-0 items-center gap-1.5 rounded-xl bg-primary px-3.5 py-2 text-xs font-semibold text-primary-foreground transition-colors hover:bg-primary-hover"
                    >
                      {activeTopic.actionLink.label}
                      <ArrowRight className="h-3.5 w-3.5" strokeWidth={1.75} />
                    </Link>
                  ) : null}
                </div>

                {/* Highlights / KPI Cards */}
                {activeTopic.highlights && activeTopic.highlights.length > 0 ? (
                  <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                    {activeTopic.highlights.map((h, i) => (
                      <div
                        key={i}
                        className="rounded-xl border border-border bg-muted/40 p-3.5"
                      >
                        <div className="text-[11px] font-medium text-muted-foreground">
                          {h.label}
                        </div>
                        <div className="mt-1 text-base font-bold text-foreground tabular-nums">
                          {h.value}
                        </div>
                        {h.note ? (
                          <div className="mt-0.5 text-[11px] text-muted-foreground">{h.note}</div>
                        ) : null}
                      </div>
                    ))}
                  </div>
                ) : null}

                {/* Langkah Penggunaan / SOP */}
                <div>
                  <h3 className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
                    Langkah Penggunaan
                  </h3>
                  <ol className="mt-3 space-y-3">
                    {activeTopic.steps.map((step, idx) => (
                      <li
                        key={idx}
                        className="flex items-start gap-3 rounded-xl border border-border bg-muted/35 p-3.5 text-sm text-foreground"
                      >
                        <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-primary text-xs font-bold text-primary-foreground tabular-nums">
                          {idx + 1}
                        </span>
                        <span className="leading-relaxed">{step}</span>
                      </li>
                    ))}
                  </ol>
                </div>

                {/* Security Callout */}
                {activeTopic.securityNotes && activeTopic.securityNotes.length > 0 ? (
                  <div className="rounded-xl border border-sky-500/30 bg-sky-500/10 p-4">
                    <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wide text-sky-800 dark:text-sky-200">
                      <ShieldAlert className="h-4 w-4 shrink-0" strokeWidth={1.75} />
                      Lapisan Keamanan & Perlindungan Data
                    </div>
                    <ul className="mt-2.5 space-y-2 text-xs leading-relaxed text-foreground">
                      {activeTopic.securityNotes.map((note, i) => (
                        <li key={i} className="flex items-start gap-2">
                          <ShieldCheck
                            className="mt-0.5 h-3.5 w-3.5 shrink-0 text-sky-700 dark:text-sky-300"
                            strokeWidth={1.75}
                          />
                          <span>{note}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                ) : null}

                {/* Sections (Tables & Lists) */}
                {activeTopic.sections && activeTopic.sections.length > 0 ? (
                  <div className="space-y-5">
                    {activeTopic.sections.map((sec, sIdx) => (
                      <div key={sIdx} className="space-y-2.5">
                        <div className="flex flex-wrap items-center gap-2">
                          <h3 className="text-sm font-bold text-foreground">{sec.title}</h3>
                          {sec.badge ? (
                            <span className="rounded-full border border-border bg-muted px-2 py-0.5 text-[10px] font-semibold uppercase text-muted-foreground">
                              {sec.badge}
                            </span>
                          ) : null}
                        </div>
                        {sec.description ? (
                          <p className="text-xs leading-relaxed text-muted-foreground">
                            {sec.description}
                          </p>
                        ) : null}
                        {sec.items && sec.items.length > 0 ? (
                          <ul className="space-y-1.5 rounded-xl border border-border bg-muted/30 p-4 text-xs leading-relaxed text-foreground">
                            {sec.items.map((item, i) => (
                              <li key={i} className="flex items-start gap-2">
                                <CheckCircle2
                                  className="mt-0.5 h-3.5 w-3.5 shrink-0 text-primary"
                                  strokeWidth={1.75}
                                />
                                <span>{item}</span>
                              </li>
                            ))}
                          </ul>
                        ) : null}
                        {sec.table ? (
                          <div className="overflow-x-auto rounded-xl border border-border">
                            <table className="w-full min-w-[540px] text-left text-xs">
                              <thead className="border-b border-border bg-muted/60 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                                <tr>
                                  {sec.table.headers.map((header, hIdx) => (
                                    <th key={hIdx} className="px-3.5 py-2.5">
                                      {header}
                                    </th>
                                  ))}
                                </tr>
                              </thead>
                              <tbody className="divide-y divide-border bg-card">
                                {sec.table.rows.map((row, rIdx) => (
                                  <tr key={rIdx} className="hover:bg-muted/30">
                                    {row.map((cell, cIdx) => (
                                      <td
                                        key={cIdx}
                                        className={`px-3.5 py-2.5 align-top leading-relaxed ${
                                          cIdx === 0
                                            ? 'whitespace-nowrap font-semibold text-foreground'
                                            : 'text-muted-foreground'
                                        }`}
                                      >
                                        {cell}
                                      </td>
                                    ))}
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                          </div>
                        ) : null}
                      </div>
                    ))}
                  </div>
                ) : null}

                {/* Do's & Don'ts */}
                {(activeTopic.dos && activeTopic.dos.length > 0) ||
                (activeTopic.donts && activeTopic.donts.length > 0) ? (
                  <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                    {activeTopic.dos && activeTopic.dos.length > 0 ? (
                      <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-4">
                        <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wide text-emerald-800 dark:text-emerald-200">
                          <ThumbsUp className="h-4 w-4 shrink-0" strokeWidth={1.75} />
                          Wajib Dilakukan (Do)
                        </div>
                        <ul className="mt-2.5 space-y-2 text-xs leading-relaxed text-foreground">
                          {activeTopic.dos.map((item, i) => (
                            <li key={i} className="flex items-start gap-2">
                              <CheckCircle2
                                className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-700 dark:text-emerald-300"
                                strokeWidth={1.75}
                              />
                              <span>{item}</span>
                            </li>
                          ))}
                        </ul>
                      </div>
                    ) : null}

                    {activeTopic.donts && activeTopic.donts.length > 0 ? (
                      <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 p-4">
                        <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wide text-rose-800 dark:text-rose-200">
                          <ThumbsDown className="h-4 w-4 shrink-0" strokeWidth={1.75} />
                          Dilarang (Don&apos;t)
                        </div>
                        <ul className="mt-2.5 space-y-2 text-xs leading-relaxed text-foreground">
                          {activeTopic.donts.map((item, i) => (
                            <li key={i} className="flex items-start gap-2">
                              <AlertTriangle
                                className="mt-0.5 h-3.5 w-3.5 shrink-0 text-rose-700 dark:text-rose-300"
                                strokeWidth={1.75}
                              />
                              <span>{item}</span>
                            </li>
                          ))}
                        </ul>
                      </div>
                    ) : null}
                  </div>
                ) : null}

                {/* Troubleshooting */}
                {activeTopic.troubleshooting && activeTopic.troubleshooting.length > 0 ? (
                  <div className="space-y-2.5">
                    <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wide text-muted-foreground">
                      <Wrench className="h-4 w-4 shrink-0" strokeWidth={1.75} />
                      Troubleshooting Cepat
                    </div>
                    <div className="overflow-x-auto rounded-xl border border-border">
                      <table className="w-full min-w-[540px] text-left text-xs">
                        <thead className="border-b border-border bg-muted/60 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                          <tr>
                            <th className="px-3.5 py-2.5">Gejala</th>
                            <th className="px-3.5 py-2.5">Kemungkinan Penyebab</th>
                            <th className="px-3.5 py-2.5">Langkah Solusi</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-border bg-card">
                          {activeTopic.troubleshooting.map((tr, i) => (
                            <tr key={i} className="hover:bg-muted/30">
                              <td className="px-3.5 py-2.5 align-top font-semibold text-foreground">
                                {tr.issue}
                              </td>
                              <td className="px-3.5 py-2.5 align-top text-muted-foreground">
                                {tr.cause}
                              </td>
                              <td className="px-3.5 py-2.5 align-top text-foreground">
                                {tr.fix}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                ) : null}

                {/* Tips Penting */}
                {activeTopic.tips && activeTopic.tips.length > 0 ? (
                  <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-4">
                    <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wide text-amber-800 dark:text-amber-200">
                      <Lightbulb className="h-4 w-4 shrink-0" strokeWidth={1.75} />
                      Tips Penting
                    </div>
                    <ul className="mt-2 space-y-1.5 text-xs leading-relaxed text-foreground">
                      {activeTopic.tips.map((tip, i) => (
                        <li key={i} className="flex items-start gap-2">
                          <CheckCircle2
                            className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-700 dark:text-amber-300"
                            strokeWidth={1.75}
                          />
                          <span>{tip}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                ) : null}
              </div>
            )}
          </div>
        </div>
      </div>
    </AppShell>
  );
}
