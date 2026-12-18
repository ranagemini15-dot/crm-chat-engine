import { Module } from '@nestjs/common';
import { EvolutionWebhookController } from './evolution-webhook.controller';
import { TelegramWebhookController } from './telegram-webhook.controller';

@Module({
  controllers: [EvolutionWebhookController, TelegramWebhookController],
})
export class WebhooksModule {}
