'use client';

import { useState } from 'react';
import { KeyRound, Pencil, Plus, Trash2 } from 'lucide-react';
import { PasswordInput } from '@/components/PasswordInput';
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
  const { confirmDialog, toast } = useUiFeedback();
  const [showKeyForm, setShowKeyForm] = useState(false);
  const [editingKeyId, setEditingKeyId] = useState<string | null>(null);
  const [keyLabel, setKeyLabel] = useState('');
  const [keySecret, setKeySecret] = useState('');
  const [keySaving, setKeySaving] = useState(false);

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
              className="flex items-center justify-between rounded-xl border border-border bg-background/50 p-3"
            >
              <div>
                <div className="text-xs font-semibold text-foreground">{item.label}</div>
                <div className="mt-0.5 font-mono text-[11px] text-muted-foreground">
                  {item.maskedKey}
                </div>
              </div>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => void handleToggleAiKey(item)}
                  className={`rounded-full px-2.5 py-1 text-[11px] font-semibold transition ${
                    item.isActive
                      ? 'bg-emerald-50 text-emerald-700 ring-1 ring-emerald-600/20'
                      : 'bg-muted text-muted-foreground hover:bg-muted/80'
                  }`}
                >
                  {item.isActive ? 'Aktif' : 'Nonaktif'}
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
