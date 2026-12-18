import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  NotFoundException,
  Param,
  Post,
  Query,
  Req,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { IsNumber, IsOptional, IsString } from 'class-validator';
import { desc, eq } from 'drizzle-orm';
import { DatabaseService } from '../../database/database.service';
import { knowledgeChunks } from '../../database/schema';
import { type AuthenticatedRequest, JwtAuthGuard } from '../auth/jwt-auth.guard';
import { Roles, RolesGuard } from '../auth/roles.guard';
import { EmbeddingService } from './embedding.service';
import { RagSearchService } from './rag-search.service';
import { chunkText, extractTextFromFile } from './text-chunker.util';

class CreateFaqDto {
  @IsString()
  botRole!: string;

  @IsString()
  sourceName!: string;

  @IsString()
  content!: string;
}

class TestSearchDto {
  @IsString()
  botRole!: string;

  @IsString()
  query!: string;

  @IsOptional()
  @IsNumber()
  minSimilarity?: number;
}

@Controller('knowledge')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('owner', 'admin', 'supervisor')
export class KnowledgeController {
  constructor(
    private readonly databaseService: DatabaseService,
    private readonly embeddingService: EmbeddingService,
    private readonly ragSearchService: RagSearchService,
  ) {}

  @Get()
  async list(@Req() req: AuthenticatedRequest, @Query('botRole') botRole?: string) {
    const tenantId = req.tenantId!;
    return this.databaseService.runInTenantTransaction(tenantId, async (tx) => {
      const rows = await tx
        .select({
          id: knowledgeChunks.id,
          botRole: knowledgeChunks.botRole,
          sourceName: knowledgeChunks.sourceName,
          content: knowledgeChunks.content,
          createdAt: knowledgeChunks.createdAt,
        })
        .from(knowledgeChunks)
        .orderBy(desc(knowledgeChunks.createdAt));

      return botRole ? rows.filter((r) => r.botRole === botRole) : rows;
    });
  }

  @Post('upload')
  @UseInterceptors(FileInterceptor('file'))
  async uploadDocument(
    @Req() req: AuthenticatedRequest,
    @UploadedFile() file: Express.Multer.File | undefined,
    @Body('botRole') botRole: string,
    @Body('sourceName') sourceName?: string,
  ) {
    if (!file) {
      throw new BadRequestException('File dokumen (PDF, TXT, atau Markdown) wajib diunggah.');
    }
    if (!botRole) {
      throw new BadRequestException('Target botRole wajib dipilih.');
    }

    const tenantId = req.tenantId!;
    const rawText = await extractTextFromFile(file.buffer, file.mimetype, file.originalname);
    const chunks = chunkText(rawText);

    if (chunks.length === 0) {
      throw new BadRequestException('Dokumen kosong atau teks tidak dapat diekstrak.');
    }

    const embeddings = await Promise.all(
      chunks.map((c) => this.embeddingService.generateEmbedding(c)),
    );

    const inserted = await this.databaseService.runInTenantTransaction(tenantId, async (tx) => {
      return tx
        .insert(knowledgeChunks)
        .values(
          chunks.map((content, idx) => ({
            tenantId,
            botRole,
            sourceName: sourceName || file.originalname,
            content,
            embedding: embeddings[idx],
            metadata: { chunkIndex: idx, totalChunks: chunks.length },
          })),
        )
        .returning({ id: knowledgeChunks.id });
    });

    return {
      sourceName: sourceName || file.originalname,
      botRole,
      chunksCreated: inserted.length,
    };
  }

  @Post('faq')
  async createFaq(@Req() req: AuthenticatedRequest, @Body() dto: CreateFaqDto) {
    const tenantId = req.tenantId!;
    const chunks = chunkText(dto.content);
    const embeddings = await Promise.all(
      chunks.map((c) => this.embeddingService.generateEmbedding(c)),
    );

    const inserted = await this.databaseService.runInTenantTransaction(tenantId, async (tx) => {
      return tx
        .insert(knowledgeChunks)
        .values(
          chunks.map((content, idx) => ({
            tenantId,
            botRole: dto.botRole,
            sourceName: dto.sourceName,
            content,
            embedding: embeddings[idx],
            metadata: { type: 'faq', chunkIndex: idx },
          })),
        )
        .returning();
    });

    return { chunksCreated: inserted.length };
  }

  @Delete(':id')
  async remove(@Req() req: AuthenticatedRequest, @Param('id') id: string) {
    const tenantId = req.tenantId!;
    return this.databaseService.runInTenantTransaction(tenantId, async (tx) => {
      const deleted = await tx
        .delete(knowledgeChunks)
        .where(eq(knowledgeChunks.id, id))
        .returning({ id: knowledgeChunks.id });

      if (deleted.length === 0) {
        throw new NotFoundException('Dokumen pengetahuan tidak ditemukan.');
      }
      return { deleted: true, id };
    });
  }

  @Post('test-search')
  async testSearch(@Req() req: AuthenticatedRequest, @Body() dto: TestSearchDto) {
    const results = await this.ragSearchService.search({
      tenantId: req.tenantId!,
      botRole: dto.botRole,
      query: dto.query,
      minSimilarity: dto.minSimilarity ?? 0.2,
    });
    return { results };
  }
}
