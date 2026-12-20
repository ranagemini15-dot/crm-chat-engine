'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { io } from 'socket.io-client';
import {
  API_BASE_URL,
  apiFetch,
  ensureServerSessionSynced,
  getAuthToken,
} from '@/lib/api';
import { fetchChannelsAction, fetchTenantAgentsAction } from '../actions';
import { isChannelOnline, type AgentOption, type ChannelItem } from '../types';

export function useChannelsRealtime() {
  const [channels, setChannels] = useState<ChannelItem[]>([]);
  const [agents, setAgents] = useState<AgentOption[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busyIds, setBusyIds] = useState<Set<string>>(new Set());
  const [lastSyncedAt, setLastSyncedAt] = useState<Date | null>(null);
  const fetchSeqRef = useRef(0);

  const broadcastOfflineCount = useCallback((rows: ChannelItem[]) => {
    const offlineCount = rows.filter((c) => !isChannelOnline(c)).length;
    window.dispatchEvent(
      new CustomEvent('crm-channels-updated', { detail: { offlineCount } }),
    );
  }, []);

  const setChannelBusy = useCallback((id: string, busy: boolean) => {
    setBusyIds((prev) => {
      const next = new Set(prev);
      if (busy) next.add(id);
      else next.delete(id);
      return next;
    });
  }, []);

  const refreshChannels = useCallback(
    async (options?: { silent?: boolean }) => {
      const seq = ++fetchSeqRef.current;
      if (!options?.silent) setError(null);

      let result = await fetchChannelsAction();

      // Fallback bila cookie HttpOnly belum sempat tersinkron saat sesi lama pertama kali dibuka
      if (!result.ok && result.code === 'SESSION_MISSING') {
        await ensureServerSessionSynced();
        result = await fetchChannelsAction();
      }

      if (seq !== fetchSeqRef.current) return null;

      if (result.ok && Array.isArray(result.data)) {
        setChannels(result.data);
        setLastSyncedAt(new Date());
        broadcastOfflineCount(result.data);
        setError(null);
        return result.data;
      }

      // Fallback aman ke client fetch bila Server Action terkendala jaringan cookie lokal
      try {
        const rows = await apiFetch<ChannelItem[]>('/channels');
        if (seq !== fetchSeqRef.current) return null;
        setChannels(rows);
        setLastSyncedAt(new Date());
        broadcastOfflineCount(rows);
        setError(null);
        return rows;
      } catch (err) {
        if (seq !== fetchSeqRef.current) return null;
        const msg =
          result.error ||
          (err instanceof Error
            ? err.message
            : 'Tidak dapat memuat daftar nomor WhatsApp saat ini.');
        setError(msg);
        return null;
      }
    },
    [broadcastOfflineCount],
  );

  const loadAgents = useCallback(async () => {
    const res = await fetchTenantAgentsAction();
    if (res.ok && Array.isArray(res.data)) {
      setAgents(res.data);
      return;
    }
    try {
      const list = await apiFetch<AgentOption[]>('/users');
      setAgents(
        (Array.isArray(list) ? list : []).map((u) => ({
          id: u.id,
          fullName: u.fullName,
          email: u.email,
          role: u.role,
          isActive: Boolean(u.isActive),
        })),
      );
    } catch {
      // Non-fatal: supervisor mungkin tidak memiliki akses daftar user
    }
  }, []);

  useEffect(() => {
    let active = true;

    const bootstrap = async () => {
      setLoading(true);
      await ensureServerSessionSynced();
      await Promise.all([refreshChannels(), loadAgents()]);
      if (active) setLoading(false);
    };

    void bootstrap();

    const token = getAuthToken();
    const wsUrl = API_BASE_URL.replace(/\/api\/v1\/?$/, '');
    const socket = token
      ? io(`${wsUrl}/inbox`, {
          auth: { token },
          transports: ['websocket', 'polling'],
        })
      : null;

    if (socket) {
      socket.on(
        'channel:status_updated',
        (payload?: { channelId?: string; status?: string; action?: string }) => {
          if (payload?.channelId && payload.status && payload.action !== 'deleted') {
            setChannels((prev) => {
              const exists = prev.some((c) => c.id === payload.channelId);
              if (!exists) return prev;
              const next = prev.map((c) =>
                c.id === payload.channelId
                  ? {
                      ...c,
                      status: payload.status ?? c.status,
                      effectiveStatus:
                        c.rateLimitedUntil && new Date(c.rateLimitedUntil) > new Date()
                          ? 'rate_limited'
                          : (payload.status ?? c.status),
                    }
                  : c,
              );
              broadcastOfflineCount(next);
              return next;
            });
          }
          // Sinkron ulang penuh + invalidasi cache Next.js agar diagnostik tetap akurat
          void fetch('/api/channels/revalidate', { method: 'POST' }).catch(() => undefined);
          void refreshChannels({ silent: true });
        },
      );
    }

    // Fallback polling ringan hanya saat tab browser aktif
    const pollInterval = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        void refreshChannels({ silent: true });
      }
    }, 30000);

    return () => {
      active = false;
      window.clearInterval(pollInterval);
      socket?.disconnect();
    };
  }, [broadcastOfflineCount, loadAgents, refreshChannels]);

  return {
    channels,
    agents,
    loading,
    error,
    busyIds,
    lastSyncedAt,
    setChannelBusy,
    refreshChannels,
  };
}
