import { Global, Module } from '@nestjs/common';
import { PartnerOfferEngineService } from './partner-offer-engine.service';
import { PartnerOffersController } from './partner-offers.controller';
import { PartnerOffersWorker } from './partner-offers.worker';

@Global()
@Module({
  controllers: [PartnerOffersController],
  providers: [PartnerOfferEngineService, PartnerOffersWorker],
  exports: [PartnerOfferEngineService],
})
export class PartnerOffersModule {}
