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
import {
  IsArray,
  IsBoolean,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
} from 'class-validator';
import { desc, eq } from 'drizzle-orm';
import { DatabaseService } from '../../database/database.service';
import { botIntentRules } from '../../database/schema';
import { type AuthenticatedRequest, JwtAuthGuard } from '../auth/jwt-auth.guard';
import { Roles, RolesGuard } from '../auth/roles.guard';

class CreateIntentRuleDto {
  @IsString()
  intentName!: string;

  @IsArray()
  triggerKeywords!: string[];

  @IsString()
  targetBotRole!: string;

  @IsString()
  attitudePrompt!: string;

  @IsOptional()
  @IsString()
  autoReplyTemplate?: string;

  @IsOptional()
  @IsInt()
  priority?: number;

  @IsOptional()
  @IsUUID()
  sourceConversationId?: string;
}

class UpdateIntentRuleDto {
  @IsOptional()
  @IsString()
  intentName?: string;

  @IsOptional()
  @IsArray()
  triggerKeywords?: string[];

  @IsOptional()
  @IsString()
  targetBotRole?: string;

  @IsOptional()
  @IsString()
  attitudePrompt?: string;

  @IsOptional()
  @IsString()
  autoReplyTemplate?: string | null;

  @IsOptional()
  @IsInt()
  priority?: number;

  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}

@Controller('bots/intents')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('owner', 'admin', 'supervisor')
export class IntentRulesController {
  constructor(private readonly databaseService: DatabaseService) {}

  @Get()
  async list(@Req() req: AuthenticatedRequest) {
    return this.databaseService.runInTenantTransaction(req.tenantId!, async (tx) => {
      return tx
        .select()
        .from(botIntentRules)
        .orderBy(desc(botIntentRules.priority), desc(botIntentRules.createdAt));
    });
  }

  @Post()
  async create(@Req() req: AuthenticatedRequest, @Body() dto: CreateIntentRuleDto) {
    const tenantId = req.tenantId!;
    return this.databaseService.runInTenantTransaction(tenantId, async (tx) => {
      const [created] = await tx
        .insert(botIntentRules)
        .values({
          tenantId,
          intentName: dto.intentName,
          triggerKeywords: dto.triggerKeywords.map((k) => k.trim().toLowerCase()).filter(Boolean),
          targetBotRole: dto.targetBotRole,
          attitudePrompt: dto.attitudePrompt,
          autoReplyTemplate: dto.autoReplyTemplate?.trim() || null,
          priority: dto.priority ?? 10,
          sourceConversationId: dto.sourceConversationId ?? null,
          isActive: true,
        })
        .returning();
      return created;
    });
  }

  @Patch(':id')
  async update(
    @Req() req: AuthenticatedRequest,
    @Param('id') id: string,
    @Body() dto: UpdateIntentRuleDto,
  ) {
    return this.databaseService.runInTenantTransaction(req.tenantId!, async (tx) => {
      const [existing] = await tx
        .select()
        .from(botIntentRules)
        .where(eq(botIntentRules.id, id))
        .limit(1);

      if (!existing) {
        throw new NotFoundException('Aturan intent tidak ditemukan.');
      }

      const [updated] = await tx
        .update(botIntentRules)
        .set({
          intentName: dto.intentName ?? existing.intentName,
          triggerKeywords: dto.triggerKeywords
            ? dto.triggerKeywords.map((k) => k.trim().toLowerCase()).filter(Boolean)
            : existing.triggerKeywords,
          targetBotRole: dto.targetBotRole ?? existing.targetBotRole,
          attitudePrompt: dto.attitudePrompt ?? existing.attitudePrompt,
          autoReplyTemplate:
            dto.autoReplyTemplate !== undefined
              ? dto.autoReplyTemplate?.trim() || null
              : existing.autoReplyTemplate,
          priority: dto.priority ?? existing.priority,
          isActive: dto.isActive ?? existing.isActive,
          updatedAt: new Date(),
        })
        .where(eq(botIntentRules.id, id))
        .returning();
      return updated;
    });
  }

  @Delete(':id')
  async remove(@Req() req: AuthenticatedRequest, @Param('id') id: string) {
    return this.databaseService.runInTenantTransaction(req.tenantId!, async (tx) => {
      const deleted = await tx
        .delete(botIntentRules)
        .where(eq(botIntentRules.id, id))
        .returning({ id: botIntentRules.id });

      if (deleted.length === 0) {
        throw new NotFoundException('Aturan intent tidak ditemukan.');
      }
      return { deleted: true, id };
    });
  }
}
