import { randomUUID } from 'crypto';
import { Inject, Injectable, NotFoundException, Optional, forwardRef } from '@nestjs/common';
import { and, desc, eq, isNull, ne } from 'drizzle-orm';
import { ActiveHandler, RoutingPurpose } from '@crm/shared';
import { DatabaseService } from '../../database/database.service';
import {
  botConfigs,
  contacts,
  conversations,
  messages,
  tenants,
  users,
} from '../../database/schema';
import { InboxGateway } from '../inbox/inbox.gateway';
import { ChannelRouterService } from '../messaging/channel-router.service';
import { RedisService } from '../redis/redis.service';
import { BotSessionService } from './bot-session.service';
import { WorkflowEngineService } from './workflow-engine.service';

export type HandoverAssignMode = 'round_robin' | 'unassigned' | 'agent' | 'team';

@Injectable()
export class HandoverService {
  constructor(
    private readonly databaseService: DatabaseService,
    private readonly redisService: RedisService,
    private readonly channelRouter: ChannelRouterService,
    private readonly inboxGateway: InboxGateway,
    private readonly botSessionService: BotSessionService,
    @Optional()
    @Inject(forwardRef(() => WorkflowEngineService))
    private readonly workflowEngine?: WorkflowEngineService,
  ) {}

  async requestHandover(params: {
    tenantId: string;
    conversationId: string;
    phone: string;
    channelId: string;
    reason: string;
    notifyCustomer?: boolean;
    botRole?: string;
    contactId?: string | null;
    assignMode?: HandoverAssignMode;
    assignedAgentId?: string | null;
    assignedTeam?: string | null;
    includeContextSummary?: boolean;
    suppressWorkflowEvent?: boolean;
  }): Promise<{ assignedAgentId: string | null; assignedAgentName: string | null }> {
    let assignedAgent: { id: string; fullName: string } | undefined;
    let escalationWaPhone = '';
    let resolvedContactId: string | null = params.contactId ?? null;
    const assignMode: HandoverAssignMode =
      params.assignMode ??
      (params.assignedAgentId ? 'agent' : params.assignedTeam ? 'team' : 'round_robin');

    await this.databaseService.runInTenantTransaction(params.tenantId, async (tx) => {
      const [[convRow], activeAgents, [tenantRow], botRow] = await Promise.all([
        tx
          .select({
            id: conversations.id,
            contactId: conversations.contactId,
            internalNotes: conversations.internalNotes,
          })
          .from(conversations)
          .where(eq(conversations.id, params.conversationId))
          .limit(1),
        tx
          .select({ id: users.id, fullName: users.fullName })
          .from(users)
          .where(
            and(
              eq(users.isActive, true),
              isNull(users.deletedAt),
              ne(users.role, 'super_admin'),
            ),
          ),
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

      if (!resolvedContactId && convRow?.contactId) {
        resolvedContactId = convRow.contactId;
      }

      const botPicPhone = (botRow?.toolsConfig as Record<string, unknown> | undefined)?.picWaPhone;
      const tenantPicPhone = (tenantRow?.quotas as unknown as Record<string, unknown> | undefined)
        ?.escalationWaPhone;
      const rawPicPhone =
        (typeof botPicPhone === 'string' && botPicPhone.trim()) ||
        (typeof tenantPicPhone === 'string' && tenantPicPhone.trim()) ||
        '';
      escalationWaPhone = rawPicPhone.replace(/\D/g, '').replace(/^0/, '62');

      if (assignMode === 'agent' && params.assignedAgentId) {
        assignedAgent = activeAgents.find((a) => a.id === params.assignedAgentId);
      } else if (assignMode === 'round_robin' && activeAgents.length > 0) {
        const rrIdx = await this.redisService.client.incr(`handover_rr:${params.tenantId}`);
        assignedAgent = activeAgents[(rrIdx - 1) % activeAgents.length];
      }

      let nextNotes = Array.isArray(convRow?.internalNotes) ? [...convRow.internalNotes] : [];
      if (params.includeContextSummary !== false) {
        const recent = await tx
          .select({
            direction: messages.direction,
            senderType: messages.senderType,
            content: messages.content,
          })
          .from(messages)
          .where(eq(messages.conversationId, params.conversationId))
          .orderBy(desc(messages.createdAt))
          .limit(6);

        const summaryLines = recent
          .reverse()
          .map((m) => {
            const who =
              m.direction === 'inbound'
                ? 'Pelanggan'
                : m.senderType === ActiveHandler.HUMAN
                  ? 'Agen'
                  : 'Bot';
            const cleanText = String(m.content ?? '')
              .replace(/\s+/g, ' ')
              .trim()
              .slice(0, 140);
            return cleanText ? `- ${who}: ${cleanText}` : '';
          })
          .filter(Boolean);

        const teamTag = params.assignedTeam?.trim()
          ? ` | Tim: ${params.assignedTeam.trim()}`
          : '';
        const modeTag = assignMode === 'unassigned' ? ' | Status: Open (Unassigned)' : '';
        const noteText =
          `[Ringkasan Handover AI] Alasan: ${params.reason}${teamTag}${modeTag}` +
          (summaryLines.length > 0 ? `\n${summaryLines.join('\n')}` : '');

        nextNotes.push({
          id: `ho_${randomUUID().slice(0, 8)}`,
          authorName: 'Sistem AI Handover',
          text: noteText,
          createdAt: new Date().toISOString(),
        });
        if (nextNotes.length > 50) {
          nextNotes = nextNotes.slice(-50);
        }
      }

      const reasonText = params.assignedTeam?.trim()
        ? `${params.reason} (Tim: ${params.assignedTeam.trim()})`
        : params.reason;

      await tx
        .update(conversations)
        .set({
          activeHandler: ActiveHandler.HUMAN,
          handoverReason: reasonText,
          ticketStatus: 'open',
          status: 'open',
          followUpStatus: 'none',
          followUpDueAt: null,
          assignedAgentId:
            assignMode === 'unassigned' || assignMode === 'team'
              ? null
              : assignedAgent
                ? assignedAgent.id
                : null,
          internalNotes: nextNotes,
          updatedAt: new Date(),
        })
        .where(eq(conversations.id, params.conversationId));
    });

    await Promise.all([
      this.redisService.client.set(
        `conv_handler:${params.tenantId}:${params.conversationId}`,
        ActiveHandler.HUMAN,
        'EX',
        86400,
      ),
      this.botSessionService
        .closeSession(params.tenantId, params.conversationId, 'handover', resolvedContactId)
        .catch(() => null),
    ]);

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
      ticketStatus: 'open',
      assignedAgentId:
        assignMode === 'unassigned' || assignMode === 'team' ? null : (assignedAgent?.id ?? null),
      assignedAgentName:
        assignMode === 'unassigned' || assignMode === 'team'
          ? null
          : (assignedAgent?.fullName ?? null),
      assignedTeam: params.assignedTeam ?? null,
    });

    if (escalationWaPhone && escalationWaPhone !== params.phone.replace(/\D/g, '')) {
      const ticketCode = params.conversationId.slice(0, 6).toUpperCase();
      try {
        await Promise.all([
          this.redisService.client.set(
            `pic_latest_escalation:${params.tenantId}:${escalationWaPhone}`,
            params.conversationId,
            'EX',
            86400,
          ),
          this.redisService.client.set(
            `pic_ticket:${params.tenantId}:${ticketCode}`,
            params.conversationId,
            'EX',
            86400,
          ),
          this.redisService.client.set(
            `handover_sla_meta:${params.tenantId}:${params.conversationId}`,
            JSON.stringify({
              phone: params.phone,
              channelId: params.channelId,
              picPhone: escalationWaPhone,
              reason: params.reason,
              ticketCode,
            }),
            'EX',
            7200,
          ),
          this.redisService.client.zadd(
            `handover_sla_zset:${params.tenantId}`,
            Date.now() + 15 * 60 * 1000,
            params.conversationId,
          ),
        ]);
      } catch {
        // Non-fatal
      }

      try {
        await this.channelRouter.sendMessage({
          tenantId: params.tenantId,
          purpose: RoutingPurpose.CS_SUPPORT,
          recipientPhone: escalationWaPhone,
          preferredChannelId: params.channelId,
          text:
            `*Eskalasi Bot Membutuhkan Keputusan Pengelola*\n\n` +
            `• Kode Tiket: *#${ticketCode}*\n` +
            `• Pelanggan: ${params.phone}\n` +
            `• Alasan: ${params.reason}\n\n` +
            `*Cara Balas Cepat:* Balas langsung pesan WA ini dengan keputusan Anda (atau awali *#${ticketCode}* jika ada beberapa antrean) — Bot akan merangkai & mengirimkannya ke pelanggan.\n` +
            `Atau buka *Live Chat / Inbox* -> tab *"Jawab via Bot"*.`,
        });
      } catch {
        // Non-fatal: WA notification to PIC is best-effort
      }
    }

    if (!params.suppressWorkflowEvent && resolvedContactId && this.workflowEngine) {
      void this.workflowEngine
        .handleExitEvent({
          tenantId: params.tenantId,
          contactId: resolvedContactId,
          conversationId: params.conversationId,
          eventType: 'handover',
        })
        .catch(() => undefined);
      void this.workflowEngine.emitEvent({
        tenantId: params.tenantId,
        triggerType: 'ticket_escalated',
        contactId: resolvedContactId,
        conversationId: params.conversationId,
        channelId: params.channelId,
        phone: params.phone,
        triggerPayload: { reason: params.reason, assignMode },
      });
    }

    return {
      assignedAgentId:
        assignMode === 'unassigned' || assignMode === 'team' ? null : (assignedAgent?.id ?? null),
      assignedAgentName:
        assignMode === 'unassigned' || assignMode === 'team'
          ? null
          : (assignedAgent?.fullName ?? null),
    };
  }

