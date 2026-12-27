'use client';

import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { AlertTriangle, CheckCircle2, Info, X, XCircle } from 'lucide-react';

type ToastType = 'success' | 'error' | 'info';
type AlertVariant = 'info' | 'success' | 'warning' | 'error';

interface ToastItem {
  id: number;
  message: string;
  type: ToastType;
}

interface AlertOptions {
  title?: string;
  message: string;
  detail?: string;
  variant?: AlertVariant;
  confirmLabel?: string;
}

interface ConfirmOptions {
  title?: string;
  message: string;
  confirmLabel?: string;
  cancelLabel?: string;
  danger?: boolean;
}

interface UiFeedbackContextValue {
  toast: (message: string, type?: ToastType) => void;
  alertDialog: (options: AlertOptions | string) => Promise<void>;
  confirmDialog: (options: ConfirmOptions | string) => Promise<boolean>;
}

const UiFeedbackContext = createContext<UiFeedbackContextValue | null>(null);

const ALERT_STYLES: Record<
  AlertVariant,
  { badge: string; button: string; defaultTitle: string; Icon: typeof Info }
> = {
  info: {
    badge: 'bg-blue-50 text-blue-600 ring-1 ring-blue-200/70',
    button: 'bg-blue-600 hover:bg-blue-700',
    defaultTitle: 'Informasi Sistem',
    Icon: Info,
  },
  success: {
    badge: 'bg-emerald-50 text-emerald-600 ring-1 ring-emerald-200/70',
    button: 'bg-emerald-600 hover:bg-emerald-700',
    defaultTitle: 'Berhasil',
    Icon: CheckCircle2,
  },
  warning: {
    badge: 'bg-amber-50 text-amber-600 ring-1 ring-amber-200/70',
    button: 'bg-amber-600 hover:bg-amber-700',
    defaultTitle: 'Peringatan',
    Icon: AlertTriangle,
  },
  error: {
    badge: 'bg-rose-50 text-rose-600 ring-1 ring-rose-200/70',
    button: 'bg-rose-600 hover:bg-rose-700',
    defaultTitle: 'Terjadi Kendala',
    Icon: XCircle,
  },
};

const MAX_VISIBLE_TOASTS = 4;

