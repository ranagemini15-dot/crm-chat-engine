import { Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import { EngineType } from '@crm/shared';
import { RedisService } from '../redis/redis.service';

export const OUTBOUND_BLACKLIST_TAGS = new Set([
  'blacklist',
  'unsubscribed',
  'opt-out',
  'opt_out',
  'dnd',
]);

const DAILY_QUOTA_TTL_SEC = 172_800; // 48 jam
const PACE_TTL_SEC = 300; // 5 menit
const CONTACT_CAP_TTL_SEC = 300; // 5 menit

/**
 * Atomic Redis Lua script reserving the next distributed pacing slot per channelId.
 * Guarantees broadcasts, workflow follow-ups, and automated nudges share ONE anti-ban queue per WA number.
 */
const RESERVE_PACE_SLOT_LUA = `
local now = tonumber(ARGV[1])
local spacing = tonumber(ARGV[2])
local ttl = tonumber(ARGV[3])
local cur = tonumber(redis.call('get', KEYS[1]) or '0')
local slot = cur
if slot < now then
  slot = now
end
local nextSlot = slot + spacing
redis.call('set', KEYS[1], tostring(nextSlot), 'EX', ttl)
return slot
`;

export interface DelayConfigLike {
  minDelayMs?: number;
  maxDelayMs?: number;
  restEveryCount?: number;
  restDurationMs?: number;
}

export interface ReserveChannelSlotParams {
  tenantId: string;
  channelId: string;
  engineType: string;
  warmupDailyLimit?: number | null;
  delayConfig?: DelayConfigLike | null;
  fallbackMinDelayMs?: number;
  fallbackMaxDelayMs?: number;
  extraPauseMs?: number;
  contactId?: string | null;
  contactCapPer5Min?: number;
}

export interface ReserveChannelSlotResult {
  allowed: boolean;
  waitMs: number;
  nextSlotAt: Date;
  quotaExceeded?: boolean;
  contactCapped?: boolean;
  dailyUsed?: number;
  dailyLimit?: number;
  reason?: string;
}

@Injectable()
export class OutboundThrottleService {
  constructor(
    private readonly redisService: RedisService,
    private readonly logger: PinoLogger,
  ) {
    this.logger.setContext(OutboundThrottleService.name);
  }

  isContactBlockedForOutbound(
    contact: {
      isActive?: boolean | null;
      deletedAt?: Date | null;
      optInBroadcast?: boolean | null;
      optOutAt?: Date | null;
      tags?: string[] | null;
    } | null | undefined,
  ): { blocked: boolean; reason?: string } {
    if (!contact) return { blocked: false };
    if (contact.deletedAt !== null && contact.deletedAt !== undefined) {
      return { blocked: true, reason: 'Kontak telah dihapus.' };
    }
    if (contact.isActive === false) {
      return { blocked: true, reason: 'Kontak tidak aktif.' };
    }
    if (contact.optInBroadcast === false || (contact.optOutAt !== null && contact.optOutAt !== undefined)) {
      return {
        blocked: true,
        reason: 'Kontak telah berhenti berlangganan (Opt-Out).',
      };
    }
    const isBlacklisted = (contact.tags ?? []).some((t) =>
      OUTBOUND_BLACKLIST_TAGS.has(String(t ?? '').trim().toLowerCase()),
    );
    if (isBlacklisted) {
      return {
        blocked: true,
        reason: 'Kontak masuk daftar blokir/DND.',
      };
    }
    return { blocked: false };
  }

  computeJitterMs(
    engineType: string,
    delayConfig?: DelayConfigLike | null,
    fallbackMinDelayMs?: number,
    fallbackMaxDelayMs?: number,
  ): number {
    const isBaileys = engineType === EngineType.WHATSAPP_BAILEYS;
    const minDelay = isBaileys
      ? Math.max(10_000, delayConfig?.minDelayMs ?? fallbackMinDelayMs ?? 15_000)
      : Math.max(300, delayConfig?.minDelayMs ?? fallbackMinDelayMs ?? 300);
    const maxDelay = isBaileys
      ? Math.max(minDelay + 5_000, delayConfig?.maxDelayMs ?? fallbackMaxDelayMs ?? 45_000)
      : Math.max(minDelay, delayConfig?.maxDelayMs ?? fallbackMaxDelayMs ?? 1_000);
    return minDelay + Math.floor(Math.random() * Math.max(1, maxDelay - minDelay + 1));
  }

  async getChannelDailyUsed(tenantId: string, channelId: string, ymd?: string): Promise<number> {
    const day = ymd ?? new Date().toISOString().slice(0, 10);
    try {
      const [sharedRaw, bcRaw, warmupRaw] = await Promise.all([
        this.redisService.client.get(`wa_daily_out:${tenantId}:${channelId}:${day}`),
        this.redisService.client.get(`bc:daily:${tenantId}:${channelId}:${day}`),
        this.redisService.client.get(`wa_warmup:${tenantId}:${channelId}:${day}`),
      ]);
      return Math.max(
        Number(sharedRaw ?? 0) || 0,
        Number(bcRaw ?? 0) || 0,
        Number(warmupRaw ?? 0) || 0,
      );
    } catch {
      return 0;
    }
  }

  async reserveChannelSlot(params: ReserveChannelSlotParams): Promise<ReserveChannelSlotResult> {
    const now = Date.now();
    const isBaileys = params.engineType === EngineType.WHATSAPP_BAILEYS;
    const dailyLimit =
      params.warmupDailyLimit !== undefined && params.warmupDailyLimit !== null
        ? Number(params.warmupDailyLimit)
        : isBaileys
          ? 100
          : 1000;

    // 1. Check shared daily warmup quota across Broadcast + Workflow + Follow-Up
    const dailyUsed = await this.getChannelDailyUsed(params.tenantId, params.channelId);
    if (dailyLimit > 0 && dailyUsed >= dailyLimit) {
      return {
        allowed: false,
        quotaExceeded: true,
        waitMs: 0,
        nextSlotAt: new Date(now + 60 * 60_000),
        dailyUsed,
        dailyLimit,
        reason: `Batas pengiriman harian nomor pengirim (${dailyLimit} pesan/hari) tercapai untuk mencegah blokir.`,
      };
    }

    // 2. Check per-contact anti-spam frequency cap (non-incrementing check)
    const contactCap = params.contactCapPer5Min ?? 0;
    if (params.contactId && contactCap > 0) {
      try {
        const ctKey = `wf_wa_ct_rl:${params.tenantId}:${params.contactId}`;
        const rawCnt = await this.redisService.client.get(ctKey);
        const cnt = Number(rawCnt ?? 0) || 0;
        if (cnt >= contactCap) {
          const ttlSec = await this.redisService.client.ttl(ctKey).catch(() => 120);
          const waitSec = ttlSec > 0 ? Math.min(ttlSec, 300) : 120;
          return {
            allowed: false,
            contactCapped: true,
            waitMs: waitSec * 1000,
            nextSlotAt: new Date(now + waitSec * 1000),
            dailyUsed,
            dailyLimit,
            reason: `Batas frekuensi pesan per kontak (${contactCap} pesan / 5 menit) tercapai.`,
          };
        }
      } catch {
        // Fail open if Redis temporarily unavailable
      }
    }

    // 3. Reserve atomic pacing slot on shared channel queue key
    const jitter = this.computeJitterMs(
      params.engineType,
      params.delayConfig,
      params.fallbackMinDelayMs,
      params.fallbackMaxDelayMs,
    );
    const spacingMs = Math.max(0, Math.min(jitter + (params.extraPauseMs ?? 0), 90_000));
    if (spacingMs === 0) {
      return { allowed: true, waitMs: 0, nextSlotAt: new Date(now), dailyUsed, dailyLimit };
    }

    const paceKey = `wa:pace:${params.channelId}`;
    try {
      const slotRaw = await this.redisService.client.eval(
        RESERVE_PACE_SLOT_LUA,
        1,
        paceKey,
        String(now),
        String(spacingMs),
        String(PACE_TTL_SEC),
      );
      const slotMs = Number(slotRaw) || now;
      const waitMs = Math.max(0, slotMs - now);
      return {
        allowed: true,
        waitMs,
        nextSlotAt: new Date(slotMs),
        dailyUsed,
        dailyLimit,
      };
    } catch (err) {
      this.logger.warn(
        {
          tenantId: params.tenantId,
          channelId: params.channelId,
          error: err instanceof Error ? err.message : 'pace_lua_failed',
        },
        'Failed to reserve Redis pacing slot; falling back to immediate slot',
      );
      return {
        allowed: true,
        waitMs: Math.min(spacingMs, 15_000),
        nextSlotAt: new Date(now + Math.min(spacingMs, 15_000)),
        dailyUsed,
        dailyLimit,
      };
    }
  }

  async recordChannelSend(
    tenantId: string,
    channelId: string,
    contactId?: string | null,
  ): Promise<void> {
    const day = new Date().toISOString().slice(0, 10);
    const sharedKey = `wa_daily_out:${tenantId}:${channelId}:${day}`;
    const bcKey = `bc:daily:${tenantId}:${channelId}:${day}`;
    try {
      const multi = this.redisService.client.multi();
      multi.incr(sharedKey).expire(sharedKey, DAILY_QUOTA_TTL_SEC);
      multi.incr(bcKey).expire(bcKey, DAILY_QUOTA_TTL_SEC);
      if (contactId) {
        const ctKey = `wf_wa_ct_rl:${tenantId}:${contactId}`;
        multi.incr(ctKey).expire(ctKey, CONTACT_CAP_TTL_SEC);
      }
      await multi.exec();
    } catch {
      // Non-fatal counter update
    }
  }
}
