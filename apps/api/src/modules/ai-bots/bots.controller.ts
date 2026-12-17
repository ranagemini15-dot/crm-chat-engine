import { Body, Controller, Get, Param, Patch, Post, Req, UseGuards } from '@nestjs/common';
import { IsBoolean, IsOptional, IsString } from 'class-validator';
import { eq } from 'drizzle-orm';
import { BotRole } from '@crm/shared';
import { CryptoService } from '../../common/crypto.service';
import { DatabaseService } from '../../database/database.service';
import { botConfigs } from '../../database/schema';
import { type AuthenticatedRequest, JwtAuthGuard } from '../auth/jwt-auth.guard';
import { BotOrchestratorService } from './bot-orchestrator.service';

class UpdateBotConfigDto {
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
}

class TestBotChatDto {
  @IsString()
  message!: string;
}

@Controller('bots')
@UseGuards(JwtAuthGuard)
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
          isActive: botConfigs.isActive,
          systemPrompt: botConfigs.systemPrompt,
          modelName: botConfigs.modelName,
          updatedAt: botConfigs.updatedAt,
        })
        .from(botConfigs);
    });
  }

  @Patch(':role')
  async upsert(
    @Req() req: AuthenticatedRequest,
    @Param('role') role: BotRole,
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
            isActive: dto.isActive ?? true,
            systemPrompt:
              dto.systemPrompt ?? `Anda adalah ${role} yang ramah dan membantu pelanggan.`,
            modelName: dto.modelName ?? 'gemini-2.5-flash',
            encryptedApiKeys: encryptedApiKeys ?? null,
          })
          .returning();
        return created;
      }

      const [updated] = await tx
        .update(botConfigs)
        .set({
          isActive: dto.isActive ?? existing.isActive,
          systemPrompt: dto.systemPrompt ?? existing.systemPrompt,
          modelName: dto.modelName ?? existing.modelName,
          encryptedApiKeys: encryptedApiKeys ?? existing.encryptedApiKeys,
          updatedAt: new Date(),
        })
        .where(eq(botConfigs.id, existing.id))
        .returning();
      return updated;
    });
  }

  @Post(':role/test-chat')
  async testChat(
    @Req() req: AuthenticatedRequest,
    @Param('role') role: BotRole,
    @Body() dto: TestBotChatDto,
  ) {
    return this.orchestrator.simulateBotChat({
      tenantId: req.tenantId!,
      botRole: role,
      message: dto.message,
    });
  }
}
