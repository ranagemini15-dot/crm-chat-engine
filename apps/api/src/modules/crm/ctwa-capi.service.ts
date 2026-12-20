import { createHmac, randomUUID } from 'node:crypto';
import { BadRequestException, Injectable, NotFoundException, OnModuleDestroy } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Queue } from 'bullmq';
import { and, desc, eq, sql } from 'drizzle-orm';
import { QUEUE_CTWA_CAPI } from '@crm/shared';
import { CryptoService } from '../../common/crypto.service';
import { DatabaseService } from '../../database/database.service';
import { ctwaCapiConfigs, ctwaCapiLogs, ctwaCampaigns, contacts } from '../../database/schema';

export interface CtwaCapiJobData {
  tenantId: string;
  logId: string;
}

export interface UpsertCapiConfigInput {
  datasetId?: string | null;
  pageId?: string | null;
  wabaId?: string | null;
  graphApiVersion?: string;
  accessToken?: string;
  appSecret?: string;
  testEventCode?: string | null;
  isEnabled?: boolean;
}

export interface EnqueueCapiEventInput {
  tenantId: string;
  ctwaCampaignId?: string | null;
  ctwaEventId?: string | null;
  contactId?: string | null;
  dealId?: string | null;
  ctwaClid: string;
  eventName: string;
  valueAmount?: number | null;
  currency?: string | null;
  customData?: Record<string, unknown>;
}

export function computeAppSecretProof(accessToken: string, appSecret: string): string {
  return createHmac('sha256', appSecret).update(accessToken).digest('hex');
}

export function isMetaTokenExpiredError(httpStatus: number, responseBody: unknown): boolean {
  if (httpStatus === 401) return true;
  if (!responseBody || typeof responseBody !== 'object') return false;
  const err = (responseBody as { error?: { code?: number | string } }).error;
  const code = Number(err?.code);
  return code === 190 || code === 102 || code === 463 || code === 467;
}

export function buildMetaCapiPayload(params: {
  eventName: string;
  eventId: string;
  eventTimeSec?: number;
  ctwaClid: string;
  pageId?: string | null;
  valueAmount?: number | null;
  currency?: string | null;
  customData?: Record<string, unknown>;
  testEventCode?: string | null;
}): Record<string, unknown> {
  const userData: Record<string, unknown> = {
    ctwa_clid: params.ctwaClid,
  };
  if (params.pageId?.trim()) {
    userData.page_id = params.pageId.trim();
  }

  const customData: Record<string, unknown> = { ...(params.customData ?? {}) };
  if (params.valueAmount !== null && params.valueAmount !== undefined && Number.isFinite(params.valueAmount)) {
    customData.value = params.valueAmount;
    customData.currency = (params.currency || 'IDR').toUpperCase();
  } else if (params.currency && Object.keys(customData).length > 0 && !customData.currency) {
    customData.currency = params.currency.toUpperCase();
  }

  const eventEntry: Record<string, unknown> = {
    event_name: params.eventName,
    event_time: params.eventTimeSec ?? Math.floor(Date.now() / 1000),
    event_id: params.eventId,
    action_source: 'business_messaging',
    messaging_channel: 'whatsapp',
    user_data: userData,
  };

  if (Object.keys(customData).length > 0) {
    eventEntry.custom_data = customData;
  }

  const payload: Record<string, unknown> = {
    data: [eventEntry],
  };

  if (params.testEventCode?.trim()) {
    payload.test_event_code = params.testEventCode.trim();
  }

  return payload;
}

export function isCtwaMissingSchemaError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const obj = err as { code?: unknown; cause?: { code?: unknown } };
  const code = String(obj.code ?? obj.cause?.code ?? '');
  return code === '42703' || code === '42P01';
}

function maskSecret(plaintext: string): string {
  if (!plaintext) return '';
  if (plaintext.length <= 8) return '••••••••';
  return `${plaintext.slice(0, 4)}••••${plaintext.slice(-4)}`;
}

@Injectable()
export class CtwaCapiService implements OnModuleDestroy {
  private readonly capiQueue: Queue<CtwaCapiJobData>;

