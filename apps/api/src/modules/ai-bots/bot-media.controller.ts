import { randomUUID } from 'crypto';
import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  NotFoundException,
  Param,
  Patch,
  Post,
  Query,
  Req,
  Res,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { IsBoolean, IsOptional, IsString } from 'class-validator';
import { and, desc, eq, inArray, isNull } from 'drizzle-orm';
import type { Response } from 'express';
import { AuditLogService } from '../../database/audit-log.service';
import { DatabaseService } from '../../database/database.service';
import { botMediaLibrary } from '../../database/schema';
import { type AuthenticatedRequest, JwtAuthGuard } from '../auth/jwt-auth.guard';
import { Roles, RolesGuard } from '../auth/roles.guard';
import { StorageService } from '../storage/storage.service';
import { LlmProviderAdapter } from './llm-provider.adapter';

class UploadBotMediaDto {
  @IsString()
  title!: string;

  @IsOptional()
  @IsString()
  description?: string;

  @IsOptional()
  @IsString()
  keywords?: string;

  @IsOptional()
  @IsString()
  fallbackUrl?: string;

  @IsOptional()
  @IsString()
  botRole?: string;
}

class UpdateBotMediaDto {
  @IsOptional()
  @IsString()
  title?: string;

  @IsOptional()
  @IsString()
  description?: string;

  @IsOptional()
  @IsString()
  keywords?: string;

  @IsOptional()
  @IsString()
  fallbackUrl?: string;

  @IsOptional()
  @IsString()
  botRole?: string;

  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}

@Controller('bots/media')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('owner', 'admin', 'supervisor')
export class BotMediaController {
  constructor(
    private readonly databaseService: DatabaseService,
    private readonly auditLogService: AuditLogService,
    private readonly llmAdapter: LlmProviderAdapter,
    private readonly storageService: StorageService,
  ) {}

  @Get()
  async list(@Req() req: AuthenticatedRequest, @Query('botRole') botRole?: string) {
    return this.databaseService.runInTenantTransaction(req.tenantId!, async (tx) => {
      const whereClause = botRole
        ? and(inArray(botMediaLibrary.botRole, [botRole, 'all']), isNull(botMediaLibrary.deletedAt))
        : isNull(botMediaLibrary.deletedAt);
      return tx
        .select({
          id: botMediaLibrary.id,
          botRole: botMediaLibrary.botRole,
          title: botMediaLibrary.title,
          description: botMediaLibrary.description,
          keywords: botMediaLibrary.keywords,
          mediaType: botMediaLibrary.mediaType,
          mimeType: botMediaLibrary.mimeType,
          fileName: botMediaLibrary.fileName,
          fallbackUrl: botMediaLibrary.fallbackUrl,
          aiSummary: botMediaLibrary.aiSummary,
          isActive: botMediaLibrary.isActive,
          createdAt: botMediaLibrary.createdAt,
        })
        .from(botMediaLibrary)
        .where(whereClause)
        .orderBy(desc(botMediaLibrary.createdAt));
    });
  }

  @Post('upload')
  @UseInterceptors(
    FileInterceptor('file', {
      limits: { fileSize: 15 * 1024 * 1024 },
    }),
  )
  async upload(
    @Req() req: AuthenticatedRequest,
    @UploadedFile() file: Express.Multer.File | undefined,
    @Body() dto: UploadBotMediaDto,
  ) {
    if (!file) {
      throw new BadRequestException('File PDF atau gambar wajib dipilih.');
    }

    const allowedMime =
      file.mimetype.startsWith('image/') || file.mimetype === 'application/pdf';
    if (!allowedMime) {
      throw new BadRequestException('Format file harus PDF atau Gambar (PNG/JPG/WEBP).');
    }

    const tenantId = req.tenantId!;
    const safeName = file.originalname.replace(/[^a-zA-Z0-9._-]/g, '_');
    const stored = await this.storageService.putMedia({
      tenantId,
      folder: 'bot-media',
      fileName: `${randomUUID()}-${safeName}`,
      buffer: file.buffer,
      contentType: file.mimetype,
    });
    const filePath = stored.storageRef;

    const mediaType = file.mimetype.startsWith('image/') ? 'image' : 'document';
    const aiSummary = await this.llmAdapter.analyzeMediaForLibrary({
      tenantId,
      title: dto.title.trim(),
      mediaType,
      mimeType: file.mimetype,
      buffer: file.buffer,
      originalName: file.originalname,
    });

    return this.databaseService.runInTenantTransaction(tenantId, async (tx) => {
      const [created] = await tx
        .insert(botMediaLibrary)
        .values({
          tenantId,
          botRole: dto.botRole?.trim() || 'all',
          title: dto.title.trim(),
          description: dto.description?.trim() || null,
          keywords: dto.keywords?.trim() || null,
          mediaType,
          mimeType: file.mimetype,
          fileName: file.originalname,
          filePath,
          fallbackUrl: dto.fallbackUrl?.trim() || null,
          aiSummary,
          isActive: true,
        })
        .returning({
          id: botMediaLibrary.id,
          botRole: botMediaLibrary.botRole,
          title: botMediaLibrary.title,
          description: botMediaLibrary.description,
          keywords: botMediaLibrary.keywords,
          mediaType: botMediaLibrary.mediaType,
          mimeType: botMediaLibrary.mimeType,
          fileName: botMediaLibrary.fileName,
          fallbackUrl: botMediaLibrary.fallbackUrl,
          aiSummary: botMediaLibrary.aiSummary,
          isActive: botMediaLibrary.isActive,
          createdAt: botMediaLibrary.createdAt,
        });
      return created;
    });
  }

