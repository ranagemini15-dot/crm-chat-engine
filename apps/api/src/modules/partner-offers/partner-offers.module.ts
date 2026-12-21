import { Global, Module } from '@nestjs/common';
import { PartnerOfferEngineService } from './partner-offer-engine.service';
import { PartnerOffersController } from './partner-offers.controller';

@Global()
@Module({
  controllers: [PartnerOffersController],
  providers: [PartnerOfferEngineService],
  exports: [PartnerOfferEngineService],
})
export class PartnerOffersModule {}
