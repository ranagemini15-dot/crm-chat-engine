'use client';

import { useEffect, useState } from 'react';
import { Check, Copy, RefreshCw, X } from 'lucide-react';
import { PasswordInput } from '@/components/PasswordInput';
import { useUiFeedback } from '@/components/UiFeedback';
import { API_BASE_URL } from '@/lib/api';
import {
  fetchSyncWebhookAction,
  pushSyncWebhookAction,
  syncSysproContactsAction,
  updateSyncWebhookAction,
} from '../actions';

interface SyncWebhookModalProps {
  open: boolean;
  selectedGroup: string;
  selectedIds: string[];
  onClose: () => void;
  onSynced: () => void;
}

export function SyncWebhookModal({
  open,
  selectedGroup,
  selectedIds,
  onClose,
  onSynced,
}: SyncWebhookModalProps) {
  const { alertDialog, toast } = useUiFeedback();
  const [webhookUrl, setWebhookUrl] = useState('');
  const [webhookSecret, setWebhookSecret] = useState('');
  const [hasSecret, setHasSecret] = useState(false);
  const [maskedSecret, setMaskedSecret] = useState('');
  const [autoSync, setAutoSync] = useState(false);
  const [saving, setSaving] = useState(false);
  const [pushing, setPushing] = useState(false);
  const [syncingSyspro, setSyncingSyspro] = useState(false);
  const [copiedId, setCopiedId] = useState('');

  useEffect(() => {
    if (!open) return;
    void (async () => {
      const res = await fetchSyncWebhookAction();
      if (res.ok) {
        setWebhookUrl(res.data.webhookUrl || '');
        setWebhookSecret('');
        setHasSecret(Boolean(res.data.hasWebhookSecret));
        setMaskedSecret(res.data.maskedWebhookSecret || '');
        setAutoSync(Boolean(res.data.autoSync));
      }
    })();
  }, [open]);

  if (!open) return null;

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const res = await updateSyncWebhookAction({
        webhookUrl,
        ...(webhookSecret.trim() ? { webhookSecret: webhookSecret.trim() } : {}),
        autoSync,
      });
      if (!res.ok) {
        await alertDialog({
          variant: 'warning',
          title: 'Pengaturan Tidak Dapat Disimpan',
          message: res.error,
        });
        return;
      }
      if (webhookSecret.trim()) {
        setHasSecret(true);
        setWebhookSecret('');
      }
      toast('Pengaturan sinkronisasi berhasil disimpan.', 'success');
    } finally {
      setSaving(false);
    }
  };

  const handlePush = async () => {
    setPushing(true);
    try {
      const res = await pushSyncWebhookAction({
        group: selectedGroup,
        contactIds: selectedIds.length > 0 ? selectedIds : undefined,
      });
      if (!res.ok) {
        await alertDialog({ variant: 'error', title: 'Gagal Sinkronisasi', message: res.error });
        return;
      }
      await alertDialog({
        variant: res.data.ok ? 'success' : 'warning',
        title: res.data.ok ? 'Sinkronisasi Berhasil' : 'Sinkronisasi Belum Berhasil',
        message: res.data.message,
      });
    } finally {
      setPushing(false);
    }
  };

  const handleSyncSyspro = async () => {
    setSyncingSyspro(true);
    try {
      const res = await syncSysproContactsAction();
      if (!res.ok) {
        await alertDialog({
          variant: 'error',
          title: 'Gagal Tarik Customer SYSPRO',
          message: res.error,
        });
        return;
      }
      if (!res.data.ok) {
        await alertDialog({
          variant: 'warning',
          title: 'Gagal Tarik Customer SYSPRO',
          message: res.data.message || 'Pastikan konektor SYSPRO sudah aktif di Pengaturan.',
        });
        return;
      }
      onSynced();
      await alertDialog({
        variant: 'success',
        title: 'Sinkronisasi Customer SYSPRO Selesai',
        message: `${res.data.createdCount} customer baru ditambahkan, ${res.data.updatedCount} kontak diperbarui.${res.data.skippedNoPhone > 0 ? ` ${res.data.skippedNoPhone} partner dilewati karena belum memiliki nomor WA.` : ''}`,
      });
    } finally {
      setSyncingSyspro(false);
    }
  };

  return (
    <div
      onClick={onClose}
      className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-[2px]"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-xl rounded-2xl border border-slate-200 bg-white p-6 shadow-2xl"
      >
        <div className="flex items-center justify-between border-b border-slate-100 pb-3">
          <div>
            <h3 className="font-heading text-base font-bold text-slate-900">
              Sinkronisasi Kontak (SYSPRO ERP / Aplikasi Utama)
            </h3>
            <p className="text-xs text-slate-500">
              Hanya dapat diubah oleh Admin / Owner. Token rahasia tersimpan terenkripsi.
            </p>
          </div>
          <button type="button" onClick={onClose}>
            <X className="h-5 w-5 text-slate-400" strokeWidth={1.75} />
          </button>
        </div>

        <div className="mt-4 rounded-xl border border-blue-200/80 bg-blue-50/50 p-3.5 text-xs">
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <div className="font-semibold text-slate-900">
                Tarik Customer / Partner dari SYSPRO ERP
              </div>
              <p className="mt-0.5 text-[11px] text-slate-600">
                Sinkronkan partner aktif langsung ke buku kontak CRM dengan normalisasi nomor otomatis.
              </p>
            </div>
            <button
              type="button"
              disabled={syncingSyspro}
              onClick={() => void handleSyncSyspro()}
              className="inline-flex shrink-0 items-center gap-1.5 rounded-xl bg-primary px-3.5 py-2 text-xs font-semibold text-primary-foreground hover:bg-primary-hover disabled:opacity-50"
            >
              <RefreshCw
                className={`h-3.5 w-3.5 ${syncingSyspro ? 'animate-spin' : ''}`}
                strokeWidth={1.75}
              />
              {syncingSyspro ? 'Menarik...' : 'Tarik dari SYSPRO'}
            </button>
          </div>
        </div>

        <form onSubmit={handleSave} className="mt-4 space-y-3 text-xs">
          <div>
            <label className="mb-1 block font-semibold text-slate-700">
              URL Penerima Data di Aplikasi Utama (Wajib Publik)
            </label>
            <input
              autoComplete="off"
              value={webhookUrl}
              onChange={(e) => setWebhookUrl(e.target.value)}
              placeholder="https://erp.perusahaan.com/api/crm/contacts-sync"
              className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs"
            />
          </div>
          <div>
            <label className="mb-1 block font-semibold text-slate-700">
              Kunci Koneksi / Token Rahasia{' '}
              {hasSecret && (
                <span className="font-normal text-emerald-700">
                  (Tersimpan: {maskedSecret || '••••••••'})
                </span>
              )}
            </label>
            <PasswordInput
              autoComplete="new-password"
              value={webhookSecret}
              onChange={(e) => setWebhookSecret(e.target.value)}
              placeholder={hasSecret ? 'Kosongkan jika tidak ingin mengganti token' : 'Masukkan token rahasia'}
              className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs"
            />
          </div>
          <label className="flex cursor-pointer items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 p-3">
            <input
              type="checkbox"
              checked={autoSync}
              onChange={(e) => setAutoSync(e.target.checked)}
              className="h-4 w-4 rounded border-slate-300"
            />
            <span>Otomatis kirim pembaruan saat ada kontak baru dari import kecil</span>
          </label>
          <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
            <button
              type="button"
              disabled={pushing}
              onClick={() => void handlePush()}
              className="inline-flex items-center gap-1.5 rounded-xl bg-primary px-4 py-2 font-semibold text-primary-foreground hover:bg-primary-hover disabled:opacity-50"
            >
              <RefreshCw
                className={`h-3.5 w-3.5 ${pushing ? 'animate-spin' : ''}`}
                strokeWidth={1.75}
              />
              {pushing ? 'Mengirim...' : 'Sinkronkan Sekarang'}
            </button>
            <button
              type="submit"
              disabled={saving}
              className="rounded-xl border border-slate-200 px-4 py-2 font-semibold text-slate-700 hover:bg-slate-50"
            >
              {saving ? 'Menyimpan...' : 'Simpan Pengaturan'}
            </button>
          </div>
        </form>

        <div className="mt-5 rounded-xl border border-slate-200 bg-slate-50 p-3.5 text-[11px]">
          <div className="font-bold text-slate-800">
            Endpoint API untuk Aplikasi Utama (Header: X-Number-Key):
          </div>
          <div className="mt-2 space-y-1.5 font-mono text-slate-600">
            {[
              { id: 'get', label: `GET ${API_BASE_URL}/external/contacts`, url: `${API_BASE_URL}/external/contacts` },
              { id: 'post', label: `POST ${API_BASE_URL}/external/contacts/sync`, url: `${API_BASE_URL}/external/contacts/sync` },
            ].map((ep) => (
              <div key={ep.id} className="flex items-center justify-between gap-2">
                <span className="truncate">{ep.label}</span>
                <button
                  type="button"
                  onClick={() => {
                    void navigator.clipboard.writeText(ep.url);
                    setCopiedId(ep.id);
                    toast('Berhasil disalin!', 'success');
                    setTimeout(() => setCopiedId(''), 1500);
                  }}
                  className="inline-flex items-center gap-1 text-blue-600 hover:underline"
                >
                  {copiedId === ep.id ? (
                    <Check className="h-3 w-3" strokeWidth={1.75} />
                  ) : (
                    <Copy className="h-3 w-3" strokeWidth={1.75} />
                  )}
                  Salin
                </button>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
