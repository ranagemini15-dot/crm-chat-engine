import {
  BadRequestException,
  Body,
  Controller,
  ForbiddenException,
  Get,
  Header,
  HttpException,
  HttpStatus,
  NotFoundException,
  Post,
  Query,
  Req,
} from '@nestjs/common';
import { and, asc, eq, sql } from 'drizzle-orm';
import type { Request } from 'express';
import { z } from 'zod';
import { DatabaseService } from '../../database/database.service';
import { contacts, conversations, messages } from '../../database/schema';
import { BotOrchestratorService } from '../ai-bots/bot-orchestrator.service';
import { RedisService } from '../redis/redis.service';
import {
  buildWidgetEmbedScript,
  normalizeAllowedOrigins,
  sanitizeHexColor,
} from './omnichannel.service';

const widgetMessageSchema = z.object({
  key: z.string().min(5).max(100),
  visitorId: z.string().min(4).max(64),
  visitorName: z.string().max(120).optional(),
  text: z.string().trim().min(1).max(2000),
});

interface ResolvedWidget {
  [key: string]: unknown;
  tenant_id: string;
  connector_id: string;
  channel_id: string | null;
  name: string;
  config: Record<string, unknown>;
  is_active: boolean;
}

const VISITOR_RATE_LIMIT_PER_MIN = 20;
const IP_RATE_LIMIT_PER_MIN = 60;

@Controller('widget')
export class WidgetPublicController {
  constructor(
    private readonly databaseService: DatabaseService,
    private readonly botOrchestrator: BotOrchestratorService,
    private readonly redisService: RedisService,
  ) {}

  private async resolveWidget(publicKey: string): Promise<ResolvedWidget> {
    const res = await this.databaseService.db.execute<ResolvedWidget>(
      sql`SELECT tenant_id, connector_id, channel_id, name, config, is_active FROM resolve_widget_by_key(${publicKey})`,
    );
    const row = res.rows[0];
    if (!row || !row.is_active || !row.channel_id) {
      throw new NotFoundException('Web Chat Widget tidak ditemukan atau nonaktif.');
    }
    return row;
  }

  private assertAllowedOrigin(widget: ResolvedWidget, req: Request): void {
    const allowedOrigins = normalizeAllowedOrigins(widget.config?.allowedOrigins);
    if (allowedOrigins.length === 0) return;

    const rawSource =
      (typeof req.headers.origin === 'string' && req.headers.origin.trim()) ||
      (typeof req.headers.referer === 'string' && req.headers.referer.trim()) ||
      '';

    if (!rawSource) {
      throw new ForbiddenException('Domain tidak diizinkan mengakses widget ini.');
    }

    let requestOrigin = '';
    try {
      requestOrigin = new URL(rawSource).origin;
    } catch {
      throw new ForbiddenException('Domain tidak diizinkan mengakses widget ini.');
    }

    if (!allowedOrigins.includes(requestOrigin)) {
      throw new ForbiddenException('Domain tidak diizinkan mengakses widget ini.');
    }
  }

  private getClientIp(req: Request): string {
    const forwarded = req.headers['x-forwarded-for'];
    if (typeof forwarded === 'string' && forwarded.trim()) {
      return forwarded.split(',')[0].trim();
    }
    return req.ip || req.socket?.remoteAddress || 'unknown';
  }

  private async enforceRateLimit(
    key: string,
    visitorKey: string,
    clientIp: string,
  ): Promise<void> {
    try {
      const visitorBucket = `wc_rl:${key}:${visitorKey}`;
      const ipBucket = `wc_rl_ip:${clientIp}`;

      const visitorCount = await this.redisService.client.incr(visitorBucket);
      if (visitorCount === 1) {
        await this.redisService.client.expire(visitorBucket, 60);
      }

      const ipCount = await this.redisService.client.incr(ipBucket);
      if (ipCount === 1) {
        await this.redisService.client.expire(ipBucket, 60);
      }

      if (
        visitorCount > VISITOR_RATE_LIMIT_PER_MIN ||
        ipCount > IP_RATE_LIMIT_PER_MIN
      ) {
        throw new HttpException(
          'Terlalu banyak pesan dalam waktu singkat. Coba beberapa detik lagi.',
          HttpStatus.TOO_MANY_REQUESTS,
        );
      }
    } catch (err) {
      if (err instanceof HttpException) throw err;
      // Fail-open if Redis is temporarily unavailable
    }
  }

