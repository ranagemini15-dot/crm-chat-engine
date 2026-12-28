import { randomUUID } from 'crypto';
import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  Inject,
  NotFoundException,
  Optional,
  Param,
  Post,
  Query,
  Req,
  Res,
  UploadedFile,
  UseGuards,
  UseInterceptors,
  forwardRef,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { IsNumber, IsOptional, IsString } from 'class-validator';
import { and, desc, eq, isNull } from 'drizzle-orm';
import type { Response } from 'express';
import { AuditLogService } from '../../database/audit-log.service';
import { DatabaseService } from '../../database/database.service';
import { knowledgeChunks } from '../../database/schema';
import { LlmProviderAdapter } from '../ai-bots/llm-provider.adapter';
import { type AuthenticatedRequest, JwtAuthGuard } from '../auth/jwt-auth.guard';
import { Roles, RolesGuard } from '../auth/roles.guard';
import { StorageService } from '../storage/storage.service';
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
    private readonly auditLogService: AuditLogService,
    private readonly embeddingService: EmbeddingService,
    private readonly ragSearchService: RagSearchService,
    private readonly storageService: StorageService,
    @Optional()
    @Inject(forwardRef(() => LlmProviderAdapter))
    private readonly llmAdapter?: LlmProviderAdapter,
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
        .where(isNull(knowledgeChunks.deletedAt))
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
    const isPdf =
      file.mimetype === 'application/pdf' ||
      file.originalname.toLowerCase().endsWith('.pdf');
    let rawText = await extractTextFromFile(file.buffer, file.mimetype, file.originalname);

    // If PDF is graphic/scanned (FlateDecode image-only) and pdf-parse extracted little/no text,
    // use Native Multimodal Gemini PDF extraction automatically.
    if (isPdf && rawText.trim().length < 150 && this.llmAdapter) {
      const visualText = await this.llmAdapter.extractStructuredTextFromPdf(
        tenantId,
        sourceName || file.originalname,
        file.buffer,
      );
      if (visualText.trim().length > rawText.trim().length) {
        rawText = visualText;
      }
    }

    const chunks = chunkText(rawText);

    if (chunks.length === 0) {
      throw new BadRequestException('Dokumen kosong atau teks tidak dapat diekstrak.');
    }

    const embeddings = await Promise.all(
      chunks.map((c) => this.embeddingService.generateEmbedding(c)),
    );

    const safeFileName = file.originalname.replace(/[^a-zA-Z0-9._-]/g, '_');
    const resolvedMime = file.mimetype || (isPdf ? 'application/pdf' : 'text/plain');
    const stored = await this.storageService.putMedia({
      tenantId,
      folder: 'knowledge-docs',
      fileName: `${randomUUID()}-${safeFileName}`,
      buffer: file.buffer,
      contentType: resolvedMime,
    });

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
            metadata: {
              chunkIndex: idx,
              totalChunks: chunks.length,
              storageRef: stored.storageRef,
              storageProvider: stored.provider,
              originalFileName: file.originalname,
              mimeType: resolvedMime,
              fileSize: file.size,
            },
          })),
        )
        .returning({ id: knowledgeChunks.id });
    });

    return {
      sourceName: sourceName || file.originalname,
      botRole,
      chunksCreated: inserted.length,
      storageProvider: stored.provider,
    };
  }

  @Get(':id/file')
  async downloadOriginalFile(
    @Req() req: AuthenticatedRequest,
    @Param('id') id: string,
    @Res() res: Response,
  ) {
    const row = await this.databaseService.runInTenantTransaction(req.tenantId!, async (tx) => {
      const [found] = await tx
        .select({
          id: knowledgeChunks.id,
          sourceName: knowledgeChunks.sourceName,
          metadata: knowledgeChunks.metadata,
        })
        .from(knowledgeChunks)
        .where(and(eq(knowledgeChunks.id, id), isNull(knowledgeChunks.deletedAt)))
        .limit(1);
      return found;
    });

    const meta = (row?.metadata ?? {}) as Record<string, unknown>;
    const storageRef = typeof meta.storageRef === 'string' ? meta.storageRef : '';
    if (!row || !storageRef) {
      throw new NotFoundException('File asli dokumen tidak tersedia di penyimpanan.');
    }

    const stored = await this.storageService.readMedia(storageRef);
    if (!stored) {
      throw new NotFoundException('File asli dokumen tidak ditemukan di penyimpanan.');
    }

    const originalName =
      typeof meta.originalFileName === 'string' ? meta.originalFileName : row.sourceName;
    const contentType =
      typeof meta.mimeType === 'string'
        ? meta.mimeType
        : stored.contentType || 'application/octet-stream';

    res.setHeader('Content-Type', contentType);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Content-Disposition', `inline; filename="${originalName.replace(/"/g, '')}"`);
    return res.send(stored.buffer);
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
        .update(knowledgeChunks)
        .set({
          deletedAt: new Date(),
          deletedBy: req.user?.sub ?? null,
        })
        .where(and(eq(knowledgeChunks.id, id), isNull(knowledgeChunks.deletedAt)))
        .returning({ id: knowledgeChunks.id, sourceName: knowledgeChunks.sourceName });

      if (deleted.length === 0) {
        throw new NotFoundException('Dokumen pengetahuan tidak ditemukan.');
      }

      await this.auditLogService.log(tx, {
        tenantId,
        actorUserId: req.user?.sub,
        actorEmail: req.user?.email,
        action: 'knowledge_chunk.deleted',
        targetType: 'knowledge_chunk',
        targetId: id,
        metadata: { sourceName: deleted[0].sourceName },
      });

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
