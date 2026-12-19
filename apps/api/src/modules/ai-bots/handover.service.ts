import { Injectable, NotFoundException } from '@nestjs/common';
import { eq } from 'drizzle-orm';
import { ActiveHandler, RoutingPurpose } from '@crm/shared';
import { DatabaseService } from '../../database/database.service';
import { botConfigs, contacts, conversations, tenants, users } from '../../database/schema';
import { InboxGateway } from '../inbox/inbox.gateway';
import { ChannelRouterService } from '../messaging/channel-router.service';
import { RedisService } from '../redis/redis.service';

@Injectable()
export class HandoverService {
  constructor(
    private readonly databaseService: DatabaseService,
    private readonly redisService: RedisService,
    private readonly channelRouter: ChannelRouterService,
    private readonly inboxGateway: InboxGateway,
  ) {}

  async requestHandover(params: {
    tenantId: string;
    conversationId: string;
    phone: string;
    channelId: string;
    reason: string;
    notifyCustomer?: boolean;
    botRole?: string;
  }): Promise<void> {
    let assignedAgent: { id: string; fullName: string } | undefined;
    let escalationWaPhone = '';

    await this.databaseService.runInTenantTransaction(params.tenantId, async (tx) => {
      const [activeAgents, [tenantRow], botRow] = await Promise.all([
        tx
          .select({ id: users.id, fullName: users.fullName })
          .from(users)
          .where(eq(users.isActive, true)),
        tx
          .select({ quotas: tenants.quotas })
          .from(tenants)
          .where(eq(tenants.id, params.tenantId))
          .limit(1),
        params.botRole
          ? tx
              .select({ toolsConfig: botConfigs.toolsConfig })
              .from(botConfigs)
              .where(eq(botConfigs.botRole, params.botRole))
              .limit(1)
              .then((rows) => rows[0])
          : Promise.resolve(undefined),
      ]);

      const botPicPhone = (botRow?.toolsConfig as Record<string, unknown> | undefined)?.picWaPhone;
      const tenantPicPhone = (tenantRow?.quotas as unknown as Record<string, unknown> | undefined)
        ?.escalationWaPhone;
      const rawPicPhone =
        (typeof botPicPhone === 'string' && botPicPhone.trim()) ||
        (typeof tenantPicPhone === 'string' && tenantPicPhone.trim()) ||
        '';
      escalationWaPhone = rawPicPhone.replace(/\D/g, '').replace(/^0/, '62');

      if (activeAgents.length > 0) {
        const rrIdx = await this.redisService.client.incr(`handover_rr:${params.tenantId}`);
        assignedAgent = activeAgents[(rrIdx - 1) % activeAgents.length];
      }

      await tx
        .update(conversations)
        .set({
          activeHandler: ActiveHandler.HUMAN,
          handoverReason: params.reason,
          ticketStatus: 'open',
          ...(assignedAgent ? { assignedAgentId: assignedAgent.id } : {}),
          updatedAt: new Date(),
        })
        .where(eq(conversations.id, params.conversationId));
    });

    await this.redisService.client.set(
      `conv_handler:${params.tenantId}:${params.phone}`,
      ActiveHandler.HUMAN,
      'EX',
      86400,
    );

    if (params.notifyCustomer !== false) {
      try {
        await this.channelRouter.sendMessage({
          tenantId: params.tenantId,
          purpose: RoutingPurpose.CS_SUPPORT,
          recipientPhone: params.phone,
          preferredChannelId: params.channelId,
          text: 'Mohon tunggu sebentar, percakapan Anda sedang kami sambungkan ke Admin/CS kami.',
        });
      } catch {
        // Channel might be temporarily offline; handover state is still persisted
      }
    }

    this.inboxGateway.emitToTenant(params.tenantId, 'handover:requested', {
      conversationId: params.conversationId,
      phone: params.phone,
      reason: params.reason,
      activeHandler: ActiveHandler.HUMAN,
      assignedAgentId: assignedAgent?.id ?? null,
      assignedAgentName: assignedAgent?.fullName ?? null,
    });

    if (escalationWaPhone && escalationWaPhone !== params.phone.replace(/\D/g, '')) {
      try {
        await this.channelRouter.sendMessage({
          tenantId: params.tenantId,
          purpose: RoutingPurpose.CS_SUPPORT,
          recipientPhone: escalationWaPhone,
          preferredChannelId: params.channelId,
          text:
            `🔔 *Eskalasi Bot Membutuhkan Keputusan Pengelola*\n\n` +
            `Pelanggan: ${params.phone}\n` +
            `Alasan: ${params.reason}\n\n` +
            `Silakan buka *Live Chat / Inbox* lalu pilih tab *"Jawab via Bot"* untuk menuliskan keputusan Anda — Bot akan otomatis merangkai & mengirim jawabannya ke pelanggan.`,
        });
      } catch {
        // Non-fatal: WA notification to PIC is best-effort
      }
    }
  }

  async takeover(tenantId: string, conversationId: string) {
    const conv = await this.databaseService.runInTenantTransaction(tenantId, async (tx) => {
      const [existing] = await tx
        .select({
          id: conversations.id,
          contactId: conversations.contactId,
          phone: contacts.phone,
        })
        .from(conversations)
        .innerJoin(contacts, eq(conversations.contactId, contacts.id))
        .where(eq(conversations.id, conversationId))
        .limit(1);

      if (!existing) {
        throw new NotFoundException('Percakapan tidak ditemukan.');
      }

      await tx
        .update(conversations)
        .set({
          activeHandler: ActiveHandler.HUMAN,
          handoverReason: 'Diambil alih manual oleh Admin',
          unreadCount: 0,
          updatedAt: new Date(),
        })
        .where(eq(conversations.id, conversationId));

      return existing;
    });

    await this.redisService.client.set(
      `conv_handler:${tenantId}:${conv.phone}`,
      ActiveHandler.HUMAN,
      'EX',
      86400,
    );

    return { conversationId, activeHandler: ActiveHandler.HUMAN };
  }

  async returnToBot(tenantId: string, conversationId: string, botRole = ActiveHandler.BOT_CS) {
    const conv = await this.databaseService.runInTenantTransaction(tenantId, async (tx) => {
      const [existing] = await tx
        .select({
          id: conversations.id,
          phone: contacts.phone,
        })
        .from(conversations)
        .innerJoin(contacts, eq(conversations.contactId, contacts.id))
        .where(eq(conversations.id, conversationId))
        .limit(1);

      if (!existing) {
        throw new NotFoundException('Percakapan tidak ditemukan.');
      }

      await tx
        .update(conversations)
        .set({
          activeHandler: botRole,
          handoverReason: null,
          updatedAt: new Date(),
        })
        .where(eq(conversations.id, conversationId));

      return existing;
    });

    await this.redisService.client.set(`conv_handler:${tenantId}:${conv.phone}`, botRole, 'EX', 86400);
    return { conversationId, activeHandler: botRole };
  }
}
