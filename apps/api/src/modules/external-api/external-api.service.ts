import {
  BadRequestException,
  Injectable,
  NotFoundException,
  OnModuleDestroy,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Queue } from 'bullmq';
import { and, eq, isNull, sql } from 'drizzle-orm';
import {
  ActiveHandler,
  type CtaAction,
  MessageDirection,
  normalizePhoneE164,
  QUEUE_EXTERNAL_TRANSACTIONAL,
  RoutingPurpose,
  type UnifiedMessagePayload,
} from '@crm/shared';
import { DatabaseService } from '../../database/database.service';
import {
  contacts,
  conversations,
  externalApiLogs,
  messages,
  waChannels,
} from '../../database/schema';
import { InboxGateway } from '../inbox/inbox.gateway';
import { ExternalSendInvoiceDto, ExternalSendMessageDto } from './dto/external-api.dto';

export interface TransactionalJobData {
  logId: string;
  payload: UnifiedMessagePayload;
}

@Injectable()
export class ExternalApiService implements OnModuleDestroy {
  private readonly transactionalQueue: Queue<TransactionalJobData>;

  constructor(
    private readonly databaseService: DatabaseService,
    private readonly configService: ConfigService,
    private readonly inboxGateway: InboxGateway,
  ) {
    this.transactionalQueue = new Queue<TransactionalJobData>(QUEUE_EXTERNAL_TRANSACTIONAL, {
      connection: {
        host: this.configService.get<string>('REDIS_HOST', 'localhost'),
        port: Number(this.configService.get<string>('REDIS_PORT', '6379')),
        db: Number(this.configService.get<string>('REDIS_BULLMQ_DB', '0')),
        ...(this.configService.get<string>('REDIS_PASSWORD')
          ? { password: this.configService.get<string>('REDIS_PASSWORD') }
          : {}),
      },
    });
  }

  private normalizePhone(raw: string): string {
    let digits = String(raw ?? '').replace(/[^0-9]/g, '');
    if (digits.startsWith('0')) {
      digits = `62${digits.slice(1)}`;
    }
    if (digits.length < 9 || digits.length > 16) {
      throw new BadRequestException(
        'Nomor WhatsApp tujuan tidak valid (9–16 digit, misal 628123456789).',
      );
    }
    return digits;
  }

  private sanitizePayloadForLog(payload: Record<string, unknown>): Record<string, unknown> {
    const clean: Record<string, unknown> = { ...payload };
    let hasBase64Media = false;

    for (const key of ['mediaBase64', 'pdfBase64']) {
      const val = clean[key];
      if (typeof val === 'string' && val.length > 0) {
        hasBase64Media = true;
        const sizeKb = Math.max(1, Math.round((val.length * 3) / 4 / 1024));
        clean[key] = `[base64 omitted, ${sizeKb} KB]`;
      }
    }

    if (hasBase64Media) {
      clean.hasBase64Media = true;
    }

    return clean;
  }

  private inferMimeFromPath(target?: string): string | undefined {
    if (!target) return undefined;
    const clean = target.split('?')[0].split('#')[0].toLowerCase();
    if (clean.endsWith('.pdf')) return 'application/pdf';
    if (clean.endsWith('.png')) return 'image/png';
    if (clean.endsWith('.jpg') || clean.endsWith('.jpeg')) return 'image/jpeg';
    if (clean.endsWith('.webp')) return 'image/webp';
    if (clean.endsWith('.gif')) return 'image/gif';
    if (clean.endsWith('.mp4')) return 'video/mp4';
    if (clean.endsWith('.mp3')) return 'audio/mpeg';
    if (clean.endsWith('.ogg')) return 'audio/ogg';
    return undefined;
  }

  private normalizeBase64AndMime(params: {
    rawBase64?: string;
    explicitMime?: string;
    fileName?: string;
    mediaUrl?: string;
    fallbackMime?: string;
  }): { base64?: string; mimeType: string } {
    let base64 = params.rawBase64?.trim();
    let detectedMime: string | undefined;

    if (base64) {
      const dataUrlMatch = /^data:([^;]+);base64,([\s\S]+)$/i.exec(base64);
      if (dataUrlMatch) {
        detectedMime = dataUrlMatch[1].trim().toLowerCase();
        base64 = dataUrlMatch[2].trim();
      }
    }

    const mimeType =
      params.explicitMime?.trim() ||
      detectedMime ||
      this.inferMimeFromPath(params.fileName) ||
      this.inferMimeFromPath(params.mediaUrl) ||
      params.fallbackMime ||
      'application/octet-stream';

    return { base64, mimeType };
  }

