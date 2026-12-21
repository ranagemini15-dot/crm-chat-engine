import { Global, Module } from '@nestjs/common';
import { CryptoService } from '../../common/crypto.service';
import { AiAdvisorController } from './ai-advisor.controller';
import { AiAdvisorService } from './ai-advisor.service';
import { AiSignalEngineService } from './ai-signal-engine.service';
import { SysproErpClientService } from './syspro-erp-client.service';

@Global()
@Module({
  controllers: [AiAdvisorController],
  providers: [
    CryptoService,
    SysproErpClientService,
    AiSignalEngineService,
    AiAdvisorService,
  ],
  exports: [SysproErpClientService, AiAdvisorService, AiSignalEngineService],
})
export class AiAdvisorModule {}
