import { Injectable, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Worker } from 'bullmq';
import { eq, sql } from 'drizzle-orm';
import { PinoLogger } from 'nestjs-pino';
import { QUEUE_CTWA_CAPI } from '@crm/shared';
import { DatabaseService } from '../../database/database.service';
import { ctwaCapiLogs } from '../../database/schema';
import {
  computeAppSecretProof,
  CtwaCapiService,
  isMetaTokenExpiredError,
  type CtwaCapiJobData,
} from './ctwa-capi.service';

@Injectable()
export class CtwaCapiWorker implements OnModuleInit, OnModuleDestroy {
  private worker?: Worker<CtwaCapiJobData>;

  constructor(
    private readonly configService: ConfigService,
    private readonly databaseService: DatabaseService,
    private readonly capiService: CtwaCapiService,
    private readonly logger: PinoLogger,
  ) {
    this.logger.setContext(CtwaCapiWorker.name);
  }

  onModuleInit(): void {
    this.worker = new Worker<CtwaCapiJobData>(
      QUEUE_CTWA_CAPI,
      async (job) => {
        await this.deliverEvent(job.data);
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
        concurrency: 4,
      },
    );
  }

  private async deliverEvent(data: CtwaCapiJobData): Promise<void> {
    const [log] = await this.databaseService.runInTenantTransaction(data.tenantId, async (tx) =>
      tx
        .select()
        .from(ctwaCapiLogs)
        .where(eq(ctwaCapiLogs.id, data.logId))
        .limit(1),
    );
    if (!log || log.status === 'sent') return;

    const cfg = await this.capiService.getDecryptedConfig(data.tenantId);
    if (!cfg || !cfg.isEnabled || !cfg.datasetId || !cfg.accessToken) {
      await this.databaseService.runInTenantTransaction(data.tenantId, async (tx) =>
        tx
          .update(ctwaCapiLogs)
          .set({
            status: 'failed',
            errorMessage: 'Konfigurasi Meta CAPI belum lengkap atau dinonaktifkan.',
            updatedAt: new Date(),
          })
          .where(eq(ctwaCapiLogs.id, log.id)),
      );
      return;
    }

    const version = cfg.graphApiVersion || 'v21.0';
    const qs = new URLSearchParams();
    if (cfg.appSecret) {
      qs.set('appsecret_proof', computeAppSecretProof(cfg.accessToken, cfg.appSecret));
    }
    const queryStr = qs.toString();
    const url = `https://graph.facebook.com/${version}/${encodeURIComponent(cfg.datasetId)}/events${queryStr ? `?${queryStr}` : ''}`;

    let httpStatus = 0;
    let responseBody: Record<string, unknown> = {};

    try {
      const res = await fetch(url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${cfg.accessToken}`,
        },
        body: JSON.stringify(log.requestPayload),
        signal: AbortSignal.timeout(15000),
      });
      httpStatus = res.status;
      responseBody = (await res.json().catch(() => ({}))) as Record<string, unknown>;

      const fbtraceId =
        typeof responseBody.fbtrace_id === 'string'
          ? responseBody.fbtrace_id
          : typeof (responseBody.error as Record<string, unknown> | undefined)?.fbtrace_id === 'string'
            ? String((responseBody.error as Record<string, unknown>).fbtrace_id)
            : null;

      if (res.ok) {
        await this.databaseService.runInTenantTransaction(data.tenantId, async (tx) =>
          tx
            .update(ctwaCapiLogs)
            .set({
              status: 'sent',
              httpStatus,
              attempts: sql`${ctwaCapiLogs.attempts} + 1`,
              fbtraceId,
              responseBody,
              errorMessage: null,
              sentAt: new Date(),
              updatedAt: new Date(),
            })
            .where(eq(ctwaCapiLogs.id, log.id)),
        );
        if (cfg.tokenStatus !== 'valid') {
          await this.capiService.updateTokenHealth(data.tenantId, 'valid', null);
        }
        this.logger.info(
          { tenantId: data.tenantId, logId: log.id, eventName: log.eventName, fbtraceId },
          'Delivered Meta CAPI conversion event',
        );
        return;
      }

      const metaErrMsg =
        typeof (responseBody.error as Record<string, unknown> | undefined)?.message === 'string'
          ? String((responseBody.error as Record<string, unknown>).message)
          : `Meta Graph API merespons HTTP ${httpStatus}.`;

      if (isMetaTokenExpiredError(httpStatus, responseBody)) {
        await this.databaseService.runInTenantTransaction(data.tenantId, async (tx) =>
          tx
            .update(ctwaCapiLogs)
            .set({
              status: 'token_expired',
              httpStatus,
              attempts: sql`${ctwaCapiLogs.attempts} + 1`,
              fbtraceId,
              responseBody,
              errorMessage: 'Meta Access Token kedaluwarsa atau tidak valid. Perbarui token di Pengaturan Meta CAPI.',
              updatedAt: new Date(),
            })
            .where(eq(ctwaCapiLogs.id, log.id)),
        );
        await this.capiService.updateTokenHealth(data.tenantId, 'expired', metaErrMsg);
        // Do NOT retry expired tokens infinitely
        return;
      }

      await this.databaseService.runInTenantTransaction(data.tenantId, async (tx) =>
        tx
          .update(ctwaCapiLogs)
          .set({
            status: 'failed',
            httpStatus,
            attempts: sql`${ctwaCapiLogs.attempts} + 1`,
            fbtraceId,
            responseBody,
            errorMessage: metaErrMsg.slice(0, 500),
            updatedAt: new Date(),
          })
          .where(eq(ctwaCapiLogs.id, log.id)),
      );

      // Retry transient 429 / 5xx errors
      if (httpStatus === 429 || httpStatus >= 500) {
        throw new Error(metaErrMsg);
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Gagal mengirim event ke Meta Graph API.';
      if (httpStatus === 0) {
        await this.databaseService.runInTenantTransaction(data.tenantId, async (tx) =>
          tx
            .update(ctwaCapiLogs)
            .set({
              status: 'failed',
              attempts: sql`${ctwaCapiLogs.attempts} + 1`,
              errorMessage: msg.slice(0, 500),
              updatedAt: new Date(),
            })
            .where(eq(ctwaCapiLogs.id, log.id)),
        );
      }
      this.logger.warn(
        { tenantId: data.tenantId, logId: log.id, httpStatus, err: msg },
        'Meta CAPI delivery failed (will retry if transient)',
      );
      throw err;
    }
  }

  async onModuleDestroy(): Promise<void> {
    if (this.worker) {
      await this.worker.close();
    }
  }
}
