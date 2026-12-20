import { randomUUID } from 'crypto';
import { Injectable, OnModuleDestroy, Optional } from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';
import { and, desc, eq, lte, ne, sql } from 'drizzle-orm';
import { PinoLogger } from 'nestjs-pino';
import { ActiveHandler, MessageDirection, RoutingPurpose } from '@crm/shared';
import { DatabaseService } from '../../database/database.service';
import { contacts, conversations, messages, tenants, waChannels } from '../../database/schema';
import { InboxGateway } from '../inbox/inbox.gateway';
import { ChannelRouterService } from '../messaging/channel-router.service';
import { OutboundThrottleService } from '../messaging/outbound-throttle.service';
import { RedisService } from '../redis/redis.service';
import { BotSessionService } from './bot-session.service';
import { adjustToBusinessHours, isWithinBusinessHours } from './business-hours.util';
import { LlmProviderAdapter } from './llm-provider.adapter';

const CRON_LOCK_KEY = 'cron_lock:follow_up_scheduler';
const RELEASE_LOCK_LUA = `
if redis.call("get", KEYS[1]) == ARGV[1] then
  return redis.call("del", KEYS[1])
else
  return 0
end
`;

@Injectable()
export class FollowUpSchedulerService implements OnModuleDestroy {
  private shuttingDown = false;
  private activeRunPromise: Promise<void> | null = null;

  constructor(
    private readonly databaseService: DatabaseService,
    private readonly channelRouter: ChannelRouterService,
    private readonly llmAdapter: LlmProviderAdapter,
    private readonly inboxGateway: InboxGateway,
    private readonly redisService: RedisService,
    private readonly botSessionService: BotSessionService,
    private readonly logger: PinoLogger,
    @Optional() private readonly outboundThrottle?: OutboundThrottleService,
  ) {
    this.logger.setContext(FollowUpSchedulerService.name);
  }

  async onModuleDestroy(): Promise<void> {
    this.shuttingDown = true;
    if (this.activeRunPromise) {
      await Promise.race([
        this.activeRunPromise.catch(() => undefined),
        new Promise((resolve) => setTimeout(resolve, 10_000)),
      ]);
    }
  }

  @Cron(CronExpression.EVERY_MINUTE)
  async processDueFollowUps(): Promise<void> {
    if (this.shuttingDown || this.activeRunPromise) return;
    const task = this.runDueFollowUpsCycle().finally(() => {
      this.activeRunPromise = null;
    });
    this.activeRunPromise = task;
    await task;
  }

