import { Global, Module } from '@nestjs/common';
import { CryptoService } from '../../common/crypto.service';
import { BotOrchestratorService } from './bot-orchestrator.service';
import { BotsController } from './bots.controller';
import { HandoverService } from './handover.service';
import { LlmProviderAdapter } from './llm-provider.adapter';

@Global()
@Module({
  controllers: [BotsController],
  providers: [LlmProviderAdapter, HandoverService, BotOrchestratorService, CryptoService],
  exports: [LlmProviderAdapter, HandoverService, BotOrchestratorService],
})
export class AiBotsModule {}
