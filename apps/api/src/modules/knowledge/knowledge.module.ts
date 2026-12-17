import { Global, Module } from '@nestjs/common';
import { EmbeddingService } from './embedding.service';
import { KnowledgeController } from './knowledge.controller';
import { RagSearchService } from './rag-search.service';

@Global()
@Module({
  controllers: [KnowledgeController],
  providers: [EmbeddingService, RagSearchService],
  exports: [EmbeddingService, RagSearchService],
})
export class KnowledgeModule {}
