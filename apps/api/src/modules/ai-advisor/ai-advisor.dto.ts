import {
  IsArray,
  IsBoolean,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  Max,
  Min,
} from 'class-validator';
import { z } from 'zod';

export class UpsertAiProfileDto {
  @IsOptional()
  @IsBoolean()
  advisorEnabled?: boolean;

  @IsOptional()
  @IsBoolean()
  onboardingDismissed?: boolean;

  @IsOptional()
  @IsString()
  industry?: string;

  @IsOptional()
  @IsIn(['B2B', 'B2C', 'HYBRID'])
  businessModel?: 'B2B' | 'B2C' | 'HYBRID';

  @IsOptional()
  @IsString()
  flagshipProducts?: string;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(365)
  reorderCycleDays?: number;

  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  priorityGoals?: string[];

  @IsOptional()
  @IsIn(['formal', 'warm', 'casual'])
  brandTone?: 'formal' | 'warm' | 'casual';

  @IsOptional()
  @IsString()
  businessGuardrails?: string;

  @IsOptional()
  @IsIn(['daily_morning', 'weekly_monday', 'manual_only'])
  analysisSchedule?: 'daily_morning' | 'weekly_monday' | 'manual_only';

  @IsOptional()
  @IsInt()
  @Min(1000)
  monthlyAdvisorTokenCap?: number | null;

  @IsOptional()
  @IsString()
  timezone?: string;

  @IsOptional()
  @IsString()
  nightlyAnalysisTime?: string;

  @IsOptional()
  @IsString()
  morningBriefingTime?: string;

  @IsOptional()
  @IsString()
  briefingChannelId?: string | null;

  @IsOptional()
  @IsString()
  metaBriefingTemplateName?: string | null;

  @IsOptional()
  @IsIn(['require_approval', 'auto_apply'])
  botDirectiveMode?: 'require_approval' | 'auto_apply';

  @IsOptional()
  @IsBoolean()
  enableExternalMarketContext?: boolean;
}

export class UpdateRecommendationStatusDto {
  @IsOptional()
  @IsIn(['unread', 'acted', 'snoozed', 'dismissed'])
  status?: 'unread' | 'acted' | 'snoozed' | 'dismissed';

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(30)
  snoozeDays?: number;

  @IsOptional()
  @IsBoolean()
  markToastShown?: boolean;
}

export class AskStrategistDto {
  @IsString()
  question!: string;
}

export class UpsertErpIntegrationDto {
  @IsString()
  baseUrl!: string;

  @IsString()
  tenantCode!: string;

  @IsOptional()
  @IsString()
  apiKey?: string;

  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}

export class UpdateBriefingRecipientDto {
  @IsOptional()
  @IsString()
  whatsappPhone?: string | null;

  @IsOptional()
  @IsIn(['manager', 'spv', 'sales', 'none'])
  briefingRole?: 'manager' | 'spv' | 'sales' | 'none';

  @IsOptional()
  @IsString()
  erpSalesPersonCode?: string | null;

  @IsOptional()
  @IsString()
  spvUserId?: string | null;

  @IsOptional()
  @IsBoolean()
  briefingOptIn?: boolean;
}

export class BotDirectiveDecisionDto {
  @IsIn(['approve', 'reject'])
  decision!: 'approve' | 'reject';
}

export const llmRecommendationItemSchema = z.object({
  category: z.enum([
    'campaign',
    'customer_maintenance',
    'pipeline_followup',
    'inventory_promo',
    'shipment_proactive',
    'ar_collection',
    'stock_promo',
  ]),
  priority: z.enum(['high', 'medium', 'low']),
  targetRole: z.enum(['manager', 'spv', 'sales']).optional().default('manager'),
  dataSourceBadges: z.array(z.string()).optional().default([]),
  title: z.string().min(3).max(200),
  reasoning: z.string().min(5).max(1000),
  targetSummary: z.string().min(2).max(500),
  recommendedTiming: z.string().min(2).max(200),
  suggestedActionType: z.enum(['create_broadcast', 'open_live_chat', 'view_contact']),
  suggestedActionPayload: z
    .object({
      segmentMode: z.enum(['all', 'tags', 'lead_temperature', 'deal_stage']).optional(),
      segmentTags: z.array(z.string()).optional(),
      temperature: z.enum(['hot', 'warm', 'cold']).optional(),
      contactId: z.string().optional(),
      contactName: z.string().optional(),
      contactPhone: z.string().optional(),
      draftMessage: z.string().optional(),
    })
    .default({}),
  signalFingerprint: z.string().min(3).max(120),
});

export const llmBotDirectiveSchema = z.object({
  botRole: z.enum(['sales', 'marketing', 'cs']),
  directiveText: z.string().min(5).max(800),
});

export const llmStrategistOutputSchema = z.object({
  recommendations: z.array(llmRecommendationItemSchema).min(1).max(5),
  managerBriefing: z.string().max(1800).optional(),
  spvBriefing: z.string().max(1800).optional(),
  botDirectives: z.array(llmBotDirectiveSchema).max(3).optional(),
});

export type LlmStrategistOutput = z.infer<typeof llmStrategistOutputSchema>;
