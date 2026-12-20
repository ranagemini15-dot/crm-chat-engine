import { Injectable, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Worker } from 'bullmq';
import { eq } from 'drizzle-orm';
import { PinoLogger } from 'nestjs-pino';
import { QUEUE_EXTERNAL_TRANSACTIONAL } from '@crm/shared';
import { DatabaseService } from '../../database/database.service';
import { externalApiLogs } from '../../database/schema';
import { ChannelRouterService } from '../messaging/channel-router.service';
import type { TransactionalJobData } from './external-api.service';

@Injectable()
export class TransactionalWorker implements OnModuleInit, OnModuleDestroy {
  private worker?: Worker<TransactionalJobData>;

  constructor(
    private readonly configService: ConfigService,
    private readonly databaseService: DatabaseService,
    private readonly channelRouter: ChannelRouterService,
    private readonly logger: PinoLogger,
  ) {
    this.logger.setContext(TransactionalWorker.name);
  }

  onModuleInit(): void {
    this.worker = new Worker<TransactionalJobData>(
      QUEUE_EXTERNAL_TRANSACTIONAL,
      async (job) => {
        const attempt = job.attemptsMade + 1;
        const maxAttempts = job.opts.attempts ?? 1;
        await this.processJob(job.data, attempt, maxAttempts);
      },
      {
        connection: {
          host: this.configService.get<string>('REDIS_HOST', 'localhost'),
          port: Number(this.configService.get<string>('REDIS_PORT', '6379')),
          db: Number(this.configService.get<string>('REDIS_BULLMQ_DB', '0')),
          ...(this.configService.get<string>('REDIS_PASSWORD')
            ? { password: this.configService.get<string>('REDIS_PASSWORD') }
            : {}),
        },
        concurrency: 5,
      },
    );
  }

  async processJob(data: TransactionalJobData, attempt = 1, maxAttempts = 1): Promise<void> {
    try {
      const { channel, result } = await this.channelRouter.sendMessage(data.payload);

      await this.databaseService.runInTenantTransaction(data.payload.tenantId, async (tx) => {
        await tx
          .update(externalApiLogs)
          .set({
            channelId: channel.id,
            status: 'sent',
            errorMessage: null,
            responsePayload: { messageId: result.messageId, channelId: channel.id },
          })
          .where(eq(externalApiLogs.id, data.logId));
      });
    } catch (err) {
      const errorMessage = err instanceof Error ? err.message : 'Gagal mengirim pesan transaksional';
      const isFinalAttempt = attempt >= maxAttempts;

      this.logger.error(
        {
          tenantId: data.payload.tenantId,
          channelId: data.payload.preferredChannelId ?? null,
          logId: data.logId,
          attempt,
          maxAttempts,
          errorMessage,
        },
        'External transactional delivery failed',
      );

      await this.databaseService.runInTenantTransaction(data.payload.tenantId, async (tx) => {
        await tx
          .update(externalApiLogs)
          .set({
            status: isFinalAttempt ? 'failed' : 'queued',
            errorMessage: isFinalAttempt
              ? errorMessage
              : `Percobaan ${attempt}/${maxAttempts} gagal: ${errorMessage}`,
          })
          .where(eq(externalApiLogs.id, data.logId));
      });
      throw err;
    }
  }

  async onModuleDestroy(): Promise<void> {
    if (this.worker) {
      await this.worker.close();
    }
  }
}
