'use client';

import { useEffect, useState } from 'react';
import { CheckCircle2, GitMerge, Loader2, X } from 'lucide-react';
import { fetchDuplicatesAction, mergeDuplicatesAction } from '../actions';
import type { DuplicateGroup } from '../types';

interface DuplicateMergeModalProps {
  open: boolean;
  onClose: () => void;
  onMerged: () => void;
}

export function DuplicateMergeModal({ open, onClose, onMerged }: DuplicateMergeModalProps) {
  const [loading, setLoading] = useState(false);
  const [groups, setGroups] = useState<DuplicateGroup[]>([]);
  const [mergingKey, setMergingKey] = useState<string | null>(null);
  const [primaryByKey, setPrimaryByKey] = useState<Record<string, string>>({});

  const loadDuplicates = async () => {
    setLoading(true);
    try {
      const res = await fetchDuplicatesAction();
      if (res.ok) {
        setGroups(res.data.groups ?? []);
        const defaults: Record<string, string> = {};
        for (const g of res.data.groups ?? []) {
          defaults[g.key] = g.contacts[0]?.id ?? '';
        }
        setPrimaryByKey(defaults);
      }
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (open) void loadDuplicates();
  }, [open]);

  if (!open) return null;

  const handleMerge = async (group: DuplicateGroup) => {
    const primaryId = primaryByKey[group.key] || group.contacts[0]?.id;
    const dupIds = group.contacts.map((c) => c.id).filter((id) => id !== primaryId);
    if (!primaryId || dupIds.length === 0) return;

    setMergingKey(group.key);
    try {
      const res = await mergeDuplicatesAction({
        primaryContactId: primaryId,
        duplicateContactIds: dupIds,
      });
      if (res.ok) {
        setGroups((prev) => prev.filter((g) => g.key !== group.key));
        onMerged();
      }
    } finally {
      setMergingKey(null);
    }
  };

  return (
    <div
      onClick={onClose}
      className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-[2px]"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-2xl border border-slate-200 bg-white p-6 shadow-2xl"
      >
        <div className="flex items-center justify-between border-b border-slate-100 pb-3">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-amber-50 text-amber-600">
              <GitMerge className="h-4 w-4" strokeWidth={1.75} />
            </div>
            <div>
              <h3 className="font-heading text-base font-bold text-slate-900">
                Deteksi &amp; Gabungkan Kontak Ganda
              </h3>
              <p className="text-xs text-slate-500">
                Riwayat chat, deal, broadcast, tag, dan status Opt-Out digabungkan otomatis secara aman.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100"
          >
            <X className="h-5 w-5" strokeWidth={1.75} />
          </button>
        </div>

        <div className="mt-4">
          {loading ? (
            <div className="flex items-center justify-center py-10 text-xs text-slate-500">
              <Loader2 className="me-2 h-4 w-4 animate-spin" strokeWidth={1.75} />
              Memindai kontak ganda berdasarkan nomor internasional &amp; email...
            </div>
          ) : groups.length === 0 ? (
            <div className="flex flex-col items-center justify-center rounded-xl border border-emerald-200 bg-emerald-50/50 py-10 text-center">
              <CheckCircle2 className="h-8 w-8 text-emerald-600" strokeWidth={1.75} />
              <div className="mt-2 text-sm font-semibold text-emerald-900">
                Data Kontak Bersih!
              </div>
              <p className="mt-1 text-xs text-emerald-700">
                Tidak ditemukan kontak duplikat berdasarkan nomor WhatsApp maupun email.
              </p>
            </div>
          ) : (
            <div className="space-y-3">
              {groups.map((g) => (
                <div
                  key={`${g.matchType}:${g.key}`}
                  className="rounded-xl border border-slate-200 bg-white p-4 text-xs"
                >
                  <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                    <span className="font-semibold text-slate-800">
                      {g.matchType === 'phone' ? 'Nomor WA Sama' : 'Email Sama'}:{' '}
                      <span className="font-mono text-emerald-700">
                        {g.matchType === 'phone' ? `+${g.key}` : g.key}
                      </span>
                    </span>
                    <button
                      type="button"
                      disabled={mergingKey === g.key}
                      onClick={() => void handleMerge(g)}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-primary px-3 py-1.5 text-xs font-semibold text-primary-foreground hover:bg-primary-hover disabled:opacity-50"
                    >
                      {mergingKey === g.key ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" strokeWidth={1.75} />
                      ) : (
                        <GitMerge className="h-3.5 w-3.5" strokeWidth={1.75} />
                      )}
                      Gabungkan ke Utama
                    </button>
                  </div>
                  <div className="space-y-1.5">
                    {g.contacts.map((c) => {
                      const isPrimary = (primaryByKey[g.key] || g.contacts[0]?.id) === c.id;
                      return (
                        <label
                          key={c.id}
                          className={`flex cursor-pointer items-center justify-between rounded-lg border px-3 py-2 ${
                            isPrimary
                              ? 'border-primary bg-accent/40'
                              : 'border-slate-200 bg-slate-50/50'
                          }`}
                        >
                          <div className="flex items-center gap-2.5">
                            <input
                              type="radio"
                              name={`primary-${g.key}`}
                              checked={isPrimary}
                              onChange={() =>
                                setPrimaryByKey((prev) => ({ ...prev, [g.key]: c.id }))
                              }
                            />
                            <div>
                              <div className="font-semibold text-slate-900">
                                {c.name || 'Tanpa Nama'}
                                {isPrimary && (
                                  <span className="ms-2 rounded bg-primary/10 px-1.5 py-0.5 text-[10px] font-semibold text-primary">
                                    Utama
                                  </span>
                                )}
                              </div>
                              <div className="font-mono text-[11px] tabular-nums text-slate-500">
                                +{c.phone} {c.email ? `• ${c.email}` : ''}
                              </div>
                            </div>
                          </div>
                          <span
                            className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                              c.optInBroadcast
                                ? 'bg-emerald-50 text-emerald-700'
                                : 'bg-rose-50 text-rose-700'
                            }`}
                          >
                            {c.optInBroadcast ? 'Opt-In' : 'Opt-Out'}
                          </span>
                        </label>
                      );
                    })}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
