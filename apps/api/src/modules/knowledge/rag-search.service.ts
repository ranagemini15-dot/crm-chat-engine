import { Injectable } from '@nestjs/common';
import { sql } from 'drizzle-orm';
import { DatabaseService } from '../../database/database.service';
import { EmbeddingService } from './embedding.service';

export interface RagChunkResult {
  id: string;
  sourceName: string;
  content: string;
  similarity: number;
}

@Injectable()
export class RagSearchService {
  constructor(
    private readonly databaseService: DatabaseService,
    private readonly embeddingService: EmbeddingService,
  ) {}

  async search(params: {
    tenantId: string;
    botRole: string;
    query: string;
    topK?: number;
    minSimilarity?: number;
    embeddingOverride?: number[];
  }): Promise<RagChunkResult[]> {
    const topK = params.topK ?? 4;
    const minSimilarity = params.minSimilarity ?? 0.35;
    const vector =
      params.embeddingOverride ?? (await this.embeddingService.generateEmbedding(params.query));
    const vectorLiteral = `[${vector.join(',')}]`;

    return this.databaseService.runInTenantTransaction(params.tenantId, async (tx) => {
      const result = await tx.execute<{
        id: string;
        source_name: string;
        content: string;
        similarity: number;
      }>(sql`
        SELECT
          id,
          source_name,
          content,
          (1 - (embedding <=> ${vectorLiteral}::vector))::float AS similarity
        FROM knowledge_chunks
        WHERE tenant_id = ${params.tenantId}::uuid
          AND bot_role = ${params.botRole}
          AND embedding IS NOT NULL
          AND (1 - (embedding <=> ${vectorLiteral}::vector)) >= ${minSimilarity}
        ORDER BY embedding <=> ${vectorLiteral}::vector ASC
        LIMIT ${topK}
      `);

      return result.rows.map((r) => ({
        id: r.id,
        sourceName: r.source_name,
        content: r.content,
        similarity: Number(r.similarity),
      }));
    });
  }
}