  async enqueueMessage(params: {
    tenantId: string;
    channelId?: string;
    idempotencyKey?: string;
    dto: ExternalSendMessageDto;
  }) {
    const hasMessage = Boolean(params.dto.message?.trim());
    const hasMediaUrl = Boolean(params.dto.mediaUrl?.trim());
    const hasMediaBase64 = Boolean(params.dto.mediaBase64?.trim());
    if (!hasMessage && !hasMediaUrl && !hasMediaBase64) {
      throw new BadRequestException(
        'Minimal salah satu dari message, mediaUrl, atau mediaBase64 wajib diisi.',
      );
    }

    const phone = this.normalizePhone(params.dto.phone);
    const normalizedMedia = this.normalizeBase64AndMime({
      rawBase64: params.dto.mediaBase64,
      explicitMime: params.dto.mimeType,
      fileName: params.dto.fileName,
      mediaUrl: params.dto.mediaUrl,
    });

    const unified: UnifiedMessagePayload = {
      tenantId: params.tenantId,
      purpose: RoutingPurpose.EXTERNAL_TRANSACTIONAL,
      recipientPhone: phone,
      preferredChannelId: params.channelId,
      text: params.dto.message,
      media:
        hasMediaUrl || hasMediaBase64
          ? {
              url: params.dto.mediaUrl,
              base64: normalizedMedia.base64,
              mimeType: normalizedMedia.mimeType,
              fileName: params.dto.fileName,
              caption: params.dto.message,
            }
          : undefined,
      ctas: params.dto.ctas,
      idempotencyKey: params.idempotencyKey,
    };

    const sanitizedPayload = this.sanitizePayloadForLog({
      ...(params.dto as unknown as Record<string, unknown>),
      phone,
    });

    return this.enqueueWithIdempotency({
      tenantId: params.tenantId,
      channelId: params.channelId,
      idempotencyKey: params.idempotencyKey,
      endpoint: '/api/v1/external/send-message',
      requestPayload: sanitizedPayload,
      unifiedPayload: unified,
    });
  }

  async enqueueInvoice(params: {
    tenantId: string;
    channelId?: string;
    idempotencyKey?: string;
    dto: ExternalSendInvoiceDto;
  }) {
    const phone = this.normalizePhone(params.dto.phone);
    const text =
      params.dto.message ??
      `Berikut adalah Nota/Invoice *${params.dto.invoiceNumber}*. Terima kasih telah bertransaksi.`;

    const normalizedPdf = this.normalizeBase64AndMime({
      rawBase64: params.dto.pdfBase64,
      explicitMime: 'application/pdf',
      fileName: params.dto.fileName ?? `${params.dto.invoiceNumber}.pdf`,
      mediaUrl: params.dto.pdfUrl,
      fallbackMime: 'application/pdf',
    });

    const unified: UnifiedMessagePayload = {
      tenantId: params.tenantId,
      purpose: RoutingPurpose.EXTERNAL_TRANSACTIONAL,
      recipientPhone: phone,
      preferredChannelId: params.channelId,
      text,
      media:
        params.dto.pdfUrl || params.dto.pdfBase64
          ? {
              url: params.dto.pdfUrl,
              base64: normalizedPdf.base64,
              mimeType: normalizedPdf.mimeType,
              fileName: params.dto.fileName ?? `${params.dto.invoiceNumber}.pdf`,
              caption: text,
            }
          : undefined,
      ctas: params.dto.ctas,
      idempotencyKey: params.idempotencyKey,
      metadata: { invoiceNumber: params.dto.invoiceNumber },
    };

    const sanitizedPayload = this.sanitizePayloadForLog({
      ...(params.dto as unknown as Record<string, unknown>),
      phone,
    });

    return this.enqueueWithIdempotency({
      tenantId: params.tenantId,
      channelId: params.channelId,
      idempotencyKey: params.idempotencyKey,
      endpoint: '/api/v1/external/send-invoice',
      requestPayload: sanitizedPayload,
      unifiedPayload: unified,
    });
  }

