import { Injectable } from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';
import { and, eq, lte, ne } from 'drizzle-orm';
import { PinoLogger } from 'nestjs-pino';
import { ActiveHandler, MessageDirection, RoutingPurpose } from '@crm/shared';
import { DatabaseService } from '../../database/database.service';
import { contacts, conversations, messages, tenants } from '../../database/schema';
import { InboxGateway } from '../inbox/inbox.gateway';
import { ChannelRouterService } from '../messaging/channel-router.service';
import { adjustToBusinessHours } from './business-hours.util';
import { LlmProviderAdapter } from './llm-provider.adapter';

@Injectable()
export class FollowUpSchedulerService {
  constructor(
    private readonly databaseService: DatabaseService,
    private readonly channelRouter: ChannelRouterService,
    private readonly llmAdapter: LlmProviderAdapter,
    private readonly inboxGateway: InboxGateway,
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
    }
  }
}
