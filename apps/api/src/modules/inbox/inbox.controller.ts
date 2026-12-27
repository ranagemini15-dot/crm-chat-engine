import { randomUUID } from 'crypto';
import * as path from 'path';
import {
  BadGatewayException,
  BadRequestException,
  Body,
  ConflictException,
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
import { IsArray, IsIn, IsInt, IsOptional, IsString, Max, MaxLength, Min } from 'class-validator';
import { and, asc, desc, eq, gt, ilike, or, sql, type SQL } from 'drizzle-orm';
import type { Response } from 'express';
import { ActiveHandler, MessageDirection, RoutingPurpose } from '@crm/shared';
import { DatabaseService } from '../../database/database.service';
import {
  contacts,
  conversations,
  knowledgeChunks,
  messages,
  tenants,
  users,
  waChannels,
} from '../../database/schema';
import { BotOrchestratorService } from '../ai-bots/bot-orchestrator.service';
import { HandoverService } from '../ai-bots/handover.service';
import { type AuthenticatedRequest, JwtAuthGuard } from '../auth/jwt-auth.guard';
import { OmnichannelService } from '../crm/omnichannel.service';
import { EmbeddingService } from '../knowledge/embedding.service';
import { ChannelRouterService } from '../messaging/channel-router.service';
import { RedisService } from '../redis/redis.service';
import { StorageService } from '../storage/storage.service';
import { InboxGateway } from './inbox.gateway';

type MediaCategory = 'image' | 'audio' | 'document';

const IMAGE_MIMES = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/gif']);
const AUDIO_MIMES = new Set([
  'audio/ogg',
  'audio/mpeg',
  'audio/mp4',
  'audio/webm',
  'audio/wav',
  'audio/aac',
]);
const DOCUMENT_MIMES = new Set([
  'application/pdf',
  'application/msword',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.ms-excel',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'text/csv',
  'text/plain',
]);

const MEDIA_SIZE_LIMITS: Record<MediaCategory, number> = {
  image: 5 * 1024 * 1024,
  audio: 10 * 1024 * 1024,
  document: 15 * 1024 * 1024,
};

const IDEM_TTL_SEC = 600;
const IDEM_PENDING_TTL_SEC = 30;
const TEAM_PREFIX = 'team:';

interface CursorPayload {
  ts: string;
  id: string;
}

function encodeCursor(ts: Date | string | null, id: string): string | null {
  if (!ts) return null;
  const iso = ts instanceof Date ? ts.toISOString() : new Date(ts).toISOString();
  if (Number.isNaN(Date.parse(iso))) return null;
  return Buffer.from(JSON.stringify({ ts: iso, id }), 'utf8').toString('base64url');
}

function decodeCursor(raw?: string): CursorPayload | null {
  if (!raw || typeof raw !== 'string') return null;
  try {
    const parsed = JSON.parse(Buffer.from(raw, 'base64url').toString('utf8')) as Partial<CursorPayload>;
    if (!parsed.ts || !parsed.id) return null;
    if (Number.isNaN(Date.parse(parsed.ts))) return null;
    if (!/^[0-9a-f-]{36}$/i.test(parsed.id)) return null;
    return { ts: parsed.ts, id: parsed.id };
  } catch {
    return null;
  }
}

function parseTeamFromSubject(subject?: string | null): string | null {
  if (!subject) return null;
  if (subject.startsWith(TEAM_PREFIX)) {
    const name = subject.slice(TEAM_PREFIX.length).trim();
    return name || null;
  }
  return null;
}

function formatTeamSubject(team?: string | null): string | null {
  const clean = team?.trim();
  if (!clean) return null;
  return `${TEAM_PREFIX}${clean.slice(0, 120)}`;
}

function normalizeMime(mime: string): string {
  return mime.split(';')[0].trim().toLowerCase();
}

function classifyMediaMime(rawMime: string): MediaCategory | null {
  const mime = normalizeMime(rawMime);
  if (IMAGE_MIMES.has(mime)) return 'image';
  if (AUDIO_MIMES.has(mime)) return 'audio';
  if (DOCUMENT_MIMES.has(mime)) return 'document';
  return null;
}

function startsWithBytes(buf: Buffer, sig: number[]): boolean {
  if (buf.length < sig.length) return false;
  return sig.every((b, idx) => buf[idx] === b);
}

function validateMagicBytes(mime: string, buf: Buffer): boolean {
  if (buf.length === 0) return false;
  const m = normalizeMime(mime);
  if (m === 'image/jpeg') return startsWithBytes(buf, [0xff, 0xd8, 0xff]);
  if (m === 'image/png') return startsWithBytes(buf, [0x89, 0x50, 0x4e, 0x47]);
  if (m === 'image/gif') return startsWithBytes(buf, [0x47, 0x49, 0x46, 0x38]);
  if (m === 'image/webp') {
    return (
      buf.length >= 12 &&
      buf.subarray(0, 4).toString('ascii') === 'RIFF' &&
      buf.subarray(8, 12).toString('ascii') === 'WEBP'
    );
  }
  if (m === 'application/pdf') return buf.subarray(0, 4).toString('ascii') === '%PDF';
  if (m === 'audio/ogg') return buf.subarray(0, 4).toString('ascii') === 'OggS';
  if (m === 'audio/wav') {
    return (
      buf.length >= 12 &&
      buf.subarray(0, 4).toString('ascii') === 'RIFF' &&
      buf.subarray(8, 12).toString('ascii') === 'WAVE'
    );
  }
  if (m === 'audio/mpeg') {
    return (
      buf.subarray(0, 3).toString('ascii') === 'ID3' ||
      startsWithBytes(buf, [0xff, 0xfb]) ||
      startsWithBytes(buf, [0xff, 0xf3]) ||
      startsWithBytes(buf, [0xff, 0xf2])
    );
  }
  if (m === 'audio/mp4') {
    return buf.length >= 8 && buf.subarray(4, 8).toString('ascii') === 'ftyp';
  }
  if (m === 'audio/webm') {
    return startsWithBytes(buf, [0x1a, 0x45, 0xdf, 0xa3]);
  }
  if (m === 'audio/aac') {
    return startsWithBytes(buf, [0xff, 0xf1]) || startsWithBytes(buf, [0xff, 0xf9]);
  }
  if (
    m === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' ||
    m === 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
  ) {
    return startsWithBytes(buf, [0x50, 0x4b, 0x03, 0x04]);
  }
  if (m === 'application/msword' || m === 'application/vnd.ms-excel') {
    return startsWithBytes(buf, [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]);
  }
  if (m === 'text/plain' || m === 'text/csv') {
    return !buf.subarray(0, Math.min(buf.length, 512)).includes(0);
  }
  return false;
}

function deriveMessageType(mediaUrl?: string | null): 'image' | 'audio' | 'document' | 'text' {
  if (!mediaUrl) return 'text';
  const lower = mediaUrl.toLowerCase();
  if (/\.(jpe?g|png|webp|gif)(\?|$)/.test(lower)) return 'image';
  if (/\.(ogg|mp3|m4a|mp4|webm|wav|aac)(\?|$)/.test(lower)) return 'audio';
  return 'document';
}

function sanitizeIdempotencyKey(raw?: string): string | null {
  if (!raw || typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 128) return null;
  if (!/^[a-zA-Z0-9._:-]+$/.test(trimmed)) return null;
  return trimmed;
}

class SendAgentMessageDto {
  @IsString()
  text!: string;

  @IsOptional()
  @IsString()
  clientMessageId?: string;
}

class ReturnToBotDto {
  @IsOptional()
  @IsString()
  botRole?: ActiveHandler;
}

class UpdateTicketDto {
  @IsOptional()
  @IsIn(['open', 'pending', 'snoozed', 'resolved'])
  ticketStatus?: 'open' | 'pending' | 'snoozed' | 'resolved';

  @IsOptional()
  @IsString()
  assignedAgentId?: string | null;

  @IsOptional()
  @IsString()
  assignedTeam?: string | null;

  @IsOptional()
  @IsString()
  snoozedUntil?: string | null;
}

class AddInternalNoteDto {
  @IsString()
  text!: string;

  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  mentionedUserIds?: string[];
}

class UpdateContactQuickInfoDto {
  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  tags?: string[];

  @IsOptional()
  @IsString()
  customerNote?: string;
}

class RelayViaBotDto {
  @IsString()
  text!: string;

  @IsOptional()
  @IsString()
  botRole?: ActiveHandler;
}

class SubmitCsatDto {
  @IsInt()
  @Min(1)
  @Max(5)
  score!: number;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  comment?: string;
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
    private readonly redisService: RedisService,
    private readonly omnichannelService: OmnichannelService,
    private readonly storageService: StorageService,
  ) {}

  @Get('conversations')
  async listConversations(
    @Req() req: AuthenticatedRequest,
    @Query('filter') filter?: string,
    @Query('paginated') paginated?: string,
    @Query('cursor') cursor?: string,
    @Query('limit') limit?: string,
    @Query('search') search?: string,
    @Query('ticketStatus') ticketStatus?: string,
    @Query('channelId') channelId?: string,
    @Query('unreadOnly') unreadOnly?: string,
    @Query('tag') tag?: string,
    @Query('assignedTo') assignedTo?: string,
  ) {
    const tenantId = req.tenantId!;
    const usePagination = paginated === 'true';
    const pageLimit = Math.min(Math.max(Number(limit) || 25, 1), 100);
    const decodedCursor = usePagination ? decodeCursor(cursor) : null;

    return this.databaseService.runInTenantTransaction(tenantId, async (tx) => {
      const conditions: SQL[] = [];

      if (filter === 'handover') {
        conditions.push(eq(conversations.activeHandler, ActiveHandler.HUMAN));
      } else if (filter === 'ai') {
        conditions.push(
          and(
            sql`${conversations.activeHandler} <> ${ActiveHandler.HUMAN}`,
            eq(conversations.status, 'open'),
          )!,
        );
      } else if (filter === 'closed') {
        conditions.push(
          or(
            eq(conversations.status, 'closed'),
            eq(conversations.ticketStatus, 'resolved'),
          )!,
        );
      } else if (filter === 'snoozed') {
        conditions.push(
          or(
            eq(conversations.ticketStatus, 'snoozed'),
            eq(conversations.followUpStatus, 'snoozed'),
          )!,
        );
      }

      if (ticketStatus && ['open', 'pending', 'snoozed', 'resolved'].includes(ticketStatus)) {
        conditions.push(eq(conversations.ticketStatus, ticketStatus));
      }

      if (channelId && /^[0-9a-f-]{36}$/i.test(channelId)) {
        conditions.push(eq(conversations.channelId, channelId));
      }

      if (unreadOnly === 'true') {
        conditions.push(gt(conversations.unreadCount, 0));
      }

      if (assignedTo === 'me' && req.user?.sub) {
        conditions.push(eq(conversations.assignedAgentId, req.user.sub));
      } else if (assignedTo === 'unassigned') {
        conditions.push(sql`${conversations.assignedAgentId} IS NULL`);
      } else if (assignedTo && /^[0-9a-f-]{36}$/i.test(assignedTo)) {
        conditions.push(eq(conversations.assignedAgentId, assignedTo));
      }

      const trimmedSearch = search?.trim();
      if (trimmedSearch) {
        const pattern = `%${trimmedSearch}%`;
        conditions.push(
          or(ilike(contacts.name, pattern), ilike(contacts.phone, pattern))!,
        );
      }

      const trimmedTag = tag?.trim();
      if (trimmedTag) {
        conditions.push(sql`${trimmedTag} = ANY(${contacts.tags})`);
      }

      const sortExpr = sql<Date>`COALESCE(${conversations.lastMessageAt}, ${conversations.createdAt})`;

      if (decodedCursor) {
        const cursorDate = new Date(decodedCursor.ts);
        conditions.push(
          sql`(${sortExpr}, ${conversations.id}) < (${cursorDate}, ${decodedCursor.id}::uuid)`,
        );
      }

      const baseQuery = tx
        .select({
          id: conversations.id,
          contactId: conversations.contactId,
          contactName: contacts.name,
          contactPhone: contacts.phone,
          contactTags: contacts.tags,
          contactMetadata: contacts.metadata,
          contactAdSource: contacts.adSource,
          contactFirstTouch: contacts.firstTouchAttribution,
          contactLastTouch: contacts.lastTouchAttribution,
          ctwaAttribution: conversations.ctwaAttribution,
          leadScore: contacts.leadScore,
          optInBroadcast: contacts.optInBroadcast,
          loyaltyPoints: contacts.loyaltyPoints,
          loyaltyTier: contacts.loyaltyTier,
          loyaltyLifetimePoints: contacts.loyaltyLifetimePoints,
          loyaltyTotalSpend: contacts.loyaltyTotalSpend,
          followUpStatus: conversations.followUpStatus,
          followUpDueAt: conversations.followUpDueAt,
          channelId: conversations.channelId,
          channelName: waChannels.name,
          channelPhone: waChannels.phoneNumber,
          channelEngineType: waChannels.engineType,
          channelStatus: waChannels.status,
          activeHandler: conversations.activeHandler,
          handoverReason: conversations.handoverReason,
          assignedAgentId: conversations.assignedAgentId,
          assignedAgentName: users.fullName,
          ticketStatus: conversations.ticketStatus,
          ticketSubject: conversations.ticketSubject,
          internalNotes: conversations.internalNotes,
          unreadCount: conversations.unreadCount,
          status: conversations.status,
          lastMessageAt: conversations.lastMessageAt,
          createdAt: conversations.createdAt,
          lastMessagePreview: sql<string>`COALESCE((
            SELECT COALESCE(
              NULLIF(m.content, ''),
              CASE WHEN m.media_url IS NOT NULL THEN '[Lampiran Media]' ELSE '' END
            )
            FROM messages m
            WHERE m.conversation_id = ${conversations.id}
            ORDER BY m.created_at DESC
            LIMIT 1
          ), '')`,
        })
        .from(conversations)
        .innerJoin(contacts, eq(conversations.contactId, contacts.id))
        .innerJoin(waChannels, eq(conversations.channelId, waChannels.id))
        .leftJoin(users, eq(conversations.assignedAgentId, users.id))
        .where(conditions.length > 0 ? and(...conditions) : undefined)
        .orderBy(desc(sortExpr), desc(conversations.id));

      const rawRows = usePagination ? await baseQuery.limit(pageLimit + 1) : await baseQuery;
      const mapped = rawRows.map((row) => ({
        ...row,
        assignedTeam: parseTeamFromSubject(row.ticketSubject),
        snoozedUntil:
          row.followUpStatus === 'snoozed' && row.followUpDueAt
            ? row.followUpDueAt
            : null,
      }));

      if (!usePagination) {
        return mapped;
      }

      const hasMore = mapped.length > pageLimit;
      const items = hasMore ? mapped.slice(0, pageLimit) : mapped;
      const tail = items[items.length - 1];
      const nextCursor = hasMore && tail
        ? encodeCursor(tail.lastMessageAt ?? tail.createdAt, tail.id)
        : null;

      return { items, nextCursor, hasMore };
    });
  }

  @Patch('conversations/:id/ticket')
  async updateTicket(
    @Req() req: AuthenticatedRequest,
    @Param('id') id: string,
    @Body() dto: UpdateTicketDto,
  ) {
    const tenantId = req.tenantId!;

    if (dto.ticketStatus === 'snoozed') {
      if (!dto.snoozedUntil || Number.isNaN(Date.parse(dto.snoozedUntil))) {
        throw new BadRequestException('Waktu tunda (snooze) tidak valid.');
      }
      if (new Date(dto.snoozedUntil).getTime() <= Date.now()) {
        throw new BadRequestException('Waktu tunda harus berada di masa mendatang.');
      }
    }

    const txOut = await this.databaseService.runInTenantTransaction(tenantId, async (tx) => {
      const [existing] = await tx
        .select()
        .from(conversations)
        .where(eq(conversations.id, id))
        .limit(1);
      if (!existing) {
        throw new NotFoundException('Percakapan tidak ditemukan.');
      }

      const nextTicketStatus = dto.ticketStatus ?? existing.ticketStatus;
      const isSnoozing = nextTicketStatus === 'snoozed';
      const nextStatus = nextTicketStatus === 'resolved' ? 'closed' : 'open';
      const nextFollowUpStatus = isSnoozing
        ? 'snoozed'
        : dto.ticketStatus !== undefined && existing.followUpStatus === 'snoozed'
          ? 'none'
          : existing.followUpStatus;
      const nextFollowUpDueAt = isSnoozing
        ? new Date(dto.snoozedUntil!)
        : dto.ticketStatus !== undefined && existing.followUpStatus === 'snoozed'
          ? null
          : existing.followUpDueAt;
      const nextAssignedAgentId =
        dto.assignedAgentId !== undefined
          ? dto.assignedAgentId || null
          : existing.assignedAgentId;
      const nextTicketSubject =
        dto.assignedTeam !== undefined
          ? formatTeamSubject(dto.assignedTeam)
          : existing.ticketSubject;
      const nowTs = new Date();
      const isBecomingResolved =
        nextTicketStatus === 'resolved' && existing.ticketStatus !== 'resolved';
      const isReopeningFromResolved =
        nextTicketStatus !== 'resolved' && existing.ticketStatus === 'resolved';

      let shouldAutoResumeBot = false;
      let contactPhone: string | null = null;
      if (nextTicketStatus === 'resolved' && existing.activeHandler === ActiveHandler.HUMAN) {
        const [[tenantRow], [contactRow]] = await Promise.all([
          tx
            .select({ quotas: tenants.quotas })
            .from(tenants)
            .where(eq(tenants.id, tenantId))
            .limit(1),
          tx
            .select({ phone: contacts.phone })
            .from(contacts)
            .where(eq(contacts.id, existing.contactId))
            .limit(1),
        ]);
        const quotas = (tenantRow?.quotas as unknown as Record<string, unknown> | undefined) ?? {};
        if (quotas.autoResumeOnResolve !== false) {
          shouldAutoResumeBot = true;
          contactPhone = contactRow?.phone ?? null;
        }
      }

      const [updated] = await tx
        .update(conversations)
        .set({
          ticketStatus: nextTicketStatus,
          status: nextStatus,
          followUpStatus: nextFollowUpStatus,
          followUpDueAt: nextFollowUpDueAt,
          assignedAgentId: nextAssignedAgentId,
          ticketSubject: nextTicketSubject,
          ...(isBecomingResolved ? { resolvedAt: nowTs, slaComputedAt: null } : {}),
          ...(isReopeningFromResolved ? { resolvedAt: null, slaComputedAt: null } : {}),
          ...(shouldAutoResumeBot
            ? { activeHandler: ActiveHandler.BOT_CS, handoverReason: null }
            : {}),
          updatedAt: nowTs,
        })
        .where(eq(conversations.id, id))
        .returning({
          id: conversations.id,
          ticketStatus: conversations.ticketStatus,
          status: conversations.status,
          activeHandler: conversations.activeHandler,
          assignedAgentId: conversations.assignedAgentId,
          ticketSubject: conversations.ticketSubject,
          followUpStatus: conversations.followUpStatus,
          followUpDueAt: conversations.followUpDueAt,
        });

      if (shouldAutoResumeBot) {
        await tx.execute(sql`
          UPDATE bot_sessions
          SET status = 'completed', updated_at = NOW()
          WHERE tenant_id = ${tenantId}::uuid
            AND conversation_id = ${id}::uuid
            AND status = 'active'
        `);
      }

      let assignedAgentName: string | null = null;
      if (updated.assignedAgentId) {
        const [agent] = await tx
          .select({ fullName: users.fullName })
          .from(users)
          .where(eq(users.id, updated.assignedAgentId))
          .limit(1);
        assignedAgentName = agent?.fullName ?? null;
      }

      return {
        result: {
          ...updated,
          assignedAgentName,
          assignedTeam: parseTeamFromSubject(updated.ticketSubject),
          snoozedUntil:
            updated.followUpStatus === 'snoozed' && updated.followUpDueAt
              ? updated.followUpDueAt
              : null,
        },
        shouldAutoResumeBot,
        contactId: existing.contactId,
        contactPhone,
      };
    });

    const { result, shouldAutoResumeBot, contactId, contactPhone } = txOut;

    if (shouldAutoResumeBot) {
      await Promise.all([
        this.redisService.client
          .set(`conv_handler:${tenantId}:${id}`, ActiveHandler.BOT_CS, 'EX', 86400)
          .catch(() => null),
        contactPhone
          ? this.redisService.client
              .del(`conv_handler:${tenantId}:${contactPhone}`)
              .catch(() => null)
          : Promise.resolve(null),
        this.redisService.client
          .del(`bot_sess:${tenantId}:${id}`)
          .catch(() => null),
        this.redisService.client
          .del(`wa_flow_state:${tenantId}:${contactId}`)
          .catch(() => null),
        this.redisService.client
          .del(`handover_sla_meta:${tenantId}:${id}`)
          .catch(() => null),
        this.redisService.client
          .zrem(`handover_sla_zset:${tenantId}`, id)
          .catch(() => null),
      ]);
    }

    this.inboxGateway.emitToTenant(tenantId, 'conversation:updated', {
      conversationId: id,
      ticketStatus: result.ticketStatus,
      status: result.status,
      activeHandler: result.activeHandler,
      assignedAgentId: result.assignedAgentId,
      assignedAgentName: result.assignedAgentName,
      assignedTeam: result.assignedTeam,
      snoozedUntil: result.snoozedUntil,
    });

    return result;
  }

  @Patch('conversations/:id/contact')
  async updateContactQuickInfo(
    @Req() req: AuthenticatedRequest,
    @Param('id') id: string,
    @Body() dto: UpdateContactQuickInfoDto,
  ) {
    const tenantId = req.tenantId!;

    const updated = await this.databaseService.runInTenantTransaction(tenantId, async (tx) => {
      const [conv] = await tx
        .select({
          id: conversations.id,
          contactId: conversations.contactId,
          metadata: contacts.metadata,
          tags: contacts.tags,
        })
        .from(conversations)
        .innerJoin(contacts, eq(conversations.contactId, contacts.id))
        .where(eq(conversations.id, id))
        .limit(1);

      if (!conv) {
        throw new NotFoundException('Percakapan tidak ditemukan.');
      }

      const nextTags =
        dto.tags !== undefined
          ? Array.from(
              new Set(
                dto.tags
                  .map((t) => t.trim())
                  .filter(Boolean)
                  .map((t) => t.slice(0, 48)),
              ),
            )
          : conv.tags;

      const currentMeta = (conv.metadata ?? {}) as Record<string, unknown>;
      const nextMeta =
        dto.customerNote !== undefined
          ? { ...currentMeta, customerNote: dto.customerNote.trim().slice(0, 2000) }
          : currentMeta;

      await tx
        .update(contacts)
        .set({
          tags: nextTags,
          metadata: nextMeta,
          updatedAt: new Date(),
        })
        .where(eq(contacts.id, conv.contactId));

      return {
        contactId: conv.contactId,
        contactTags: nextTags,
        contactMetadata: nextMeta,
      };
    });

    this.inboxGateway.emitToTenant(tenantId, 'conversation:updated', {
      conversationId: id,
      contactTags: updated.contactTags,
      customerNote:
        typeof updated.contactMetadata.customerNote === 'string'
          ? updated.contactMetadata.customerNote
          : undefined,
    });

    return updated;
  }

  @Post('conversations/:id/notes')
  async addInternalNote(
    @Req() req: AuthenticatedRequest,
    @Param('id') id: string,
    @Body() dto: AddInternalNoteDto,
  ) {
    const tenantId = req.tenantId!;
    const cleanText = dto.text?.trim();
    if (!cleanText) {
      throw new BadRequestException('Isi catatan internal tidak boleh kosong.');
    }

    const result = await this.databaseService.runInTenantTransaction(tenantId, async (tx) => {
      const [existing] = await tx
        .select({ id: conversations.id, internalNotes: conversations.internalNotes })
        .from(conversations)
        .where(eq(conversations.id, id))
        .limit(1);
      if (!existing) {
        throw new NotFoundException('Percakapan tidak ditemukan.');
      }

      let authorName = req.user?.email ?? 'Admin';
      if (req.user?.sub) {
        const [author] = await tx
          .select({ fullName: users.fullName })
          .from(users)
          .where(eq(users.id, req.user.sub))
          .limit(1);
        if (author?.fullName) authorName = author.fullName;
      }

      const mentionedUserIds = Array.isArray(dto.mentionedUserIds)
        ? Array.from(
            new Set(dto.mentionedUserIds.filter((uid) => /^[0-9a-f-]{36}$/i.test(uid))),
          )
        : [];

      const note = {
        id: randomUUID(),
        authorId: req.user?.sub,
        authorName,
        text: cleanText,
        mentionedUserIds,
        createdAt: new Date().toISOString(),
      };
      const nextNotes = [...(existing.internalNotes ?? []), note];

      await tx
        .update(conversations)
        .set({ internalNotes: nextNotes, updatedAt: new Date() })
        .where(eq(conversations.id, id));

      return { note, internalNotes: nextNotes };
    });

    this.inboxGateway.emitToTenant(tenantId, 'conversation:note_added', {
      conversationId: id,
      note: result.note,
      internalNotes: result.internalNotes,
    });

    if (result.note.mentionedUserIds.length > 0) {
      this.inboxGateway.emitToTenant(tenantId, 'mention:notify', {
        conversationId: id,
        note: result.note,
        mentionedUserIds: result.note.mentionedUserIds,
      });
    }

    return result;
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
    @Body('clientMessageId') bodyClientMsgId?: string,
  ) {
    if (!file) {
      throw new BadRequestException('File gambar, audio, atau dokumen wajib dipilih.');
    }

    const mime = normalizeMime(file.mimetype || '');
    const category = classifyMediaMime(mime);
    if (!category) {
      throw new BadRequestException(
        'Tipe file tidak didukung. Gunakan gambar (JPG/PNG/WEBP/GIF), suara (OGG/MP3/M4A/WEBM/WAV), atau dokumen (PDF/Word/Excel/CSV/TXT).',
      );
    }

    const maxSize = MEDIA_SIZE_LIMITS[category];
    if (file.size > maxSize) {
      const limitMb = Math.round(maxSize / (1024 * 1024));
      throw new BadRequestException(
        `Ukuran file melebihi batas maksimal ${limitMb} MB untuk kategori ini.`,
      );
    }

    if (!validateMagicBytes(mime, file.buffer)) {
      throw new BadRequestException(
        'Isi file tidak sesuai dengan format yang dikirim. Pastikan file tidak rusak.',
      );
    }

    const tenantId = req.tenantId!;
    const idempotencyKey = sanitizeIdempotencyKey(
      req.header('idempotency-key') ?? bodyClientMsgId,
    );

    const cachedResult = await this.claimIdempotency(tenantId, idempotencyKey);
    if (cachedResult) {
      return cachedResult;
    }

    const conv = await this.databaseService.runInTenantTransaction(tenantId, async (tx) => {
      const [row] = await tx
        .select({
          id: conversations.id,
          contactId: conversations.contactId,
          channelId: conversations.channelId,
          activeHandler: conversations.activeHandler,
          assignedAgentId: conversations.assignedAgentId,
          engineType: waChannels.engineType,
          phone: contacts.phone,
          followUpStatus: conversations.followUpStatus,
          ticketStatus: conversations.ticketStatus,
          handoverAt: conversations.handoverAt,
          firstHumanReplyAt: conversations.firstHumanReplyAt,
        })
        .from(conversations)
        .innerJoin(contacts, eq(conversations.contactId, contacts.id))
        .innerJoin(waChannels, eq(conversations.channelId, waChannels.id))
        .where(eq(conversations.id, id))
        .limit(1);
      return row;
    });

    if (!conv) {
      await this.releaseIdempotency(tenantId, idempotencyKey);
      throw new NotFoundException('Percakapan tidak ditemukan.');
    }

    const safeOriginal = file.originalname.replace(/[^a-zA-Z0-9._-]/g, '_');
    const safeName = `${randomUUID()}-${safeOriginal}`;
    const stored = await this.storageService.putMedia({
      tenantId,
      folder: 'inbox-media',
      fileName: safeName,
      buffer: file.buffer,
      contentType: mime,
    });

    const cleanCaption = caption?.trim() || (category === 'audio' ? '[Voice Note]' : file.originalname);

    try {
      if (conv.engineType !== 'WEB_CHAT' && conv.engineType !== 'TELEGRAM') {
        await this.channelRouter.sendMessage({
          tenantId,
          purpose: RoutingPurpose.CS_SUPPORT,
          recipientPhone: conv.phone,
          preferredChannelId: conv.channelId,
          text: cleanCaption,
          media: {
            base64: file.buffer.toString('base64'),
            mimeType: mime,
            fileName: file.originalname,
            caption: cleanCaption,
          },
        });
      }
    } catch {
      await this.storageService.deleteMedia(stored.storageRef);
      await this.releaseIdempotency(tenantId, idempotencyKey);
      throw new BadGatewayException(
        'Lampiran gagal dikirim ke WhatsApp. Pastikan nomor pengirim dalam status Terhubung, lalu coba lagi.',
      );
    }

    const txMediaSaved = await this.databaseService.runInTenantTransaction(tenantId, async (tx) => {
      const [msg] = await tx
        .insert(messages)
        .values({
          tenantId,
          conversationId: id,
          channelId: conv.channelId,
          direction: MessageDirection.OUTBOUND,
          senderType: ActiveHandler.HUMAN,
          senderUserId: req.user?.sub ?? null,
          content: cleanCaption,
          mediaUrl: `/inbox/media/${safeName}`,
          status: 'sent',
        })
        .returning();

      const nowTs = new Date();
      const shouldAutoPauseBot = conv.activeHandler !== ActiveHandler.HUMAN;
      const nextAssignedAgentId =
        conv.assignedAgentId ?? (shouldAutoPauseBot && req.user?.sub ? req.user.sub : null);

      const updateFields: Record<string, unknown> = {
        lastMessageAt: nowTs,
        updatedAt: nowTs,
        slaComputedAt: null,
      };
      if (!conv.firstHumanReplyAt) {
        updateFields.firstHumanReplyAt = nowTs;
        if (req.user?.sub) {
          updateFields.firstHumanAgentId = req.user.sub;
        }
      }
      if (shouldAutoPauseBot) {
        updateFields.activeHandler = ActiveHandler.HUMAN;
        updateFields.handoverReason = 'Agen membalas manual di Inbox';
        updateFields.followUpStatus = 'none';
        updateFields.followUpDueAt = null;
        if (!conv.handoverAt) {
          updateFields.handoverAt = nowTs;
        }
        if (!conv.assignedAgentId && req.user?.sub) {
          updateFields.assignedAgentId = req.user.sub;
        }
      }
      if (conv.followUpStatus === 'snoozed' || conv.ticketStatus === 'snoozed') {
        updateFields.followUpStatus = 'none';
        updateFields.followUpDueAt = null;
        updateFields.ticketStatus = 'open';
        updateFields.status = 'open';
      }

      await tx
        .update(conversations)
        .set(updateFields)
        .where(eq(conversations.id, id));

      if (shouldAutoPauseBot) {
        await tx.execute(sql`
          UPDATE bot_sessions
          SET status = 'paused', updated_at = NOW()
          WHERE tenant_id = ${tenantId}::uuid
            AND conversation_id = ${id}::uuid
            AND status = 'active'
        `);
      }

      return { msg, shouldAutoPauseBot, nextAssignedAgentId };
    });

    const { msg: saved, shouldAutoPauseBot, nextAssignedAgentId } = txMediaSaved;

    if (shouldAutoPauseBot) {
      await Promise.all([
        this.redisService.client
          .set(`conv_handler:${tenantId}:${id}`, ActiveHandler.HUMAN, 'EX', 86400)
          .catch(() => null),
        this.redisService.client
          .del(`bot_sess:${tenantId}:${id}`)
          .catch(() => null),
        this.redisService.client
          .del(`wa_flow_state:${tenantId}:${conv.contactId}`)
          .catch(() => null),
      ]);
    }

    const enriched = {
      ...saved,
      messageType: deriveMessageType(saved.mediaUrl),
      ...(idempotencyKey ? { clientMessageId: idempotencyKey } : {}),
    };

    await this.completeIdempotency(tenantId, idempotencyKey, enriched);

    this.inboxGateway.emitToTenant(tenantId, 'message:new', {
      conversationId: id,
      message: enriched,
      ...(idempotencyKey ? { clientMessageId: idempotencyKey } : {}),
    });
    this.inboxGateway.emitMessageStatus(tenantId, {
      conversationId: id,
      messageId: saved.id,
      status: saved.status,
    });
    if (shouldAutoPauseBot || conv.followUpStatus === 'snoozed' || conv.ticketStatus === 'snoozed') {
      const wasSnoozed = conv.followUpStatus === 'snoozed' || conv.ticketStatus === 'snoozed';
      this.inboxGateway.emitToTenant(tenantId, 'conversation:updated', {
        conversationId: id,
        ...(shouldAutoPauseBot
          ? {
              activeHandler: ActiveHandler.HUMAN,
              handoverReason: 'Agen membalas manual di Inbox',
              assignedAgentId: nextAssignedAgentId,
            }
          : {}),
        ...(wasSnoozed ? { ticketStatus: 'open', status: 'open', snoozedUntil: null } : {}),
      });
    }

    return enriched;
  }

  @Get('media/:fileName')
  async getMediaFile(
    @Req() req: AuthenticatedRequest,
    @Param('fileName') fileName: string,
    @Res() res: Response,
  ) {
    const safeName = path.basename(fileName);
    if (!safeName || safeName === '.' || safeName === '..' || safeName.includes('\0')) {
      throw new BadRequestException('Nama file tidak valid.');
    }
    const stored = await this.storageService.readInboxMedia(req.tenantId!, safeName);
    if (!stored) {
      throw new NotFoundException('File tidak ditemukan.');
    }
    const ext = path.extname(safeName).toLowerCase();
    const mimeFallback =
      ext === '.png'
        ? 'image/png'
        : ext === '.jpg' || ext === '.jpeg'
          ? 'image/jpeg'
          : ext === '.webp'
            ? 'image/webp'
            : ext === '.gif'
              ? 'image/gif'
              : ext === '.pdf'
                ? 'application/pdf'
                : ext === '.ogg'
                  ? 'audio/ogg'
                  : ext === '.mp3'
                    ? 'audio/mpeg'
                    : ext === '.mp4'
                      ? 'video/mp4'
                      : 'application/octet-stream';
    res.setHeader('Content-Type', stored.contentType || mimeFallback);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'private, max-age=300');
    return res.send(stored.buffer);
  }

  @Get('conversations/:id/messages')
  async getMessages(
    @Req() req: AuthenticatedRequest,
    @Param('id') id: string,
    @Query('paginated') paginated?: string,
    @Query('cursor') cursor?: string,
    @Query('limit') limit?: string,
  ) {
    const tenantId = req.tenantId!;
    const usePagination = paginated === 'true';
    const pageLimit = Math.min(Math.max(Number(limit) || 40, 1), 100);
    const decodedCursor = usePagination ? decodeCursor(cursor) : null;

    return this.databaseService.runInTenantTransaction(tenantId, async (tx) => {
      if (!decodedCursor) {
        await tx
          .update(conversations)
          .set({ unreadCount: 0 })
          .where(eq(conversations.id, id));
      }

      if (!usePagination) {
        const rows = await tx
          .select()
          .from(messages)
          .where(eq(messages.conversationId, id))
          .orderBy(asc(messages.createdAt));
        return rows.map((m) => ({ ...m, messageType: deriveMessageType(m.mediaUrl) }));
      }

      const conditions: SQL[] = [eq(messages.conversationId, id)];
      if (decodedCursor) {
        const cursorDate = new Date(decodedCursor.ts);
        conditions.push(
          sql`(${messages.createdAt}, ${messages.id}) < (${cursorDate}, ${decodedCursor.id}::uuid)`,
        );
      }

      const descRows = await tx
        .select()
        .from(messages)
        .where(and(...conditions))
        .orderBy(desc(messages.createdAt), desc(messages.id))
        .limit(pageLimit + 1);

      const hasMore = descRows.length > pageLimit;
      const sliced = hasMore ? descRows.slice(0, pageLimit) : descRows;
      const items = sliced
        .reverse()
        .map((m) => ({ ...m, messageType: deriveMessageType(m.mediaUrl) }));
      const oldest = items[0];
      const nextCursor = hasMore && oldest ? encodeCursor(oldest.createdAt, oldest.id) : null;

      return { items, nextCursor, hasMore };
    });
  }

  @Post('conversations/:id/messages')
  async sendMessage(
    @Req() req: AuthenticatedRequest,
    @Param('id') id: string,
    @Body() dto: SendAgentMessageDto,
  ) {
    const tenantId = req.tenantId!;
    const cleanText = dto.text?.trim();
    if (!cleanText) {
      throw new BadRequestException('Isi pesan tidak boleh kosong.');
    }

    const idempotencyKey = sanitizeIdempotencyKey(
      req.header('idempotency-key') ?? dto.clientMessageId,
    );

    const cachedResult = await this.claimIdempotency(tenantId, idempotencyKey);
    if (cachedResult) {
      return cachedResult;
    }

    const conv = await this.databaseService.runInTenantTransaction(tenantId, async (tx) => {
      const [row] = await tx
        .select({
          id: conversations.id,
          contactId: conversations.contactId,
          channelId: conversations.channelId,
          activeHandler: conversations.activeHandler,
          assignedAgentId: conversations.assignedAgentId,
          engineType: waChannels.engineType,
          phone: contacts.phone,
          followUpStatus: conversations.followUpStatus,
          ticketStatus: conversations.ticketStatus,
          handoverAt: conversations.handoverAt,
          firstHumanReplyAt: conversations.firstHumanReplyAt,
        })
        .from(conversations)
        .innerJoin(contacts, eq(conversations.contactId, contacts.id))
        .innerJoin(waChannels, eq(conversations.channelId, waChannels.id))
        .where(eq(conversations.id, id))
        .limit(1);
      return row;
    });

    if (!conv) {
      await this.releaseIdempotency(tenantId, idempotencyKey);
      throw new NotFoundException('Percakapan tidak ditemukan.');
    }

    try {
      if (conv.engineType === 'TELEGRAM') {
        const botToken = await this.omnichannelService.getTelegramBotTokenByChannelId(
          tenantId,
          conv.channelId,
        );
        const chatId = conv.phone.replace(/^tg_/, '');
        if (!botToken || !chatId) {
          throw new Error('Telegram bot token missing or inactive');
        }
        const tgRes = await fetch(`https://api.telegram.org/bot${botToken}/sendMessage`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ chat_id: chatId, text: cleanText }),
          signal: AbortSignal.timeout(8000),
        });
        if (!tgRes.ok) {
          throw new Error('Telegram API error');
        }
      } else if (conv.engineType !== 'WEB_CHAT') {
        await this.channelRouter.sendMessage({
          tenantId,
          purpose: RoutingPurpose.CS_SUPPORT,
          recipientPhone: conv.phone,
          preferredChannelId: conv.channelId,
          text: cleanText,
        });
      }
    } catch {
      await this.releaseIdempotency(tenantId, idempotencyKey);
      throw new BadGatewayException(
        conv.engineType === 'TELEGRAM'
          ? 'Pesan gagal dikirim ke Telegram. Periksa status bot dan token Telegram Anda, lalu klik Coba Lagi.'
          : 'Pesan gagal dikirim ke WhatsApp. Periksa status koneksi nomor pengirim, lalu klik Coba Lagi.',
      );
    }

    const txSaved = await this.databaseService.runInTenantTransaction(tenantId, async (tx) => {
      const [msg] = await tx
        .insert(messages)
        .values({
          tenantId,
          conversationId: conv.id,
          channelId: conv.channelId,
          direction: MessageDirection.OUTBOUND,
          senderType: ActiveHandler.HUMAN,
          senderUserId: req.user?.sub ?? null,
          content: cleanText,
          status: 'sent',
        })
        .returning();

      const nowTs = new Date();
      const shouldAutoPauseBot = conv.activeHandler !== ActiveHandler.HUMAN;
      const nextAssignedAgentId =
        conv.assignedAgentId ?? (shouldAutoPauseBot && req.user?.sub ? req.user.sub : null);

      const updateFields: Record<string, unknown> = {
        lastMessageAt: nowTs,
        updatedAt: nowTs,
        slaComputedAt: null,
      };
      if (!conv.firstHumanReplyAt) {
        updateFields.firstHumanReplyAt = nowTs;
        if (req.user?.sub) {
          updateFields.firstHumanAgentId = req.user.sub;
        }
      }
      if (shouldAutoPauseBot) {
        updateFields.activeHandler = ActiveHandler.HUMAN;
        updateFields.handoverReason = 'Agen membalas manual di Inbox';
        updateFields.followUpStatus = 'none';
        updateFields.followUpDueAt = null;
        if (!conv.handoverAt) {
          updateFields.handoverAt = nowTs;
        }
        if (!conv.assignedAgentId && req.user?.sub) {
          updateFields.assignedAgentId = req.user.sub;
        }
      }
      if (conv.followUpStatus === 'snoozed' || conv.ticketStatus === 'snoozed') {
        updateFields.followUpStatus = 'none';
        updateFields.followUpDueAt = null;
        updateFields.ticketStatus = 'open';
        updateFields.status = 'open';
      }

      await tx
        .update(conversations)
        .set(updateFields)
        .where(eq(conversations.id, conv.id));

      if (shouldAutoPauseBot) {
        await tx.execute(sql`
          UPDATE bot_sessions
          SET status = 'paused', updated_at = NOW()
          WHERE tenant_id = ${tenantId}::uuid
            AND conversation_id = ${conv.id}::uuid
            AND status = 'active'
        `);
      }

      return { msg, shouldAutoPauseBot, nextAssignedAgentId };
    });

    const { msg: saved, shouldAutoPauseBot, nextAssignedAgentId } = txSaved;

    if (shouldAutoPauseBot) {
      await Promise.all([
        this.redisService.client
          .set(`conv_handler:${tenantId}:${conv.id}`, ActiveHandler.HUMAN, 'EX', 86400)
          .catch(() => null),
        this.redisService.client
          .del(`bot_sess:${tenantId}:${conv.id}`)
          .catch(() => null),
        this.redisService.client
          .del(`wa_flow_state:${tenantId}:${conv.contactId}`)
          .catch(() => null),
      ]);
    }

    const enriched = {
      ...saved,
      messageType: 'text' as const,
      ...(idempotencyKey ? { clientMessageId: idempotencyKey } : {}),
    };

    await this.completeIdempotency(tenantId, idempotencyKey, enriched);

    this.inboxGateway.emitToTenant(tenantId, 'message:new', {
      conversationId: conv.id,
      message: enriched,
      ...(idempotencyKey ? { clientMessageId: idempotencyKey } : {}),
    });
    this.inboxGateway.emitMessageStatus(tenantId, {
      conversationId: conv.id,
      messageId: saved.id,
      status: saved.status,
    });
    if (shouldAutoPauseBot || conv.followUpStatus === 'snoozed' || conv.ticketStatus === 'snoozed') {
      const wasSnoozed = conv.followUpStatus === 'snoozed' || conv.ticketStatus === 'snoozed';
      this.inboxGateway.emitToTenant(tenantId, 'conversation:updated', {
        conversationId: conv.id,
        ...(shouldAutoPauseBot
          ? {
              activeHandler: ActiveHandler.HUMAN,
              handoverReason: 'Agen membalas manual di Inbox',
              assignedAgentId: nextAssignedAgentId,
            }
          : {}),
        ...(wasSnoozed ? { ticketStatus: 'open', status: 'open', snoozedUntil: null } : {}),
      });
    }

    return enriched;
  }

  @Post('conversations/:id/takeover')
  takeover(@Req() req: AuthenticatedRequest, @Param('id') id: string) {
    return this.handoverService.takeover(req.tenantId!, id, {
      agentId: req.user?.sub ?? null,
    });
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

  private async claimIdempotency(
    tenantId: string,
    key: string | null,
  ): Promise<Record<string, unknown> | null> {
    if (!key) return null;
    const redisKey = `inbox:idem:${tenantId}:${key}`;
    try {
      const existing = await this.redisService.client.get(redisKey);
      if (existing) {
        const parsed = JSON.parse(existing) as { status?: string; message?: Record<string, unknown> };
        if (parsed.status === 'done' && parsed.message) {
          return parsed.message;
        }
        if (parsed.status === 'pending') {
          throw new ConflictException(
            'Pesan ini sedang diproses. Mohon tunggu beberapa detik.',
          );
        }
      }
      const claimed = await this.redisService.client.set(
        redisKey,
        JSON.stringify({ status: 'pending' }),
        'EX',
        IDEM_PENDING_TTL_SEC,
        'NX',
      );
      if (!claimed) {
        const retryRead = await this.redisService.client.get(redisKey);
        if (retryRead) {
          const parsed = JSON.parse(retryRead) as { status?: string; message?: Record<string, unknown> };
          if (parsed.status === 'done' && parsed.message) {
            return parsed.message;
          }
        }
        throw new ConflictException('Pesan sedang dikirim. Hindari klik ganda.');
      }
    } catch (err) {
      if (err instanceof ConflictException) throw err;
      // Fail open if Redis is momentarily unavailable
    }
    return null;
  }

  private async completeIdempotency(
    tenantId: string,
    key: string | null,
    message: Record<string, unknown>,
  ): Promise<void> {
    if (!key) return;
    const redisKey = `inbox:idem:${tenantId}:${key}`;
    await this.redisService.client
      .set(redisKey, JSON.stringify({ status: 'done', message }), 'EX', IDEM_TTL_SEC)
      .catch(() => undefined);
  }

  private async releaseIdempotency(tenantId: string, key: string | null): Promise<void> {
    if (!key) return;
    const redisKey = `inbox:idem:${tenantId}:${key}`;
    await this.redisService.client.del(redisKey).catch(() => undefined);
  }

  @Post('conversations/:id/csat')
  async recordCsat(
    @Req() req: AuthenticatedRequest,
    @Param('id') id: string,
    @Body() dto: SubmitCsatDto,
  ) {
    const tenantId = req.tenantId!;
    return this.databaseService.runInTenantTransaction(tenantId, async (tx) => {
      const [existing] = await tx
        .select({ id: conversations.id })
        .from(conversations)
        .where(eq(conversations.id, id))
        .limit(1);
      if (!existing) {
        throw new NotFoundException('Percakapan tidak ditemukan.');
      }

      const [updated] = await tx
        .update(conversations)
        .set({
          csatScore: dto.score,
          csatComment: dto.comment?.trim() || null,
          csatRatedAt: new Date(),
          updatedAt: new Date(),
        })
        .where(eq(conversations.id, id))
        .returning({
          id: conversations.id,
          csatScore: conversations.csatScore,
          csatComment: conversations.csatComment,
          csatRatedAt: conversations.csatRatedAt,
        });

      return updated;
    });
  }
}
