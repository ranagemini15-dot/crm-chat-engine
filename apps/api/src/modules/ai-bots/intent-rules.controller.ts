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
import { and, desc, eq, isNull } from 'drizzle-orm';
import { AuditLogService } from '../../database/audit-log.service';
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
  constructor(
    private readonly databaseService: DatabaseService,
    private readonly auditLogService: AuditLogService,
  ) {}

  @Get()
  async list(@Req() req: AuthenticatedRequest) {
    return this.databaseService.runInTenantTransaction(req.tenantId!, async (tx) => {
      return tx
        .select()
        .from(botIntentRules)
        .where(isNull(botIntentRules.deletedAt))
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
        .update(botIntentRules)
        .set({
          deletedAt: new Date(),
          deletedBy: req.user?.sub ?? null,
          isActive: false,
          updatedAt: new Date(),
        })
        .where(and(eq(botIntentRules.id, id), isNull(botIntentRules.deletedAt)))
        .returning({ id: botIntentRules.id, intentName: botIntentRules.intentName });

      if (deleted.length === 0) {
        throw new NotFoundException('Aturan intent tidak ditemukan.');
      }

      await this.auditLogService.log(tx, {
        tenantId: req.tenantId!,
        actorUserId: req.user?.sub,
        actorEmail: req.user?.email,
        action: 'bot_intent_rule.deleted',
        targetType: 'bot_intent_rule',
        targetId: id,
        metadata: { intentName: deleted[0].intentName },
      });

      return { deleted: true, id };
    });
  }
}
