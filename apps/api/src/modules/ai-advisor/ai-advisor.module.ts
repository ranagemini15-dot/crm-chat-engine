import { Global, Module } from '@nestjs/common';
import { AiAdvisorController } from './ai-advisor.controller';
import { AiAdvisorService } from './ai-advisor.service';
import { AiAdvisorWorker } from './ai-advisor.worker';
import { AiSignalEngineService } from './ai-signal-engine.service';

@Global()
@Module({
  controllers: [AiAdvisorController],
  providers: [AiSignalEngineService, AiAdvisorService, AiAdvisorWorker],
  exports: [AiAdvisorService, AiSignalEngineService],
})
export class AiAdvisorModule {}
