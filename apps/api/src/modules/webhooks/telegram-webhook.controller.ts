import { Body, Controller, HttpCode, HttpStatus, Param, Post } from '@nestjs/common';
import { sql } from 'drizzle-orm';
import { PinoLogger } from 'nestjs-pino';
import { DatabaseService } from '../../database/database.service';
import { contacts } from '../../database/schema';
import { BotOrchestratorService } from '../ai-bots/bot-orchestrator.service';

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
    private readonly logger: PinoLogger,
  ) {
    this.logger.setContext(TelegramWebhookController.name);
  }

  @Post(':connectorId')
  @HttpCode(HttpStatus.OK)
  async handleUpdate(
    @Param('connectorId') connectorId: string,
    @Body() update: TelegramUpdate,
  ): Promise<{ ok: boolean }> {
    const msg = update?.message;
    const text = msg?.text?.trim();
    const chatId = msg?.chat?.id;
    if (!msg || !text || chatId === undefined) {
      return { ok: true };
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

    await this.botOrchestrator.handleInboundMessage({
      tenantId: row.tenant_id,
      channelId: row.channel_id,
      phone: tgPhoneKey,
      text,
      externalMessageId: msg.message_id ? `tg_${msg.message_id}` : undefined,
    });

    return { ok: true };
  }
}
