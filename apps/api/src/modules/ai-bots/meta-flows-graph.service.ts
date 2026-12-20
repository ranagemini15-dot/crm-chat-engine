import { randomBytes } from 'node:crypto';
import {
  BadGatewayException,
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { and, eq, isNull } from 'drizzle-orm';
import { PinoLogger } from 'nestjs-pino';
import {
  generateMetaFlowJsonFromSteps,
  validateMetaFlowJson,
  type MetaFlowStatus,
} from '@crm/shared';
import { CryptoService } from '../../common/crypto.service';
import { AuditLogService } from '../../database/audit-log.service';
import { DatabaseService } from '../../database/database.service';
import { waFlowMetaConfigs, waFlows } from '../../database/schema';
import type { JwtUserPayload } from '../auth/jwt-auth.guard';
import {
  decryptMetaFlowRequest,
  decryptMetaFlowResponseForTest,
  encryptMetaFlowRequestForTest,
  encryptMetaFlowResponse,
  generateMetaFlowRsaKeyPair,
} from './meta-flow-crypto.util';

export interface SanitizedMetaFlowConfig {
  wabaId: string | null;
  phoneNumberId: string | null;
  graphApiVersion: string;
  endpointToken: string;
  hasAccessToken: boolean;
  hasAppSecret: boolean;
  hasPrivateKey: boolean;
  hasPassphrase: boolean;
  publicKeyPem: string | null;
  publicKeyUploadedAt: string | null;
  lastPingAt: string | null;
  isEnabled: boolean;
  updatedAt: string;
}

export interface UpdateMetaFlowConfigInput {
  wabaId?: string | null;
  phoneNumberId?: string | null;
  graphApiVersion?: string;
  accessToken?: string;
  appSecret?: string;
  privateKeyPem?: string;
  privateKeyPassphrase?: string;
  publicKeyPem?: string | null;
  clearCredentials?: boolean;
  isEnabled?: boolean;
}

@Injectable()
export class MetaFlowsGraphService {
  constructor(
    private readonly databaseService: DatabaseService,
    private readonly cryptoService: CryptoService,
    private readonly auditLogService: AuditLogService,
    private readonly logger: PinoLogger,
  ) {
    this.logger.setContext(MetaFlowsGraphService.name);
  }

  private sanitizeConfig(row: typeof waFlowMetaConfigs.$inferSelect): SanitizedMetaFlowConfig {
    return {
      wabaId: row.wabaId ?? null,
      phoneNumberId: row.phoneNumberId ?? null,
      graphApiVersion: row.graphApiVersion || 'v21.0',
      endpointToken: row.endpointToken,
      hasAccessToken: Boolean(row.encryptedAccessToken),
      hasAppSecret: Boolean(row.encryptedAppSecret),
      hasPrivateKey: Boolean(row.encryptedPrivateKey),
      hasPassphrase: Boolean(row.encryptedPrivateKeyPassphrase),
      publicKeyPem: row.publicKeyPem ?? null,
      publicKeyUploadedAt: row.publicKeyUploadedAt
        ? new Date(row.publicKeyUploadedAt).toISOString()
        : null,
      lastPingAt: row.lastPingAt ? new Date(row.lastPingAt).toISOString() : null,
      isEnabled: Boolean(row.isEnabled),
      updatedAt: new Date(row.updatedAt).toISOString(),
    };
  }

  private formatMetaError(rawText: string, status: number): string {
    try {
      const parsed = JSON.parse(rawText) as {
        error?: { message?: string; error_user_msg?: string; code?: number };
      };
      const userMsg = parsed.error?.error_user_msg || parsed.error?.message;
      if (userMsg) {
        return `Meta Graph API (${status}): ${userMsg}`;
      }
    } catch {
      // fallback below
    }
    return `Meta Graph API menolak permintaan (HTTP ${status}). Periksa WABA ID, Phone Number ID, dan Access Token.`;
  }

  async getOrCreateConfigRow(tenantId: string) {
    return this.databaseService.runInTenantTransaction(tenantId, async (tx) => {
      const [existing] = await tx
        .select()
        .from(waFlowMetaConfigs)
        .where(eq(waFlowMetaConfigs.tenantId, tenantId))
        .limit(1);
      if (existing) return existing;

      const [created] = await tx
        .insert(waFlowMetaConfigs)
        .values({
          tenantId,
          endpointToken: randomBytes(24).toString('hex'),
          graphApiVersion: 'v21.0',
          isEnabled: false,
        })
        .returning();
      return created;
    });
  }

  async getConfig(tenantId: string): Promise<SanitizedMetaFlowConfig> {
    const row = await this.getOrCreateConfigRow(tenantId);
    return this.sanitizeConfig(row);
  }

  async updateConfig(
    tenantId: string,
    user: JwtUserPayload | undefined,
    dto: UpdateMetaFlowConfigInput,
  ): Promise<SanitizedMetaFlowConfig> {
    await this.getOrCreateConfigRow(tenantId);

    const updated = await this.databaseService.runInTenantTransaction(tenantId, async (tx) => {
      const patch: Partial<typeof waFlowMetaConfigs.$inferInsert> = {
        updatedAt: new Date(),
      };

      if (dto.wabaId !== undefined) patch.wabaId = dto.wabaId?.trim() || null;
      if (dto.phoneNumberId !== undefined) patch.phoneNumberId = dto.phoneNumberId?.trim() || null;
      if (dto.graphApiVersion !== undefined) {
        const cleanVer = dto.graphApiVersion.trim();
        if (!/^v\d+\.\d+$/.test(cleanVer)) {
          throw new BadRequestException('Versi Graph API tidak valid (contoh: v21.0).');
        }
        patch.graphApiVersion = cleanVer;
      }
      if (dto.isEnabled !== undefined) patch.isEnabled = dto.isEnabled;
      if (dto.publicKeyPem !== undefined) patch.publicKeyPem = dto.publicKeyPem?.trim() || null;

      if (dto.clearCredentials) {
        patch.encryptedAccessToken = null;
        patch.encryptedAppSecret = null;
        patch.encryptedPrivateKey = null;
        patch.encryptedPrivateKeyPassphrase = null;
      } else {
        if (dto.accessToken && dto.accessToken.trim()) {
          patch.encryptedAccessToken = this.cryptoService.encrypt(dto.accessToken.trim());
        }
        if (dto.appSecret && dto.appSecret.trim()) {
          patch.encryptedAppSecret = this.cryptoService.encrypt(dto.appSecret.trim());
        }
        if (dto.privateKeyPem && dto.privateKeyPem.trim()) {
          if (!dto.privateKeyPem.includes('PRIVATE KEY')) {
            throw new BadRequestException('Format Private Key PEM tidak valid.');
          }
          patch.encryptedPrivateKey = this.cryptoService.encrypt(dto.privateKeyPem.trim());
        }
        if (dto.privateKeyPassphrase !== undefined && dto.privateKeyPassphrase.trim()) {
          patch.encryptedPrivateKeyPassphrase = this.cryptoService.encrypt(
            dto.privateKeyPassphrase.trim(),
          );
        }
      }

      const [row] = await tx
        .update(waFlowMetaConfigs)
        .set(patch)
        .where(eq(waFlowMetaConfigs.tenantId, tenantId))
        .returning();

      await this.auditLogService.log(tx, {
        tenantId,
        actorUserId: user?.sub,
        actorEmail: user?.email,
        action: 'wa_flow.meta_config_updated',
        targetType: 'wa_flow_meta_config',
        targetId: row.id,
        metadata: {
          hasAccessToken: Boolean(row.encryptedAccessToken),
          hasAppSecret: Boolean(row.encryptedAppSecret),
          hasPrivateKey: Boolean(row.encryptedPrivateKey),
          isEnabled: row.isEnabled,
        },
      });

      return row;
    });

    return this.sanitizeConfig(updated);
  }

  async generateAndStoreKeyPair(
    tenantId: string,
    user: JwtUserPayload | undefined,
  ): Promise<SanitizedMetaFlowConfig> {
    await this.getOrCreateConfigRow(tenantId);
    const { publicKeyPem, privateKeyPem } = generateMetaFlowRsaKeyPair();
    const encryptedPrivateKey = this.cryptoService.encrypt(privateKeyPem);

    const updated = await this.databaseService.runInTenantTransaction(tenantId, async (tx) => {
      const [row] = await tx
        .update(waFlowMetaConfigs)
        .set({
          publicKeyPem,
          encryptedPrivateKey,
          encryptedPrivateKeyPassphrase: null,
          publicKeyUploadedAt: null,
          isEnabled: true,
          updatedAt: new Date(),
        })
        .where(eq(waFlowMetaConfigs.tenantId, tenantId))
        .returning();

      await this.auditLogService.log(tx, {
        tenantId,
        actorUserId: user?.sub,
        actorEmail: user?.email,
        action: 'wa_flow.rsa_keypair_generated',
        targetType: 'wa_flow_meta_config',
        targetId: row.id,
        metadata: { keyLength: 2048 },
      });

      return row;
    });

    return this.sanitizeConfig(updated);
  }

  async uploadPublicKeyToMeta(
    tenantId: string,
    user: JwtUserPayload | undefined,
  ): Promise<{ ok: boolean; uploadedAt: string }> {
    const row = await this.getOrCreateConfigRow(tenantId);
    if (!row.phoneNumberId || !row.encryptedAccessToken || !row.publicKeyPem) {
      throw new BadRequestException(
        'Lengkapi Phone Number ID, Meta Access Token, dan Public Key RSA sebelum mengunggah ke Meta.',
      );
    }

    const accessToken = this.cryptoService.decrypt(row.encryptedAccessToken);
    const version = row.graphApiVersion || 'v21.0';
    const url = `https://graph.facebook.com/${version}/${encodeURIComponent(row.phoneNumberId)}/whatsapp_business_encryption`;

    const body = new URLSearchParams({
      business_public_key: row.publicKeyPem,
    });

    const res = await fetch(url, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: body.toString(),
      signal: AbortSignal.timeout(10_000),
    });

    if (!res.ok) {
      const errText = await res.text().catch(() => '');
      throw new BadGatewayException(this.formatMetaError(errText, res.status));
    }

    const now = new Date();
    await this.databaseService.runInTenantTransaction(tenantId, async (tx) => {
      await tx
        .update(waFlowMetaConfigs)
        .set({ publicKeyUploadedAt: now, updatedAt: now })
        .where(eq(waFlowMetaConfigs.tenantId, tenantId));

      await this.auditLogService.log(tx, {
        tenantId,
        actorUserId: user?.sub,
        actorEmail: user?.email,
        action: 'wa_flow.public_key_uploaded',
        targetType: 'wa_flow_meta_config',
        targetId: row.id,
        metadata: { phoneNumberId: row.phoneNumberId },
      });
    });

    return { ok: true, uploadedAt: now.toISOString() };
  }

  /**
   * Executes a real encrypted RSA-OAEP + AES-128-GCM ping round-trip using the stored tenant keypair.
   */
  async runSelfHealthPing(tenantId: string): Promise<{
    ok: boolean;
    latencyMs: number;
    status: string;
    message: string;
  }> {
    const start = Date.now();
    const row = await this.getOrCreateConfigRow(tenantId);
    if (!row.publicKeyPem || !row.encryptedPrivateKey) {
      throw new BadRequestException(
        'Kunci RSA belum tersedia. Klik "Buat Kunci RSA-2048" terlebih dahulu.',
      );
    }

    const privateKeyPem = this.cryptoService.decrypt(row.encryptedPrivateKey);
    const passphrase = row.encryptedPrivateKeyPassphrase
      ? this.cryptoService.decrypt(row.encryptedPrivateKeyPassphrase)
      : undefined;

    const testReq = encryptMetaFlowRequestForTest(
      { version: '3.0', action: 'ping' },
      row.publicKeyPem,
    );
    const { decryptedBody, aesKeyBuffer, initialVectorBuffer } = decryptMetaFlowRequest(
      testReq.body,
      privateKeyPem,
      passphrase,
    );
    const encryptedReply = encryptMetaFlowResponse(
      { version: String(decryptedBody.version ?? '3.0'), data: { status: 'active' } },
      aesKeyBuffer,
      initialVectorBuffer,
    );
    const decodedReply = decryptMetaFlowResponseForTest(
      encryptedReply,
      testReq.aesKeyBuffer,
      testReq.initialVectorBuffer,
    );

    const status = String((decodedReply.data as { status?: string } | undefined)?.status ?? 'unknown');
    const latencyMs = Date.now() - start;

    await this.databaseService.runInTenantTransaction(tenantId, async (tx) =>
      tx
        .update(waFlowMetaConfigs)
        .set({ lastPingAt: new Date(), updatedAt: new Date() })
        .where(eq(waFlowMetaConfigs.tenantId, tenantId)),
    );

    return {
      ok: status === 'active',
      latencyMs,
      status,
      message:
        status === 'active'
          ? `Uji enkripsi RSA-OAEP + AES-128-GCM sukses (${latencyMs} ms). Endpoint siap menerima ping dari Meta.`
          : 'Uji ping tidak mengembalikan status active.',
    };
  }

  private async fetchMetaFlowDetails(
    graphVersion: string,
    metaFlowId: string,
    accessToken: string,
  ): Promise<{
    status: MetaFlowStatus;
    validationErrors: Array<Record<string, unknown>>;
    previewUrl: string | null;
  }> {
    const url = `https://graph.facebook.com/${graphVersion}/${encodeURIComponent(metaFlowId)}?fields=status,validation_errors,preview.invalidate(false)`;
    const res = await fetch(url, {
      method: 'GET',
      headers: { Authorization: `Bearer ${accessToken}` },
      signal: AbortSignal.timeout(10_000),
    });

    if (!res.ok) {
      const errText = await res.text().catch(() => '');
      throw new BadGatewayException(this.formatMetaError(errText, res.status));
    }

    const json = (await res.json()) as {
      status?: string;
      validation_errors?: Array<Record<string, unknown>>;
      preview?: { preview_url?: string };
    };

    const validStatuses: MetaFlowStatus[] = [
      'DRAFT',
      'PUBLISHED',
      'DEPRECATED',
      'THROTTLED',
      'BLOCKED',
    ];
    const upper = (json.status ?? 'DRAFT').toUpperCase() as MetaFlowStatus;
    return {
      status: validStatuses.includes(upper) ? upper : 'DRAFT',
      validationErrors: Array.isArray(json.validation_errors) ? json.validation_errors : [],
      previewUrl: json.preview?.preview_url ?? null,
    };
  }

  async syncFlowToMeta(
    tenantId: string,
    user: JwtUserPayload | undefined,
    flowId: string,
    publicEndpointBaseUrl?: string,
  ) {
    const config = await this.getOrCreateConfigRow(tenantId);
    if (!config.wabaId || !config.encryptedAccessToken) {
      throw new BadRequestException(
        'Lengkapi WABA ID dan Meta Access Token di pengaturan Enkripsi & Meta API terlebih dahulu.',
      );
    }

    const flow = await this.databaseService.runInTenantTransaction(tenantId, async (tx) => {
      const [row] = await tx
        .select()
        .from(waFlows)
        .where(and(eq(waFlows.id, flowId), isNull(waFlows.deletedAt)))
        .limit(1);
      if (!row) throw new NotFoundException('WhatsApp Flow tidak ditemukan.');
      return row;
    });

    const flowJson =
      flow.flowJson ??
      generateMetaFlowJsonFromSteps({
        flowName: flow.name,
        steps: flow.steps ?? [],
      });

    const validation = validateMetaFlowJson(flowJson);
    if (!validation.valid) {
      throw new BadRequestException({
        message: 'Skema Flow JSON belum lolos validasi Meta. Perbaiki error sebelum sinkronisasi.',
        validation,
      });
    }

    const accessToken = this.cryptoService.decrypt(config.encryptedAccessToken);
    const version = config.graphApiVersion || 'v21.0';
    let metaFlowId = flow.metaFlowId?.trim() || '';

    // 1. Create draft flow in Meta if no metaFlowId yet
    if (!metaFlowId) {
      const endpointUri = publicEndpointBaseUrl
        ? `${publicEndpointBaseUrl.replace(/\/$/, '')}/api/webhooks/meta-flows/${config.endpointToken}`
        : undefined;

      const createRes = await fetch(
        `https://graph.facebook.com/${version}/${encodeURIComponent(config.wabaId)}/flows`,
        {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${accessToken}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            name: flow.name.slice(0, 120),
            categories: flow.metaCategories?.length ? flow.metaCategories : ['OTHER'],
            ...(endpointUri ? { endpoint_uri: endpointUri } : {}),
          }),
          signal: AbortSignal.timeout(10_000),
        },
      );

      if (!createRes.ok) {
        const errText = await createRes.text().catch(() => '');
        throw new BadGatewayException(this.formatMetaError(errText, createRes.status));
      }

      const createdJson = (await createRes.json()) as { id?: string };
      if (!createdJson.id) {
        throw new BadGatewayException('Meta tidak mengembalikan ID Flow baru.');
      }
      metaFlowId = createdJson.id;
    }

    // 2. Upload flow.json asset
    const formData = new FormData();
    formData.append('name', 'flow.json');
    formData.append('asset_type', 'FLOW_JSON');
    formData.append(
      'file',
      new Blob([JSON.stringify(flowJson, null, 2)], { type: 'application/json' }),
      'flow.json',
    );

    const assetRes = await fetch(
      `https://graph.facebook.com/${version}/${encodeURIComponent(metaFlowId)}/assets`,
      {
        method: 'POST',
        headers: { Authorization: `Bearer ${accessToken}` },
        body: formData,
        signal: AbortSignal.timeout(12_000),
      },
    );

    if (!assetRes.ok) {
      const errText = await assetRes.text().catch(() => '');
      throw new BadGatewayException(this.formatMetaError(errText, assetRes.status));
    }

    // 3. Pull back latest status & validation errors
    const details = await this.fetchMetaFlowDetails(version, metaFlowId, accessToken);

    const updated = await this.databaseService.runInTenantTransaction(tenantId, async (tx) => {
      const [row] = await tx
        .update(waFlows)
        .set({
          metaFlowId,
          flowJson,
          metaStatus: details.status,
          metaValidationErrors: details.validationErrors,
          metaPreviewUrl: details.previewUrl,
          metaSyncedAt: new Date(),
          updatedAt: new Date(),
        })
        .where(eq(waFlows.id, flowId))
        .returning();

      await this.auditLogService.log(tx, {
        tenantId,
        actorUserId: user?.sub,
        actorEmail: user?.email,
        action: 'wa_flow.meta_synced',
        targetType: 'wa_flow',
        targetId: flowId,
        metadata: { metaFlowId, status: details.status, errorCount: details.validationErrors.length },
      });

      const { encryptedSecrets, ...safe } = row;
      return { ...safe, hasWebhookSecrets: Boolean(encryptedSecrets) };
    });

    return { flow: updated, validation };
  }

  async publishFlowOnMeta(
    tenantId: string,
    user: JwtUserPayload | undefined,
    flowId: string,
  ) {
    const config = await this.getOrCreateConfigRow(tenantId);
    if (!config.encryptedAccessToken) {
      throw new BadRequestException('Meta Access Token belum dikonfigurasi.');
    }

    const flow = await this.databaseService.runInTenantTransaction(tenantId, async (tx) => {
      const [row] = await tx
        .select()
        .from(waFlows)
        .where(and(eq(waFlows.id, flowId), isNull(waFlows.deletedAt)))
        .limit(1);
      if (!row) throw new NotFoundException('WhatsApp Flow tidak ditemukan.');
      return row;
    });

    if (!flow.metaFlowId) {
      throw new BadRequestException(
        'Flow ini belum disinkronkan ke Meta. Klik "Sync ke Meta" terlebih dahulu.',
      );
    }

    const flowJson =
      flow.flowJson ??
      generateMetaFlowJsonFromSteps({
        flowName: flow.name,
        steps: flow.steps ?? [],
      });
    const validation = validateMetaFlowJson(flowJson);
    if (!validation.valid) {
      throw new BadRequestException({
        message: 'Tidak dapat mem-publish karena skema Flow JSON masih memiliki error validasi.',
        validation,
      });
    }

    const accessToken = this.cryptoService.decrypt(config.encryptedAccessToken);
    const version = config.graphApiVersion || 'v21.0';
    const res = await fetch(
      `https://graph.facebook.com/${version}/${encodeURIComponent(flow.metaFlowId)}/publish`,
      {
        method: 'POST',
        headers: { Authorization: `Bearer ${accessToken}` },
        signal: AbortSignal.timeout(10_000),
      },
    );

    if (!res.ok) {
      const errText = await res.text().catch(() => '');
      throw new BadGatewayException(this.formatMetaError(errText, res.status));
    }

    return this.databaseService.runInTenantTransaction(tenantId, async (tx) => {
      const [row] = await tx
        .update(waFlows)
        .set({
          metaStatus: 'PUBLISHED',
          metaValidationErrors: [],
          metaSyncedAt: new Date(),
          isActive: true,
          updatedAt: new Date(),
        })
        .where(eq(waFlows.id, flowId))
        .returning();

      await this.auditLogService.log(tx, {
        tenantId,
        actorUserId: user?.sub,
        actorEmail: user?.email,
        action: 'wa_flow.meta_published',
        targetType: 'wa_flow',
        targetId: flowId,
        metadata: { metaFlowId: flow.metaFlowId },
      });

      const { encryptedSecrets, ...safe } = row;
      return { ...safe, hasWebhookSecrets: Boolean(encryptedSecrets) };
    });
  }

  async deprecateFlowOnMeta(
    tenantId: string,
    user: JwtUserPayload | undefined,
    flowId: string,
  ) {
    const config = await this.getOrCreateConfigRow(tenantId);
    if (!config.encryptedAccessToken) {
      throw new BadRequestException('Meta Access Token belum dikonfigurasi.');
    }

    const flow = await this.databaseService.runInTenantTransaction(tenantId, async (tx) => {
      const [row] = await tx
        .select()
        .from(waFlows)
        .where(and(eq(waFlows.id, flowId), isNull(waFlows.deletedAt)))
        .limit(1);
      if (!row) throw new NotFoundException('WhatsApp Flow tidak ditemukan.');
      return row;
    });

    if (!flow.metaFlowId) {
      throw new BadRequestException('Flow ini belum memiliki Meta Flow ID.');
    }

    const accessToken = this.cryptoService.decrypt(config.encryptedAccessToken);
    const version = config.graphApiVersion || 'v21.0';
    const res = await fetch(
      `https://graph.facebook.com/${version}/${encodeURIComponent(flow.metaFlowId)}/deprecate`,
      {
        method: 'POST',
        headers: { Authorization: `Bearer ${accessToken}` },
        signal: AbortSignal.timeout(10_000),
      },
    );

    if (!res.ok) {
      const errText = await res.text().catch(() => '');
      throw new BadGatewayException(this.formatMetaError(errText, res.status));
    }

    return this.databaseService.runInTenantTransaction(tenantId, async (tx) => {
      const [row] = await tx
        .update(waFlows)
        .set({
          metaStatus: 'DEPRECATED',
          isActive: false,
          metaSyncedAt: new Date(),
          updatedAt: new Date(),
        })
        .where(eq(waFlows.id, flowId))
        .returning();

      await this.auditLogService.log(tx, {
        tenantId,
        actorUserId: user?.sub,
        actorEmail: user?.email,
        action: 'wa_flow.meta_deprecated',
        targetType: 'wa_flow',
        targetId: flowId,
        metadata: { metaFlowId: flow.metaFlowId },
      });

      const { encryptedSecrets, ...safe } = row;
      return { ...safe, hasWebhookSecrets: Boolean(encryptedSecrets) };
    });
  }

  async refreshFlowMetaStatus(tenantId: string, flowId: string) {
    const config = await this.getOrCreateConfigRow(tenantId);
    if (!config.encryptedAccessToken) {
      throw new BadRequestException('Meta Access Token belum dikonfigurasi.');
    }

    const flow = await this.databaseService.runInTenantTransaction(tenantId, async (tx) => {
      const [row] = await tx
        .select()
        .from(waFlows)
        .where(and(eq(waFlows.id, flowId), isNull(waFlows.deletedAt)))
        .limit(1);
      if (!row) throw new NotFoundException('WhatsApp Flow tidak ditemukan.');
      return row;
    });

    if (!flow.metaFlowId) {
      throw new BadRequestException('Flow ini belum memiliki Meta Flow ID.');
    }

    const accessToken = this.cryptoService.decrypt(config.encryptedAccessToken);
    const version = config.graphApiVersion || 'v21.0';
    const details = await this.fetchMetaFlowDetails(version, flow.metaFlowId, accessToken);

    return this.databaseService.runInTenantTransaction(tenantId, async (tx) => {
      const [row] = await tx
        .update(waFlows)
        .set({
          metaStatus: details.status,
          metaValidationErrors: details.validationErrors,
          metaPreviewUrl: details.previewUrl,
          metaSyncedAt: new Date(),
          updatedAt: new Date(),
        })
        .where(eq(waFlows.id, flowId))
        .returning();

      const { encryptedSecrets, ...safe } = row;
      return { ...safe, hasWebhookSecrets: Boolean(encryptedSecrets) };
    });
  }
}