  private async runDueFollowUpsCycle(): Promise<void> {
    const lockToken = randomUUID();
    try {
      const acquired = await this.redisService.client.set(
        CRON_LOCK_KEY,
        lockToken,
        'EX',
        55,
        'NX',
      );
      if (acquired !== 'OK') {
        return;
      }
    } catch {
      // Fail-open bila Redis sementara bermasalah; DB SKIP LOCKED menjaga atomicity
    }

    try {
      // Bersihkan bot_sessions kedaluwarsa via fungsi SECURITY DEFINER (aman terhadap RLS)
      const expiredSessions = await this.botSessionService.expireStaleSessions();
      if (expiredSessions > 0) {
        this.logger.info({ expiredSessions }, 'Expired stale bot sessions');
      }

      const activeTenants = await this.databaseService.db
        .select({
          id: tenants.id,
          timezone: tenants.timezone,
          businessHours: tenants.businessHours,
          quotas: tenants.quotas,
        })
        .from(tenants)
        .where(eq(tenants.isActive, true));

      const now = new Date();
      const staleCutoff = new Date(now.getTime() - 5 * 60_000);

      for (const tenant of activeTenants) {
        if (this.shuttingDown) break;
        const tz = tenant.timezone || 'Asia/Jakarta';
        const bh = (tenant.businessHours ?? {}) as {
          startHour?: number;
          endHour?: number;
          workDays?: number[];
        };
        const startHour = bh.startHour ?? 8;
        const endHour = bh.endHour ?? 20;
        const workDays = Array.isArray(bh.workDays) ? bh.workDays : undefined;
        const isOutsideBusinessHours = !isWithinBusinessHours(now, tz, startHour, endHour, workDays);
        const nextAllowed = isOutsideBusinessHours
          ? adjustToBusinessHours(now, tz, startHour, endHour, workDays)
          : now;
        const quotas = (tenant.quotas as unknown as Record<string, unknown> | undefined) ?? {};

        // 1. Recover follow-ups stuck in 'processing' after a container restart/crash
        await this.databaseService.runInTenantTransaction(tenant.id, async (tx) => {
          await tx
            .update(conversations)
            .set({ followUpStatus: 'pending', updatedAt: now })
            .where(
              and(
                eq(conversations.followUpStatus, 'processing'),
                lte(conversations.updatedAt, staleCutoff),
              ),
            );
        });

        // 2. Atomically claim due follow-ups with FOR UPDATE SKIP LOCKED (short transaction!)
        const claimed = await this.databaseService.runInTenantTransaction(tenant.id, async (tx) => {
          const rows = await tx.execute(sql`
            WITH picked AS (
              SELECT c.id
              FROM conversations c
              WHERE c.follow_up_status = 'pending'
                AND c.follow_up_due_at <= ${now}
                AND c.active_handler <> ${ActiveHandler.HUMAN}
              ORDER BY c.follow_up_due_at ASC
              LIMIT 20
              FOR UPDATE SKIP LOCKED
            )
            UPDATE conversations c
            SET follow_up_status = 'processing',
                updated_at = ${now}
            FROM picked
            WHERE c.id = picked.id
            RETURNING c.id
          `);
          const ids = (rows.rows as Array<{ id: string }>).map((r) => r.id);
          if (!ids.length) return [];

          return tx
            .select({
              id: conversations.id,
              contactId: conversations.contactId,
              channelId: conversations.channelId,
              activeHandler: conversations.activeHandler,
              buyingIntentTopic: conversations.buyingIntentTopic,
              followUpDueAt: conversations.followUpDueAt,
              contactName: contacts.name,
              contactPhone: contacts.phone,
              contactIsActive: contacts.isActive,
              contactDeletedAt: contacts.deletedAt,
              contactOptIn: contacts.optInBroadcast,
              contactOptOutAt: contacts.optOutAt,
              contactTags: contacts.tags,
            })
            .from(conversations)
            .innerJoin(contacts, eq(conversations.contactId, contacts.id))
            .where(sql`${conversations.id} = ANY(${sql.param(ids)}::uuid[])`);
        });

        // 3. Process claimed follow-ups outside DB transaction (safe for LLM/WA latency)
        for (const conv of claimed) {
          if (this.shuttingDown) {
            // Release back to pending so next worker picks it up cleanly
            await this.databaseService.runInTenantTransaction(tenant.id, async (tx) => {
              await tx
                .update(conversations)
                .set({ followUpStatus: 'pending', updatedAt: new Date() })
                .where(eq(conversations.id, conv.id));
            });
            continue;
          }

          // Compliance guard: Opt-Out / Inactive / Blacklist
          const blocked = this.outboundThrottle
            ? this.outboundThrottle.isContactBlockedForOutbound({
                isActive: conv.contactIsActive,
                deletedAt: conv.contactDeletedAt,
                optInBroadcast: conv.contactOptIn,
                optOutAt: conv.contactOptOutAt,
                tags: conv.contactTags,
              })
            : {
                blocked:
                  !conv.contactIsActive ||
                  conv.contactDeletedAt !== null ||
                  !conv.contactOptIn ||
                  conv.contactOptOutAt !== null,
              };

          if (blocked.blocked) {
            await this.databaseService.runInTenantTransaction(tenant.id, async (tx) => {
              await tx
                .update(conversations)
                .set({ followUpStatus: 'cancelled', followUpDueAt: null, updatedAt: new Date() })
                .where(eq(conversations.id, conv.id));
            });
            continue;
          }

          // Quiet Hours / Business Hours Window
          if (isOutsideBusinessHours) {
            await this.databaseService.runInTenantTransaction(tenant.id, async (tx) => {
              await tx
                .update(conversations)
                .set({
                  followUpStatus: 'pending',
                  followUpDueAt: nextAllowed,
                  updatedAt: new Date(),
                })
                .where(eq(conversations.id, conv.id));
            });
            continue;
          }

          // Centralized Anti-Ban Throttle
          if (this.outboundThrottle && conv.channelId) {
            const [chRow] = await this.databaseService.runInTenantTransaction(tenant.id, async (tx) =>
              tx.select().from(waChannels).where(eq(waChannels.id, conv.channelId)).limit(1),
            );
            if (chRow) {
              const slot = await this.outboundThrottle.reserveChannelSlot({
                tenantId: tenant.id,
                channelId: chRow.id,
                engineType: chRow.engineType,
                warmupDailyLimit: chRow.warmupDailyLimit,
                delayConfig: chRow.delayConfig,
                contactId: conv.contactId,
                contactCapPer5Min: 3,
              });
              if (!slot.allowed || slot.waitMs > 1_500) {
                const deferAt = slot.quotaExceeded
                  ? adjustToBusinessHours(new Date(Date.now() + 24 * 60 * 60_000), tz, startHour, endHour, workDays)
                  : slot.nextSlotAt;
                await this.databaseService.runInTenantTransaction(tenant.id, async (tx) => {
                  await tx
                    .update(conversations)
                    .set({
                      followUpStatus: 'pending',
                      followUpDueAt: deferAt,
                      updatedAt: new Date(),
                    })
                    .where(eq(conversations.id, conv.id));
                });
                continue;
              }
            }
          }

          const customerName = conv.contactName ? `kak ${conv.contactName}` : 'kak';
          const topic = conv.buyingIntentTopic || 'produk yang tadi ditanyakan';
          let followUpText = `Halo ${customerName}, izin follow-up sebentar ya. Tadi kakak sempat menanyakan soal "${topic}". Apakah jadi kami bantu siapkan atau ada detail lain yang ingin ditanyakan?`;

          try {
            const llm = await this.llmAdapter.generate({
              tenantId: tenant.id,
              modelName: 'gemini-3.5-flash-lite',
              systemPrompt:
                'Anda adalah staf CS/Sales yang sangat ramah dan manusiawi. Buat 1 pesan follow-up singkat (maksimal 2-3 kalimat) yang hangat, tidak memaksa, dan menanyakan kelanjutan minat transaksi pelanggan.',
              userMessage: `Nama pelanggan: ${customerName}. Topik terakhir yang diminati: "${topic}".`,
            });
            if (llm.text) {
              followUpText = llm.text;
            }
          } catch {
            // Keep natural Indonesian template fallback
          }

          const dueStamp = conv.followUpDueAt ? conv.followUpDueAt.toISOString() : 'nodue';
          try {
            const sent = await this.channelRouter.sendMessage({
              tenantId: tenant.id,
              purpose: RoutingPurpose.SALES_CONVERSATION,
              recipientPhone: conv.contactPhone,
              preferredChannelId: conv.channelId,
              text: followUpText,
              idempotencyKey: `conv_fu:${conv.id}:${dueStamp}`,
            });

            if (this.outboundThrottle && sent?.channel?.id) {
              await this.outboundThrottle.recordChannelSend(
                tenant.id,
                sent.channel.id,
                conv.contactId,
              );
            }

            const savedMsg = await this.databaseService.runInTenantTransaction(
              tenant.id,
              async (tx) => {
                const [msg] = await tx
                  .insert(messages)
                  .values({
                    tenantId: tenant.id,
                    conversationId: conv.id,
                    channelId: conv.channelId,
                    direction: MessageDirection.OUTBOUND,
                    senderType: conv.activeHandler,
                    content: followUpText,
                  })
                  .returning();

                await tx
                  .update(conversations)
                  .set({
                    followUpStatus: 'sent',
                    lastMessageAt: new Date(),
                    updatedAt: new Date(),
                  })
                  .where(eq(conversations.id, conv.id));

                return msg;
              },
            );

            this.inboxGateway.emitToTenant(tenant.id, 'message:new', {
              conversationId: conv.id,
              message: savedMsg,
            });

            this.logger.info(
              { tenantId: tenant.id, conversationId: conv.id },
              'Sent automated human-like buying-intent follow-up',
            );
          } catch (sendErr) {
            await this.databaseService.runInTenantTransaction(tenant.id, async (tx) => {
              await tx
                .update(conversations)
                .set({
                  followUpStatus: 'failed',
                  updatedAt: new Date(),
                })
                .where(eq(conversations.id, conv.id));
            });
            this.logger.warn(
              {
                tenantId: tenant.id,
                conversationId: conv.id,
                error: sendErr instanceof Error ? sendErr.message : 'send_failed',
              },
              'Failed to send automated follow-up; marked failed (no fake inbox message saved)',
            );
          }
        }

        await this.autoResumeIdleHumanConversations(tenant.id, quotas, now);

        if (!isOutsideBusinessHours) {
          await this.processEscalationSlaReminders(
            tenant.id,
            quotas.escalationWaPhone,
            now.getTime(),
          );
        }
      }
    } finally {
      await this.redisService.client
        .eval(RELEASE_LOCK_LUA, 1, CRON_LOCK_KEY, lockToken)
        .catch(() => null);
    }
  }

