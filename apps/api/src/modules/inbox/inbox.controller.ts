import { randomUUID } from 'crypto';
import * as fs from 'fs';
import * as path from 'path';
import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  NotFoundException,
  Param,
  Patch,
  Post,
  Query,
  Req,
  Res,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { IsIn, IsOptional, IsString } from 'class-validator';
import { asc, desc, eq } from 'drizzle-orm';
import type { Response } from 'express';
import { ActiveHandler, MessageDirection, RoutingPurpose } from '@crm/shared';
import { DatabaseService } from '../../database/database.service';
import {
  contacts,
  conversations,
  knowledgeChunks,
  messages,
  omnichannelConnectors,
  tenants,
  users,
  waChannels,
} from '../../database/schema';
import { BotOrchestratorService } from '../ai-bots/bot-orchestrator.service';
import { HandoverService } from '../ai-bots/handover.service';
import { type AuthenticatedRequest, JwtAuthGuard } from '../auth/jwt-auth.guard';
import { EmbeddingService } from '../knowledge/embedding.service';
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

class UpdateTicketDto {
  @IsOptional()
  @IsIn(['open', 'pending', 'resolved'])
  ticketStatus?: 'open' | 'pending' | 'resolved';

  @IsOptional()
  @IsString()
  assignedAgentId?: string | null;
}

class AddInternalNoteDto {
  @IsString()
  text!: string;
}

class RelayViaBotDto {
  @IsString()
  text!: string;

  @IsOptional()
  @IsString()
  botRole?: ActiveHandler;
}

class CreateQuickReplyDto {
  @IsString()
  shortcut!: string;

  @IsString()
  title!: string;

  @IsString()
  text!: string;
}