export function UiFeedbackProvider({ children }: { children: React.ReactNode }) {
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const [alertState, setAlertState] = useState<AlertOptions | null>(null);
  const [confirmState, setConfirmState] = useState<ConfirmOptions | null>(null);
  const alertResolverRef = useRef<(() => void) | null>(null);
  const resolverRef = useRef<((value: boolean) => void) | null>(null);
  const toastTimersRef = useRef<Map<number, ReturnType<typeof setTimeout>>>(new Map());
  const toastSeqRef = useRef(0);

  const dismissToast = useCallback((id: number) => {
    const existingTimer = toastTimersRef.current.get(id);
    if (existingTimer) {
      clearTimeout(existingTimer);
      toastTimersRef.current.delete(id);
    }
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const scheduleToastDismiss = useCallback(
    (id: number) => {
      const existingTimer = toastTimersRef.current.get(id);
      if (existingTimer) {
        clearTimeout(existingTimer);
      }
      const timer = setTimeout(() => {
        toastTimersRef.current.delete(id);
        setToasts((prev) => prev.filter((t) => t.id !== id));
      }, 3500);
      toastTimersRef.current.set(id, timer);
    },
    [],
  );

  const toast = useCallback(
    (message: string, type: ToastType = 'info') => {
      setToasts((prev) => {
        const existing = prev.find((t) => t.message === message && t.type === type);
        if (existing) {
          scheduleToastDismiss(existing.id);
          return prev;
        }
        toastSeqRef.current += 1;
        const id = Date.now() * 1000 + (toastSeqRef.current % 1000);
        scheduleToastDismiss(id);
        const next = [...prev, { id, message, type }];
        if (next.length > MAX_VISIBLE_TOASTS) {
          const evicted = next.slice(0, next.length - MAX_VISIBLE_TOASTS);
          for (const item of evicted) {
            const timer = toastTimersRef.current.get(item.id);
            if (timer) {
              clearTimeout(timer);
              toastTimersRef.current.delete(item.id);
            }
          }
          return next.slice(next.length - MAX_VISIBLE_TOASTS);
        }
        return next;
      });
    },
    [scheduleToastDismiss],
  );

  useEffect(() => {
    const timers = toastTimersRef.current;
    return () => {
      timers.forEach((timer) => clearTimeout(timer));
      timers.clear();
    };
  }, []);

  const alertDialog = useCallback((options: AlertOptions | string): Promise<void> => {
    const normalized: AlertOptions =
      typeof options === 'string' ? { message: options, variant: 'info' } : options;
    setAlertState(normalized);
    return new Promise<void>((resolve) => {
      alertResolverRef.current = resolve;
    });
  }, []);

  const closeAlert = useCallback(() => {
    setAlertState(null);
    if (alertResolverRef.current) {
      alertResolverRef.current();
      alertResolverRef.current = null;
    }
  }, []);

  const confirmDialog = useCallback((options: ConfirmOptions | string): Promise<boolean> => {
    const normalized: ConfirmOptions =
      typeof options === 'string' ? { message: options } : options;
    setConfirmState(normalized);
    return new Promise<boolean>((resolve) => {
      resolverRef.current = resolve;
    });
  }, []);

  const closeConfirm = useCallback((result: boolean) => {
    setConfirmState(null);
    if (resolverRef.current) {
      resolverRef.current(result);
      resolverRef.current = null;
    }
  }, []);

  useEffect(() => {
    if (!alertState && !confirmState) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (alertState) closeAlert();
        if (confirmState) closeConfirm(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [alertState, confirmState, closeAlert, closeConfirm]);

  const alertCfg = alertState ? ALERT_STYLES[alertState.variant ?? 'info'] : null;

  return (
    <UiFeedbackContext.Provider value={{ toast, alertDialog, confirmDialog }}>
      {children}

      {/* Floating Toasts */}
      <div className="fixed bottom-5 right-5 z-[100] flex max-w-sm flex-col gap-2">
        {toasts.map((t) => (
          <div
            key={t.id}
            className={`flex items-center gap-2.5 rounded-xl border px-4 py-3 text-xs font-semibold shadow-lg transition ${
              t.type === 'success'
                ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                : t.type === 'error'
                  ? 'border-rose-200 bg-rose-50 text-rose-800'
                  : 'border-blue-200 bg-blue-50 text-blue-800'
            }`}
          >
            {t.type === 'success' ? (
              <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
            ) : t.type === 'error' ? (
              <XCircle className="h-4 w-4 shrink-0 text-rose-600" />
            ) : (
              <Info className="h-4 w-4 shrink-0 text-blue-600" />
            )}
            <span className="flex-1">{t.message}</span>
            <button
              onClick={() => dismissToast(t.id)}
              className="opacity-60 hover:opacity-100"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        ))}
      </div>

      {/* Standard System Alert / Warning Modal */}
      {alertState && alertCfg && (
        <div
          role="alertdialog"
          aria-modal="true"
          className="fixed inset-0 z-[110] flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-[2px]"
        >
          <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-2xl dark:border-neutral-800 dark:bg-neutral-900">
            <div className="flex items-start gap-3.5">
              <div
                className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${alertCfg.badge}`}
              >
                <alertCfg.Icon className="h-5 w-5" />
              </div>
              <div className="min-w-0 flex-1">
                <h3 className="text-base font-bold text-slate-900 dark:text-white">
                  {alertState.title || alertCfg.defaultTitle}
                </h3>
                <p className="mt-1 whitespace-pre-line text-sm leading-relaxed text-slate-600 dark:text-neutral-300">
                  {alertState.message}
                </p>
                {alertState.detail && (
                  <div className="mt-2.5 rounded-xl border border-slate-200/80 bg-slate-50 px-3 py-2 text-xs text-slate-600 dark:border-neutral-700 dark:bg-neutral-800 dark:text-neutral-300">
                    {alertState.detail}
                  </div>
                )}
              </div>
            </div>
            <div className="mt-6 flex justify-end">
              <button
                type="button"
                autoFocus
                onClick={closeAlert}
                className={`rounded-xl px-5 py-2 text-xs font-semibold text-white shadow-sm transition ${alertCfg.button}`}
              >
                {alertState.confirmLabel || 'Mengerti'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Standard Confirmation Modal */}
      {confirmState && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-[110] flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-[2px]"
        >
          <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-2xl dark:border-neutral-800 dark:bg-neutral-900">
            <div className="flex items-start gap-3.5">
              <div
                className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${
                  confirmState.danger !== false
                    ? 'bg-rose-50 text-rose-600 ring-1 ring-rose-200/70'
                    : 'bg-blue-50 text-blue-600 ring-1 ring-blue-200/70'
                }`}
              >
                <AlertTriangle className="h-5 w-5" />
              </div>
              <div className="min-w-0 flex-1">
                <h3 className="text-base font-bold text-slate-900 dark:text-white">
                  {confirmState.title || 'Konfirmasi Tindakan'}
                </h3>
                <p className="mt-1 whitespace-pre-line text-sm leading-relaxed text-slate-600 dark:text-neutral-300">
                  {confirmState.message}
                </p>
              </div>
            </div>
            <div className="mt-6 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => closeConfirm(false)}
                className="rounded-xl border border-slate-200 px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-neutral-700 dark:text-neutral-200 dark:hover:bg-neutral-800"
              >
                {confirmState.cancelLabel || 'Batal'}
              </button>
              <button
                type="button"
                autoFocus
                onClick={() => closeConfirm(true)}
                className={`rounded-xl px-4 py-2 text-xs font-semibold text-white shadow-sm transition ${
                  confirmState.danger !== false
                    ? 'bg-rose-600 hover:bg-rose-700'
                    : 'bg-primary hover:bg-primary-hover'
                }`}
              >
                {confirmState.confirmLabel || 'Ya, Lanjutkan'}
              </button>
            </div>
          </div>
        </div>
      )}
    </UiFeedbackContext.Provider>
  );
}

export function useUiFeedback(): UiFeedbackContextValue {
  const ctx = useContext(UiFeedbackContext);
  if (!ctx) {
    return {
      toast: () => {},
      alertDialog: async () => {},
      confirmDialog: async () => true,
    };
  }
  return ctx;
}
