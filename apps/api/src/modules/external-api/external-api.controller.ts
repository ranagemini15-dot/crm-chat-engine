import {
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
import { ExternalSendInvoiceDto, ExternalSendMessageDto } from './dto/external-api.dto';
import { ExternalApiService } from './external-api.service';
import { type ExternalAuthRequest, NumberKeyAuthGuard } from './number-key-auth.guard';

@Controller('external')
@UseGuards(NumberKeyAuthGuard, QuotaGuard)
@RequireQuota('monthlyExternalApiCalls')
export class ExternalApiController {
  constructor(private readonly externalApiService: ExternalApiService) {}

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
      idempotencyKey: headerIdempotencyKey?.trim() || dto.idempotency_key?.trim() || undefined,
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
      idempotencyKey: headerIdempotencyKey?.trim() || dto.idempotency_key?.trim() || undefined,
      dto,
    });
  }

  @Post('tickets')
  @HttpCode(HttpStatus.CREATED)
  createTicket(
    @Req() req: ExternalAuthRequest,
    @Body()
    body: {
      phone: string;
      name?: string;
      subject: string;
      priority?: 'low' | 'normal' | 'high' | 'urgent';
      description: string;
    },
  ) {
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
      limit: limit ? Math.min(Number(limit) || 200, 1000) : 200,
    });
  }

  @Post('contacts/sync')
  @HttpCode(HttpStatus.OK)
  syncContactsFromApp(
    @Req() req: ExternalAuthRequest,
    @Body()
    body: {
      contacts: Array<{
        phone: string;
        name?: string;
        email?: string;
        tags?: string[];
      }>;
    },
  ) {
    return this.externalApiService.syncContactsFromApp({
      tenantId: req.tenantId!,
      contacts: Array.isArray(body.contacts) ? body.contacts : [],
    });
  }
}
