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

export const llmRecommendationItemSchema = z.object({
  category: z.enum(['campaign', 'customer_maintenance', 'pipeline_followup', 'inventory_promo']),
  priority: z.enum(['high', 'medium', 'low']),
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

export const llmStrategistOutputSchema = z.object({
  recommendations: z.array(llmRecommendationItemSchema).min(1).max(3),
});

export type LlmStrategistOutput = z.infer<typeof llmStrategistOutputSchema>;