  constructor(
    private readonly databaseService: DatabaseService,
    private readonly configService: ConfigService,
    private readonly cryptoService: CryptoService,
  ) {
    this.capiQueue = new Queue<CtwaCapiJobData>(QUEUE_CTWA_CAPI, {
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

  private decryptSafe(cipher?: string | null): string {
    if (!cipher) return '';
    try {
      return this.cryptoService.decrypt(cipher);
    } catch {
      return '';
    }
  }

  async getConfigMasked(tenantId: string) {
    try {
      const [row] = await this.databaseService.runInTenantTransaction(tenantId, async (tx) =>
        tx
          .select()
          .from(ctwaCapiConfigs)
          .where(eq(ctwaCapiConfigs.tenantId, tenantId))
          .limit(1),
      );

      if (!row) {
        return {
          datasetId: '',
          pageId: '',
          wabaId: '',
          graphApiVersion: 'v21.0',
          testEventCode: '',
          isEnabled: false,
          hasAccessToken: false,
          maskedAccessToken: '',
          hasAppSecret: false,
          maskedAppSecret: '',
          tokenStatus: 'unconfigured' as const,
          tokenLastError: null as string | null,
          tokenCheckedAt: null as string | null,
        };
      }

      const plainToken = this.decryptSafe(row.encryptedAccessToken);
      const plainSecret = this.decryptSafe(row.encryptedAppSecret);

      return {
        datasetId: row.datasetId ?? '',
        pageId: row.pageId ?? '',
        wabaId: row.wabaId ?? '',
        graphApiVersion: row.graphApiVersion || 'v21.0',
        testEventCode: row.testEventCode ?? '',
        isEnabled: row.isEnabled,
        hasAccessToken: Boolean(plainToken),
        maskedAccessToken: maskSecret(plainToken),
        hasAppSecret: Boolean(plainSecret),
        maskedAppSecret: maskSecret(plainSecret),
        tokenStatus: row.tokenStatus,
        tokenLastError: row.tokenLastError,
        tokenCheckedAt: row.tokenCheckedAt ? row.tokenCheckedAt.toISOString() : null,
      };
    } catch (err) {
      if (isCtwaMissingSchemaError(err)) {
        return {
          datasetId: '',
          pageId: '',
          wabaId: '',
          graphApiVersion: 'v21.0',
          testEventCode: '',
          isEnabled: false,
          hasAccessToken: false,
          maskedAccessToken: '',
          hasAppSecret: false,
          maskedAppSecret: '',
          tokenStatus: 'unconfigured' as const,
          tokenLastError: 'Migrasi database 0030 belum dijalankan di server.',
          tokenCheckedAt: null as string | null,
        };
      }
      throw err;
    }
  }

  async getDecryptedConfig(tenantId: string) {
    const [row] = await this.databaseService.runInTenantTransaction(tenantId, async (tx) =>
      tx
        .select()
        .from(ctwaCapiConfigs)
        .where(eq(ctwaCapiConfigs.tenantId, tenantId))
        .limit(1),
    );
    if (!row) return null;
    return {
      ...row,
      accessToken: this.decryptSafe(row.encryptedAccessToken),
      appSecret: this.decryptSafe(row.encryptedAppSecret),
    };
  }

  async upsertConfig(tenantId: string, dto: UpsertCapiConfigInput) {
    const version = (dto.graphApiVersion?.trim() || 'v21.0').replace(/[^a-zA-Z0-9.]/g, '');
    if (!/^v\d+\.\d+$/.test(version)) {
      throw new BadRequestException('Versi Meta Graph API tidak valid (contoh: v21.0).');
    }

    await this.databaseService.runInTenantTransaction(tenantId, async (tx) => {
      const [existing] = await tx
        .select()
        .from(ctwaCapiConfigs)
        .where(eq(ctwaCapiConfigs.tenantId, tenantId))
        .limit(1);

      const nextEncryptedToken =
        dto.accessToken && dto.accessToken.trim()
          ? this.cryptoService.encrypt(dto.accessToken.trim())
          : existing?.encryptedAccessToken ?? null;

      const nextEncryptedSecret =
        dto.appSecret && dto.appSecret.trim()
          ? this.cryptoService.encrypt(dto.appSecret.trim())
          : existing?.encryptedAppSecret ?? null;

      const nextDatasetId =
        dto.datasetId !== undefined ? dto.datasetId?.trim() || null : existing?.datasetId ?? null;

      const tokenChanged = Boolean(dto.accessToken && dto.accessToken.trim());
      const nextStatus =
        !nextDatasetId || !nextEncryptedToken
          ? 'unconfigured'
          : tokenChanged
            ? 'valid'
            : existing?.tokenStatus ?? 'valid';

      if (existing) {
        await tx
          .update(ctwaCapiConfigs)
          .set({
            datasetId: nextDatasetId,
            pageId: dto.pageId !== undefined ? dto.pageId?.trim() || null : existing.pageId,
            wabaId: dto.wabaId !== undefined ? dto.wabaId?.trim() || null : existing.wabaId,
            graphApiVersion: version,
            encryptedAccessToken: nextEncryptedToken,
            encryptedAppSecret: nextEncryptedSecret,
            testEventCode:
              dto.testEventCode !== undefined
                ? dto.testEventCode?.trim() || null
                : existing.testEventCode,
            isEnabled: dto.isEnabled !== undefined ? dto.isEnabled : existing.isEnabled,
            tokenStatus: nextStatus,
            ...(tokenChanged ? { tokenLastError: null } : {}),
            updatedAt: new Date(),
          })
          .where(eq(ctwaCapiConfigs.id, existing.id));
      } else {
        await tx.insert(ctwaCapiConfigs).values({
          tenantId,
          datasetId: nextDatasetId,
          pageId: dto.pageId?.trim() || null,
          wabaId: dto.wabaId?.trim() || null,
          graphApiVersion: version,
          encryptedAccessToken: nextEncryptedToken,
          encryptedAppSecret: nextEncryptedSecret,
          testEventCode: dto.testEventCode?.trim() || null,
          isEnabled: dto.isEnabled ?? false,
          tokenStatus: nextStatus,
        });
      }
    });

    return this.getConfigMasked(tenantId);
  }

  async verifyCredentials(tenantId: string) {
    const cfg = await this.getDecryptedConfig(tenantId);
    if (!cfg || !cfg.datasetId || !cfg.accessToken) {
      return {
        ok: false,
        tokenStatus: 'unconfigured',
        message: 'Lengkapi Dataset/Pixel ID dan Meta Access Token terlebih dahulu.',
      };
    }

    const version = cfg.graphApiVersion || 'v21.0';
    const qs = new URLSearchParams({ fields: 'id,name' });
    if (cfg.appSecret) {
      qs.set('appsecret_proof', computeAppSecretProof(cfg.accessToken, cfg.appSecret));
    }

    const url = `https://graph.facebook.com/${version}/${encodeURIComponent(cfg.datasetId)}?${qs.toString()}`;
    let tokenStatus: 'valid' | 'expired' | 'error' = 'error';
    let message = 'Gagal memverifikasi kredensial Meta Graph API.';
    let datasetName: string | undefined;

    try {
      const res = await fetch(url, {
        method: 'GET',
        headers: { Authorization: `Bearer ${cfg.accessToken}` },
        signal: AbortSignal.timeout(10000),
      });
      const body = (await res.json().catch(() => ({}))) as {
        id?: string;
        name?: string;
        error?: { message?: string; code?: number };
      };

      if (res.ok && body.id) {
        tokenStatus = 'valid';
        datasetName = body.name;
        message = `Koneksi Meta CAPI aktif${body.name ? ` — Dataset: ${body.name}` : ''}.`;
      } else if (isMetaTokenExpiredError(res.status, body)) {
        tokenStatus = 'expired';
        message =
          'Meta Access Token sudah kedaluwarsa atau tidak valid. Silakan buat System User Token baru di Meta Business Manager.';
      } else {
        tokenStatus = 'error';
        message = body.error?.message || `Meta Graph API merespons HTTP ${res.status}.`;
      }
    } catch (err) {
      tokenStatus = 'error';
      message =
        err instanceof Error
          ? `Gagal menghubungi Meta Graph API: ${err.message}`
          : 'Gagal menghubungi Meta Graph API.';
    }

    await this.databaseService.runInTenantTransaction(tenantId, async (tx) =>
      tx
        .update(ctwaCapiConfigs)
        .set({
          tokenStatus,
          tokenLastError: tokenStatus === 'valid' ? null : message.slice(0, 400),
          tokenCheckedAt: new Date(),
          updatedAt: new Date(),
        })
        .where(eq(ctwaCapiConfigs.tenantId, tenantId)),
    );

    return { ok: tokenStatus === 'valid', tokenStatus, datasetName, message };
  }

  async enqueueConversionEvent(
    params: EnqueueCapiEventInput,
  ): Promise<{ enqueued: boolean; logId?: string; reason?: string }> {
    if (!params.ctwaClid || !params.ctwaClid.trim()) {
      return { enqueued: false, reason: 'missing_ctwa_clid' };
    }

    try {
      const cfg = await this.databaseService.runInTenantTransaction(params.tenantId, async (tx) => {
        const [row] = await tx
          .select({
            isEnabled: ctwaCapiConfigs.isEnabled,
            datasetId: ctwaCapiConfigs.datasetId,
            encryptedAccessToken: ctwaCapiConfigs.encryptedAccessToken,
            tokenStatus: ctwaCapiConfigs.tokenStatus,
            pageId: ctwaCapiConfigs.pageId,
            testEventCode: ctwaCapiConfigs.testEventCode,
          })
          .from(ctwaCapiConfigs)
          .where(eq(ctwaCapiConfigs.tenantId, params.tenantId))
          .limit(1);
        return row;
      });

      if (!cfg || !cfg.isEnabled || !cfg.datasetId || !cfg.encryptedAccessToken) {
        return { enqueued: false, reason: 'capi_not_configured' };
      }

      if (cfg.tokenStatus === 'expired') {
        return { enqueued: false, reason: 'token_expired' };
      }

      const eventId = randomUUID();
      const requestPayload = buildMetaCapiPayload({
        eventName: params.eventName,
        eventId,
        ctwaClid: params.ctwaClid.trim(),
        pageId: cfg.pageId,
        valueAmount: params.valueAmount,
        currency: params.currency,
        customData: params.customData,
        testEventCode: cfg.testEventCode,
      });

      const [log] = await this.databaseService.runInTenantTransaction(params.tenantId, async (tx) =>
        tx
          .insert(ctwaCapiLogs)
          .values({
            tenantId: params.tenantId,
            ctwaCampaignId: params.ctwaCampaignId ?? null,
            ctwaEventId: params.ctwaEventId ?? null,
            contactId: params.contactId ?? null,
            dealId: params.dealId ?? null,
            eventName: params.eventName,
            eventId,
            ctwaClid: params.ctwaClid.trim(),
            valueAmount: params.valueAmount ?? null,
            currency: (params.currency || 'IDR').toUpperCase(),
            status: 'queued',
            requestPayload,
          })
          .returning({ id: ctwaCapiLogs.id }),
      );

      await this.capiQueue.add(
        params.eventName,
        { tenantId: params.tenantId, logId: log.id },
        {
          jobId: `capi-${log.id}`,
          removeOnComplete: 500,
          removeOnFail: 500,
          attempts: 5,
          backoff: { type: 'exponential', delay: 5000 },
        },
      );

      return { enqueued: true, logId: log.id };
    } catch (err) {
      if (isCtwaMissingSchemaError(err)) {
        return { enqueued: false, reason: 'schema_not_migrated' };
      }
      return { enqueued: false, reason: err instanceof Error ? err.message : 'enqueue_error' };
    }
  }

  async listLogs(tenantId: string, limit = 50, status?: string) {
    const safeLimit = Math.min(Math.max(limit, 1), 200);
    try {
      return await this.databaseService.runInTenantTransaction(tenantId, async (tx) => {
        const cond =
          status && status !== 'all'
            ? and(eq(ctwaCapiLogs.tenantId, tenantId), eq(ctwaCapiLogs.status, status))
            : eq(ctwaCapiLogs.tenantId, tenantId);

        return tx
          .select({
            id: ctwaCapiLogs.id,
            ctwaCampaignId: ctwaCapiLogs.ctwaCampaignId,
            campaignName: ctwaCampaigns.name,
            contactId: ctwaCapiLogs.contactId,
            contactName: contacts.name,
            contactPhone: contacts.phone,
            eventName: ctwaCapiLogs.eventName,
            eventId: ctwaCapiLogs.eventId,
            ctwaClid: ctwaCapiLogs.ctwaClid,
            valueAmount: ctwaCapiLogs.valueAmount,
            currency: ctwaCapiLogs.currency,
            status: ctwaCapiLogs.status,
            httpStatus: ctwaCapiLogs.httpStatus,
            attempts: ctwaCapiLogs.attempts,
            fbtraceId: ctwaCapiLogs.fbtraceId,
            errorMessage: ctwaCapiLogs.errorMessage,
            sentAt: ctwaCapiLogs.sentAt,
            createdAt: ctwaCapiLogs.createdAt,
          })
          .from(ctwaCapiLogs)
          .leftJoin(ctwaCampaigns, eq(ctwaCapiLogs.ctwaCampaignId, ctwaCampaigns.id))
          .leftJoin(contacts, eq(ctwaCapiLogs.contactId, contacts.id))
          .where(cond)
          .orderBy(desc(ctwaCapiLogs.createdAt))
          .limit(safeLimit);
      });
    } catch (err) {
      if (isCtwaMissingSchemaError(err)) return [];
      throw err;
    }
  }

  async retryLog(tenantId: string, logId: string) {
    const [existing] = await this.databaseService.runInTenantTransaction(tenantId, async (tx) =>
      tx
        .select({ id: ctwaCapiLogs.id, status: ctwaCapiLogs.status })
        .from(ctwaCapiLogs)
        .where(eq(ctwaCapiLogs.id, logId))
        .limit(1),
    );
    if (!existing) {
      throw new NotFoundException('Log pengiriman Meta CAPI tidak ditemukan.');
    }

    await this.databaseService.runInTenantTransaction(tenantId, async (tx) =>
      tx
        .update(ctwaCapiLogs)
        .set({
          status: 'queued',
          errorMessage: null,
          updatedAt: new Date(),
        })
        .where(eq(ctwaCapiLogs.id, logId)),
    );

    await this.capiQueue.add(
      'retry',
      { tenantId, logId },
      {
        jobId: `capi-retry-${logId}-${Date.now()}`,
        removeOnComplete: 500,
        removeOnFail: 500,
        attempts: 3,
        backoff: { type: 'exponential', delay: 4000 },
      },
    );

    return { ok: true, logId, status: 'queued' };
  }

  async updateTokenHealth(
    tenantId: string,
    status: 'valid' | 'expired' | 'error',
    errorMsg?: string | null,
  ) {
    await this.databaseService.runInTenantTransaction(tenantId, async (tx) =>
      tx
        .update(ctwaCapiConfigs)
        .set({
          tokenStatus: status,
          tokenLastError: errorMsg ? errorMsg.slice(0, 400) : null,
          tokenCheckedAt: new Date(),
          updatedAt: new Date(),
        })
        .where(eq(ctwaCapiConfigs.tenantId, tenantId)),
    );
  }

  async getCapiSummaryCounts(tenantId: string) {
    try {
      const [row] = await this.databaseService.runInTenantTransaction(tenantId, async (tx) =>
        tx
          .select({
            sent: sql<number>`count(*) filter (where ${ctwaCapiLogs.status} = 'sent')::int`,
            failed: sql<number>`count(*) filter (where ${ctwaCapiLogs.status} in ('failed', 'token_expired'))::int`,
          })
          .from(ctwaCapiLogs),
      );
      return { sent: row?.sent ?? 0, failed: row?.failed ?? 0 };
    } catch (err) {
      if (isCtwaMissingSchemaError(err)) return { sent: 0, failed: 0 };
      throw err;
    }
  }

  async onModuleDestroy(): Promise<void> {
    await this.capiQueue.close();
  }
}
