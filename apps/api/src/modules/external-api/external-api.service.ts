import { Injectable, OnModuleDestroy } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Queue } from 'bullmq';
import { and, eq } from 'drizzle-orm';
import {
  QUEUE_EXTERNAL_TRANSACTIONAL,
  RoutingPurpose,
  type UnifiedMessagePayload,
} from '@crm/shared';
import { DatabaseService } from '../../database/database.service';
import { externalApiLogs } from '../../database/schema';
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
  ) {
    this.transactionalQueue = new Queue<TransactionalJobData>(QUEUE_EXTERNAL_TRANSACTIONAL, {
      connection: {
        host: this.configService.get<string>('REDIS_HOST', 'localhost'),
        port: Number(this.configService.get<string>('REDIS_PORT', '6379')),
        db: Number(this.configService.get<string>('REDIS_BULLMQ_DB', '0')),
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

  async onModuleDestroy(): Promise<void> {
    await this.transactionalQueue.close();
  }
}
