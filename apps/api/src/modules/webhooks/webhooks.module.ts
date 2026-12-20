import { Module } from '@nestjs/common';
import { EvolutionWebhookController } from './evolution-webhook.controller';
import { PaymentWebhookController } from './payment-webhook.controller';
import { TelegramWebhookController } from './telegram-webhook.controller';

@Module({
  controllers: [
    EvolutionWebhookController,
    TelegramWebhookController,
    PaymentWebhookController,
  ],
})
export class WebhooksModule {}
