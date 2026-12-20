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
        await this.processJob(job.data);
      },
      {
        connection: {
          host: this.configService.get<string>('REDIS_HOST', 'localhost'),
          port: Number(this.configService.get<string>('REDIS_PORT', '6379')),
          db: Number(this.configService.get<string>('REDIS_BULLMQ_DB', '0')),
          ...(this.configService.get<string>('REDIS_PASSWORD') ? { password: this.configService.get<string>('REDIS_PASSWORD') } : {}),
        },
        concurrency: 5,
      },
    );
  }

  async processJob(data: TransactionalJobData): Promise<void> {
    try {
      const { channel, result } = await this.channelRouter.sendMessage(data.payload);

      await this.databaseService.runInTenantTransaction(data.payload.tenantId, async (tx) => {
        await tx
          .update(externalApiLogs)
          .set({
            channelId: channel.id,
            status: 'sent',
            responsePayload: { messageId: result.messageId, channelId: channel.id },
          })
          .where(eq(externalApiLogs.id, data.logId));
      });
    } catch (err) {
      const errorMessage = err instanceof Error ? err.message : 'Gagal mengirim pesan transaksional';
      this.logger.error(
        { tenantId: data.payload.tenantId, logId: data.logId, errorMessage },
        'External transactional delivery failed',
      );
      await this.databaseService.runInTenantTransaction(data.payload.tenantId, async (tx) => {
        await tx
          .update(externalApiLogs)
          .set({
            status: 'failed',
            errorMessage,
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
