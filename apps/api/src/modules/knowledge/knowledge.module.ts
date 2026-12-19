import { forwardRef, Global, Module } from '@nestjs/common';
import { AiBotsModule } from '../ai-bots/ai-bots.module';
import { EmbeddingService } from './embedding.service';
import { KnowledgeController } from './knowledge.controller';
import { RagSearchService } from './rag-search.service';

@Global()
@Module({
  imports: [forwardRef(() => AiBotsModule)],
  controllers: [KnowledgeController],
  providers: [EmbeddingService, RagSearchService],
  exports: [EmbeddingService, RagSearchService],
})
export class KnowledgeModule {}
