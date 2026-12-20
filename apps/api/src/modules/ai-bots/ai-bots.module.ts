import { Global, Module } from '@nestjs/common';
import { CryptoService } from '../../common/crypto.service';
import { BotMediaController } from './bot-media.controller';
import { BotOrchestratorService } from './bot-orchestrator.service';
import { BotSessionService } from './bot-session.service';
import { BotsController } from './bots.controller';
import { FlowRunnerService } from './flow-runner.service';
import { FlowsController } from './flows.controller';
import { FollowUpSchedulerService } from './follow-up-scheduler.service';
import { HandoverService } from './handover.service';
import { IntentRulesController } from './intent-rules.controller';
import { LlmProviderAdapter } from './llm-provider.adapter';
import { MetaFlowExchangeController } from './meta-flow-exchange.controller';
import { MetaFlowsGraphService } from './meta-flows-graph.service';
import { ProductDbConnectorService } from './product-db-connector.service';
import { ProductDbController } from './product-db.controller';
import { WorkflowEngineService } from './workflow-engine.service';
import { WorkflowExecutionWorker } from './workflow-execution.worker';
import { WorkflowHooksPublicController } from './workflow-hooks-public.controller';
import { WorkflowsController } from './workflows.controller';

@Global()
@Module({
  controllers: [
    ProductDbController,
    IntentRulesController,
    BotMediaController,
    BotsController,
    FlowsController,
    MetaFlowExchangeController,
    WorkflowsController,
    WorkflowHooksPublicController,
  ],
  providers: [
    LlmProviderAdapter,
    BotSessionService,
    HandoverService,
    ProductDbConnectorService,
    FlowRunnerService,
    MetaFlowsGraphService,
    WorkflowEngineService,
    WorkflowExecutionWorker,
    BotOrchestratorService,
    FollowUpSchedulerService,
    CryptoService,
  ],
  exports: [
    LlmProviderAdapter,
    BotSessionService,
    HandoverService,
    ProductDbConnectorService,
    FlowRunnerService,
    MetaFlowsGraphService,
    WorkflowEngineService,
    BotOrchestratorService,
  ],
})
export class AiBotsModule {}
