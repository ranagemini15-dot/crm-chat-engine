import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Headers,
  HttpCode,
  HttpStatus,
  Post,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import { QuotaGuard, RequireQuota } from '../../common/quota.guard';
import {
  ExternalCreateTicketDto,
  ExternalSendInvoiceDto,
  ExternalSendMessageDto,
  ExternalSyncContactsDto,
} from './dto/external-api.dto';
import { ExternalApiService } from './external-api.service';
import { type ExternalAuthRequest, NumberKeyAuthGuard } from './number-key-auth.guard';

@Controller('external')
@UseGuards(NumberKeyAuthGuard, QuotaGuard)
@RequireQuota('monthlyExternalApiCalls')
export class ExternalApiController {
  constructor(private readonly externalApiService: ExternalApiService) {}

  private resolveIdempotencyKey(headerKey?: string, bodyKey?: string): string | undefined {
    const key = headerKey?.trim() || bodyKey?.trim() || undefined;
    if (key && key.length > 128) {
      throw new BadRequestException('Idempotency-Key maksimal 128 karakter.');
    }
    return key;
  }

  @Post('send-message')
  @HttpCode(HttpStatus.ACCEPTED)
  sendMessage(
    @Req() req: ExternalAuthRequest,
    @Headers('idempotency-key') headerIdempotencyKey: string | undefined,
    @Body() dto: ExternalSendMessageDto,
  ) {
    return this.externalApiService.enqueueMessage({
      tenantId: req.tenantId!,
      channelId: req.externalChannelId,
      idempotencyKey: this.resolveIdempotencyKey(headerIdempotencyKey, dto.idempotency_key),
      dto,
    });
  }

  @Post('send-invoice')
  @HttpCode(HttpStatus.ACCEPTED)
  sendInvoice(
    @Req() req: ExternalAuthRequest,
    @Headers('idempotency-key') headerIdempotencyKey: string | undefined,
    @Body() dto: ExternalSendInvoiceDto,
  ) {
    return this.externalApiService.enqueueInvoice({
      tenantId: req.tenantId!,
      channelId: req.externalChannelId,
      idempotencyKey: this.resolveIdempotencyKey(headerIdempotencyKey, dto.idempotency_key),
      dto,
    });
  }

  @Post('tickets')
  @HttpCode(HttpStatus.CREATED)
  createTicket(@Req() req: ExternalAuthRequest, @Body() body: ExternalCreateTicketDto) {
    return this.externalApiService.createTicket({
      tenantId: req.tenantId!,
      channelId: req.externalChannelId,
      phone: body.phone,
      name: body.name,
      subject: body.subject,
      priority: body.priority,
      description: body.description,
    });
  }

  @Get('contacts')
  listContacts(
    @Req() req: ExternalAuthRequest,
    @Query('group') group?: string,
    @Query('limit') limit?: string,
  ) {
    return this.externalApiService.listContacts({
      tenantId: req.tenantId!,
      group: group?.trim() || undefined,
      limit: limit ? Math.min(Math.max(Number(limit) || 200, 1), 1000) : 200,
    });
  }

  @Post('contacts/sync')
  @HttpCode(HttpStatus.OK)
  syncContactsFromApp(@Req() req: ExternalAuthRequest, @Body() body: ExternalSyncContactsDto) {
    return this.externalApiService.syncContactsFromApp({
      tenantId: req.tenantId!,
      contacts: body.contacts,
    });
  }
}
