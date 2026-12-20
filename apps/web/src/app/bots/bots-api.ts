'use client';

import { apiFetch } from '@/lib/api';
import {
  getBotSessionsAction,
  resetBotSessionAction,
  simulateBotChatAction,
} from './actions';
import type { BotSessionItem, SandboxSimResult } from './types';

export async function fetchBotSessions(
  status = 'active',
  limit = 50,
): Promise<BotSessionItem[]> {
  let actionRes: Awaited<ReturnType<typeof getBotSessionsAction>> | null = null;
  try {
    actionRes = await getBotSessionsAction(status, limit);
  } catch {
    actionRes = null;
  }
  if (actionRes?.ok) return actionRes.data;
  if (actionRes && !actionRes.fallbackToClient) {
    throw new Error(actionRes.error);
  }

  const res = await apiFetch<BotSessionItem[]>(
    `/bots/sessions?status=${encodeURIComponent(status)}&limit=${limit}`,
  );
  return Array.isArray(res) ? res : [];
}

export async function resetBotSession(
  sessionId: string,
): Promise<{ ok: boolean; sessionId: string; conversationId?: string }> {
  let actionRes: Awaited<ReturnType<typeof resetBotSessionAction>> | null = null;
  try {
    actionRes = await resetBotSessionAction(sessionId);
  } catch {
    actionRes = null;
  }
  if (actionRes?.ok) return actionRes.data;
  if (actionRes && !actionRes.fallbackToClient) {
    throw new Error(actionRes.error);
  }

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
  let actionRes: Awaited<ReturnType<typeof simulateBotChatAction>> | null = null;
  try {
    actionRes = await simulateBotChatAction(botRole, payload);
  } catch {
    actionRes = null;
  }
  if (actionRes?.ok) return actionRes.data;
  if (actionRes && !actionRes.fallbackToClient) {
    throw new Error(actionRes.error);
  }

  return apiFetch<SandboxSimResult>(
    `/bots/${encodeURIComponent(botRole)}/test-chat`,
    {
      method: 'POST',
      body: JSON.stringify(payload),
    },
  );
}
