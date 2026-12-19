import { randomBytes, randomUUID } from 'crypto';
import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { and, eq, isNull } from 'drizzle-orm';
import { PinoLogger } from 'nestjs-pino';
import { ChannelStatus, EngineType } from '@crm/shared';
import { CryptoService } from '../../common/crypto.service';
import { AuditLogService } from '../../database/audit-log.service';
import { DatabaseService } from '../../database/database.service';
import { tenants, waChannels, contacts } from '../../database/schema';
import { EvolutionApiClient } from '../messaging/clients/evolution-api.client';
import { CreateChannelDto, UpdateChannelDto } from './dto/channel.dto';

@Injectable()
export class ChannelsService {
  constructor(
    private readonly databaseService: DatabaseService,
    private readonly auditLogService: AuditLogService,
    private readonly evolutionClient: EvolutionApiClient,
    private readonly cryptoService: CryptoService,
    private readonly configService: ConfigService,
    private readonly logger: PinoLogger,
  ) {
    this.logger.setContext(ChannelsService.name);
  }

  async list(tenantId: string) {
    return this.databaseService.runInTenantTransaction(tenantId, async (tx) => {
      return tx.select().from(waChannels).where(isNull(waChannels.deletedAt));
    });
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

    const channelId = randomUUID();
    const channelShort = channelId.split('-')[0];
    const instanceName = `t_${tenant.shortId}_${channelShort}`;
    const numberKey = `nk_${randomBytes(18).toString('hex')}`;

    const encryptedCredentials = dto.cloudCredentials
      ? this.cryptoService.encrypt(JSON.stringify(dto.cloudCredentials))
      : null;

    const globalWebhookUrl = this.configService.get<string>('EVOLUTION_GLOBAL_WEBHOOK_URL');
    await this.evolutionClient.createInstance({
      instanceName,
      engineType: dto.engineType,
      webhookUrl: globalWebhookUrl,
      cloudCredentials: dto.cloudCredentials,
    });

    const created = await this.databaseService.runInTenantTransaction(tenantId, async (tx) => {
      const [row] = await tx
        .insert(waChannels)
        .values({
          id: channelId,
          tenantId,
          name: dto.name,
          phoneNumber: dto.phoneNumber ?? null,
          instanceName,
          engineType: dto.engineType,
          numberKey,
          webhookForwardUrl: dto.webhookForwardUrl ?? null,
          delayConfig: dto.delayConfig ?? null,
          poolGroup: dto.poolGroup ?? null,
          warmupDailyLimit: dto.warmupDailyLimit ?? 100,
          status: ChannelStatus.DISCONNECTED,
          encryptedCredentials,
        })
        .returning();
      return row;
    });

    this.logger.info({ tenantId, channelId, instanceName }, 'Created WhatsApp channel');
    return created;
  }

  async update(tenantId: string, channelId: string, dto: UpdateChannelDto) {
    return this.databaseService.runInTenantTransaction(tenantId, async (tx) => {
      const [existing] = await tx
        .select()
        .from(waChannels)
        .where(eq(waChannels.id, channelId))
        .limit(1);

      if (!existing) {
        throw new NotFoundException('Nomor WhatsApp tidak ditemukan.');
      }

      const [updated] = await tx
        .update(waChannels)
        .set({
          name: dto.name ?? existing.name,
          phoneNumber: dto.phoneNumber !== undefined ? dto.phoneNumber : existing.phoneNumber,
          webhookForwardUrl:
            dto.webhookForwardUrl !== undefined ? dto.webhookForwardUrl : existing.webhookForwardUrl,
          delayConfig: dto.delayConfig !== undefined ? dto.delayConfig : existing.delayConfig,
          poolGroup: dto.poolGroup !== undefined ? dto.poolGroup : existing.poolGroup,
          warmupDailyLimit: dto.warmupDailyLimit ?? existing.warmupDailyLimit,
          updatedAt: new Date(),
        })
        .where(eq(waChannels.id, channelId))
        .returning();

      return updated;
    });
  }

  async remove(
    tenantId: string,
    channelId: string,
    actor?: { userId?: string | null; email?: string | null },
  ) {
    return this.databaseService.runInTenantTransaction(tenantId, async (tx) => {
      const deleted = await tx
        .update(waChannels)
        .set({
          deletedAt: new Date(),
          deletedBy: actor?.userId ?? null,
          status: ChannelStatus.DISCONNECTED,
          updatedAt: new Date(),
        })
        .where(and(eq(waChannels.id, channelId), isNull(waChannels.deletedAt)))
        .returning({ id: waChannels.id, name: waChannels.name, phoneNumber: waChannels.phoneNumber });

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

      return { deleted: true, id: channelId };
    });
  }

  async getQrCode(tenantId: string, channelId: string) {
    const channel = await this.databaseService.runInTenantTransaction(tenantId, async (tx) => {
      const [row] = await tx
        .select()
        .from(waChannels)
        .where(eq(waChannels.id, channelId))
        .limit(1);
      return row;
    });

    if (!channel) {
      throw new NotFoundException('Nomor WhatsApp tidak ditemukan.');
    }

    if (channel.engineType !== EngineType.WHATSAPP_BAILEYS) {
      throw new BadRequestException('QR Code hanya tersedia untuk nomor Personal (Baileys).');
    }

    return this.evolutionClient.getQrCode(channel.instanceName);
  }

  async syncStatus(tenantId: string) {
    const instances = await this.evolutionClient.fetchInstances();
    const statusMap = new Map(instances.map((i) => [i.instanceName, i.connectionStatus]));

    return this.databaseService.runInTenantTransaction(tenantId, async (tx) => {
      const channels = await tx.select().from(waChannels);
      const results: Array<{ id: string; instanceName: string; status: string }> = [];

      for (const ch of channels) {
        const remoteStatus = statusMap.get(ch.instanceName) ?? ChannelStatus.DISCONNECTED;
        const normalized =
          remoteStatus === 'open'
            ? ChannelStatus.CONNECTED
            : remoteStatus === 'connecting'
              ? ChannelStatus.CONNECTING
              : ChannelStatus.DISCONNECTED;

        if (normalized !== ch.status) {
          await tx
            .update(waChannels)
            .set({ status: normalized, updatedAt: new Date() })
            .where(eq(waChannels.id, ch.id));
        }

        results.push({ id: ch.id, instanceName: ch.instanceName, status: normalized });
      }

      return { synced: results.length, channels: results };
    });
  }

  async disconnect(tenantId: string, channelId: string) {
    const channel = await this.databaseService.runInTenantTransaction(tenantId, async (tx) => {
      const [row] = await tx
        .select()
        .from(waChannels)
        .where(eq(waChannels.id, channelId))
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
        .set({ status: ChannelStatus.DISCONNECTED, updatedAt: new Date() })
        .where(eq(waChannels.id, channelId));
    });

    return { ok: true, status: ChannelStatus.DISCONNECTED };
  }

  async syncContacts(tenantId: string, channelId: string) {
    const channel = await this.databaseService.runInTenantTransaction(tenantId, async (tx) => {
      const [row] = await tx
        .select()
        .from(waChannels)
        .where(eq(waChannels.id, channelId))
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
      return tx.select().from(waChannels);
    });

    const updated: string[] = [];
    for (const ch of channels) {
      await this.evolutionClient.setWebhook(ch.instanceName, webhookUrl);
      updated.push(ch.instanceName);
    }

    return { updatedCount: updated.length, instances: updated };
  }
}
