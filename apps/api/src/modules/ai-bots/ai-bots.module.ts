import { Global, Module } from '@nestjs/common';
import { CryptoService } from '../../common/crypto.service';
import { BotMediaController } from './bot-media.controller';
import { BotOrchestratorService } from './bot-orchestrator.service';
import { BotsController } from './bots.controller';
import { FlowRunnerService } from './flow-runner.service';
import { FlowsController } from './flows.controller';
import { FollowUpSchedulerService } from './follow-up-scheduler.service';
import { HandoverService } from './handover.service';
import { IntentRulesController } from './intent-rules.controller';
import { LlmProviderAdapter } from './llm-provider.adapter';
import { ProductDbConnectorService } from './product-db-connector.service';
import { ProductDbController } from './product-db.controller';

@Global()
@Module({
  controllers: [
    ProductDbController,
    IntentRulesController,
    BotMediaController,
    BotsController,
    FlowsController,
  ],
  providers: [
    LlmProviderAdapter,
    HandoverService,
    ProductDbConnectorService,
    FlowRunnerService,
    BotOrchestratorService,
    FollowUpSchedulerService,
    CryptoService,
  ],
  exports: [
    LlmProviderAdapter,
    HandoverService,
    ProductDbConnectorService,
    FlowRunnerService,
    BotOrchestratorService,
  ],
})
export class AiBotsModule {}