  private async enqueueWithIdempotency(params: {
    tenantId: string;
    channelId?: string;
    idempotencyKey?: string;
    endpoint: string;
    requestPayload: Record<string, unknown>;
    unifiedPayload: UnifiedMessagePayload;
  }) {
    if (params.idempotencyKey && params.idempotencyKey.length > 128) {
      throw new BadRequestException('Idempotency-Key maksimal 128 karakter.');
    }

    const result = await this.databaseService.runInTenantTransaction(
      params.tenantId,
      async (tx) => {
        if (params.idempotencyKey) {
          await tx.execute(
            sql`SELECT pg_advisory_xact_lock(hashtext(${`${params.tenantId}:${params.idempotencyKey}`}))`,
          );

          const [existing] = await tx
            .select()
            .from(externalApiLogs)
            .where(
              and(
                eq(externalApiLogs.tenantId, params.tenantId),
                eq(externalApiLogs.idempotencyKey, params.idempotencyKey),
              ),
            )
            .limit(1);

          if (existing) {
            return { deduplicated: true, log: existing };
          }
        }

        const [created] = await tx
          .insert(externalApiLogs)
          .values({
            tenantId: params.tenantId,
            channelId: params.channelId ?? null,
            idempotencyKey: params.idempotencyKey ?? null,
            endpoint: params.endpoint,
            requestPayload: params.requestPayload,
            status: 'queued',
            responsePayload: { status: 'queued' },
          })
          .returning();

        return { deduplicated: false, log: created };
      },
    );

    if (!result.deduplicated) {
      await this.transactionalQueue.add(
        'external-transactional',
        { logId: result.log.id, payload: params.unifiedPayload },
        {
          removeOnComplete: 500,
          removeOnFail: 1000,
          attempts: 3,
          backoff: { type: 'exponential', delay: 1000 },
        },
      );
    }

    return {
      ok: true,
      deduplicated: result.deduplicated,
      logId: result.log.id,
      status: result.log.status,
    };
  }