@Controller('inbox')
@UseGuards(JwtAuthGuard)
export class InboxController {
  constructor(
    private readonly databaseService: DatabaseService,
    private readonly channelRouter: ChannelRouterService,
    private readonly handoverService: HandoverService,
    private readonly botOrchestrator: BotOrchestratorService,
    private readonly embeddingService: EmbeddingService,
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
          contactMetadata: contacts.metadata,
          leadScore: contacts.leadScore,
          optInBroadcast: contacts.optInBroadcast,
          followUpStatus: conversations.followUpStatus,
          followUpDueAt: conversations.followUpDueAt,
          channelId: conversations.channelId,
          channelName: waChannels.name,
          activeHandler: conversations.activeHandler,
          handoverReason: conversations.handoverReason,
          assignedAgentId: conversations.assignedAgentId,
          assignedAgentName: users.fullName,
          ticketStatus: conversations.ticketStatus,
          internalNotes: conversations.internalNotes,
          unreadCount: conversations.unreadCount,
          status: conversations.status,
          lastMessageAt: conversations.lastMessageAt,
        })
        .from(conversations)
        .innerJoin(contacts, eq(conversations.contactId, contacts.id))
        .innerJoin(waChannels, eq(conversations.channelId, waChannels.id))
        .leftJoin(users, eq(conversations.assignedAgentId, users.id))
        .orderBy(desc(conversations.lastMessageAt));

      if (filter === 'handover') {
        return rows.filter((r) => r.activeHandler === ActiveHandler.HUMAN);
      }
      if (filter === 'ai') {
        return rows.filter((r) => r.activeHandler !== ActiveHandler.HUMAN && r.status === 'open');
      }
      if (filter === 'closed') {
        return rows.filter((r) => r.status === 'closed' || r.ticketStatus === 'resolved');
      }
      return rows;
    });
  }

  @Patch('conversations/:id/ticket')
  async updateTicket(
    @Req() req: AuthenticatedRequest,
    @Param('id') id: string,
    @Body() dto: UpdateTicketDto,
  ) {
    return this.databaseService.runInTenantTransaction(req.tenantId!, async (tx) => {
      const [existing] = await tx
        .select()
        .from(conversations)
        .where(eq(conversations.id, id))
        .limit(1);
      if (!existing) {
        throw new NotFoundException('Percakapan tidak ditemukan.');
      }

      const [updated] = await tx
        .update(conversations)
        .set({
          ticketStatus: dto.ticketStatus ?? existing.ticketStatus,
          status: dto.ticketStatus === 'resolved' ? 'closed' : 'open',
          assignedAgentId:
            dto.assignedAgentId !== undefined ? dto.assignedAgentId || null : existing.assignedAgentId,
          updatedAt: new Date(),
        })
        .where(eq(conversations.id, id))
        .returning({
          id: conversations.id,
          ticketStatus: conversations.ticketStatus,
          assignedAgentId: conversations.assignedAgentId,
        });
      return updated;
    });
  }

  @Post('conversations/:id/notes')
  async addInternalNote(
    @Req() req: AuthenticatedRequest,
    @Param('id') id: string,
    @Body() dto: AddInternalNoteDto,
  ) {
    return this.databaseService.runInTenantTransaction(req.tenantId!, async (tx) => {
      const [existing] = await tx
        .select({ id: conversations.id, internalNotes: conversations.internalNotes })
        .from(conversations)
        .where(eq(conversations.id, id))
        .limit(1);
      if (!existing) {
        throw new NotFoundException('Percakapan tidak ditemukan.');
      }

      const note = {
        id: randomUUID(),
        authorName: req.user?.email ?? 'Admin',
        text: dto.text.trim(),
        createdAt: new Date().toISOString(),
      };
      const nextNotes = [...(existing.internalNotes ?? []), note];

      await tx
        .update(conversations)
        .set({ internalNotes: nextNotes, updatedAt: new Date() })
        .where(eq(conversations.id, id));

      return { note, internalNotes: nextNotes };
    });
  }

  @Get('quick-replies')
  async listQuickReplies(@Req() req: AuthenticatedRequest) {
    const tenantId = req.tenantId!;
    const [tenant] = await this.databaseService.db
      .select({ quickReplies: tenants.quickReplies })
      .from(tenants)
      .where(eq(tenants.id, tenantId))
      .limit(1);

    let list = tenant?.quickReplies ?? [];
    if (list.length === 0) {
      list = [
        {
          id: randomUUID(),
          shortcut: '/salam',
          title: 'Salam Pembuka',
          text: 'Waalaikumsalam kak! Ada yang bisa kami bantu hari ini? 😊',
        },
        {
          id: randomUUID(),
          shortcut: '/rekening',
          title: 'Info Rekening',
          text: 'Untuk pembayaran bisa transfer ke BCA 1234567890 a.n. PT Toko Anda ya kak. Mohon kirim bukti transfer setelahnya 🙏',
        },
        {
          id: randomUUID(),
          shortcut: '/ongkir',
          title: 'Cek Ongkir',
          text: 'Boleh info kecamatan & kota tujuan pengiriman agar kami hitungkan ongkir terhematnya ya kak?',
        },
      ];
      await this.databaseService.db
        .update(tenants)
        .set({ quickReplies: list, updatedAt: new Date() })
        .where(eq(tenants.id, tenantId));
    }
    return list;
  }

  @Post('quick-replies')
  async addQuickReply(@Req() req: AuthenticatedRequest, @Body() dto: CreateQuickReplyDto) {
    const tenantId = req.tenantId!;
    const [tenant] = await this.databaseService.db
      .select({ quickReplies: tenants.quickReplies })
      .from(tenants)
      .where(eq(tenants.id, tenantId))
      .limit(1);

    const shortcut = dto.shortcut.trim().startsWith('/')
      ? dto.shortcut.trim()
      : `/${dto.shortcut.trim()}`;
    const nextList = [
      ...(tenant?.quickReplies ?? []),
      {
        id: randomUUID(),
        shortcut,
        title: dto.title.trim(),
        text: dto.text.trim(),
      },
    ];

    await this.databaseService.db
      .update(tenants)
      .set({ quickReplies: nextList, updatedAt: new Date() })
      .where(eq(tenants.id, tenantId));
    return nextList;
  }

  @Delete('quick-replies/:id')
  async deleteQuickReply(@Req() req: AuthenticatedRequest, @Param('id') id: string) {
    const tenantId = req.tenantId!;
    const [tenant] = await this.databaseService.db
      .select({ quickReplies: tenants.quickReplies })
      .from(tenants)
      .where(eq(tenants.id, tenantId))
      .limit(1);

    const nextList = (tenant?.quickReplies ?? []).filter((q) => q.id !== id);
    await this.databaseService.db
      .update(tenants)
      .set({ quickReplies: nextList, updatedAt: new Date() })
      .where(eq(tenants.id, tenantId));
    return nextList;
  }

  @Post('conversations/:id/messages-media')
  @UseInterceptors(
    FileInterceptor('file', {
      limits: { fileSize: 15 * 1024 * 1024 },
    }),
  )
  async sendMediaMessage(
    @Req() req: AuthenticatedRequest,
    @Param('id') id: string,
    @UploadedFile() file: Express.Multer.File | undefined,
    @Body('caption') caption?: string,
  ) {
    if (!file) {
      throw new BadRequestException('File gambar atau dokumen wajib dipilih.');
    }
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

    const safeName = `${randomUUID()}-${file.originalname.replace(/[^a-zA-Z0-9._-]/g, '_')}`;
    const dir = path.resolve(process.cwd(), 'uploads', 'inbox-media', tenantId);
    fs.mkdirSync(dir, { recursive: true });
    const fullPath = path.join(dir, safeName);
    fs.writeFileSync(fullPath, file.buffer);

    const cleanCaption = caption?.trim() || file.originalname;

    try {
      await this.channelRouter.sendMessage({
        tenantId,
        purpose: RoutingPurpose.CS_SUPPORT,
        recipientPhone: conv.phone,
        preferredChannelId: conv.channelId,
        text: cleanCaption,
        media: {
          base64: file.buffer.toString('base64'),
          mimeType: file.mimetype,
          fileName: file.originalname,
          caption: cleanCaption,
        },
      });
    } catch {
      // Keep saved in inbox even if channel is temporarily offline
    }

    const saved = await this.databaseService.runInTenantTransaction(tenantId, async (tx) => {
      const [msg] = await tx
        .insert(messages)
        .values({
          tenantId,
          conversationId: id,
          channelId: conv.channelId,
          direction: MessageDirection.OUTBOUND,
          senderType: ActiveHandler.HUMAN,
          content: cleanCaption,
          mediaUrl: `/inbox/media/${safeName}`,
        })
        .returning();

      await tx
        .update(conversations)
        .set({ lastMessageAt: new Date(), updatedAt: new Date() })
        .where(eq(conversations.id, id));

      return msg;
    });

    this.inboxGateway.emitToTenant(tenantId, 'message:new', {
      conversationId: id,
      message: saved,
    });
    return saved;
  }

  @Get('media/:fileName')
  async getMediaFile(
    @Req() req: AuthenticatedRequest,
    @Param('fileName') fileName: string,
    @Res() res: Response,
  ) {
    const safeName = path.basename(fileName);
    const fullPath = path.resolve(process.cwd(), 'uploads', 'inbox-media', req.tenantId!, safeName);
    if (!fs.existsSync(fullPath)) {
      throw new NotFoundException('File tidak ditemukan.');
    }
    return res.sendFile(fullPath);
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
          engineType: waChannels.engineType,
          phone: contacts.phone,
        })
        .from(conversations)
        .innerJoin(contacts, eq(conversations.contactId, contacts.id))
        .innerJoin(waChannels, eq(conversations.channelId, waChannels.id))
        .where(eq(conversations.id, id))
        .limit(1);
      return row;
    });

    if (!conv) {
      throw new NotFoundException('Percakapan tidak ditemukan.');
    }

    if (conv.engineType === 'TELEGRAM') {
      const connector = await this.databaseService.runInTenantTransaction(tenantId, async (tx) => {
        const [conn] = await tx
          .select({ config: omnichannelConnectors.config })
          .from(omnichannelConnectors)
          .where(eq(omnichannelConnectors.channelId, conv.channelId))
          .limit(1);
        return conn;
      });
      const botToken = String(connector?.config?.botToken ?? '').trim();
      const chatId = conv.phone.replace(/^tg_/, '');
      if (botToken && chatId) {
        await fetch(`https://api.telegram.org/bot${botToken}/sendMessage`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ chat_id: chatId, text: dto.text }),
        });
      }
    } else if (conv.engineType !== 'WEB_CHAT') {
      await this.channelRouter.sendMessage({
        tenantId,
        purpose: RoutingPurpose.CS_SUPPORT,
        recipientPhone: conv.phone,
        preferredChannelId: conv.channelId,
        text: dto.text,
      });
    }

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

  @Post('conversations/:id/train-bot')
  async trainFromConversation(
    @Req() req: AuthenticatedRequest,
    @Param('id') id: string,
    @Body() dto: ReturnToBotDto,
  ) {
    const tenantId = req.tenantId!;
    const targetBot = dto.botRole && dto.botRole !== ActiveHandler.HUMAN
      ? dto.botRole
      : ActiveHandler.BOT_SALES;

    const msgs = await this.databaseService.runInTenantTransaction(tenantId, async (tx) => {
      return tx
        .select()
        .from(messages)
        .where(eq(messages.conversationId, id))
        .orderBy(asc(messages.createdAt));
    });

    if (msgs.length === 0) {
      throw new NotFoundException('Belum ada pesan di percakapan ini.');
    }

    const transcript = msgs
      .filter((m) => m.content)
      .slice(-10)
      .map((m) => `${m.direction === 'inbound' ? 'Pelanggan' : 'Admin/Bot'}: ${m.content}`)
      .join('\n');

    const content = `Contoh Gaya Jawab Manusiawi:\n${transcript}`;
    const embedding = await this.embeddingService.generateEmbedding(content);

    await this.databaseService.runInTenantTransaction(tenantId, async (tx) => {
      await tx.insert(knowledgeChunks).values({
        tenantId,
        botRole: targetBot,
        sourceName: `Pembelajaran Chat (${new Date().toLocaleDateString('id-ID')})`,
        content,
        embedding,
        metadata: { type: 'chat_example', conversationId: id },
      });
    });

    return { ok: true, botRole: targetBot, message: 'Percakapan berhasil dipelajari oleh Bot!' };
  }

  @Post('conversations/:id/relay-via-bot')
  async relayViaBot(
    @Req() req: AuthenticatedRequest,
    @Param('id') id: string,
    @Body() dto: RelayViaBotDto,
  ) {
    if (!dto.text?.trim()) {
      throw new BadRequestException('Isi keputusan / jawaban untuk diteruskan oleh bot wajib diisi.');
    }

    return this.botOrchestrator.relayManagerAnswerViaBot({
      tenantId: req.tenantId!,
      conversationId: id,
      managerNote: dto.text.trim(),
      managerName: req.user?.email || 'Pengelola',
      botRole: dto.botRole,
    });
  }
}
