import { Type } from 'class-transformer';
import {
  IsEnum,
  IsInt,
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
  @ValidateNested()
  @Type(() => DelayConfigDto)
  delayConfig?: DelayConfigDto;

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
  @ValidateNested()
  @Type(() => DelayConfigDto)
  delayConfig?: DelayConfigDto | null;

  @IsOptional()
  @IsString()
  poolGroup?: string | null;

  @IsOptional()
  @IsInt()
  @Min(1)
  warmupDailyLimit?: number;
}

export class UpdateWebhookBulkDto {
  @IsUrl({ require_tld: false })
  webhookUrl!: string;
}
