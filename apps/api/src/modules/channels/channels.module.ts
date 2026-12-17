import { Module } from '@nestjs/common';
import { CryptoService } from '../../common/crypto.service';
import { EvolutionApiClient } from '../messaging/clients/evolution-api.client';
import { ChannelHealthMonitorService } from './channel-health-monitor.service';
import { ChannelsController } from './channels.controller';
import { ChannelsService } from './channels.service';

@Module({
  controllers: [ChannelsController],
  providers: [
    ChannelsService,
    ChannelHealthMonitorService,
    EvolutionApiClient,
    CryptoService,
  ],
  exports: [ChannelsService, EvolutionApiClient, CryptoService],
})
export class ChannelsModule {}