  async retryFailedLog(tenantId: string, logId: string) {
    const unified = await this.databaseService.runInTenantTransaction(tenantId, async (tx) => {
      const [log] = await tx
        .select()
        .from(externalApiLogs)
        .where(eq(externalApiLogs.id, logId))
        .limit(1);

      if (!log) {
        throw new NotFoundException('Log pengiriman tidak ditemukan.');
      }

      if (
        log.endpoint !== '/api/v1/external/send-message' &&
        log.endpoint !== '/api/v1/external/send-invoice'
      ) {
        throw new BadRequestException('Hanya log pengiriman pesan/nota yang dapat dikirim ulang.');
      }

      if (log.status !== 'failed') {
        throw new BadRequestException('Hanya log dengan status gagal yang dapat dikirim ulang.');
      }

      const payload = (log.requestPayload ?? {}) as Record<string, unknown>;
      const hasBase64Media = Boolean(payload.hasBase64Media);
      const pdfUrl = typeof payload.pdfUrl === 'string' ? payload.pdfUrl : undefined;
      const mediaUrl = typeof payload.mediaUrl === 'string' ? payload.mediaUrl : undefined;
      const messageText = typeof payload.message === 'string' ? payload.message : undefined;
      const fileName = typeof payload.fileName === 'string' ? payload.fileName : undefined;
      const mimeType = typeof payload.mimeType === 'string' ? payload.mimeType : undefined;
      const invoiceNumber =
        typeof payload.invoiceNumber === 'string' ? payload.invoiceNumber : undefined;
      const ctas = Array.isArray(payload.ctas) ? (payload.ctas as CtaAction[]) : undefined;

      if (hasBase64Media && !pdfUrl && !mediaUrl && !messageText) {
        throw new BadRequestException(
          'Log dengan lampiran Base64 tidak dapat dikirim ulang otomatis karena file asli tidak disimpan. Kirim ulang dari aplikasi POS/ERP Anda.',
        );
      }

      const phone = this.normalizePhone(String(payload.phone ?? ''));

      let reconstructed: UnifiedMessagePayload;
      if (log.endpoint === '/api/v1/external/send-invoice') {
        const text =
          messageText ??
          `Berikut adalah Nota/Invoice *${invoiceNumber ?? '-'}*. Terima kasih telah bertransaksi.`;
        reconstructed = {
          tenantId,
          purpose: RoutingPurpose.EXTERNAL_TRANSACTIONAL,
          recipientPhone: phone,
          preferredChannelId: log.channelId ?? undefined,
          text,
          media: pdfUrl
            ? {
                url: pdfUrl,
                mimeType: 'application/pdf',
                fileName: fileName ?? `${invoiceNumber ?? 'invoice'}.pdf`,
                caption: text,
              }
            : undefined,
          ctas,
          idempotencyKey: log.idempotencyKey ?? undefined,
          metadata: invoiceNumber ? { invoiceNumber } : undefined,
        };
      } else {
        reconstructed = {
          tenantId,
          purpose: RoutingPurpose.EXTERNAL_TRANSACTIONAL,
          recipientPhone: phone,
          preferredChannelId: log.channelId ?? undefined,
          text: messageText,
          media: mediaUrl
            ? {
                url: mediaUrl,
                mimeType: mimeType ?? 'application/octet-stream',
                fileName,
                caption: messageText,
              }
            : undefined,
          ctas,
          idempotencyKey: log.idempotencyKey ?? undefined,
        };
      }

      await tx
        .update(externalApiLogs)
        .set({
          status: 'queued',
          errorMessage: null,
          responsePayload: { status: 'queued', retriedAt: new Date().toISOString() },
        })
        .where(eq(externalApiLogs.id, logId));

      return reconstructed;
    });

    await this.transactionalQueue.add(
      'external-transactional',
      { logId, payload: unified },
      {
        removeOnComplete: 500,
        removeOnFail: 1000,
        attempts: 3,
        backoff: { type: 'exponential', delay: 1000 },
      },
    );

    return { ok: true, logId, status: 'queued' };
  }

  async createTicket(params: {
    tenantId: string;
    channelId?: string;
    phone: string;
    name?: string;
    subject: string;
    priority?: 'low' | 'normal' | 'high' | 'urgent';
    description: string;
  }) {
    const cleanPhone = this.normalizePhone(params.phone);
    const saved = await this.databaseService.runInTenantTransaction(params.tenantId, async (tx) => {
      let targetChannelId = params.channelId;
      if (!targetChannelId) {
        const [firstChannel] = await tx
          .select({ id: waChannels.id })
          .from(waChannels)
          .where(isNull(waChannels.deletedAt))
          .limit(1);
        targetChannelId = firstChannel?.id;
      }

      if (!targetChannelId) {
        throw new BadRequestException('Belum ada saluran WhatsApp aktif untuk membuat tiket.');
      }

      const [contact] = await tx
        .insert(contacts)
        .values({
          tenantId: params.tenantId,
          phone: cleanPhone,
          name: params.name?.trim() || null,
          tags: ['Tiket-API'],
        })
        .onConflictDoUpdate({
          target: [contacts.tenantId, contacts.phone],
          set: {
            name: params.name?.trim() || undefined,
            updatedAt: new Date(),
          },
        })
        .returning();

      const [conv] = await tx
        .insert(conversations)
        .values({
          tenantId: params.tenantId,
          contactId: contact.id,
          channelId: targetChannelId,
          activeHandler: ActiveHandler.HUMAN,
          ticketStatus: 'open',
          ticketSubject: params.subject.trim(),
          ticketPriority: params.priority ?? 'normal',
          handoverReason: `Tiket dibuat via API: ${params.subject.trim()}`,
          lastMessageAt: new Date(),
          unreadCount: 1,
        })
        .returning();

      const [msg] = await tx
        .insert(messages)
        .values({
          tenantId: params.tenantId,
          conversationId: conv.id,
          channelId: targetChannelId,
          direction: MessageDirection.INBOUND,
          senderType: 'customer',
          content: `[Tiket: ${params.subject.trim()}]\n${params.description.trim()}`,
        })
        .returning();

      await tx.insert(externalApiLogs).values({
        tenantId: params.tenantId,
        channelId: targetChannelId,
        endpoint: '/api/v1/external/tickets',
        requestPayload: {
          phone: cleanPhone,
          subject: params.subject,
          priority: params.priority ?? 'normal',
        },
        status: 'sent',
        responsePayload: { ticketId: conv.id },
      });

      return { ticketId: conv.id, contactId: contact.id, message: msg };
    });

    this.inboxGateway.emitToTenant(params.tenantId, 'message:new', {
      conversationId: saved.ticketId,
      message: saved.message,
    });

    return {
      ok: true,
      ticketId: saved.ticketId,
      contactId: saved.contactId,
      status: 'open',
    };
  }