  private async autoResumeIdleHumanConversations(
    tenantId: string,
    quotas: Record<string, unknown>,
    now: Date,
  ): Promise<void> {
    if (quotas.autoResumeEnabled === false) return;

    const rawIdleHours = Number(quotas.autoResumeIdleHours ?? 24);
    const idleHours = Number.isFinite(rawIdleHours)
      ? Math.min(Math.max(rawIdleHours, 1), 168)
      : 24;
    const rawAgentHours = Number(quotas.autoResumeAgentLastReplyHours ?? 6);
    const agentLastReplyHours = Number.isFinite(rawAgentHours)
      ? Math.min(Math.max(rawAgentHours, 1), Math.min(idleHours, 72))
      : Math.min(6, idleHours);

    const candidateCutoff = new Date(now.getTime() - agentLastReplyHours * 3600_000);
    const generalCutoffMs = now.getTime() - idleHours * 3600_000;
    const agentCutoffMs = now.getTime() - agentLastReplyHours * 3600_000;

    const resumedList: Array<{ id: string; contactId: string; phone: string }> = [];

    await this.databaseService.runInTenantTransaction(tenantId, async (tx) => {
      const candidates = await tx
        .select({
          id: conversations.id,
          contactId: conversations.contactId,
          contactPhone: contacts.phone,
          lastMessageAt: conversations.lastMessageAt,
          ticketStatus: conversations.ticketStatus,
          internalNotes: conversations.internalNotes,
        })
        .from(conversations)
        .innerJoin(contacts, eq(conversations.contactId, contacts.id))
        .where(
          and(
            eq(conversations.activeHandler, ActiveHandler.HUMAN),
            ne(conversations.ticketStatus, 'resolved'),
            ne(conversations.ticketStatus, 'snoozed'),
            lte(conversations.lastMessageAt, candidateCutoff),
          ),
        )
        .limit(20);

      for (const conv of candidates) {
        const lastActivityMs = conv.lastMessageAt?.getTime() ?? 0;
        if (!lastActivityMs) continue;

        const [lastMsg] = await tx
          .select({
            direction: messages.direction,
            senderType: messages.senderType,
            createdAt: messages.createdAt,
          })
          .from(messages)
          .where(eq(messages.conversationId, conv.id))
          .orderBy(desc(messages.createdAt))
          .limit(1);

        const lastMsgMs = lastMsg?.createdAt?.getTime() ?? lastActivityMs;
        const lastFromHumanAgent =
          lastMsg?.direction === MessageDirection.OUTBOUND &&
          lastMsg?.senderType === ActiveHandler.HUMAN;

        // Jangan menyerobot tiket Open yang masih menunggu balasan agen sebelum idleHours (default 24j)
        const shouldResume = lastFromHumanAgent
          ? lastMsgMs <= agentCutoffMs
          : lastMsgMs <= generalCutoffMs;

        if (!shouldResume) continue;

        const nextNotes = Array.isArray(conv.internalNotes) ? [...conv.internalNotes] : [];
        nextNotes.push({
          id: `ar_${randomUUID().slice(0, 8)}`,
          authorName: 'Sistem Auto-Resume',
          text: lastFromHumanAgent
            ? `Bot diaktifkan kembali otomatis karena pelanggan tidak membalas > ${agentLastReplyHours} jam setelah balasan terakhir agen.`
            : `Bot diaktifkan kembali otomatis karena percakapan idle > ${idleHours} jam.`,
          createdAt: now.toISOString(),
        });

        await tx
          .update(conversations)
          .set({
            activeHandler: ActiveHandler.BOT_CS,
            handoverReason: null,
            internalNotes: nextNotes.slice(-50),
            updatedAt: now,
          })
          .where(eq(conversations.id, conv.id));

        resumedList.push({ id: conv.id, contactId: conv.contactId, phone: conv.contactPhone });
      }
    });

    for (const item of resumedList) {
      await Promise.all([
        this.redisService.client
          .set(`conv_handler:${tenantId}:${item.id}`, ActiveHandler.BOT_CS, 'EX', 86400)
          .catch(() => null),
        this.redisService.client
          .del(`conv_handler:${tenantId}:${item.phone}`)
          .catch(() => null),
        this.redisService.client
          .del(`bot_sess:${tenantId}:${item.id}`)
          .catch(() => null),
        this.redisService.client
          .del(`wa_flow_state:${tenantId}:${item.contactId}`)
          .catch(() => null),
      ]);
      this.inboxGateway.emitToTenant(tenantId, 'conversation:updated', {
        conversationId: item.id,
        activeHandler: ActiveHandler.BOT_CS,
        handoverReason: null,
      });
    }

    if (resumedList.length > 0) {
      this.logger.info(
        { tenantId, count: resumedList.length },
        'Auto-resumed bot on idle human conversations',
      );
    }
  }

