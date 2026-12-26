import { randomBytes, randomUUID } from 'crypto';
import {
  BadRequestException,
  Injectable,
  NotFoundException,
  Optional,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { and, eq, inArray, isNull } from 'drizzle-orm';
import { PinoLogger } from 'nestjs-pino';
import {
  ChannelStatus,
  EngineType,
  type ChannelDiagnosticInfo,
} from '@crm/shared';
import { CryptoService } from '../../common/crypto.service';
import { AuditLogService } from '../../database/audit-log.service';
import { DatabaseService } from '../../database/database.service';
import { contacts, tenants, waChannels } from '../../database/schema';
import { InboxGateway } from '../inbox/inbox.gateway';
import { EvolutionApiClient } from '../messaging/clients/evolution-api.client';
import { CreateChannelDto, TestMessageDto, UpdateChannelDto } from './dto/channel.dto';

type WaChannelRow = typeof waChannels.$inferSelect;

function maskToken(raw: string, prefixLen = 6, suffixLen = 4): string {
  if (!raw) return '••••';
  if (raw.length <= prefixLen + suffixLen) {
    return `${raw.slice(0, 2)}••••`;
  }
  return `${raw.slice(0, prefixLen)}••••${raw.slice(-suffixLen)}`;
}

function normalizePhoneNumber(raw?: string | null): string | null {
  if (!raw) return null;
  let digits = raw.replace(/[^0-9]/g, '');
  if (!digits) return null;
  if (digits.startsWith('0')) {
    digits = `62${digits.slice(1)}`;
  }
  return digits;
}

function normalizeRemoteStatus(state: string): ChannelStatus {
  const lower = state.toLowerCase();
  if (lower === 'open' || lower === 'connected') return ChannelStatus.CONNECTED;
  if (lower === 'connecting') return ChannelStatus.CONNECTING;
  return ChannelStatus.DISCONNECTED;
}

function translateGatewayError(err: unknown): { code: string; message: string } {
  const raw = err instanceof Error ? err.message : String(err ?? '');
  const lower = raw.toLowerCase();

  if (lower.includes('429') || lower.includes('rate limit') || lower.includes('too many')) {
    return {
      code: 'RATE_LIMITED',
      message:
        'Batas pengiriman sementara tercapai. Tunggu beberapa menit sebelum mengirim pesan lagi.',
    };
  }
  if (lower.includes('401') || lower.includes('unauthorized') || lower.includes('invalid token')) {
    return {
      code: 'AUTH_INVALID',
      message:
        'Kredensial koneksi tidak valid atau kedaluwarsa. Periksa kembali token API Anda.',
    };
  }
  if (lower.includes('abort') || lower.includes('timeout') || lower.includes('econnrefused')) {
    return {
      code: 'GATEWAY_UNREACHABLE',
      message:
        'Layanan gateway WhatsApp sedang tidak merespons. Coba beberapa saat lagi atau tekan Restart Sesi.',
    };
  }
  if (lower.includes('not found') || lower.includes('(404)')) {
    return {
      code: 'INSTANCE_NOT_FOUND',
      message:
        'Sesi WhatsApp belum aktif di server gateway. Silakan lakukan Scan QR ulang untuk menautkan perangkat.',
    };
  }
  if (lower.includes('disconnected') || lower.includes('close') || lower.includes('not connected')) {
    return {
      code: 'SESSION_DISCONNECTED',
      message:
        'Nomor WhatsApp sedang terputus. Pastikan HP terhubung internet lalu tekan Restart Sesi atau Scan QR.',
    };
  }
  return {
    code: 'GATEWAY_ERROR',
    message:
      'Terjadi kendala saat berkomunikasi dengan WhatsApp. Coba ulangi beberapa saat lagi.',
  };
}

function buildDiagnostic(
  effectiveStatus: string,
  errorCode: string | null,
  errorMessage: string | null,
  rateLimitedUntil: Date | null,
): ChannelDiagnosticInfo | null {
  if (effectiveStatus === ChannelStatus.RATE_LIMITED) {
    const untilText = rateLimitedUntil
      ? rateLimitedUntil.toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' })
      : 'beberapa menit lagi';
    return {
      code: 'RATE_LIMITED',
      severity: 'warning',
      summary: `Pengiriman dibatasi sementara hingga pukul ${untilText}.`,
      suggestion: 'Naikkan jeda pengiriman aman di tab Pengaturan agar nomor tetap aman.',
    };
  }

  if (effectiveStatus === ChannelStatus.QR_PENDING) {
    return {
      code: 'QR_PENDING',
      severity: 'info',
      summary: 'Menunggu pemindaian kode QR dari aplikasi WhatsApp.',
      suggestion: 'Buka WhatsApp di HP > Perangkat Tertaut > Tautkan Perangkat.',
    };
  }

  if (effectiveStatus === ChannelStatus.CONNECTING) {
    return {
      code: 'CONNECTING',
      severity: 'info',
      summary: 'Sedang memulihkan koneksi ke server WhatsApp...',
      suggestion: 'Tunggu beberapa detik lalu tekan Cek Status bila belum berubah.',
    };
  }

  if (errorCode || errorMessage) {
    return {
      code: errorCode ?? 'CONNECTION_ISSUE',
      severity: effectiveStatus === ChannelStatus.CONNECTED ? 'warning' : 'error',
      summary: errorMessage ?? 'Koneksi mengalami gangguan sementara.',
      suggestion:
        effectiveStatus === ChannelStatus.CONNECTED
          ? 'Pantau pengiriman berikutnya dan pastikan nomor aktif.'
          : 'Klik Restart Sesi atau Scan QR untuk menghubungkan ulang.',
    };
  }

  if (effectiveStatus === ChannelStatus.DISCONNECTED) {
    return {
      code: 'SESSION_DISCONNECTED',
      severity: 'error',
      summary: 'Nomor WhatsApp belum terhubung atau sesi telah berakhir.',
      suggestion: 'Klik Scan QR untuk menautkan perangkat kembali.',
    };
  }

  return null;
}

@Injectable()
export class ChannelsService {
  constructor(
    private readonly databaseService: DatabaseService,
    private readonly auditLogService: AuditLogService,
    private readonly evolutionClient: EvolutionApiClient,
    private readonly cryptoService: CryptoService,
    private readonly configService: ConfigService,
    private readonly logger: PinoLogger,
    @Optional() private readonly inboxGateway?: InboxGateway,
  ) {
    this.logger.setContext(ChannelsService.name);
  }

  private toSafeChannel(row: WaChannelRow) {
    let cloudNumberIdMasked: string | null = null;
    if (row.encryptedCredentials) {
      try {
        const parsed = JSON.parse(this.cryptoService.decrypt(row.encryptedCredentials)) as {
          numberId?: string;
        };
        if (parsed.numberId) {
          cloudNumberIdMasked = maskToken(String(parsed.numberId), 3, 4);
        }
      } catch {
        cloudNumberIdMasked = null;
      }
    }

    let webhookSecretMasked: string | null = null;
    if (row.webhookSecretEncrypted) {
      try {
        const secret = this.cryptoService.decrypt(row.webhookSecretEncrypted);
        webhookSecretMasked = maskToken(secret, 6, 4);
      } catch {
        webhookSecretMasked = 'whsec_••••';
      }
    }

    const now = new Date();
    const isRateLimited = Boolean(row.rateLimitedUntil && row.rateLimitedUntil > now);
    const effectiveStatus = isRateLimited ? ChannelStatus.RATE_LIMITED : row.status;

    const diagnostic = buildDiagnostic(
      effectiveStatus,
      row.lastErrorCode ?? null,
      row.lastErrorMessage ?? null,
      row.rateLimitedUntil ?? null,
    );

    const {
      encryptedCredentials: _encCreds,
      webhookSecretEncrypted: _encSecret,
      deletedAt: _deletedAt,
      deletedBy: _deletedBy,
      ...publicFields
    } = row;

    return {
      ...publicFields,
      status: row.status,
      effectiveStatus,
      numberKeyMasked: maskToken(row.numberKey, 6, 4),
      hasCloudCredentials: Boolean(row.encryptedCredentials),
      cloudNumberIdMasked,
      hasWebhookSecret: Boolean(row.webhookSecretEncrypted),
      webhookSecretMasked,
      diagnostic,
    };
  }

  private emitStatusChanged(
    tenantId: string,
    payload: {
      channelId: string;
      instanceName?: string;
      status: string;
      action: string;
    },
  ): void {
    this.inboxGateway?.emitToTenant(tenantId, 'channel:status_updated', {
      ...payload,
      updatedAt: new Date().toISOString(),
    });
  }

  async list(tenantId: string) {
    const rows = await this.databaseService.runInTenantTransaction(tenantId, async (tx) => {
      return tx
        .select()
        .from(waChannels)
        .where(
          and(
            isNull(waChannels.deletedAt),
            inArray(waChannels.engineType, [
              EngineType.WHATSAPP_CLOUD,
              EngineType.WHATSAPP_BAILEYS,
            ]),
          ),
        );
    });
    return rows.map((row) => this.toSafeChannel(row));
  }

  async create(tenantId: string, dto: CreateChannelDto) {
    const [tenant] = await this.databaseService.db
      .select({ shortId: tenants.shortId })
      .from(tenants)
      .where(eq(tenants.id, tenantId))
      .limit(1);

    if (!tenant) {
      throw new NotFoundException('Tenant tidak ditemukan.');
    }

    const trimmedName = dto.name?.trim();
    if (!trimmedName) {
      throw new BadRequestException('Nama nomor WhatsApp wajib diisi.');
    }

    const channelId = randomUUID();
    const channelShort = channelId.split('-')[0];
    const instanceName = `t_${tenant.shortId}_${channelShort}`;
    const numberKey = `nk_${randomBytes(18).toString('hex')}`;
    const normalizedPhone = normalizePhoneNumber(dto.phoneNumber);

    const encryptedCredentials = dto.cloudCredentials
      ? this.cryptoService.encrypt(JSON.stringify(dto.cloudCredentials))
      : null;

    const rawWebhookSecret =
      dto.webhookSecret?.trim() ||
      (dto.webhookForwardUrl ? `whsec_${randomBytes(20).toString('hex')}` : null);
    const webhookSecretEncrypted = rawWebhookSecret
      ? this.cryptoService.encrypt(rawWebhookSecret)
      : null;

    const globalWebhookUrl = this.configService.get<string>('EVOLUTION_GLOBAL_WEBHOOK_URL');
    try {
      await this.evolutionClient.createInstance({
        instanceName,
        engineType: dto.engineType,
        webhookUrl: globalWebhookUrl,
        cloudCredentials: dto.cloudCredentials,
      });
    } catch (err) {
      const translated = translateGatewayError(err);
      this.logger.error(
        {
          tenantId,
          channelId,
          instanceName,
          error: err instanceof Error ? err.message : String(err),
        },
        'Failed to create Evolution instance; attempting best-effort cleanup',
      );
      await this.evolutionClient.deleteInstance(instanceName);
      throw new ServiceUnavailableException(translated.message);
    }

    let created: WaChannelRow;
    try {
      created = await this.databaseService.runInTenantTransaction(tenantId, async (tx) => {
        const [row] = await tx
          .insert(waChannels)
          .values({
            id: channelId,
            tenantId,
            name: trimmedName,
            phoneNumber: normalizedPhone,
            instanceName,
            engineType: dto.engineType,
            numberKey,
            webhookForwardUrl: dto.webhookForwardUrl ?? null,
            webhookSecretEncrypted,
            delayConfig: dto.delayConfig ?? null,
            routingConfig: dto.routingConfig ?? null,
            autoReplyConfig: dto.autoReplyConfig ?? null,
            businessHours: dto.businessHours ?? null,
            poolGroup: dto.poolGroup ?? null,
            warmupDailyLimit: dto.warmupDailyLimit ?? 100,
            status: ChannelStatus.DISCONNECTED,
            encryptedCredentials,
          })
          .returning();
        return row;
      });
    } catch (err) {
      this.logger.error(
        {
          tenantId,
          channelId,
          instanceName,
          error: err instanceof Error ? err.message : 'Unknown error',
        },
        'Failed to persist channel in DB; rolling back Evolution instance',
      );
      await this.evolutionClient.deleteInstance(instanceName);
      throw err;
    }

    this.logger.info({ tenantId, channelId, instanceName }, 'Created WhatsApp channel');
    this.emitStatusChanged(tenantId, {
      channelId: created.id,
      instanceName: created.instanceName,
      status: created.status,
      action: 'created',
    });
    return this.toSafeChannel(created);
  }

  async update(tenantId: string, channelId: string, dto: UpdateChannelDto) {
    const updated = await this.databaseService.runInTenantTransaction(tenantId, async (tx) => {
      const [existing] = await tx
        .select()
        .from(waChannels)
        .where(and(eq(waChannels.id, channelId), isNull(waChannels.deletedAt)))
        .limit(1);

      if (!existing) {
        throw new NotFoundException('Nomor WhatsApp tidak ditemukan.');
      }

      if (
        dto.delayConfig &&
        dto.delayConfig.minDelayMs > dto.delayConfig.maxDelayMs
      ) {
        throw new BadRequestException(
          'Jeda minimum tidak boleh lebih besar dari jeda maksimum.',
        );
      }

      let nextEncryptedCredentials = existing.encryptedCredentials;
      let clearError = false;
      if (dto.cloudCredentials) {
        let merged: Record<string, string | undefined> = {};
        if (existing.encryptedCredentials) {
          try {
            merged = JSON.parse(
              this.cryptoService.decrypt(existing.encryptedCredentials),
            ) as Record<string, string | undefined>;
          } catch {
            merged = {};
          }
        }
        if (dto.cloudCredentials.token?.trim()) {
          merged.token = dto.cloudCredentials.token.trim();
        }
        if (dto.cloudCredentials.numberId !== undefined) {
          merged.numberId = dto.cloudCredentials.numberId.trim();
        }
        if (dto.cloudCredentials.businessId !== undefined) {
          merged.businessId = dto.cloudCredentials.businessId.trim();
        }
        nextEncryptedCredentials = this.cryptoService.encrypt(JSON.stringify(merged));
        clearError = true;
      }

      let nextWebhookSecretEncrypted = existing.webhookSecretEncrypted;
      if (dto.webhookSecret === null) {
        nextWebhookSecretEncrypted = null;
      } else if (typeof dto.webhookSecret === 'string' && dto.webhookSecret.trim()) {
        nextWebhookSecretEncrypted = this.cryptoService.encrypt(dto.webhookSecret.trim());
      } else if (dto.webhookForwardUrl && !existing.webhookSecretEncrypted) {
        nextWebhookSecretEncrypted = this.cryptoService.encrypt(
          `whsec_${randomBytes(20).toString('hex')}`,
        );
      }

      const [row] = await tx
        .update(waChannels)
        .set({
          name: dto.name !== undefined ? dto.name.trim() || existing.name : existing.name,
          phoneNumber:
            dto.phoneNumber !== undefined
              ? normalizePhoneNumber(dto.phoneNumber)
              : existing.phoneNumber,
          webhookForwardUrl:
            dto.webhookForwardUrl !== undefined
              ? dto.webhookForwardUrl
              : existing.webhookForwardUrl,
          webhookSecretEncrypted: nextWebhookSecretEncrypted,
          delayConfig: dto.delayConfig !== undefined ? dto.delayConfig : existing.delayConfig,
          routingConfig:
            dto.routingConfig !== undefined ? dto.routingConfig : existing.routingConfig,
          autoReplyConfig:
            dto.autoReplyConfig !== undefined ? dto.autoReplyConfig : existing.autoReplyConfig,
          businessHours:
            dto.businessHours !== undefined ? dto.businessHours : existing.businessHours,
          poolGroup: dto.poolGroup !== undefined ? dto.poolGroup : existing.poolGroup,
          warmupDailyLimit: dto.warmupDailyLimit ?? existing.warmupDailyLimit,
          encryptedCredentials: nextEncryptedCredentials,
          ...(clearError ? { lastErrorCode: null, lastErrorMessage: null } : {}),
          updatedAt: new Date(),
        })
        .where(and(eq(waChannels.id, channelId), isNull(waChannels.deletedAt)))
        .returning();

      return row;
    });

    return this.toSafeChannel(updated);
  }

  async remove(
    tenantId: string,
    channelId: string,
    actor?: { userId?: string | null; email?: string | null },
  ) {
    const existing = await this.databaseService.runInTenantTransaction(tenantId, async (tx) => {
      const [row] = await tx
        .select()
        .from(waChannels)
        .where(and(eq(waChannels.id, channelId), isNull(waChannels.deletedAt)))
        .limit(1);
      return row;
    });

    if (!existing) {
      throw new NotFoundException('Nomor WhatsApp tidak ditemukan.');
    }

    // Best-effort cleanup di Evolution API agar tidak menyisakan orphan session
    try {
      if (existing.engineType === EngineType.WHATSAPP_BAILEYS) {
        await this.evolutionClient.logoutInstance(existing.instanceName);
      }
      await this.evolutionClient.deleteInstance(existing.instanceName);
    } catch (err) {
      this.logger.warn(
        {
          tenantId,
          channelId,
          instanceName: existing.instanceName,
          error: err instanceof Error ? err.message : 'Unknown error',
        },
        'Failed to cleanup Evolution instance during channel removal',
      );
    }

    await this.databaseService.runInTenantTransaction(tenantId, async (tx) => {
      const deleted = await tx
        .update(waChannels)
        .set({
          deletedAt: new Date(),
          deletedBy: actor?.userId ?? null,
          status: ChannelStatus.DISCONNECTED,
          updatedAt: new Date(),
        })
        .where(and(eq(waChannels.id, channelId), isNull(waChannels.deletedAt)))
        .returning({
          id: waChannels.id,
          name: waChannels.name,
          phoneNumber: waChannels.phoneNumber,
        });

      if (deleted.length === 0) {
        throw new NotFoundException('Nomor WhatsApp tidak ditemukan.');
      }

      await this.auditLogService.log(tx, {
        tenantId,
        actorUserId: actor?.userId,
        actorEmail: actor?.email,
        action: 'wa_channel.deleted',
        targetType: 'wa_channel',
        targetId: channelId,
        metadata: { name: deleted[0].name, phoneNumber: deleted[0].phoneNumber },
      });
    });

    this.emitStatusChanged(tenantId, {
      channelId,
      instanceName: existing.instanceName,
      status: ChannelStatus.DISCONNECTED,
      action: 'deleted',
    });

    return { deleted: true, id: channelId };
  }

  async getQrCode(tenantId: string, channelId: string) {
    const channel = await this.databaseService.runInTenantTransaction(tenantId, async (tx) => {
      const [row] = await tx
        .select()
        .from(waChannels)
        .where(and(eq(waChannels.id, channelId), isNull(waChannels.deletedAt)))
        .limit(1);
      return row;
    });

    if (!channel) {
      throw new NotFoundException('Nomor WhatsApp tidak ditemukan.');
    }

    if (channel.engineType !== EngineType.WHATSAPP_BAILEYS) {
      throw new BadRequestException('QR Code hanya tersedia untuk nomor Personal (Baileys).');
    }

    if (channel.status === ChannelStatus.CONNECTED) {
      return {
        alreadyConnected: true,
        expiresInSeconds: 0,
        fetchedAt: new Date().toISOString(),
      };
    }

    try {
      const qr = await this.evolutionClient.getQrCode(channel.instanceName);

      if (channel.status === ChannelStatus.DISCONNECTED && (qr.base64 || qr.code || qr.pairingCode)) {
        await this.databaseService.runInTenantTransaction(tenantId, async (tx) => {
          await tx
            .update(waChannels)
            .set({
              status: ChannelStatus.QR_PENDING,
              lastErrorCode: null,
              lastErrorMessage: null,
              updatedAt: new Date(),
            })
            .where(and(eq(waChannels.id, channelId), isNull(waChannels.deletedAt)));
        });
        this.emitStatusChanged(tenantId, {
          channelId: channel.id,
          instanceName: channel.instanceName,
          status: ChannelStatus.QR_PENDING,
          action: 'qr_requested',
        });
      }

      return {
        ...qr,
        expiresInSeconds: 45,
        fetchedAt: new Date().toISOString(),
      };
    } catch (err) {
      const friendly = translateGatewayError(err);
      await this.databaseService.runInTenantTransaction(tenantId, async (tx) => {
        await tx
          .update(waChannels)
          .set({
            lastErrorCode: friendly.code,
            lastErrorMessage: friendly.message,
            lastHealthCheckAt: new Date(),
            updatedAt: new Date(),
          })
          .where(and(eq(waChannels.id, channelId), isNull(waChannels.deletedAt)));
      });
      throw new BadRequestException(friendly.message);
    }
  }

  async restart(tenantId: string, channelId: string) {
    const channel = await this.databaseService.runInTenantTransaction(tenantId, async (tx) => {
      const [row] = await tx
        .select()
        .from(waChannels)
        .where(and(eq(waChannels.id, channelId), isNull(waChannels.deletedAt)))
        .limit(1);
      return row;
    });

    if (!channel) {
      throw new NotFoundException('Nomor WhatsApp tidak ditemukan.');
    }

    const now = new Date();
    if (channel.engineType === EngineType.WHATSAPP_CLOUD) {
      const health = await this.checkHealth(tenantId, channelId);
      return { ok: true, status: health.channel.effectiveStatus };
    }

    try {
      await this.evolutionClient.restartInstance(channel.instanceName);
      await this.databaseService.runInTenantTransaction(tenantId, async (tx) => {
        await tx
          .update(waChannels)
          .set({
            status: ChannelStatus.CONNECTING,
            lastErrorCode: null,
            lastErrorMessage: null,
            lastHealthCheckAt: now,
            updatedAt: now,
          })
          .where(and(eq(waChannels.id, channelId), isNull(waChannels.deletedAt)));
      });

      this.emitStatusChanged(tenantId, {
        channelId,
        instanceName: channel.instanceName,
        status: ChannelStatus.CONNECTING,
        action: 'restarted',
      });

      return { ok: true, status: ChannelStatus.CONNECTING };
    } catch (err) {
      const friendly = translateGatewayError(err);
      await this.databaseService.runInTenantTransaction(tenantId, async (tx) => {
        await tx
          .update(waChannels)
          .set({
            lastErrorCode: friendly.code,
            lastErrorMessage: friendly.message,
            lastHealthCheckAt: now,
            updatedAt: now,
          })
          .where(and(eq(waChannels.id, channelId), isNull(waChannels.deletedAt)));
      });
      throw new BadRequestException(friendly.message);
    }
  }

  async checkHealth(tenantId: string, channelId: string) {
    const channel = await this.databaseService.runInTenantTransaction(tenantId, async (tx) => {
      const [row] = await tx
        .select()
        .from(waChannels)
        .where(and(eq(waChannels.id, channelId), isNull(waChannels.deletedAt)))
        .limit(1);
      return row;
    });

    if (!channel) {
      throw new NotFoundException('Nomor WhatsApp tidak ditemukan.');
    }

    const start = Date.now();
    const now = new Date();
    let normalized = normalizeRemoteStatus(channel.status);
    let lastErrorCode: string | null = channel.lastErrorCode ?? null;
    let lastErrorMessage: string | null = channel.lastErrorMessage ?? null;

    try {
      const stateRes = await this.evolutionClient.getConnectionState(channel.instanceName);
      normalized = normalizeRemoteStatus(stateRes.state);
      if (normalized === ChannelStatus.CONNECTED) {
        lastErrorCode = null;
        lastErrorMessage = null;
      } else if (normalized === ChannelStatus.DISCONNECTED && !lastErrorMessage) {
        lastErrorCode = 'SESSION_DISCONNECTED';
        lastErrorMessage =
          'Koneksi WhatsApp terputus dari perangkat. Silakan Restart Sesi atau Scan QR ulang.';
      }
    } catch (err) {
      const friendly = translateGatewayError(err);
      lastErrorCode = friendly.code;
      lastErrorMessage = friendly.message;
      normalized = ChannelStatus.DISCONNECTED;
    }

    const latencyMs = Date.now() - start;
    const statusToSave =
      channel.status === ChannelStatus.QR_PENDING && normalized === ChannelStatus.DISCONNECTED
        ? ChannelStatus.QR_PENDING
        : normalized;

    const updated = await this.databaseService.runInTenantTransaction(tenantId, async (tx) => {
      const [row] = await tx
        .update(waChannels)
        .set({
          status: statusToSave,
          lastHealthCheckAt: now,
          lastErrorCode,
          lastErrorMessage,
          ...(statusToSave === ChannelStatus.CONNECTED && channel.status !== ChannelStatus.CONNECTED
            ? { connectedAt: now }
            : {}),
          ...(statusToSave !== channel.status ? { updatedAt: now } : {}),
        })
        .where(and(eq(waChannels.id, channelId), isNull(waChannels.deletedAt)))
        .returning();
      return row;
    });

    if (statusToSave !== channel.status) {
      this.emitStatusChanged(tenantId, {
        channelId,
        instanceName: channel.instanceName,
        status: statusToSave,
        action: 'health_check',
      });
    }

    const safeChannel = this.toSafeChannel(updated);
    return {
      channel: safeChannel,
      checkedAt: now.toISOString(),
      latencyMs,
      diagnostic: safeChannel.diagnostic,
    };
  }

  async sendTestMessage(tenantId: string, channelId: string, dto: TestMessageDto) {
    const channel = await this.databaseService.runInTenantTransaction(tenantId, async (tx) => {
      const [row] = await tx
        .select()
        .from(waChannels)
        .where(and(eq(waChannels.id, channelId), isNull(waChannels.deletedAt)))
        .limit(1);
      return row;
    });

    if (!channel) {
      throw new NotFoundException('Nomor WhatsApp tidak ditemukan.');
    }

    if (channel.status !== ChannelStatus.CONNECTED && channel.status !== 'connected') {
      throw new BadRequestException(
        'Nomor WhatsApp sedang tidak terhubung. Hubungkan terlebih dahulu sebelum mengirim pesan uji coba.',
      );
    }

    const phone = normalizePhoneNumber(dto.phone);
    if (!phone || phone.length < 8) {
      throw new BadRequestException(
        'Nomor tujuan tidak valid. Gunakan format angka seperti 628123456789.',
      );
    }

    const message =
      dto.message?.trim() ||
      `Halo! Ini pesan uji coba dari nomor "${channel.name}" untuk memastikan koneksi WhatsApp CRM berjalan normal.`;

    const start = Date.now();
    try {
      const res = await this.evolutionClient.sendText(channel.instanceName, phone, message);
      const latencyMs = Date.now() - start;

      await this.databaseService.runInTenantTransaction(tenantId, async (tx) => {
        await tx
          .update(waChannels)
          .set({
            lastErrorCode: null,
            lastErrorMessage: null,
            lastHealthCheckAt: new Date(),
          })
          .where(and(eq(waChannels.id, channelId), isNull(waChannels.deletedAt)));
      });

      this.logger.info(
        { tenantId, channelId, phone, latencyMs, messageId: res.messageId },
        'Sent test WhatsApp message',
      );
      return {
        ok: true,
        messageId: res.messageId ?? null,
        phone,
        latencyMs,
      };
    } catch (err) {
      const friendly = translateGatewayError(err);
      await this.databaseService.runInTenantTransaction(tenantId, async (tx) => {
        await tx
          .update(waChannels)
          .set({
            lastErrorCode: friendly.code,
            lastErrorMessage: friendly.message,
            lastHealthCheckAt: new Date(),
          })
          .where(and(eq(waChannels.id, channelId), isNull(waChannels.deletedAt)));
      });
      throw new BadRequestException(friendly.message);
    }
  }

  async rotateWebhookSecret(tenantId: string, channelId: string) {
    const rawSecret = `whsec_${randomBytes(20).toString('hex')}`;
    const encrypted = this.cryptoService.encrypt(rawSecret);

    const updated = await this.databaseService.runInTenantTransaction(tenantId, async (tx) => {
      const [row] = await tx
        .update(waChannels)
        .set({
          webhookSecretEncrypted: encrypted,
          updatedAt: new Date(),
        })
        .where(and(eq(waChannels.id, channelId), isNull(waChannels.deletedAt)))
        .returning({ id: waChannels.id });
      return row;
    });

    if (!updated) {
      throw new NotFoundException('Nomor WhatsApp tidak ditemukan.');
    }

    return {
      secret: rawSecret,
      masked: maskToken(rawSecret, 6, 4),
    };
  }

  async syncStatus(tenantId: string) {
    const instances = await this.evolutionClient.fetchInstances();
    const statusMap = new Map(instances.map((i) => [i.instanceName, i.connectionStatus]));
    const now = new Date();
    const changed: Array<{ id: string; instanceName: string; status: string }> = [];

    const results = await this.databaseService.runInTenantTransaction(tenantId, async (tx) => {
      const channels = await tx
        .select()
        .from(waChannels)
        .where(
          and(
            isNull(waChannels.deletedAt),
            inArray(waChannels.engineType, [
              EngineType.WHATSAPP_CLOUD,
              EngineType.WHATSAPP_BAILEYS,
            ]),
          ),
        );
      const rows: Array<{ id: string; instanceName: string; status: string }> = [];

      for (const ch of channels) {
        const remoteStatus = statusMap.get(ch.instanceName) ?? ChannelStatus.DISCONNECTED;
        const normalized = normalizeRemoteStatus(remoteStatus);
        const statusToSave =
          ch.status === ChannelStatus.QR_PENDING && normalized === ChannelStatus.DISCONNECTED
            ? ChannelStatus.QR_PENDING
            : normalized;

        const patch: Partial<typeof waChannels.$inferInsert> = {
          lastHealthCheckAt: now,
        };
        if (statusToSave !== ch.status) {
          patch.status = statusToSave;
          patch.updatedAt = now;
          changed.push({ id: ch.id, instanceName: ch.instanceName, status: statusToSave });
        }
        if (statusToSave === ChannelStatus.CONNECTED) {
          patch.lastErrorCode = null;
          patch.lastErrorMessage = null;
          if (ch.status !== ChannelStatus.CONNECTED) {
            patch.connectedAt = now;
          }
        }

        await tx.update(waChannels).set(patch).where(eq(waChannels.id, ch.id));
        rows.push({ id: ch.id, instanceName: ch.instanceName, status: statusToSave });
      }

      return rows;
    });

    for (const item of changed) {
      this.emitStatusChanged(tenantId, {
        channelId: item.id,
        instanceName: item.instanceName,
        status: item.status,
        action: 'sync_status',
      });
    }

    return { synced: results.length, channels: results };
  }

  async disconnect(tenantId: string, channelId: string) {
    const channel = await this.databaseService.runInTenantTransaction(tenantId, async (tx) => {
      const [row] = await tx
        .select()
        .from(waChannels)
        .where(and(eq(waChannels.id, channelId), isNull(waChannels.deletedAt)))
        .limit(1);
      return row;
    });

    if (!channel) {
      throw new NotFoundException('Nomor WhatsApp tidak ditemukan.');
    }

    if (channel.engineType === EngineType.WHATSAPP_BAILEYS) {
      await this.evolutionClient.logoutInstance(channel.instanceName);
    }

    await this.databaseService.runInTenantTransaction(tenantId, async (tx) => {
      await tx
        .update(waChannels)
        .set({
          status: ChannelStatus.DISCONNECTED,
          lastErrorCode: null,
          lastErrorMessage: null,
          updatedAt: new Date(),
        })
        .where(and(eq(waChannels.id, channelId), isNull(waChannels.deletedAt)));
    });

    this.emitStatusChanged(tenantId, {
      channelId,
      instanceName: channel.instanceName,
      status: ChannelStatus.DISCONNECTED,
      action: 'disconnected',
    });

    return { ok: true, status: ChannelStatus.DISCONNECTED };
  }

  async syncContacts(tenantId: string, channelId: string) {
    const channel = await this.databaseService.runInTenantTransaction(tenantId, async (tx) => {
      const [row] = await tx
        .select()
        .from(waChannels)
        .where(and(eq(waChannels.id, channelId), isNull(waChannels.deletedAt)))
        .limit(1);
      return row;
    });

    if (!channel) {
      throw new NotFoundException('Nomor WhatsApp tidak ditemukan.');
    }

    const remoteContacts = await this.evolutionClient.fetchContacts(channel.instanceName);
    let syncedCount = 0;

    await this.databaseService.runInTenantTransaction(tenantId, async (tx) => {
      for (const rc of remoteContacts) {
        const jid = rc.remoteJid ?? rc.id ?? '';
        if (!jid || jid.endsWith('@g.us') || jid === 'status@broadcast') continue;
        const phone = jid.split('@')[0].replace(/[^0-9]/g, '');
        if (!phone || phone.length < 7) continue;

        const [existing] = await tx
          .select({ id: contacts.id })
          .from(contacts)
          .where(eq(contacts.phone, phone))
          .limit(1);

        if (!existing) {
          await tx.insert(contacts).values({
            tenantId,
            phone,
            name: rc.pushName?.trim() || null,
          });
          syncedCount += 1;
        }
      }
    });

    return { ok: true, synced: syncedCount, totalFetched: remoteContacts.length };
  }

  async updateWebhookBulk(tenantId: string, webhookUrl: string) {
    const channels = await this.databaseService.runInTenantTransaction(tenantId, async (tx) => {
      return tx
        .select()
        .from(waChannels)
        .where(
          and(
            isNull(waChannels.deletedAt),
            inArray(waChannels.engineType, [
              EngineType.WHATSAPP_CLOUD,
              EngineType.WHATSAPP_BAILEYS,
            ]),
          ),
        );
    });

    const updated: string[] = [];
    const failed: Array<{ id: string; name: string; reason: string }> = [];
    const CONCURRENCY = 5;

    for (let i = 0; i < channels.length; i += CONCURRENCY) {
      const batch = channels.slice(i, i + CONCURRENCY);
      const settled = await Promise.allSettled(
        batch.map((ch) => this.evolutionClient.setWebhook(ch.instanceName, webhookUrl)),
      );
      settled.forEach((result, idx) => {
        const ch = batch[idx];
        if (result.status === 'fulfilled') {
          updated.push(ch.instanceName);
        } else {
          const friendly = translateGatewayError(result.reason);
          failed.push({ id: ch.id, name: ch.name, reason: friendly.message });
          this.logger.warn(
            {
              tenantId,
              channelId: ch.id,
              instanceName: ch.instanceName,
              error: result.reason instanceof Error ? result.reason.message : 'Unknown error',
            },
            'Failed to update webhook URL for channel',
          );
        }
      });
    }

    return {
      updatedCount: updated.length,
      failedCount: failed.length,
      instances: updated,
      failed,
    };
  }
}