  async takeover(
    tenantId: string,
    conversationId: string,
    options?: { agentId?: string | null; reason?: string },
  ) {
    const handoverReason = options?.reason?.trim() || 'Diambil alih manual oleh Admin';

    const conv = await this.databaseService.runInTenantTransaction(tenantId, async (tx) => {
      const [existing] = await tx
        .select({
          id: conversations.id,
          contactId: conversations.contactId,
          phone: contacts.phone,
          assignedAgentId: conversations.assignedAgentId,
          ticketStatus: conversations.ticketStatus,
          status: conversations.status,
          activeHandler: conversations.activeHandler,
        })
        .from(conversations)
        .innerJoin(contacts, eq(conversations.contactId, contacts.id))
        .where(eq(conversations.id, conversationId))
        .limit(1);

      if (!existing) {
        throw new NotFoundException('Percakapan tidak ditemukan.');
      }

      const nextAssignedAgentId =
        existing.assignedAgentId ?? (options?.agentId ? options.agentId : null);

      await tx
        .update(conversations)
        .set({
          activeHandler: ActiveHandler.HUMAN,
          handoverReason,
          ticketStatus: 'open',
          status: 'open',
          followUpStatus: 'none',
          followUpDueAt: null,
          assignedAgentId: nextAssignedAgentId,
          unreadCount: 0,
          updatedAt: new Date(),
        })
        .where(eq(conversations.id, conversationId));

      return { ...existing, nextAssignedAgentId };
    });

    await Promise.all([
      this.redisService.client.set(
        `conv_handler:${tenantId}:${conversationId}`,
        ActiveHandler.HUMAN,
        'EX',
        86400,
      ),
      this.botSessionService
        .closeSession(tenantId, conversationId, 'paused', conv.contactId)
        .catch(() => null),
    ]);

    this.inboxGateway.emitToTenant(tenantId, 'conversation:updated', {
      conversationId,
      activeHandler: ActiveHandler.HUMAN,
      ticketStatus: 'open',
      status: 'open',
      assignedAgentId: conv.nextAssignedAgentId,
      handoverReason,
    });

    if (this.workflowEngine) {
      void this.workflowEngine
        .handleExitEvent({
          tenantId,
          contactId: conv.contactId,
          conversationId,
          eventType: 'handover',
        })
        .catch(() => undefined);
    }

    return {
      conversationId,
      activeHandler: ActiveHandler.HUMAN,
      assignedAgentId: conv.nextAssignedAgentId,
    };
  }

