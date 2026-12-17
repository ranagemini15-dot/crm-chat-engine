import { IsArray, IsOptional, IsString } from 'class-validator';
import type { CtaAction } from '@crm/shared';

export class ExternalSendMessageDto {
  @IsString()
  phone!: string;

  @IsOptional()
  @IsString()
  message?: string;

  @IsOptional()
  @IsString()
  mediaUrl?: string;

  @IsOptional()
  @IsString()
  mediaBase64?: string;

  @IsOptional()
  @IsString()
  mimeType?: string;

  @IsOptional()
  @IsString()
  fileName?: string;

  @IsOptional()
  @IsArray()
  ctas?: CtaAction[];

  @IsOptional()
  @IsString()
  idempotency_key?: string;
}

export class ExternalSendInvoiceDto {
  @IsString()
  phone!: string;

  @IsString()
  invoiceNumber!: string;

  @IsOptional()
  @IsString()
  message?: string;

  @IsOptional()
  @IsString()
  pdfUrl?: string;

  @IsOptional()
  @IsString()
  pdfBase64?: string;

  @IsOptional()
  @IsString()
  fileName?: string;

  @IsOptional()
  @IsArray()
  ctas?: CtaAction[];

  @IsOptional()
  @IsString()
  idempotency_key?: string;
}
