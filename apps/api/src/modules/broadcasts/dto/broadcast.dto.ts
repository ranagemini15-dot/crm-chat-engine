import { Type } from 'class-transformer';
import {
  IsArray,
  IsBoolean,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  Max,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';
import type { CtaAction, CtaFallbackMode } from '@crm/shared';

export class ThrottleConfigDto {
  @IsInt()
  @Min(0)
  @Max(600000)
  minDelayMs!: number;

  @IsInt()
  @Min(0)
  @Max(600000)
  maxDelayMs!: number;

  @IsInt()
  @Min(1)
  @Max(500)
  batchPauseEvery!: number;

  @IsInt()
  @Min(0)
  @Max(600000)
  batchPauseMs!: number;
}

export class BroadcastMediaDto {
  @IsString()
  base64!: string;

  @IsString()
  mimeType!: string;

  @IsString()
  fileName!: string;
}

export class CustomTargetItemDto {
  @IsString()
  phone!: string;

  @IsOptional()
  @IsString()
  name?: string;
}

export class TargetAudienceFilterDto {
  @IsIn(['all', 'tags', 'lead_temperature', 'deal_stage', 'excel', 'segment'])
  mode!: 'all' | 'tags' | 'lead_temperature' | 'deal_stage' | 'excel' | 'segment';

  @IsOptional()
  @IsUUID()
  segmentId?: string;

  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  tags?: string[];

  @IsOptional()
  @IsIn(['hot', 'warm', 'cold'])
  temperature?: 'hot' | 'warm' | 'cold';

  @IsOptional()
  @IsIn(['all_deals', 'new', 'qualified', 'negotiation', 'won', 'lost'])
  dealStage?: 'all_deals' | 'new' | 'qualified' | 'negotiation' | 'won' | 'lost';

  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => CustomTargetItemDto)
  customTargets?: CustomTargetItemDto[];
}

export class AnalyzeTargetDto {
  @IsOptional()
  @IsString()
  campaignName?: string;

  @IsOptional()
  @ValidateNested()
  @Type(() => TargetAudienceFilterDto)
  targetFilter?: TargetAudienceFilterDto;
}

export class CreateCampaignDto {
  @IsString()
  name!: string;

  @IsString()
  templateContent!: string;

  @IsOptional()
  @IsUUID()
  channelId?: string;

  @IsOptional()
  @IsArray()
  ctas?: CtaAction[];

  @IsOptional()
  @IsString()
  ctaFallbackMode?: CtaFallbackMode;

  @IsOptional()
  @ValidateNested()
  @Type(() => BroadcastMediaDto)
  media?: BroadcastMediaDto;

  @IsOptional()
  @ValidateNested()
  @Type(() => TargetAudienceFilterDto)
  targetFilter?: TargetAudienceFilterDto;

  @IsOptional()
  @IsString()
  scheduledAt?: string;

  @IsOptional()
  @IsString()
  timezone?: string;

  @IsOptional()
  @IsString()
  @MaxLength(80)
  campaignTag?: string;

  @IsOptional()
  @IsUUID()
  ownerUserId?: string;

  @IsOptional()
  @IsIn(['Asia/Jakarta', 'Asia/Makassar', 'Asia/Jayapura'])
  recipientTimezone?: string;

  @IsOptional()
  @IsString()
  idempotencyKey?: string;

  @IsOptional()
  @ValidateNested()
  @Type(() => ThrottleConfigDto)
  throttleConfig?: ThrottleConfigDto;
}

export class UpdateCampaignDto {
  @IsOptional()
  @IsString()
  name?: string;

  @IsOptional()
  @IsUUID()
  channelId?: string;

  @IsOptional()
  @IsString()
  templateContent?: string;

  @IsOptional()
  @IsArray()
  ctas?: CtaAction[];

  @IsOptional()
  @IsIn(['NUMBERED_TEXT', 'URL_ONLY', 'NONE'])
  ctaFallbackMode?: CtaFallbackMode;

