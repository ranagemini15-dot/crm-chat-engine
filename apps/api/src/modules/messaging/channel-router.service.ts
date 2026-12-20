import { BadRequestException, Injectable, ServiceUnavailableException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { eq } from 'drizzle-orm';
import { PinoLogger } from 'nestjs-pino';
import {
  ChannelStatus,
  EngineType,
  RoutingPurpose,
  type UnifiedMessagePayload,
} from '@crm/shared';
import { DatabaseService } from '../../database/database.service';
import { waChannels } from '../../database/schema';
import { RedisService } from '../redis/redis.service';
import { EvolutionApiClient, type EvolutionSendResult } from './clients/evolution-api.client';
import { CtaFallbackTransformer } from './cta-fallback.transformer';

type WaChannelRow = typeof waChannels.$inferSelect;

@Injectable()
export class ChannelRouterService {
  private readonly allowBaileysBroadcastFallback: boolean;
  private readonly shortlinkBaseUrl: string;

  constructor(
    private readonly databaseService: DatabaseService,
    private readonly redisService: RedisService,
    private readonly evolutionClient: EvolutionApiClient,
    private readonly ctaTransformer: CtaFallbackTransformer,
    private readonly configService: ConfigService,
    private readonly logger: PinoLogger,
  ) {
    this.logger.setContext(ChannelRouterService.name);
    this.allowBaileysBroadcastFallback =
      this.configService.get<string>('ALLOW_BAILEYS_BROADCAST_FALLBACK', 'false') === 'true';
    this.shortlinkBaseUrl = this.configService.get<string>(
      'SHORTLINK_BASE_URL',
      'http://localhost:3001',
    );
  }

  async selectChannel(
    tenantId: string,
    purpose: RoutingPurpose,
    preferredChannelId?: string,
  ): Promise<WaChannelRow> {
    const channels = await this.databaseService.runInTenantTransaction(tenantId, async (tx) => {
      return tx.select().from(waChannels).where(eq(waChannels.status, ChannelStatus.CONNECTED));
    });

    if (channels.length === 0) {
      throw new ServiceUnavailableException(
        'Tidak ada nomor WhatsApp yang terhubung (Online). Silakan Scan QR atau cek koneksi channel.',
      );
    }

    if (preferredChannelId) {
      const preferred = channels.find((c) => c.id === preferredChannelId);
      if (preferred) {
        if (
          purpose === RoutingPurpose.TRANSACTIONAL_OTP &&
          preferred.engineType !== EngineType.WHATSAPP_CLOUD
        ) {
          throw new BadRequestException('OTP transaksional wajib menggunakan WhatsApp Cloud API resmi.');
        }
        return preferred;
      }
    }

    const cloudChannels = channels.filter((c) => c.engineType === EngineType.WHATSAPP_CLOUD);
    const baileysChannels = channels.filter((c) => c.engineType === EngineType.WHATSAPP_BAILEYS);

    if (purpose === RoutingPurpose.TRANSACTIONAL_OTP) {
      if (cloudChannels.length === 0) {
        throw new ServiceUnavailableException(
          'Nomor WhatsApp Cloud API resmi tidak tersedia untuk pengiriman OTP.',
        );
      }
      return cloudChannels[0];
    }

    if (purpose === RoutingPurpose.MARKETING_BROADCAST) {
      if (cloudChannels.length > 0) {
        return cloudChannels[0];
      }
      if (this.allowBaileysBroadcastFallback && baileysChannels.length > 0) {
        return this.selectBaileysFromPool(tenantId, baileysChannels);
      }
      throw new ServiceUnavailableException(
        'Broadcast marketing membutuhkan nomor WhatsApp Cloud API resmi yang aktif.',
      );
    }

    if (purpose === RoutingPurpose.EXTERNAL_TRANSACTIONAL) {
      if (cloudChannels.length > 0) {
        return cloudChannels[0];
      }
      if (baileysChannels.length > 0) {
        return this.selectBaileysFromPool(tenantId, baileysChannels);
      }
    }

    // SALES_CONVERSATION / CS_SUPPORT: prioritize Baileys pool, fallback to Cloud API
    if (baileysChannels.length > 0) {
      return this.selectBaileysFromPool(tenantId, baileysChannels);
    }

    if (cloudChannels.length > 0) {
      return cloudChannels[0];
    }

    throw new ServiceUnavailableException('Tidak ada channel WhatsApp yang tersedia.');
  }

  async selectBaileysFromPool(
    tenantId: string,
    baileysChannels: WaChannelRow[],
  ): Promise<WaChannelRow> {
    const today = new Date().toISOString().slice(0, 10);
    const eligible: WaChannelRow[] = [];

    for (const ch of baileysChannels) {
      const warmupKey = `wa_warmup:${tenantId}:${ch.id}:${today}`;
      const countStr = await this.redisService.client.get(warmupKey);
      const count = countStr ? Number(countStr) : 0;
      if (count < ch.warmupDailyLimit) {
        eligible.push(ch);
      }
    }

    if (eligible.length === 0) {
      throw new ServiceUnavailableException(
        'Semua nomor Personal (Baileys) telah mencapai batas harian aman (warmup limit).',
      );
    }

    const rrIndex = await this.redisService.client.incr(`pool_rr:${tenantId}`);
    return eligible[(rrIndex - 1) % eligible.length];
  }

  async sendMessage(
    payload: UnifiedMessagePayload,
  ): Promise<{ channel: WaChannelRow; result: EvolutionSendResult }> {
    const channel = await this.selectChannel(
      payload.tenantId,
      payload.purpose,
      payload.preferredChannelId,
    );

    const cleanPhone = payload.recipientPhone.replace(/[^0-9]/g, '');
    const idemKeyRaw = payload.idempotencyKey?.trim();
    const idemRedisKey = idemKeyRaw ? `wa:idem:${payload.tenantId}:${idemKeyRaw}` : null;
    let claimedIdem = false;

    if (idemRedisKey) {
      try {
        const claimed = await this.redisService.client.set(
          idemRedisKey,
          'processing',
          'EX',
          86400,
          'NX',
        );
        if (claimed !== 'OK') {
          const existingRaw = await this.redisService.client.get(idemRedisKey);
          let messageId: string | undefined;
          if (existingRaw && existingRaw !== 'processing') {
            try {
              const parsed = JSON.parse(existingRaw) as { messageId?: string | null };
              if (parsed.messageId) messageId = parsed.messageId;
            } catch {
              // ignore malformed cached entry
            }
          }
          this.logger.info(
            { tenantId: payload.tenantId, channelId: channel.id, idempotencyKey: idemKeyRaw },
            'Skipping duplicate outbound WhatsApp send (idempotency lock active)',
          );
          return {
            channel,
            result: {
              messageId: messageId ?? '',
              raw: { deduplicated: true },
            } as EvolutionSendResult,
          };
        }
        claimedIdem = true;
      } catch {
        // Fail open when Redis temporarily unavailable
        claimedIdem = false;
      }
    }

    try {
      if (channel.engineType === EngineType.WHATSAPP_CLOUD) {
        const result = await this.sendViaCloudApi(channel, cleanPhone, payload);
        if (idemRedisKey && claimedIdem) {
          await this.redisService.client
            .set(
              idemRedisKey,
              JSON.stringify({
                messageId: result.messageId ?? null,
                sentAt: new Date().toISOString(),
              }),
              'EX',
              86400,
            )
            .catch(() => undefined);
        }
        await this.markSystemOutbound(payload.tenantId, channel.id, cleanPhone, result.messageId);
        return { channel, result };
      }

      const result = await this.sendViaBaileys(channel, cleanPhone, payload);
      if (idemRedisKey && claimedIdem) {
        await this.redisService.client
          .set(
            idemRedisKey,
            JSON.stringify({
              messageId: result.messageId ?? null,
              sentAt: new Date().toISOString(),
            }),
            'EX',
            86400,
          )
          .catch(() => undefined);
      }
      await this.markSystemOutbound(payload.tenantId, channel.id, cleanPhone, result.messageId);
      const today = new Date().toISOString().slice(0, 10);
      const warmupKey = `wa_warmup:${payload.tenantId}:${channel.id}:${today}`;
      await this.redisService.client.incr(warmupKey);
      await this.redisService.client.expire(warmupKey, 172800);

      return { channel, result };
    } catch (err) {
      if (idemRedisKey && claimedIdem) {
        await this.redisService.client.del(idemRedisKey).catch(() => undefined);
      }
      throw err;
    }
  }

  private async markSystemOutbound(
    tenantId: string,
    channelId: string,
    cleanPhone: string,
    providerMessageId?: string,
  ): Promise<void> {
    try {
      const ops: Array<Promise<unknown>> = [
        this.redisService.client.set(
          `sys_outbound_recent:${tenantId}:${channelId}:${cleanPhone}`,
          '1',
          'EX',
          10,
        ),
      ];
      if (providerMessageId && providerMessageId.trim()) {
        ops.push(
          this.redisService.client.set(
            `sys_outbound_id:${tenantId}:${providerMessageId.trim()}`,
            '1',
            'EX',
            120,
          ),
        );
      }
      await Promise.all(ops);
    } catch {
      // Non-fatal: best-effort marker to distinguish system outbound from manual WhatsApp replies
    }
  }

  private async sendViaCloudApi(
    channel: WaChannelRow,
    phone: string,
    payload: UnifiedMessagePayload,
  ): Promise<EvolutionSendResult> {
    const windowKey = `wa_window_24h:${payload.tenantId}:${phone}`;
    const isInsideWindow = Boolean(await this.redisService.client.get(windowKey));

    if (!isInsideWindow) {
      const templateName = payload.metaTemplate?.name ?? payload.templateName;
      if (!templateName) {
        throw new BadRequestException(
          'Di luar jendela 24 jam WhatsApp Cloud API, pengiriman wajib menggunakan metaTemplate yang disetujui Meta.',
        );
      }
      return this.evolutionClient.sendTemplate(channel.instanceName, phone, {
        name: templateName,
        language: payload.metaTemplate?.language ?? 'id',
        components: payload.metaTemplate?.components,
      });
    }

    if (payload.media && payload.ctas && payload.ctas.length > 0) {
      const mediatype = this.resolveMediaType(payload.media.mimeType);
      await this.evolutionClient.sendMedia(channel.instanceName, phone, {
        mediatype,
        media: this.resolveEvolutionMediaValue(payload.media.url, payload.media.base64),
        mimetype: payload.media.mimeType,
        caption: '',
        fileName: payload.media.fileName,
      });
    }

    if (payload.ctas && payload.ctas.length > 0) {
      const buttons = payload.ctas.map((cta) => {
        if (cta.type === 'cta_url') {
          return { type: 'url', displayText: cta.label, url: cta.url };
        }
        if (cta.type === 'cta_call') {
          return { type: 'call', displayText: cta.label, phoneNumber: cta.phoneNumber };
        }
        if (cta.type === 'cta_copy') {
          return { type: 'copy', displayText: cta.label, copyCode: cta.copyCode };
        }
        return { type: 'reply', displayText: cta.label, id: cta.id };
      });

      return this.evolutionClient.sendButtons(channel.instanceName, phone, {
        title: '',
        description: payload.text ?? '',
        buttons,
      });
    }

    if (payload.media) {
      const mediatype = this.resolveMediaType(payload.media.mimeType);
      return this.evolutionClient.sendMedia(channel.instanceName, phone, {
        mediatype,
        media: this.resolveEvolutionMediaValue(payload.media.url, payload.media.base64),
        mimetype: payload.media.mimeType,
        caption: payload.media.caption ?? payload.text,
        fileName: payload.media.fileName,
      });
    }

    return this.evolutionClient.sendText(channel.instanceName, phone, payload.text ?? '');
  }

  private async sendViaBaileys(
    channel: WaChannelRow,
    phone: string,
    payload: UnifiedMessagePayload,
  ): Promise<EvolutionSendResult> {
    const transformed = this.ctaTransformer.transform({
      text: payload.text ?? '',
      ctas: payload.ctas,
      mode: payload.ctaFallbackMode ?? 'NUMBERED_TEXT',
      shortlinkBaseUrl: this.shortlinkBaseUrl,
      broadcastLogId: payload.broadcastLogId,
    });

    await this.ctaTransformer.saveFallbackMap(
      payload.tenantId,
      phone,
      transformed.replyMapping,
    );

    if (payload.media) {
      const mediatype = this.resolveMediaType(payload.media.mimeType);
      return this.evolutionClient.sendMedia(channel.instanceName, phone, {
        mediatype,
        media: this.resolveEvolutionMediaValue(payload.media.url, payload.media.base64),
        mimetype: payload.media.mimeType,
        caption: transformed.text || payload.media.caption,
        fileName: payload.media.fileName,
      });
    }

    if (transformed.poll) {
      return this.evolutionClient.sendPoll(channel.instanceName, phone, transformed.poll);
    }

    return this.evolutionClient.sendText(channel.instanceName, phone, transformed.text, {
      linkPreview: transformed.linkPreview,
    });
  }

  private resolveEvolutionMediaValue(url?: string, base64?: string): string {
    if (url?.trim()) return url.trim();
    if (!base64?.trim()) return '';
    return base64.trim().replace(/^data:[^;]+;base64,/i, '');
  }

  private resolveMediaType(mimeType: string): 'image' | 'video' | 'audio' | 'document' {
    if (mimeType.startsWith('image/')) return 'image';
    if (mimeType.startsWith('video/')) return 'video';
    if (mimeType.startsWith('audio/')) return 'audio';
    return 'document';
  }
}
