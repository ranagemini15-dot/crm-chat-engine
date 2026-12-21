import { Module } from '@nestjs/common';
import { ExternalApiController } from './external-api.controller';
import { ExternalApiService } from './external-api.service';
import { NumberKeyAuthGuard } from './number-key-auth.guard';

@Module({
  controllers: [ExternalApiController],
  providers: [ExternalApiService, NumberKeyAuthGuard],
  exports: [ExternalApiService, NumberKeyAuthGuard],
})
export class ExternalApiModule {}
