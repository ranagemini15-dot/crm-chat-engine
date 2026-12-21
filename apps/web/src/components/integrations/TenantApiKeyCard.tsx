'use client';

import { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  Check,
  Copy,
  KeyRound,
  RefreshCw,
  ShieldCheck,
  X,
} from 'lucide-react';
import { useUiFeedback } from '@/components/UiFeedback';
import { apiFetch, getStoredUser } from '@/lib/api';

interface TenantApiKeyStatus {
  apiKeyPrefix: string;
  configured: boolean;
  workspaceUpdatedAt?: string;
}

interface RotateTenantApiKeyResponse {
  ok: boolean;
  apiKey: string;
  apiKeyPrefix: string;
  rotatedAt: string;
}

const ALLOWED_ROLES = new Set(['owner', 'admin', 'super_admin']);

export function TenantApiKeyCard() {
  const { confirmDialog, toast } = useUiFeedback();
  const [allowed, setAllowed] = useState(false);
  const [loading, setLoading] = useState(true);
  const [rotating, setRotating] = useState(false);
  const [apiKeyPrefix, setApiKeyPrefix] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const [revealed, setRevealed] = useState<{
    apiKey: string;
    apiKeyPrefix: string;
    rotatedAt: string;
  } | null>(null);
  const [copiedField, setCopiedField] = useState<'key' | 'header' | null>(null);

  const syncLocalTenantPrefix = (prefix: string) => {
    try {
      const raw = localStorage.getItem('crm_tenant');
      if (!raw) return;
      const parsed = JSON.parse(raw) as Record<string, unknown>;
      parsed.apiKeyPrefix = prefix;
      localStorage.setItem('crm_tenant', JSON.stringify(parsed));
    } catch {
      // Abaikan jika format cache lokal tidak valid
    }
  };

  const loadStatus = useCallback(async () => {
    const user = getStoredUser();
    const role = (user?.role ?? 'agent').toLowerCase();
    if (!ALLOWED_ROLES.has(role)) {
      setAllowed(false);
      setLoading(false);
      return;
    }

    setAllowed(true);
    setLoading(true);
    setError(null);
    try {
      const res = await apiFetch<TenantApiKeyStatus>('/settings/tenant-api-key');
      setApiKeyPrefix(res.apiKeyPrefix ?? null);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Gagal memuat status Tenant API Key.';
      if (/akses ditolak|forbidden/i.test(msg)) {
        setAllowed(false);
      } else {
        setError(msg);
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadStatus();
  }, [loadStatus]);

  const handleRotate = async () => {
    const confirmed = await confirmDialog(
      'Buat ulang Tenant API Key (wb_...)? Kunci lama akan langsung dicabut dan semua aplikasi eksternal yang memakai header X-API-Key lama harus diperbarui. Kunci Nomor (nk_...) tidak terpengaruh.',
    );
    if (!confirmed) return;

    setRotating(true);
    try {
      const res = await apiFetch<RotateTenantApiKeyResponse>('/settings/tenant-api-key/rotate', {
        method: 'POST',
      });
      setApiKeyPrefix(res.apiKeyPrefix);
      syncLocalTenantPrefix(res.apiKeyPrefix);
      setRevealed({
        apiKey: res.apiKey,
        apiKeyPrefix: res.apiKeyPrefix,
        rotatedAt: res.rotatedAt,
      });
      setCopiedField(null);
      toast(
        'Tenant API Key baru berhasil dibuat. Salin sekarang sebelum menutup jendela.',
        'success',
      );
    } catch (err) {
      toast(
        err instanceof Error ? err.message : 'Gagal membuat ulang Tenant API Key.',
        'error',
      );
    } finally {
      setRotating(false);
    }
  };

  const handleCopy = async (text: string, field: 'key' | 'header') => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedField(field);
      toast(
        field === 'key' ? 'Tenant API Key berhasil disalin!' : 'Header X-API-Key berhasil disalin!',
        'success',
      );
      window.setTimeout(() => setCopiedField(null), 2000);
    } catch {
      toast('Gagal menyalin otomatis. Silakan blok dan salin manual.', 'error');
    }
  };

  const handleCloseReveal = () => {
    setRevealed(null);
    setCopiedField(null);
  };

  if (!allowed && !loading) {
    return null;
  }

  return (
    <>
      <div className="rounded-xl border border-border bg-card p-5 shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex items-start gap-3">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-muted text-foreground">
              <KeyRound className="h-4 w-4" strokeWidth={1.75} />
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="font-heading text-sm font-semibold text-foreground">
                  Tenant API Key Workspace (X-API-Key)
                </h3>
                <span className="inline-flex items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[11px] font-medium text-emerald-700 dark:border-emerald-900/50 dark:bg-emerald-950/40 dark:text-emerald-300">
                  <ShieldCheck className="h-3 w-3" strokeWidth={1.75} />
                  Hash SHA-256
                </span>
              </div>
              <p className="mt-0.5 text-xs text-muted-foreground">
                Opsional bila sudah memakai Kunci Nomor (X-Number-Key). Kunci penuh hanya ditampilkan sekali saat dibuat ulang.
              </p>
              {error && <p className="mt-1.5 text-xs text-rose-600 dark:text-rose-400">{error}</p>}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            {loading ? (
              <div className="h-8 w-44 animate-pulse rounded-lg bg-muted" />
            ) : (
              <div
                title="Hanya 16 karakter prefix yang disimpan untuk identifikasi"
                className="inline-flex items-center gap-2 rounded-lg border border-border bg-muted/60 px-3 py-1.5 font-mono text-xs text-foreground"
              >
                <span className="font-sans font-medium text-muted-foreground">Prefix:</span>
                <span>{apiKeyPrefix ? `${apiKeyPrefix}` : 'Belum ada'}</span>
              </div>
            )}

            <button
              type="button"
              disabled={loading || rotating}
              onClick={() => void handleRotate()}
              className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-card px-3.5 py-1.5 text-xs font-semibold text-foreground transition hover:bg-muted disabled:opacity-50"
            >
              <RefreshCw
                className={`h-3.5 w-3.5 ${rotating ? 'animate-spin' : ''}`}
                strokeWidth={1.75}
              />
              {rotating ? 'Membuat Ulang...' : 'Buat Ulang (Rotate)'}
            </button>
          </div>
        </div>
      </div>

      {revealed && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="rotate-api-key-title"
          className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-[2px]"
        >
          <div className="w-full max-w-lg rounded-2xl border border-border bg-card p-6 text-foreground shadow-2xl">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h4
                  id="rotate-api-key-title"
                  className="font-heading text-base font-semibold text-foreground"
                >
                  Tenant API Key Baru Siap Digunakan
                </h4>
                <p className="mt-0.5 text-xs text-muted-foreground">
                  Prefix aktif diperbarui ke{' '}
                  <span className="font-mono text-foreground">{revealed.apiKeyPrefix}</span>
                </p>
              </div>
              <button
                type="button"
                onClick={handleCloseReveal}
                aria-label="Tutup jendela"
                className="rounded-lg p-1.5 text-muted-foreground transition hover:bg-muted hover:text-foreground"
              >
                <X className="h-4 w-4" strokeWidth={1.75} />
              </button>
            </div>

            <div className="mt-4 flex items-start gap-2.5 rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-800 dark:border-amber-900/50 dark:bg-amber-950/40 dark:text-amber-200">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" strokeWidth={1.75} />
              <p className="leading-relaxed">
                Kunci penuh di bawah hanya ditampilkan <strong>satu kali ini</strong>. Sistem hanya menyimpan hash SHA-256 sehingga kunci tidak dapat dilihat ulang setelah jendela ditutup. Kunci lama sudah langsung dicabut.
              </p>
            </div>

            <div className="mt-4 space-y-2">
              <label className="block text-xs font-medium text-muted-foreground">
                Tenant API Key (wb_...)
              </label>
              <div className="flex items-center gap-2 rounded-lg border border-border bg-muted/60 px-3 py-2.5">
                <code className="min-w-0 flex-1 select-all break-all font-mono text-xs text-foreground">
                  {revealed.apiKey}
                </code>
                <button
                  type="button"
                  onClick={() => void handleCopy(revealed.apiKey, 'key')}
                  className="inline-flex shrink-0 items-center gap-1 rounded-md bg-primary px-2.5 py-1.5 text-xs font-semibold text-primary-foreground transition hover:bg-primary-hover"
                >
                  {copiedField === 'key' ? (
                    <Check className="h-3.5 w-3.5" strokeWidth={1.75} />
                  ) : (
                    <Copy className="h-3.5 w-3.5" strokeWidth={1.75} />
                  )}
                  {copiedField === 'key' ? 'Disalin' : 'Salin'}
                </button>
              </div>
            </div>

            <div className="mt-5 flex flex-wrap items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => void handleCopy(`X-API-Key: ${revealed.apiKey}`, 'header')}
                className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-card px-3.5 py-2 text-xs font-semibold text-foreground transition hover:bg-muted"
              >
                {copiedField === 'header' ? (
                  <Check className="h-3.5 w-3.5 text-emerald-600" strokeWidth={1.75} />
                ) : (
                  <Copy className="h-3.5 w-3.5" strokeWidth={1.75} />
                )}
                {copiedField === 'header' ? 'Header Disalin' : 'Salin Header X-API-Key'}
              </button>
              <button
                type="button"
                onClick={handleCloseReveal}
                className="inline-flex items-center gap-1.5 rounded-lg bg-primary px-4 py-2 text-xs font-semibold text-primary-foreground transition hover:bg-primary-hover"
              >
                Saya Sudah Menyimpan Kunci
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
