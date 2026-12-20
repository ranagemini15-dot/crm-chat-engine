'use client';

import { useState } from 'react';
import { AlertTriangle, FlaskConical, KeyRound, Pencil, Plus, Trash2 } from 'lucide-react';
import { PasswordInput } from '@/components/PasswordInput';
import { StatusBadge } from '@/components/shared';
import { useUiFeedback } from '@/components/UiFeedback';
import { apiFetch } from '@/lib/api';
import type { TenantAiKeyItem } from './types';

interface AiApiKeysCardProps {
  aiKeys: TenantAiKeyItem[];
  onKeysChange: (keys: TenantAiKeyItem[]) => void;
  onFirstKeyAdded?: () => Promise<void>;
}

export function AiApiKeysCard({
  aiKeys,
  onKeysChange,
  onFirstKeyAdded,
}: AiApiKeysCardProps) {
  const { alertDialog, confirmDialog, toast } = useUiFeedback();
  const [showKeyForm, setShowKeyForm] = useState(false);
  const [editingKeyId, setEditingKeyId] = useState<string | null>(null);
  const [keyLabel, setKeyLabel] = useState('');
  const [keySecret, setKeySecret] = useState('');
  const [keySaving, setKeySaving] = useState(false);
  const [togglingKeyId, setTogglingKeyId] = useState<string | null>(null);
  const [testingKeyId, setTestingKeyId] = useState<string | null>(null);

  const hasNoActiveKey = aiKeys.length > 0 && !aiKeys.some((k) => k.isActive);

  const handleSaveAiKey = async (e: React.FormEvent) => {
    e.preventDefault();
    setKeySaving(true);
    try {
      if (editingKeyId) {
        const res = await apiFetch<{ aiKeys: TenantAiKeyItem[] }>(
          `/settings/ai-keys/${editingKeyId}`,
          {
            method: 'PATCH',
            body: JSON.stringify({
              label: keyLabel.trim(),
              ...(keySecret.trim() ? { apiKey: keySecret.trim() } : {}),
            }),
          },
        );
        onKeysChange(res.aiKeys);
        toast('API Key AI berhasil diperbarui.', 'success');
      } else {
        const res = await apiFetch<{ aiKeys: TenantAiKeyItem[] }>('/settings/ai-keys', {
          method: 'POST',
          body: JSON.stringify({
            label: keyLabel.trim(),
            apiKey: keySecret.trim(),
            isActive: true,
          }),
        });
        onKeysChange(res.aiKeys);
        toast('API Key AI baru berhasil ditambahkan dan diaktifkan.', 'success');
        setShowKeyForm(false);
        setEditingKeyId(null);
        setKeyLabel('');
        setKeySecret('');
        if (onFirstKeyAdded) {
          await onFirstKeyAdded();
        }
        return;
      }
      setShowKeyForm(false);
      setEditingKeyId(null);
      setKeyLabel('');
      setKeySecret('');
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Gagal menyimpan API Key AI.', 'error');
    } finally {
      setKeySaving(false);
    }
  };

  const handleToggleAiKey = async (item: TenantAiKeyItem) => {
    setTogglingKeyId(item.id);
    try {
      const res = await apiFetch<{ aiKeys: TenantAiKeyItem[] }>(`/settings/ai-keys/${item.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ isActive: !item.isActive }),
      });
      onKeysChange(res.aiKeys);
      toast(
        !item.isActive ? `Kunci "${item.label}" diaktifkan.` : `Kunci "${item.label}" dinonaktifkan.`,
        'success',
      );
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Gagal mengubah status API Key.', 'error');
    } finally {
      setTogglingKeyId(null);
    }
  };

  const handleTestAiKey = async (item: TenantAiKeyItem) => {
    setTestingKeyId(item.id);
    try {
      const res = await apiFetch<{ ok: boolean; message: string }>(
        `/settings/ai-keys/${item.id}/test`,
        { method: 'POST' },
      );
      if (res.ok) {
        toast(`${item.label}: ${res.message}`, 'success');
      } else {
        await alertDialog({
          title: `Uji Koneksi "${item.label}" Gagal`,
          message: res.message,
          variant: 'warning',
        });
      }
    } catch (err) {
      await alertDialog({
        title: 'Gagal Menguji API Key',
        message: err instanceof Error ? err.message : 'Tidak dapat menghubungi server.',
        variant: 'error',
      });
    } finally {
      setTestingKeyId(null);
    }
  };

  const handleDeleteAiKey = async (item: TenantAiKeyItem) => {
    const ok = await confirmDialog({
      title: 'Hapus API Key AI',
      message: `Hapus API Key "${item.label}"? Tindakan ini tercatat di audit trail.`,
      confirmLabel: 'Hapus Key',
    });
    if (!ok) return;
    try {
      const res = await apiFetch<{ aiKeys: TenantAiKeyItem[] }>(`/settings/ai-keys/${item.id}`, {
        method: 'DELETE',
      });
      onKeysChange(res.aiKeys);
      toast('API Key berhasil dihapus.', 'success');
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Gagal menghapus API Key.', 'error');
    }
  };

  return (
    <div className="rounded-xl border border-border bg-card p-6 text-card-foreground shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2.5">
          <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-accent text-primary">
            <KeyRound className="h-5 w-5" strokeWidth={1.75} />
          </div>
          <h3 className="font-heading font-semibold text-foreground">
            Manajemen AI API Key (Gemini)
          </h3>
        </div>
        <button
          type="button"
          onClick={() => {
            setEditingKeyId(null);
            setKeyLabel('');
            setKeySecret('');
            setShowKeyForm((v) => !v);
          }}
          className="inline-flex items-center gap-1 rounded-lg bg-primary px-3 py-1.5 text-xs font-semibold text-primary-foreground transition hover:bg-primary-hover"
        >
          <Plus className="h-3.5 w-3.5" strokeWidth={1.75} />
          {showKeyForm ? 'Tutup' : 'Tambah Key'}
        </button>
      </div>
      <p className="mt-2 text-xs text-muted-foreground">
        Kelola kunci Gemini API per entitas (terenkripsi AES-256-GCM). Aktifkan salah satu sebagai kunci utama.
      </p>

      {hasNoActiveKey && (
        <div className="mt-3 flex items-start gap-2 rounded-lg bg-amber-50 px-3 py-2 text-[11px] font-medium text-amber-800 ring-1 ring-amber-600/20">
          <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" strokeWidth={1.75} />
          <span>
            Tidak ada API Key AI yang aktif. Bot AI tidak akan bisa membalas pesan sampai salah satu kunci diaktifkan.
          </span>
        </div>
      )}

      {showKeyForm && (
        <form
          onSubmit={handleSaveAiKey}
          className="mt-4 space-y-2.5 rounded-xl border border-border bg-muted/40 p-3.5"
        >
          <input
            required
            placeholder="Label (misal: Gemini Utama / Cadangan)"
            value={keyLabel}
            onChange={(e) => setKeyLabel(e.target.value)}
            className="w-full rounded-lg border border-border bg-background px-3 py-2 text-xs text-foreground outline-none focus:border-primary"
          />
          <PasswordInput
            required={!editingKeyId}
            placeholder={
              editingKeyId ? 'Kosongkan jika API Key tidak diubah' : 'Tempel Gemini API Key di sini'
            }
            value={keySecret}
            onChange={(e) => setKeySecret(e.target.value)}
            className="w-full rounded-lg border border-border bg-background px-3 py-2 text-xs text-foreground"
          />
          <button
            type="submit"
            disabled={keySaving}
            className="w-full rounded-lg bg-primary py-2 text-xs font-semibold text-primary-foreground transition hover:bg-primary-hover disabled:opacity-50"
          >
            {keySaving
              ? 'Menyimpan...'
              : editingKeyId
                ? 'Simpan Perubahan'
                : 'Simpan & Aktifkan Key'}
          </button>
        </form>
      )}

      <div className="mt-4 space-y-2.5">
        {aiKeys.length === 0 ? (
          <p className="rounded-lg border border-dashed border-border p-4 text-center text-xs text-muted-foreground">
            Belum ada API Key tersimpan. Klik + Tambah Key untuk menambahkan.
          </p>
        ) : (
          aiKeys.map((item) => (
            <div
              key={item.id}
              className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border bg-background/50 p-3"
            >
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <span className="truncate text-xs font-semibold text-foreground">
                    {item.label}
                  </span>
                  <StatusBadge tone={item.isActive ? 'emerald' : 'slate'} className="py-0 text-[10px]">
                    {item.isActive ? 'Aktif' : 'Nonaktif'}
                  </StatusBadge>
                </div>
                <div className="mt-0.5 font-mono text-[11px] text-muted-foreground">
                  {item.maskedKey}
                </div>
              </div>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  disabled={testingKeyId === item.id}
                  title="Tes koneksi API Key ke Google Gemini"
                  onClick={() => void handleTestAiKey(item)}
                  className="inline-flex items-center gap-1 rounded-lg border border-border bg-background px-2 py-1 text-[11px] font-medium text-foreground transition hover:bg-muted disabled:opacity-50"
                >
                  <FlaskConical
                    className={`h-3 w-3 ${testingKeyId === item.id ? 'animate-pulse text-primary' : ''}`}
                    strokeWidth={1.75}
                  />
                  {testingKeyId === item.id ? 'Menguji...' : 'Tes'}
                </button>
                <button
                  type="button"
                  disabled={togglingKeyId === item.id}
                  onClick={() => void handleToggleAiKey(item)}
                  className={`rounded-lg px-2.5 py-1 text-[11px] font-semibold transition disabled:opacity-50 ${
                    item.isActive
                      ? 'border border-border bg-background text-muted-foreground hover:bg-muted'
                      : 'bg-primary text-primary-foreground hover:bg-primary-hover'
                  }`}
                >
                  {togglingKeyId === item.id
                    ? '...'
                    : item.isActive
                      ? 'Nonaktifkan'
                      : 'Aktifkan'}
                </button>
                <button
                  type="button"
                  title="Edit API Key"
                  onClick={() => {
                    setEditingKeyId(item.id);
                    setKeyLabel(item.label);
                    setKeySecret('');
                    setShowKeyForm(true);
                  }}
                  className="rounded-lg p-1.5 text-muted-foreground hover:bg-muted hover:text-foreground"
                >
                  <Pencil className="h-3.5 w-3.5" strokeWidth={1.75} />
                </button>
                <button
                  type="button"
                  title="Hapus API Key"
                  onClick={() => void handleDeleteAiKey(item)}
                  className="rounded-lg p-1.5 text-muted-foreground hover:bg-rose-50 hover:text-rose-600"
                >
                  <Trash2 className="h-3.5 w-3.5" strokeWidth={1.75} />
                </button>
              </div>
            </div>
          ))
        )}
      </div>
    </div>
  );
}
