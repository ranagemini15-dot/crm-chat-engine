import { Module } from '@nestjs/common';
import { ExternalApiController } from './external-api.controller';
import { ExternalApiService } from './external-api.service';
import { NumberKeyAuthGuard } from './number-key-auth.guard';
import { TransactionalWorker } from './transactional.worker';

@Module({
  controllers: [ExternalApiController],
  providers: [ExternalApiService, NumberKeyAuthGuard, TransactionalWorker],
  exports: [ExternalApiService, NumberKeyAuthGuard],
})
export class ExternalApiModule {}
