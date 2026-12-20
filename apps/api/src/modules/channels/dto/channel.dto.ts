import { Type } from 'class-transformer';
import {
  IsBoolean,
  IsEnum,
  IsIn,
  IsInt,
  IsNotEmpty,
  IsObject,
  IsOptional,
  IsString,
  IsUrl,
  Min,
  ValidateNested,
} from 'class-validator';
import { EngineType } from '@crm/shared';

export class DelayConfigDto {
  @IsInt()
  @Min(0)
  minDelayMs!: number;

  @IsInt()
  @Min(0)
  maxDelayMs!: number;

  @IsInt()
  @Min(1)
  restEveryCount!: number;

  @IsInt()
  @Min(0)
  restDurationMs!: number;
}

export class CloudCredentialsDto {
  @IsOptional()
  @IsString()
  token?: string;

  @IsOptional()
  @IsString()
  numberId?: string;

  @IsOptional()
  @IsString()
  businessId?: string;
}

export class ChannelRoutingConfigDto {
  @IsIn(['bot_ai', 'round_robin', 'specific_agent', 'unassigned'])
  assignmentMode!: 'bot_ai' | 'round_robin' | 'specific_agent' | 'unassigned';

  @IsOptional()
  @IsString()
  defaultAgentId?: string | null;

  @IsOptional()
  @IsString()
  defaultTeam?: string | null;

  @IsOptional()
  @IsBoolean()
  fallbackToHumanOnOffline?: boolean;
}

export class ChannelAutoReplyConfigDto {
  @IsBoolean()
  greetingEnabled!: boolean;

  @IsOptional()
  @IsString()
  greetingMessage?: string | null;

  @IsBoolean()
  awayEnabled!: boolean;

  @IsOptional()
  @IsString()
  awayMessage?: string | null;

  @IsOptional()
  @IsInt()
  @Min(0)
  cooldownMinutes?: number;
}

export class ChannelBusinessHoursDto {
  @IsBoolean()
  enabled!: boolean;

  @IsString()
  timezone!: string;

  @IsObject()
  schedule!: Record<'mon' | 'tue' | 'wed' | 'thu' | 'fri' | 'sat' | 'sun', {
    active: boolean;
    start: string;
    end: string;
  }>;
}

export class CreateChannelDto {
  @IsString()
  name!: string;

  @IsOptional()
  @IsString()
  phoneNumber?: string;

  @IsEnum(EngineType)
  engineType!: EngineType;

  @IsOptional()
  @IsUrl({ require_tld: false })
  webhookForwardUrl?: string;

  @IsOptional()
  @IsString()
  webhookSecret?: string | null;

  @IsOptional()
  @ValidateNested()
  @Type(() => DelayConfigDto)
  delayConfig?: DelayConfigDto;

  @IsOptional()
  @ValidateNested()
  @Type(() => ChannelRoutingConfigDto)
  routingConfig?: ChannelRoutingConfigDto;

  @IsOptional()
  @ValidateNested()
  @Type(() => ChannelAutoReplyConfigDto)
  autoReplyConfig?: ChannelAutoReplyConfigDto;

  @IsOptional()
  @ValidateNested()
  @Type(() => ChannelBusinessHoursDto)
  businessHours?: ChannelBusinessHoursDto;

  @IsOptional()
  @IsString()
  poolGroup?: string;

  @IsOptional()
  @IsInt()
  @Min(1)
  warmupDailyLimit?: number;

  @IsOptional()
  @ValidateNested()
  @Type(() => CloudCredentialsDto)
  cloudCredentials?: CloudCredentialsDto;
}

export class UpdateChannelDto {
  @IsOptional()
  @IsString()
  name?: string;

  @IsOptional()
  @IsString()
  phoneNumber?: string;

  @IsOptional()
  @IsUrl({ require_tld: false })
  webhookForwardUrl?: string | null;

  @IsOptional()
  @IsString()
  webhookSecret?: string | null;

  @IsOptional()
  @ValidateNested()
  @Type(() => DelayConfigDto)
  delayConfig?: DelayConfigDto | null;

  @IsOptional()
  @ValidateNested()
  @Type(() => ChannelRoutingConfigDto)
  routingConfig?: ChannelRoutingConfigDto | null;

  @IsOptional()
  @ValidateNested()
  @Type(() => ChannelAutoReplyConfigDto)
  autoReplyConfig?: ChannelAutoReplyConfigDto | null;

  @IsOptional()
  @ValidateNested()
  @Type(() => ChannelBusinessHoursDto)
  businessHours?: ChannelBusinessHoursDto | null;

  @IsOptional()
  @IsString()
  poolGroup?: string | null;

  @IsOptional()
  @IsInt()
  @Min(1)
  warmupDailyLimit?: number;

  @IsOptional()
  @ValidateNested()
  @Type(() => CloudCredentialsDto)
  cloudCredentials?: CloudCredentialsDto;
}

export class UpdateWebhookBulkDto {
  @IsUrl({ require_tld: false })
  webhookUrl!: string;
}

export class TestMessageDto {
  @IsString()
  @IsNotEmpty()
  phone!: string;

  @IsOptional()
  @IsString()
  message?: string;
}