  private async processEscalationSlaReminders(
    tenantId: string,
    backupEscalationPhoneRaw: unknown,
    nowMs: number,
  ): Promise<void> {
    const zsetKey = `handover_sla_zset:${tenantId}`;
    const dueConvIds = await this.redisService.client.zrangebyscore(zsetKey, 0, nowMs, 'LIMIT', 0, 20);
    if (!dueConvIds.length) return;

    const backupPhone =
      typeof backupEscalationPhoneRaw === 'string'
        ? backupEscalationPhoneRaw.replace(/\D/g, '').replace(/^0/, '62')
        : '';

    for (const convId of dueConvIds) {
      await this.redisService.client.zrem(zsetKey, convId);
      const metaKey = `handover_sla_meta:${tenantId}:${convId}`;
      const rawMeta = await this.redisService.client.get(metaKey);
      await this.redisService.client.del(metaKey);
      if (!rawMeta) continue;

      let meta: {
        phone: string;
        channelId: string;
        picPhone: string;
        reason: string;
        ticketCode: string;
      };
      try {
        meta = JSON.parse(rawMeta);
      } catch {
        continue;
      }

      const convRow = await this.databaseService.runInTenantTransaction(tenantId, async (tx) => {
        const [row] = await tx
          .select({
            activeHandler: conversations.activeHandler,
            ticketStatus: conversations.ticketStatus,
          })
          .from(conversations)
          .where(eq(conversations.id, convId))
          .limit(1);
        return row;
      });

      if (
        !convRow ||
        convRow.activeHandler !== ActiveHandler.HUMAN ||
        convRow.ticketStatus === 'resolved'
      ) {
        continue;
      }

      const targets = Array.from(
        new Set([meta.picPhone, backupPhone].filter((p) => Boolean(p && p.length >= 8))),
      );

      for (const targetPhone of targets) {
        try {
          await this.channelRouter.sendMessage({
            tenantId,
            purpose: RoutingPurpose.CS_SUPPORT,
            recipientPhone: targetPhone,
            preferredChannelId: meta.channelId,
            text:
              `*Pengingat SLA Eskalasi (15 Menit Belum Direspons)*\n\n` +
              `• Kode Tiket: *#${meta.ticketCode}*\n` +
              `• Pelanggan: ${meta.phone}\n` +
              `• Alasan: ${meta.reason}\n\n` +
              `Silakan balas pesan ini (awali *#${meta.ticketCode}*) atau buka *Live Chat / Inbox* -> tab *"Jawab via Bot"*.`,
          });
        } catch {
          // Non-fatal
        }
      }
    }
  }
}