  async returnToBot(tenantId: string, conversationId: string, botRole = ActiveHandler.BOT_CS) {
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
          activeHandler: botRole,
          handoverReason: null,
          updatedAt: new Date(),
        })
        .where(eq(conversations.id, conversationId));

      return existing;
    });

    await Promise.all([
      this.redisService.client.set(
        `conv_handler:${tenantId}:${conversationId}`,
        botRole,
        'EX',
        86400,
      ),
      this.redisService.client
        .del(`conv_handler:${tenantId}:${conv.phone}`)
        .catch(() => null),
      this.redisService.client
        .del(`bot_sess:${tenantId}:${conversationId}`)
        .catch(() => null),
      this.redisService.client
        .del(`wa_flow_state:${tenantId}:${conv.contactId}`)
        .catch(() => null),
      this.redisService.client
        .del(`handover_sla_meta:${tenantId}:${conversationId}`)
        .catch(() => null),
      this.redisService.client
        .zrem(`handover_sla_zset:${tenantId}`, conversationId)
        .catch(() => null),
    ]);

    this.inboxGateway.emitToTenant(tenantId, 'conversation:updated', {
      conversationId,
      activeHandler: botRole,
      handoverReason: null,
    });

    return { conversationId, activeHandler: botRole };
  }
}
