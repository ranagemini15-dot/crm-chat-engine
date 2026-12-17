import {
  Body,
  Controller,
  Get,
  NotFoundException,
  Param,
  Post,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import { IsOptional, IsString } from 'class-validator';
import { asc, desc, eq } from 'drizzle-orm';
import { ActiveHandler, MessageDirection, RoutingPurpose } from '@crm/shared';
import { DatabaseService } from '../../database/database.service';
import { contacts, conversations, messages, waChannels } from '../../database/schema';
import { HandoverService } from '../ai-bots/handover.service';
import { type AuthenticatedRequest, JwtAuthGuard } from '../auth/jwt-auth.guard';
import { ChannelRouterService } from '../messaging/channel-router.service';
import { InboxGateway } from './inbox.gateway';

class SendAgentMessageDto {
  @IsString()
  text!: string;
}

class ReturnToBotDto {
  @IsOptional()
  @IsString()
  botRole?: ActiveHandler;
}

@Controller('inbox')
@UseGuards(JwtAuthGuard)
export class InboxController {
  constructor(
    private readonly databaseService: DatabaseService,
    private readonly channelRouter: ChannelRouterService,
    private readonly handoverService: HandoverService,
    private readonly inboxGateway: InboxGateway,
  ) {}

  @Get('conversations')
  async listConversations(
    @Req() req: AuthenticatedRequest,
    @Query('filter') filter?: string,
  ) {
    const tenantId = req.tenantId!;

    return this.databaseService.runInTenantTransaction(tenantId, async (tx) => {
      const rows = await tx
        .select({
          id: conversations.id,
          contactId: conversations.contactId,
          contactName: contacts.name,
          contactPhone: contacts.phone,
          contactTags: contacts.tags,
          leadScore: contacts.leadScore,
          optInBroadcast: contacts.optInBroadcast,
          channelId: conversations.channelId,
          channelName: waChannels.name,
          activeHandler: conversations.activeHandler,
          handoverReason: conversations.handoverReason,
          unreadCount: conversations.unreadCount,
          status: conversations.status,
          lastMessageAt: conversations.lastMessageAt,
        })
        .from(conversations)
        .innerJoin(contacts, eq(conversations.contactId, contacts.id))
        .innerJoin(waChannels, eq(conversations.channelId, waChannels.id))
        .orderBy(desc(conversations.lastMessageAt));

      if (filter === 'handover') {
        return rows.filter((r) => r.activeHandler === ActiveHandler.HUMAN);
      }
      if (filter === 'ai') {
        return rows.filter((r) => r.activeHandler !== ActiveHandler.HUMAN && r.status === 'open');
      }
      if (filter === 'closed') {
        return rows.filter((r) => r.status === 'closed');
      }
      return rows;
    });
  }

  @Get('conversations/:id/messages')
  async getMessages(@Req() req: AuthenticatedRequest, @Param('id') id: string) {
    const tenantId = req.tenantId!;

    return this.databaseService.runInTenantTransaction(tenantId, async (tx) => {
      await tx
        .update(conversations)
        .set({ unreadCount: 0 })
        .where(eq(conversations.id, id));

      return tx
        .select()
        .from(messages)
        .where(eq(messages.conversationId, id))
        .orderBy(asc(messages.createdAt));
    });
  }

  @Post('conversations/:id/messages')
  async sendMessage(
    @Req() req: AuthenticatedRequest,
    @Param('id') id: string,
    @Body() dto: SendAgentMessageDto,
  ) {
    const tenantId = req.tenantId!;

    const conv = await this.databaseService.runInTenantTransaction(tenantId, async (tx) => {
      const [row] = await tx
        .select({
          id: conversations.id,
          channelId: conversations.channelId,
          phone: contacts.phone,
        })
        .from(conversations)
        .innerJoin(contacts, eq(conversations.contactId, contacts.id))
        .where(eq(conversations.id, id))
        .limit(1);
      return row;
    });

    if (!conv) {
      throw new NotFoundException('Percakapan tidak ditemukan.');
    }

    await this.channelRouter.sendMessage({
      tenantId,
      purpose: RoutingPurpose.CS_SUPPORT,
      recipientPhone: conv.phone,
      preferredChannelId: conv.channelId,
      text: dto.text,
    });

    const saved = await this.databaseService.runInTenantTransaction(tenantId, async (tx) => {
      const [msg] = await tx
        .insert(messages)
        .values({
          tenantId,
          conversationId: conv.id,
          channelId: conv.channelId,
          direction: MessageDirection.OUTBOUND,
          senderType: ActiveHandler.HUMAN,
          content: dto.text,
        })
        .returning();

      await tx
        .update(conversations)
        .set({ lastMessageAt: new Date(), updatedAt: new Date() })
        .where(eq(conversations.id, conv.id));

      return msg;
    });

    this.inboxGateway.emitToTenant(tenantId, 'message:new', {
      conversationId: conv.id,
      message: saved,
    });

    return saved;
  }

  @Post('conversations/:id/takeover')
  takeover(@Req() req: AuthenticatedRequest, @Param('id') id: string) {
    return this.handoverService.takeover(req.tenantId!, id);
  }

  @Post('conversations/:id/return-to-bot')
  returnToBot(
    @Req() req: AuthenticatedRequest,
    @Param('id') id: string,
    @Body() dto: ReturnToBotDto,
  ) {
    return this.handoverService.returnToBot(
      req.tenantId!,
      id,
      dto.botRole ?? ActiveHandler.BOT_CS,
    );
  }
}
