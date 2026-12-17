import { Module } from '@nestjs/common';
import { EvolutionWebhookController } from './evolution-webhook.controller';

@Module({
  controllers: [EvolutionWebhookController],
})
export class WebhooksModule {}
