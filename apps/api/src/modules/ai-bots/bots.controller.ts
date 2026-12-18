import { randomBytes } from 'crypto';
import {
  Body,
  Controller,
  Delete,
  Get,
  NotFoundException,
  Param,
  Patch,
  Post,
  Req,
  UseGuards,
} from '@nestjs/common';
import { IsArray, IsBoolean, IsObject, IsOptional, IsString, IsUUID } from 'class-validator';
import { eq } from 'drizzle-orm';
import { CryptoService } from '../../common/crypto.service';
import { DatabaseService } from '../../database/database.service';
import { botConfigs, waChannels } from '../../database/schema';
import { type AuthenticatedRequest, JwtAuthGuard } from '../auth/jwt-auth.guard';
import { Roles, RolesGuard } from '../auth/roles.guard';
import { BotOrchestratorService } from './bot-orchestrator.service';

class CreateDynamicBotDto {
  @IsString()
  displayName!: string;

  @IsOptional()
  @IsString()
  description?: string;

  @IsOptional()
  @IsUUID()
  channelId?: string;

  @IsOptional()
  @IsString()
  systemPrompt?: string;

  @IsOptional()
  @IsString()
  modelName?: string;

  @IsOptional()
  @IsBoolean()
  isActive?: boolean;

  @IsOptional()
  @IsObject()
  toolsConfig?: Record<string, unknown>;
}

class UpdateBotConfigDto {
  @IsOptional()
  @IsString()
  displayName?: string;

  @IsOptional()
  @IsString()
  description?: string;

  @IsOptional()
  @IsUUID()
  channelId?: string | null;

  @IsOptional()
  @IsBoolean()
  isActive?: boolean;

  @IsOptional()
  @IsString()
  systemPrompt?: string;

  @IsOptional()
  @IsString()
  modelName?: string;

  @IsOptional()
  @IsString()
  apiKey?: string;

  @IsOptional()
  @IsObject()
  toolsConfig?: Record<string, unknown>;
}

class TestBotChatDto {
  @IsString()
  message!: string;

  @IsOptional()
  @IsArray()
  history?: Array<{ role: 'user' | 'model'; text: string }>;
}

@Controller('bots')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('owner', 'admin', 'supervisor')
export class BotsController {
  constructor(
    private readonly databaseService: DatabaseService,
    private readonly orchestrator: BotOrchestratorService,
    private readonly cryptoService: CryptoService,
  ) {}

  @Get()
  async list(@Req() req: AuthenticatedRequest) {
    const tenantId = req.tenantId!;
    return this.databaseService.runInTenantTransaction(tenantId, async (tx) => {
      return tx
        .select({
          id: botConfigs.id,
          botRole: botConfigs.botRole,
          displayName: botConfigs.displayName,
          description: botConfigs.description,
          channelId: botConfigs.channelId,
          channelName: waChannels.name,
          isActive: botConfigs.isActive,
          systemPrompt: botConfigs.systemPrompt,
          modelName: botConfigs.modelName,
          toolsConfig: botConfigs.toolsConfig,
          updatedAt: botConfigs.updatedAt,
        })
        .from(botConfigs)
        .leftJoin(waChannels, eq(botConfigs.channelId, waChannels.id));
    });
  }

  @Post()
  async create(@Req() req: AuthenticatedRequest, @Body() dto: CreateDynamicBotDto) {
    const tenantId = req.tenantId!;
    const slug = dto.displayName
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '_')
      .replace(/^_|_$/g, '')
      .slice(0, 20);
    const botRole = `bot_${slug || 'custom'}_${randomBytes(2).toString('hex')}`.slice(0, 32);

    return this.databaseService.runInTenantTransaction(tenantId, async (tx) => {
      const [created] = await tx
        .insert(botConfigs)
        .values({
          tenantId,
          botRole,
          displayName: dto.displayName,
          description: dto.description ?? null,
          channelId: dto.channelId ?? null,
          isActive: dto.isActive ?? true,
          systemPrompt:
            dto.systemPrompt ??
            `Anda adalah asisten AI ${dto.displayName} yang ramah, akurat, dan membantu.`,
          modelName: dto.modelName ?? 'gemini-3.5-flash-lite',
          toolsConfig: dto.toolsConfig ?? {},
        })
        .returning();
      return created;
    });
  }

  @Patch(':role')
  async upsert(
    @Req() req: AuthenticatedRequest,
    @Param('role') role: string,
    @Body() dto: UpdateBotConfigDto,
  ) {
    const tenantId = req.tenantId!;
    const encryptedApiKeys = dto.apiKey ? this.cryptoService.encrypt(dto.apiKey) : undefined;

    return this.databaseService.runInTenantTransaction(tenantId, async (tx) => {
      const [existing] = await tx
        .select()
        .from(botConfigs)
        .where(eq(botConfigs.botRole, role))
        .limit(1);

      if (!existing) {
        const [created] = await tx
          .insert(botConfigs)
          .values({
            tenantId,
            botRole: role,
            displayName: dto.displayName ?? role,
            description: dto.description ?? null,
            channelId: dto.channelId ?? null,
            isActive: dto.isActive ?? true,
            systemPrompt:
              dto.systemPrompt ?? `Anda adalah ${role} yang ramah dan membantu pelanggan.`,
            modelName: dto.modelName ?? 'gemini-3.5-flash-lite',
            toolsConfig: dto.toolsConfig ?? {},
            encryptedApiKeys: encryptedApiKeys ?? null,
          })
          .returning();
        return created;
      }

      const [updated] = await tx
        .update(botConfigs)
        .set({
          displayName: dto.displayName ?? existing.displayName,
          description: dto.description !== undefined ? dto.description : existing.description,
          channelId: dto.channelId !== undefined ? dto.channelId : existing.channelId,
          isActive: dto.isActive ?? existing.isActive,
          systemPrompt: dto.systemPrompt ?? existing.systemPrompt,
          modelName: dto.modelName ?? existing.modelName,
          toolsConfig:
            dto.toolsConfig !== undefined ? dto.toolsConfig : existing.toolsConfig,
          encryptedApiKeys: encryptedApiKeys ?? existing.encryptedApiKeys,
          updatedAt: new Date(),
        })
        .where(eq(botConfigs.id, existing.id))
        .returning();
      return updated;
    });
  }

  @Delete(':role')
  async remove(@Req() req: AuthenticatedRequest, @Param('role') role: string) {
    const tenantId = req.tenantId!;
    return this.databaseService.runInTenantTransaction(tenantId, async (tx) => {
      const deleted = await tx
        .delete(botConfigs)
        .where(eq(botConfigs.botRole, role))
        .returning({ id: botConfigs.id });
      if (deleted.length === 0) {
        throw new NotFoundException('Bot tidak ditemukan.');
      }
      return { deleted: true, botRole: role };
    });
  }

  @Post(':role/test-chat')
  async testChat(
    @Req() req: AuthenticatedRequest,
    @Param('role') role: string,
    @Body() dto: TestBotChatDto,
  ) {
    return this.orchestrator.simulateBotChat({
      tenantId: req.tenantId!,
      botRole: role,
      message: dto.message,
      history: dto.history,
    });
  }
}
