import { Module } from '@nestjs/common';
import { BroadcastWorker } from './broadcast.worker';
import { BroadcastsController } from './broadcasts.controller';
import { BroadcastsService } from './broadcasts.service';

@Module({
  controllers: [BroadcastsController],
  providers: [BroadcastsService, BroadcastWorker],
  exports: [BroadcastsService],
})
export class BroadcastsModule {}
