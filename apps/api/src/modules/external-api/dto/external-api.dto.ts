import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsEmail,
  IsIn,
  IsNotEmpty,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
  ValidateNested,
} from 'class-validator';
import type { CtaAction } from '@crm/shared';

export class ExternalSendMessageDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(32)
  phone!: string;

  @IsOptional()
  @IsString()
  @MaxLength(4096)
  message?: string;

  @IsOptional()
  @IsString()
  @MaxLength(2048)
  @Matches(/^https?:\/\/.+/i, { message: 'mediaUrl harus diawali http:// atau https://' })
  mediaUrl?: string;

  @IsOptional()
  @IsString()
  @MaxLength(14_000_000)
  mediaBase64?: string;

  @IsOptional()
  @IsString()
  @MaxLength(120)
  mimeType?: string;

  @IsOptional()
  @IsString()
  @MaxLength(200)
  fileName?: string;

  @IsOptional()
  @IsArray()
  ctas?: CtaAction[];

  @IsOptional()
  @IsString()
  @MaxLength(128)
  idempotency_key?: string;
}

export class ExternalSendInvoiceDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(32)
  phone!: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(120)
  invoiceNumber!: string;

  @IsOptional()
  @IsString()
  @MaxLength(4096)
  message?: string;

  @IsOptional()
  @IsString()
  @MaxLength(2048)
  @Matches(/^https?:\/\/.+/i, { message: 'pdfUrl harus diawali http:// atau https://' })
  pdfUrl?: string;

  @IsOptional()
  @IsString()
  @MaxLength(14_000_000)
  pdfBase64?: string;

  @IsOptional()
  @IsString()
  @MaxLength(200)
  fileName?: string;

  @IsOptional()
  @IsArray()
  ctas?: CtaAction[];

  @IsOptional()
  @IsString()
  @MaxLength(128)
  idempotency_key?: string;
}

export class ExternalCreateTicketDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(32)
  phone!: string;

  @IsOptional()
  @IsString()
  @MaxLength(150)
  name?: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(200)
  subject!: string;

  @IsOptional()
  @IsIn(['low', 'normal', 'high', 'urgent'])
  priority?: 'low' | 'normal' | 'high' | 'urgent';

  @IsString()
  @IsNotEmpty()
  @MaxLength(4000)
  description!: string;
}

export class ExternalSyncContactItemDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(32)
  phone!: string;

  @IsOptional()
  @IsString()
  @MaxLength(150)
  name?: string;

  @IsOptional()
  @IsEmail()
  @MaxLength(255)
  email?: string;

  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  tags?: string[];
}

export class ExternalSyncContactsDto {
  @IsArray()
  @ArrayMaxSize(500)
  @ValidateNested({ each: true })
  @Type(() => ExternalSyncContactItemDto)
  contacts!: ExternalSyncContactItemDto[];
}
