import { randomBytes } from 'crypto';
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
import { BotSessionService } from './bot-session.service';

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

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
  @IsArray()
  @IsUUID(undefined, { each: true })
  channelIds?: string[];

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
  @IsArray()
  @IsUUID(undefined, { each: true })
  channelIds?: string[];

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
  @IsBoolean()
  clearApiKey?: boolean;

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

  @IsOptional()
  @IsBoolean()
  simulateOutsideHours?: boolean;
}

@Controller('bots')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('owner', 'admin', 'supervisor')
export class BotsController {
  constructor(
    private readonly databaseService: DatabaseService,
    private readonly orchestrator: BotOrchestratorService,
    private readonly botSessionService: BotSessionService,
    private readonly cryptoService: CryptoService,
  ) {}

  private maskApiKey(rawKey: string): string {
    const clean = rawKey.trim();
    if (!clean) return '';
    if (clean.length <= 10) return '';
    return `${clean.slice(0, 6)}${clean.slice(-4)}`;
  }

  private resolveApiKeyMeta(encryptedApiKeys?: string | null): {
    hasApiKey: boolean;
    apiKeyMasked: string | null;
    apiKeyInvalid: boolean;
  } {
    if (!encryptedApiKeys) {
      return { hasApiKey: false, apiKeyMasked: null, apiKeyInvalid: false };
    }
    try {
      const decrypted = this.cryptoService.decrypt(encryptedApiKeys);
      if (!decrypted) {
        return { hasApiKey: false, apiKeyMasked: null, apiKeyInvalid: true };
      }
      return {
        hasApiKey: true,
        apiKeyMasked: this.maskApiKey(decrypted),
        apiKeyInvalid: false,
      };
    } catch {
      return { hasApiKey: false, apiKeyMasked: null, apiKeyInvalid: true };
    }
  }

  private sanitizeBotRow<T extends { encryptedApiKeys?: string | null }>(row: T) {
    const { encryptedApiKeys, ...safe } = row;
    return {
      ...safe,
      ...this.resolveApiKeyMeta(encryptedApiKeys),
    };
  }

  @Get()
  async list(@Req() req: AuthenticatedRequest) {
    const tenantId = req.tenantId!;
    return this.databaseService.runInTenantTransaction(tenantId, async (tx) => {
      const [bots, channels] = await Promise.all([
        tx
          .select({
            id: botConfigs.id,
            botRole: botConfigs.botRole,
            displayName: botConfigs.displayName,
            description: botConfigs.description,
            channelId: botConfigs.channelId,
            channelIds: botConfigs.channelIds,
            channelName: waChannels.name,
            isActive: botConfigs.isActive,
            systemPrompt: botConfigs.systemPrompt,
            modelName: botConfigs.modelName,
            toolsConfig: botConfigs.toolsConfig,
            encryptedApiKeys: botConfigs.encryptedApiKeys,
            updatedAt: botConfigs.updatedAt,
          })
          .from(botConfigs)
          .leftJoin(waChannels, eq(botConfigs.channelId, waChannels.id)),
        tx.select({ id: waChannels.id, name: waChannels.name }).from(waChannels),
      ]);

      const channelMap = new Map(channels.map((c) => [c.id, c.name]));
      return bots.map(({ encryptedApiKeys, ...b }) => {
        const ids =
          b.channelIds && b.channelIds.length > 0
            ? b.channelIds
            : b.channelId
              ? [b.channelId]
              : [];
        return {
          ...b,
          channelIds: ids,
          channelNames: ids.map((id) => channelMap.get(id)).filter((n): n is string => Boolean(n)),
          ...this.resolveApiKeyMeta(encryptedApiKeys),
        };
      });
    });
  }

  @Get('sessions')
  async listSessions(
    @Req() req: AuthenticatedRequest,
    @Query('status') status?: string,
    @Query('limit') limitRaw?: string,
  ) {
    const limit = limitRaw && /^\d+$/.test(limitRaw) ? Number(limitRaw) : 50;
    return this.botSessionService.listSessions(req.tenantId!, { status, limit });
  }