  @Get('config')
  async getConfig(@Query('key') key: string, @Req() req: Request) {
    if (!key) throw new BadRequestException('Parameter key wajib diisi.');
    const widget = await this.resolveWidget(key);
    this.assertAllowedOrigin(widget, req);
    return {
      name: widget.name,
      greeting:
        (widget.config?.greeting as string) ||
        'Halo! Ada yang bisa kami bantu hari ini?',
      primaryColor: sanitizeHexColor(widget.config?.primaryColor),
    };
  }

  @Get('messages')
  async getMessages(
    @Query('key') key: string,
    @Query('visitorId') visitorId: string,
    @Req() req: Request,
  ) {
    if (!key || !visitorId) {
      throw new BadRequestException('Parameter key dan visitorId wajib diisi.');
    }
    const widget = await this.resolveWidget(key);
    this.assertAllowedOrigin(widget, req);
    const phoneKey = `web_${visitorId.replace(/[^a-zA-Z0-9_-]/g, '')}`;

    return this.databaseService.runInTenantTransaction(widget.tenant_id, async (tx) => {
      const [contact] = await tx
        .select({ id: contacts.id })
        .from(contacts)
        .where(eq(contacts.phone, phoneKey))
        .limit(1);

      if (!contact) return [];

      const [conv] = await tx
        .select({ id: conversations.id })
        .from(conversations)
        .where(
          and(
            eq(conversations.contactId, contact.id),
            eq(conversations.channelId, widget.channel_id!),
          ),
        )
        .limit(1);

      if (!conv) return [];

      return tx
        .select({
          id: messages.id,
          direction: messages.direction,
          senderType: messages.senderType,
          content: messages.content,
          createdAt: messages.createdAt,
        })
        .from(messages)
        .where(eq(messages.conversationId, conv.id))
        .orderBy(asc(messages.createdAt))
        .limit(100);
    });
  }

  @Post('messages')
  async sendMessage(@Body() body: unknown, @Req() req: Request) {
    const parsed = widgetMessageSchema.safeParse(body);
    if (!parsed.success) {
      throw new BadRequestException(parsed.error.flatten());
    }

    const { key, visitorId, visitorName, text } = parsed.data;
    const widget = await this.resolveWidget(key);
    this.assertAllowedOrigin(widget, req);

    const sanitizedVisitor = visitorId.replace(/[^a-zA-Z0-9_-]/g, '');
    if (sanitizedVisitor.length < 4) {
      throw new BadRequestException('visitorId tidak valid.');
    }

    await this.enforceRateLimit(key, sanitizedVisitor, this.getClientIp(req));
    const cleanVisitor = `web_${sanitizedVisitor}`;

    if (visitorName?.trim()) {
      await this.databaseService.runInTenantTransaction(widget.tenant_id, async (tx) => {
        await tx
          .insert(contacts)
          .values({
            tenantId: widget.tenant_id,
            phone: cleanVisitor,
            name: visitorName.trim(),
            tags: ['WebChat'],
          })
          .onConflictDoUpdate({
            target: [contacts.tenantId, contacts.phone],
            set: { name: visitorName.trim(), updatedAt: new Date() },
          });
      });
    }

    const result = await this.botOrchestrator.handleInboundMessage({
      tenantId: widget.tenant_id,
      channelId: widget.channel_id!,
      phone: cleanVisitor,
      text,
    });

    return {
      ok: true,
      replyText: result.replyText ?? null,
      handledBy: result.handledBy,
    };
  }

  @Get('embed.js')
  @Header('Content-Type', 'application/javascript; charset=utf-8')
  @Header('Cache-Control', 'public, max-age=60')
  async getEmbedScript(@Query('key') key: string, @Req() req: Request) {
    if (!key) {
      return 'console.error("CRM WebChat: key missing");';
    }
    const widget = await this.resolveWidget(key);
    const protocol =
      (typeof req.headers['x-forwarded-proto'] === 'string'
        ? req.headers['x-forwarded-proto'].split(',')[0].trim()
        : undefined) ||
      req.protocol ||
      'http';
    const host = req.get('host') || 'localhost:3001';
    const apiBase = `${protocol}://${host}/api/v1/widget`;

    return buildWidgetEmbedScript({
      key,
      apiBase,
      color: widget.config?.primaryColor,
      title: String(widget.name || 'Live Chat'),
      greeting: String(
        widget.config?.greeting || 'Halo! Ada yang bisa kami bantu hari ini?',
      ),
    });
  }
}
