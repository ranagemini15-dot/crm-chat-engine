import {
  BadRequestException,
  Body,
  Controller,
  Headers,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  UnauthorizedException,
} from '@nestjs/common';
import { sql } from 'drizzle-orm';
import { PinoLogger } from 'nestjs-pino';
import { DatabaseService } from '../../database/database.service';
import { contacts } from '../../database/schema';
import { BotOrchestratorService } from '../ai-bots/bot-orchestrator.service';
import { isUuid, OmnichannelService } from '../crm/omnichannel.service';
import { RedisService } from '../redis/redis.service';

interface TelegramUpdate {
  message?: {
    message_id?: number;
    text?: string;
    chat?: { id: number | string };
    from?: { first_name?: string; last_name?: string; username?: string };
  };
}

@Controller('webhooks/telegram')
export class TelegramWebhookController {
  constructor(
    private readonly databaseService: DatabaseService,
    private readonly botOrchestrator: BotOrchestratorService,
    private readonly omnichannelService: OmnichannelService,
    private readonly redisService: RedisService,
    private readonly logger: PinoLogger,
  ) {
    this.logger.setContext(TelegramWebhookController.name);
  }

  @Post(':connectorId')
  @HttpCode(HttpStatus.OK)
  async handleUpdate(
    @Param('connectorId') connectorId: string,
    @Headers('x-telegram-bot-api-secret-token') secretToken: string | undefined,
    @Body() update: TelegramUpdate,
  ): Promise<{ ok: boolean }> {
    if (!isUuid(connectorId)) {
      throw new BadRequestException('ID konektor Telegram tidak valid.');
    }

    const res = await this.databaseService.db.execute<{
      tenant_id: string;
      channel_id: string | null;
      config: Record<string, unknown>;
      is_active: boolean;
    }>(
      sql`SELECT tenant_id, channel_id, config, is_active FROM resolve_telegram_connector(${connectorId}::uuid)`,
    );

    const row = res.rows[0];
    if (!row || !row.is_active || !row.channel_id) {
      return { ok: true };
    }

    if (!this.omnichannelService.verifyTelegramWebhookSecret(row.config, secretToken)) {
      this.logger.warn(
        { tenantId: row.tenant_id, channelId: row.channel_id, connectorId },
        'Rejected Telegram webhook update with invalid secret token',
      );
      throw new UnauthorizedException('Token webhook Telegram tidak valid.');
    }

    const msg = update?.message;
    const text = msg?.text?.trim();
    const chatId = msg?.chat?.id;
    if (!msg || !text || chatId === undefined) {
      return { ok: true };
    }

    const tgPhoneKey = `tg_${String(chatId)}`;
    const senderName =
      [msg.from?.first_name, msg.from?.last_name].filter(Boolean).join(' ') ||
      msg.from?.username ||
      tgPhoneKey;

    await this.databaseService.runInTenantTransaction(row.tenant_id, async (tx) => {
      await tx
        .insert(contacts)
        .values({
          tenantId: row.tenant_id,
          phone: tgPhoneKey,
          name: senderName,
          tags: ['Telegram'],
        })
        .onConflictDoUpdate({
          target: [contacts.tenantId, contacts.phone],
          set: { name: senderName, updatedAt: new Date() },
        });
    });

    const dedupKey = msg.message_id
      ? `tg_msg_dedup:${row.tenant_id}:${chatId}:${msg.message_id}`
      : undefined;
    if (dedupKey) {
      try {
        const acquired = await this.redisService.client.set(dedupKey, '1', 'EX', 86400, 'NX');
        if (!acquired) {
          this.logger.info(
            { tenantId: row.tenant_id, chatId, messageId: msg.message_id },
            'Skipping duplicate Telegram webhook update',
          );
          return { ok: true };
        }
      } catch {
        // Fail-open if Redis is temporarily unavailable; DB idempotency still protects
      }
    }

    try {
      await this.botOrchestrator.handleInboundMessage({
        tenantId: row.tenant_id,
        channelId: row.channel_id,
        phone: tgPhoneKey,
        text,
        externalMessageId: msg.message_id ? `tg_${chatId}_${msg.message_id}` : undefined,
      });
    } catch (err) {
      if (dedupKey) {
        await this.redisService.client.del(dedupKey).catch(() => null);
      }
      throw err;
    }

    return { ok: true };
  }
}