  @Post(':id/relearn')
  async relearn(@Req() req: AuthenticatedRequest, @Param('id') id: string) {
    const tenantId = req.tenantId!;
    const item = await this.databaseService.runInTenantTransaction(tenantId, async (tx) => {
      const [row] = await tx
        .select()
        .from(botMediaLibrary)
        .where(eq(botMediaLibrary.id, id))
        .limit(1);
      return row;
    });
    if (!item) {
      throw new NotFoundException('File galeri tidak ditemukan di server.');
    }

    const stored = await this.storageService.readMedia(item.filePath);
    if (!stored) {
      throw new NotFoundException('File galeri tidak ditemukan di penyimpanan.');
    }

    const buffer = stored.buffer;
    const aiSummary = await this.llmAdapter.analyzeMediaForLibrary({
      tenantId,
      title: item.title,
      mediaType: item.mediaType === 'image' ? 'image' : 'document',
      mimeType: item.mimeType,
      buffer,
      originalName: item.fileName,
    });

    return this.databaseService.runInTenantTransaction(tenantId, async (tx) => {
      const [updated] = await tx
        .update(botMediaLibrary)
        .set({ aiSummary, updatedAt: new Date() })
        .where(eq(botMediaLibrary.id, id))
        .returning({
          id: botMediaLibrary.id,
          aiSummary: botMediaLibrary.aiSummary,
        });
      return updated;
    });
  }

  @Patch(':id')
  async update(
    @Req() req: AuthenticatedRequest,
    @Param('id') id: string,
    @Body() dto: UpdateBotMediaDto,
  ) {
    return this.databaseService.runInTenantTransaction(req.tenantId!, async (tx) => {
      const [existing] = await tx
        .select()
        .from(botMediaLibrary)
        .where(eq(botMediaLibrary.id, id))
        .limit(1);
      if (!existing) {
        throw new NotFoundException('File library tidak ditemukan.');
      }
      const [updated] = await tx
        .update(botMediaLibrary)
        .set({
          title: dto.title !== undefined ? dto.title.trim() : existing.title,
          description:
            dto.description !== undefined ? dto.description.trim() || null : existing.description,
          keywords: dto.keywords !== undefined ? dto.keywords.trim() || null : existing.keywords,
          fallbackUrl:
            dto.fallbackUrl !== undefined ? dto.fallbackUrl.trim() || null : existing.fallbackUrl,
          botRole: dto.botRole !== undefined ? dto.botRole.trim() : existing.botRole,
          isActive: dto.isActive !== undefined ? dto.isActive : existing.isActive,
          updatedAt: new Date(),
        })
        .where(and(eq(botMediaLibrary.id, id)))
        .returning({
          id: botMediaLibrary.id,
          botRole: botMediaLibrary.botRole,
          title: botMediaLibrary.title,
          description: botMediaLibrary.description,
          keywords: botMediaLibrary.keywords,
          mediaType: botMediaLibrary.mediaType,
          mimeType: botMediaLibrary.mimeType,
          fileName: botMediaLibrary.fileName,
          fallbackUrl: botMediaLibrary.fallbackUrl,
          isActive: botMediaLibrary.isActive,
        });
      return updated;
    });
  }

  @Delete(':id')
  async remove(@Req() req: AuthenticatedRequest, @Param('id') id: string) {
    const deleted = await this.databaseService.runInTenantTransaction(req.tenantId!, async (tx) => {
      const [row] = await tx
        .update(botMediaLibrary)
        .set({
          deletedAt: new Date(),
          deletedBy: req.user?.sub ?? null,
          isActive: false,
          updatedAt: new Date(),
        })
        .where(and(eq(botMediaLibrary.id, id), isNull(botMediaLibrary.deletedAt)))
        .returning({ id: botMediaLibrary.id, title: botMediaLibrary.title, fileName: botMediaLibrary.fileName });
      if (row) {
        await this.auditLogService.log(tx, {
          tenantId: req.tenantId!,
          actorUserId: req.user?.sub,
          actorEmail: req.user?.email,
          action: 'bot_media.deleted',
          targetType: 'bot_media',
          targetId: id,
          metadata: { title: row.title, fileName: row.fileName },
        });
      }
      return row;
    });
    if (!deleted) {
      throw new NotFoundException('File library tidak ditemukan.');
    }
    return { deleted: true, id };
  }

  @Get(':id/file')
  async downloadFile(
    @Req() req: AuthenticatedRequest,
    @Param('id') id: string,
    @Res() res: Response,
  ) {
    const item = await this.databaseService.runInTenantTransaction(req.tenantId!, async (tx) => {
      const [row] = await tx
        .select()
        .from(botMediaLibrary)
        .where(eq(botMediaLibrary.id, id))
        .limit(1);
      return row;
    });
    if (!item) {
      throw new NotFoundException('File tidak ditemukan di server.');
    }
    const stored = await this.storageService.readMedia(item.filePath);
    if (!stored) {
      throw new NotFoundException('File tidak ditemukan di penyimpanan.');
    }
    res.setHeader('Content-Type', item.mimeType || stored.contentType || 'application/octet-stream');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Content-Disposition', `inline; filename="${item.fileName.replace(/"/g, '')}"`);
    return res.send(stored.buffer);
  }
}
