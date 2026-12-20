'use client';

import { apiFetch } from '@/lib/api';
import type { BotSessionItem, SandboxSimResult } from './types';

export async function fetchBotSessions(
  status = 'active',
  limit = 50,
): Promise<BotSessionItem[]> {
  const res = await apiFetch<BotSessionItem[]>(
    `/bots/sessions?status=${encodeURIComponent(status)}&limit=${limit}`,
  );
  return Array.isArray(res) ? res : [];
}

export async function resetBotSession(
  sessionId: string,
): Promise<{ ok: boolean; sessionId: string; conversationId?: string }> {
  return apiFetch<{ ok: boolean; sessionId: string; conversationId?: string }>(
    `/bots/sessions/${encodeURIComponent(sessionId)}/reset`,
    { method: 'POST' },
  );
}

export async function simulateBotChatApi(
  botRole: string,
  payload: {
    message: string;
    history?: Array<{ role: 'user' | 'model'; text: string }>;
    simulateOutsideHours?: boolean;
  },
): Promise<SandboxSimResult> {
  return apiFetch<SandboxSimResult>(
    `/bots/${encodeURIComponent(botRole)}/test-chat`,
    {
      method: 'POST',
      body: JSON.stringify(payload),
    },
  );
}
