import { Injectable } from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';
import { and, eq, lte, ne } from 'drizzle-orm';
import { PinoLogger } from 'nestjs-pino';
import { ActiveHandler, MessageDirection, RoutingPurpose } from '@crm/shared';
import { DatabaseService } from '../../database/database.service';
import { contacts, conversations, messages, tenants } from '../../database/schema';
import { InboxGateway } from '../inbox/inbox.gateway';
import { ChannelRouterService } from '../messaging/channel-router.service';
import { RedisService } from '../redis/redis.service';
import { adjustToBusinessHours } from './business-hours.util';
import { LlmProviderAdapter } from './llm-provider.adapter';

@Injectable()
export class FollowUpSchedulerService {
  constructor(
    private readonly databaseService: DatabaseService,
    private readonly channelRouter: ChannelRouterService,
    private readonly llmAdapter: LlmProviderAdapter,
    private readonly inboxGateway: InboxGateway,
    private readonly redisService: RedisService,
    private readonly logger: PinoLogger,
  ) {
    this.logger.setContext(FollowUpSchedulerService.name);
  }

  @Cron(CronExpression.EVERY_MINUTE)
  async processDueFollowUps(): Promise<void> {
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

    for (const tenant of activeTenants) {
      const tz = tenant.timezone || 'Asia/Jakarta';
      const startHour = tenant.businessHours?.startHour ?? 8;
      const endHour = tenant.businessHours?.endHour ?? 20;
      const nextAllowed = adjustToBusinessHours(now, tz, startHour, endHour);
      const isOutsideBusinessHours = nextAllowed.getTime() > now.getTime() + 60_000;

      await this.databaseService.runInTenantTransaction(tenant.id, async (tx) => {
        const dueList = await tx
          .select({
            id: conversations.id,
            channelId: conversations.channelId,
            activeHandler: conversations.activeHandler,
            buyingIntentTopic: conversations.buyingIntentTopic,
            contactName: contacts.name,
            contactPhone: contacts.phone,
          })
          .from(conversations)
          .innerJoin(contacts, eq(conversations.contactId, contacts.id))
          .where(
            and(
              eq(conversations.followUpStatus, 'pending'),
              lte(conversations.followUpDueAt, now),
              ne(conversations.activeHandler, ActiveHandler.HUMAN),
            ),
          )
          .limit(20);

        for (const conv of dueList) {
          // Respect rest hours (>= 20:00 or < 08:00): defer to next morning 08:30
          if (isOutsideBusinessHours) {
            await tx
              .update(conversations)
              .set({ followUpDueAt: nextAllowed, updatedAt: new Date() })
              .where(eq(conversations.id, conv.id));
            continue;
          }
          const customerName = conv.contactName ? `kak ${conv.contactName}` : 'kak';
          const topic = conv.buyingIntentTopic || 'produk yang tadi ditanyakan';

          let followUpText = `Halo ${customerName}, izin follow-up sebentar ya 😊 Tadi kakak sempat menanyakan soal "${topic}". Apakah jadi kami bantu siapkan atau ada detail lain yang ingin ditanyakan?`;

          try {
            const llm = await this.llmAdapter.generate({
              tenantId: tenant.id,
              modelName: 'gemini-3.5-flash-lite',
              systemPrompt:
                'Anda adalah staf CS/Sales yang sangat ramah dan manusiawi. Buat 1 pesan follow-up singkat (maksimal 2-3 kalimat) yang hangat, tidak memaksa, dan menanyakan kelanjutan minat transaksi pelanggan.',
              userMessage: `Nama pelanggan: ${customerName}. Topik terakhir yang diminati 4 jam lalu: "${topic}".`,
            });
            if (llm.text) {
              followUpText = llm.text;
            }
          } catch {
            // Keep natural Indonesian template fallback
          }

          try {
            await this.channelRouter.sendMessage({
              tenantId: tenant.id,
              purpose: RoutingPurpose.SALES_CONVERSATION,
              recipientPhone: conv.contactPhone,
              preferredChannelId: conv.channelId,
              text: followUpText,
            });
          } catch {
            // Channel might be offline; still mark processed to avoid loop
          }

          const [savedMsg] = await tx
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

          this.inboxGateway.emitToTenant(tenant.id, 'message:new', {
            conversationId: conv.id,
            message: savedMsg,
          });

          this.logger.info(
            { tenantId: tenant.id, conversationId: conv.id },
            'Sent automated human-like 4h buying-intent follow-up',
          );
        }
      });

      if (!isOutsideBusinessHours) {
        await this.processEscalationSlaReminders(
          tenant.id,
          (tenant.quotas as unknown as Record<string, unknown> | undefined)?.escalationWaPhone,
          now.getTime(),
        );
      }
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
              `⏰ *Pengingat SLA Eskalasi (15 Menit Belum Direspons)*\n\n` +
              `Kode Tiket: *#${meta.ticketCode}*\n` +
              `Pelanggan: ${meta.phone}\n` +
              `Alasan: ${meta.reason}\n\n` +
              `Silakan balas pesan ini (awali *#${meta.ticketCode}*) atau buka *Live Chat / Inbox* -> tab *"Jawab via Bot"*.`,
          });
        } catch {
          // Non-fatal
        }
      }
    }
  }
}
