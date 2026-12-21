import { Global, Module } from '@nestjs/common';
import { ChannelRouterService } from './channel-router.service';
import { EvolutionApiClient } from './clients/evolution-api.client';
import { CtaFallbackTransformer } from './cta-fallback.transformer';
import { OutboundThrottleService } from './outbound-throttle.service';
import { ShortlinkController } from './shortlink.controller';

@Global()
@Module({
  controllers: [ShortlinkController],
  providers: [
    EvolutionApiClient,
    CtaFallbackTransformer,
    OutboundThrottleService,
    ChannelRouterService,
  ],
  exports: [
    EvolutionApiClient,
    CtaFallbackTransformer,
    OutboundThrottleService,
    ChannelRouterService,
  ],
})
export class MessagingModule {}
