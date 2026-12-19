import { Type } from 'class-transformer';
import {
  IsArray,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Min,
  ValidateNested,
} from 'class-validator';
import type { CtaAction, CtaFallbackMode } from '@crm/shared';

export class ThrottleConfigDto {
  @IsInt()
  @Min(0)
  minDelayMs!: number;

  @IsInt()
  @Min(0)
  maxDelayMs!: number;

  @IsInt()
  @Min(1)
  batchPauseEvery!: number;

  @IsInt()
  @Min(0)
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
  @IsString()
  scheduledAt?: string;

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
  @IsString()
  templateContent?: string;

  @IsOptional()
  @IsArray()
  ctas?: CtaAction[];

  @IsOptional()
  @ValidateNested()
  @Type(() => BroadcastMediaDto)
  media?: BroadcastMediaDto;

  @IsOptional()
  @IsString()
  scheduledAt?: string;

  @IsOptional()
  @ValidateNested()
  @Type(() => ThrottleConfigDto)
  throttleConfig?: ThrottleConfigDto;
}