  @Post('sessions/:id/reset')
  async resetSession(@Req() req: AuthenticatedRequest, @Param('id') id: string) {
    if (!UUID_REGEX.test(id)) {
      throw new BadRequestException('Session ID tidak valid.');
    }
    const res = await this.botSessionService.resetSessionById(req.tenantId!, id);
    if (!res.ok) {
      throw new NotFoundException('Sesi bot tidak ditemukan.');
    }
    return { ok: true, sessionId: id, conversationId: res.conversationId };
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

    const normalizedChannelIds =
      dto.channelIds && dto.channelIds.length > 0
        ? Array.from(new Set(dto.channelIds))
        : dto.channelId
          ? [dto.channelId]
          : [];
    const primaryChannelId = dto.channelId ?? normalizedChannelIds[0] ?? null;

    return this.databaseService.runInTenantTransaction(tenantId, async (tx) => {
      const [created] = await tx
        .insert(botConfigs)
        .values({
          tenantId,
          botRole,
          displayName: dto.displayName,
          description: dto.description ?? null,
          channelId: primaryChannelId,
          channelIds: normalizedChannelIds,
          isActive: dto.isActive ?? true,
          systemPrompt:
            dto.systemPrompt ??
            `Anda adalah asisten AI ${dto.displayName} yang ramah, akurat, dan membantu.`,
          modelName: dto.modelName ?? 'gemini-3.5-flash-lite',
          toolsConfig: dto.toolsConfig ?? {},
        })
        .returning();
      await this.orchestrator.invalidateTenantFaqCache(tenantId);
      return this.sanitizeBotRow(created);
    });
  }

  @Patch(':role')
  async upsert(
    @Req() req: AuthenticatedRequest,
    @Param('role') role: string,
    @Body() dto: UpdateBotConfigDto,
  ) {
    const tenantId = req.tenantId!;
    // String kosong tidak lagi menghapus API key secara tidak sengaja kecuali clearApiKey=true
    const encryptedApiKeys = dto.clearApiKey
      ? null
      : dto.apiKey && dto.apiKey.trim()
        ? this.cryptoService.encrypt(dto.apiKey.trim())
        : undefined;

    const normalizedChannelIds =
      dto.channelIds !== undefined
        ? Array.from(new Set(dto.channelIds))
        : dto.channelId !== undefined
          ? dto.channelId
            ? [dto.channelId]
            : []
          : undefined;
    const nextPrimaryChannelId =
      normalizedChannelIds !== undefined ? (normalizedChannelIds[0] ?? null) : undefined;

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
            channelId: nextPrimaryChannelId ?? null,
            channelIds: normalizedChannelIds ?? [],
            isActive: dto.isActive ?? true,
            systemPrompt:
              dto.systemPrompt ?? `Anda adalah ${role} yang ramah dan membantu pelanggan.`,
            modelName: dto.modelName ?? 'gemini-3.5-flash-lite',
            toolsConfig: dto.toolsConfig ?? {},
            encryptedApiKeys: encryptedApiKeys ?? null,
          })
          .returning();
        await this.orchestrator.invalidateTenantFaqCache(tenantId);
        return this.sanitizeBotRow(created);
      }

      const [updated] = await tx
        .update(botConfigs)
        .set({
          displayName: dto.displayName ?? existing.displayName,
          description: dto.description !== undefined ? dto.description : existing.description,
          channelId:
            nextPrimaryChannelId !== undefined ? nextPrimaryChannelId : existing.channelId,
          channelIds:
            normalizedChannelIds !== undefined ? normalizedChannelIds : existing.channelIds,
          isActive: dto.isActive ?? existing.isActive,
          systemPrompt: dto.systemPrompt ?? existing.systemPrompt,
          modelName: dto.modelName ?? existing.modelName,
          toolsConfig:
            dto.toolsConfig !== undefined ? dto.toolsConfig : existing.toolsConfig,
          encryptedApiKeys:
            encryptedApiKeys !== undefined ? encryptedApiKeys : existing.encryptedApiKeys,
          updatedAt: new Date(),
        })
        .where(eq(botConfigs.id, existing.id))
        .returning();
      await this.orchestrator.invalidateTenantFaqCache(tenantId);
      return this.sanitizeBotRow(updated);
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
      await this.orchestrator.invalidateTenantFaqCache(tenantId);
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
      simulateOutsideHours: dto.simulateOutsideHours,
    });
  }
}