  async listContacts(params: { tenantId: string; group?: string; limit: number }) {
    const rows = await this.databaseService.runInTenantTransaction(params.tenantId, async (tx) => {
      const conditions = [isNull(contacts.deletedAt)];
      if (params.group) {
        conditions.push(sql`${params.group} = ANY(${contacts.tags})`);
      }

      return tx
        .select({
          id: contacts.id,
          phone: contacts.phone,
          name: contacts.name,
          email: contacts.email,
          tags: contacts.tags,
          leadScore: contacts.leadScore,
          optInBroadcast: contacts.optInBroadcast,
          updatedAt: contacts.updatedAt,
        })
        .from(contacts)
        .where(and(...conditions))
        .limit(params.limit);
    });

    return { ok: true, total: rows.length, contacts: rows };
  }

  async syncContactsFromApp(params: {
    tenantId: string;
    contacts: Array<{ phone: string; name?: string; email?: string; tags?: string[] }>;
  }) {
    let synced = 0;
    const dedup = new Map<
      string,
      { phone: string; name: string | null; email: string | null; tags: string[] }
    >();

    for (const item of params.contacts) {
      const norm = normalizePhoneE164(item.phone);
      if (!norm.valid) continue;
      const cleanTags = Array.isArray(item.tags)
        ? item.tags.map((t) => String(t).trim()).filter(Boolean)
        : [];
      const prev = dedup.get(norm.normalized);
      dedup.set(norm.normalized, {
        phone: norm.normalized,
        name: item.name?.trim() || prev?.name || null,
        email: item.email?.trim() || prev?.email || null,
        tags: Array.from(new Set([...(prev?.tags ?? []), ...cleanTags])),
      });
    }

    const items = Array.from(dedup.values());
    const CHUNK = 500;
    for (let i = 0; i < items.length; i += CHUNK) {
      const batch = items.slice(i, i + CHUNK);
      await this.databaseService.runInTenantTransaction(params.tenantId, async (tx) => {
        await tx
          .insert(contacts)
          .values(
            batch.map((b) => ({
              tenantId: params.tenantId,
              phone: b.phone,
              name: b.name,
              email: b.email,
              tags: b.tags,
              optInBroadcast: true,
              isActive: true,
            })),
          )
          .onConflictDoUpdate({
            target: [contacts.tenantId, contacts.phone],
            set: {
              name: sql`COALESCE(NULLIF(EXCLUDED.name, ''), ${contacts.name})`,
              email: sql`COALESCE(NULLIF(EXCLUDED.email, ''), ${contacts.email})`,
              tags: sql`(
                SELECT COALESCE(array_agg(DISTINCT t), '{}'::text[])
                FROM unnest(${contacts.tags} || EXCLUDED.tags) AS t
                WHERE trim(t) <> ''
              )`,
              optInBroadcast: sql`CASE WHEN ${contacts.optInBroadcast} = FALSE THEN FALSE ELSE EXCLUDED.opt_in_broadcast END`,
              deletedAt: null,
              deletedBy: null,
              isActive: true,
              updatedAt: new Date(),
            },
          });
      });
      synced += batch.length;
    }

    return { ok: true, synced };
  }

  async onModuleDestroy(): Promise<void> {
    await this.transactionalQueue.close();
  }
}
