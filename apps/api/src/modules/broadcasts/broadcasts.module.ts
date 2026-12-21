import { Module } from '@nestjs/common';
import { BroadcastCalendarService } from './broadcast-calendar.service';
import { BroadcastWorker } from './broadcast.worker';
import { BroadcastsController } from './broadcasts.controller';
import { BroadcastsService } from './broadcasts.service';

@Module({
  controllers: [BroadcastsController],
  providers: [BroadcastsService, BroadcastCalendarService, BroadcastWorker],
  exports: [BroadcastsService, BroadcastCalendarService],
})
export class BroadcastsModule {}
