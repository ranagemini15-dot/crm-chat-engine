import { Injectable, OnModuleDestroy } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Queue } from 'bullmq';
import { and, eq } from 'drizzle-orm';
import {
  ActiveHandler,
  MessageDirection,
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
        ...(this.configService.get<string>('REDIS_PASSWORD') ? { password: this.configService.get<string>('REDIS_PASSWORD') } : {}),
      },
    });
  }

  async enqueueMessage(params: {
    tenantId: string;
    channelId?: string;
    idempotencyKey?: string;
    dto: ExternalSendMessageDto;
  }) {
    const unified: UnifiedMessagePayload = {
      tenantId: params.tenantId,
      purpose: RoutingPurpose.EXTERNAL_TRANSACTIONAL,
      recipientPhone: params.dto.phone,
      preferredChannelId: params.channelId,
      text: params.dto.message,
      media:
        params.dto.mediaUrl || params.dto.mediaBase64
          ? {
              url: params.dto.mediaUrl,
              base64: params.dto.mediaBase64,
              mimeType: params.dto.mimeType ?? 'application/octet-stream',
              fileName: params.dto.fileName,
              caption: params.dto.message,
            }
          : undefined,
      ctas: params.dto.ctas,
      idempotencyKey: params.idempotencyKey,
    };

    return this.enqueueWithIdempotency({
      tenantId: params.tenantId,
      channelId: params.channelId,
      idempotencyKey: params.idempotencyKey,
      endpoint: '/api/v1/external/send-message',
      requestPayload: params.dto as unknown as Record<string, unknown>,
      unifiedPayload: unified,
    });
  }

  async enqueueInvoice(params: {
    tenantId: string;
    channelId?: string;
    idempotencyKey?: string;
    dto: ExternalSendInvoiceDto;
  }) {
    const text =
      params.dto.message ??
      `Berikut adalah Nota/Invoice *${params.dto.invoiceNumber}*. Terima kasih telah bertransaksi.`;

    const unified: UnifiedMessagePayload = {
      tenantId: params.tenantId,
      purpose: RoutingPurpose.EXTERNAL_TRANSACTIONAL,
      recipientPhone: params.dto.phone,
      preferredChannelId: params.channelId,
      text,
      media:
        params.dto.pdfUrl || params.dto.pdfBase64
          ? {
              url: params.dto.pdfUrl,
              base64: params.dto.pdfBase64,
              mimeType: 'application/pdf',
              fileName: params.dto.fileName ?? `${params.dto.invoiceNumber}.pdf`,
              caption: text,
            }
          : undefined,
      ctas: params.dto.ctas,
      idempotencyKey: params.idempotencyKey,
      metadata: { invoiceNumber: params.dto.invoiceNumber },
    };

    return this.enqueueWithIdempotency({
      tenantId: params.tenantId,
      channelId: params.channelId,
      idempotencyKey: params.idempotencyKey,
      endpoint: '/api/v1/external/send-invoice',
      requestPayload: params.dto as unknown as Record<string, unknown>,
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
    const result = await this.databaseService.runInTenantTransaction(
      params.tenantId,
      async (tx) => {
        if (params.idempotencyKey) {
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

  async createTicket(params: {
    tenantId: string;
    channelId?: string;
    phone: string;
    name?: string;
    subject: string;
    priority?: 'low' | 'normal' | 'high' | 'urgent';
    description: string;
  }) {
    const cleanPhone = params.phone.replace(/[^0-9]/g, '');
    const saved = await this.databaseService.runInTenantTransaction(params.tenantId, async (tx) => {
      let targetChannelId = params.channelId;
      if (!targetChannelId) {
        const [firstChannel] = await tx
          .select({ id: waChannels.id })
          .from(waChannels)
          .limit(1);
        targetChannelId = firstChannel?.id;
      }

      if (!targetChannelId) {
        throw new Error('Belum ada saluran terdaftar untuk membuat tiket.');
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
        .limit(params.limit);
    });

    const filtered = params.group
      ? rows.filter((c) => c.tags.includes(params.group!))
      : rows;

    return { ok: true, total: filtered.length, contacts: filtered };
  }

  async syncContactsFromApp(params: {
    tenantId: string;
    contacts: Array<{ phone: string; name?: string; email?: string; tags?: string[] }>;
  }) {
    let synced = 0;
    await this.databaseService.runInTenantTransaction(params.tenantId, async (tx) => {
      for (const item of params.contacts) {
        const cleanPhone = String(item.phone ?? '').replace(/[^0-9]/g, '');
        if (!cleanPhone || cleanPhone.length < 7) continue;
        const cleanTags = Array.isArray(item.tags)
          ? item.tags.map((t) => String(t).trim()).filter(Boolean)
          : [];

        const [existing] = await tx
          .select({ id: contacts.id, tags: contacts.tags })
          .from(contacts)
          .where(eq(contacts.phone, cleanPhone))
          .limit(1);

        if (existing) {
          const mergedTags = Array.from(new Set([...(existing.tags ?? []), ...cleanTags]));
          await tx
            .update(contacts)
            .set({
              name: item.name?.trim() || undefined,
              email: item.email?.trim() || undefined,
              tags: mergedTags,
              updatedAt: new Date(),
            })
            .where(eq(contacts.id, existing.id));
        } else {
          await tx.insert(contacts).values({
            tenantId: params.tenantId,
            phone: cleanPhone,
            name: item.name?.trim() || null,
            email: item.email?.trim() || null,
            tags: cleanTags,
            optInBroadcast: true,
          });
        }
        synced++;
      }
    });

    return { ok: true, synced };
  }

  async onModuleDestroy(): Promise<void> {
    await this.transactionalQueue.close();
  }
}