  @IsOptional()
  @ValidateNested()
  @Type(() => BroadcastMediaDto)
  media?: BroadcastMediaDto;

  @IsOptional()
  @IsBoolean()
  clearMedia?: boolean;

  @IsOptional()
  @ValidateNested()
  @Type(() => TargetAudienceFilterDto)
  targetFilter?: TargetAudienceFilterDto;

  @IsOptional()
  @IsString()
  scheduledAt?: string;

  @IsOptional()
  @IsString()
  timezone?: string;

  @IsOptional()
  @IsString()
  @MaxLength(80)
  campaignTag?: string;

  @IsOptional()
  @IsUUID()
  ownerUserId?: string;

  @IsOptional()
  @IsIn(['Asia/Jakarta', 'Asia/Makassar', 'Asia/Jayapura'])
  recipientTimezone?: string;

  @IsOptional()
  @ValidateNested()
  @Type(() => ThrottleConfigDto)
  throttleConfig?: ThrottleConfigDto;
}

export class RescheduleCampaignDto {
  @IsString()
  scheduledAt!: string;

  @IsOptional()
  @IsIn(['Asia/Jakarta', 'Asia/Makassar', 'Asia/Jayapura'])
  recipientTimezone?: string;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  reason?: string;
}

export class CreateCalendarItemDto {
  @IsIn(['milestone', 'task'])
  type!: 'milestone' | 'task';

  @IsString()
  @MaxLength(180)
  title!: string;

  @IsOptional()
  @IsString()
  @MaxLength(1000)
  description?: string;

  @IsOptional()
  @IsString()
  @MaxLength(80)
  campaignTag?: string;

  @IsOptional()
  @IsUUID()
  ownerUserId?: string;

  @IsString()
  @Matches(/^\d{4}-\d{2}-\d{2}$/, { message: 'Format tanggal mulai harus YYYY-MM-DD.' })
  startDate!: string;

  @IsString()
  @Matches(/^\d{4}-\d{2}-\d{2}$/, { message: 'Format tanggal selesai harus YYYY-MM-DD.' })
  endDate!: string;

  @IsOptional()
  @IsIn(['pending', 'in_progress', 'done'])
  status?: 'pending' | 'in_progress' | 'done';

  @IsOptional()
  @IsIn(['primary', 'emerald', 'amber', 'rose', 'sky', 'violet', 'slate'])
  colorToken?: string;
}

export class UpdateCalendarItemDto {
  @IsOptional()
  @IsIn(['milestone', 'task'])
  type?: 'milestone' | 'task';

  @IsOptional()
  @IsString()
  @MaxLength(180)
  title?: string;

  @IsOptional()
  @IsString()
  @MaxLength(1000)
  description?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(80)
  campaignTag?: string | null;

  @IsOptional()
  @IsString()
  ownerUserId?: string | null;

  @IsOptional()
  @IsString()
  @Matches(/^\d{4}-\d{2}-\d{2}$/, { message: 'Format tanggal mulai harus YYYY-MM-DD.' })
  startDate?: string;

  @IsOptional()
  @IsString()
  @Matches(/^\d{4}-\d{2}-\d{2}$/, { message: 'Format tanggal selesai harus YYYY-MM-DD.' })
  endDate?: string;

  @IsOptional()
  @IsIn(['pending', 'in_progress', 'done'])
  status?: 'pending' | 'in_progress' | 'done';

  @IsOptional()
  @IsIn(['primary', 'emerald', 'amber', 'rose', 'sky', 'violet', 'slate'])
  colorToken?: string;
}

export class RetargetCampaignDto {
  @IsIn(['failed', 'not_replied', 'cta_clicked'])
  segment!: 'failed' | 'not_replied' | 'cta_clicked';

  @IsOptional()
  @IsString()
  name?: string;

  @IsOptional()
  @IsString()
  templateContent?: string;

  @IsOptional()
  @IsUUID()
  channelId?: string;

  @IsOptional()
  @IsString()
  scheduledAt?: string;

  @IsOptional()
  @IsBoolean()
  autoLaunch?: boolean;
}
