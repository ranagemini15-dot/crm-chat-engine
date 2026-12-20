import {
  Body,
  Controller,
  Headers,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  Req,
} from '@nestjs/common';
import type { Request } from 'express';
import { CommerceService } from '../crm/commerce.service';

@Controller('webhooks/payments')
export class PaymentWebhookController {
  constructor(private readonly commerceService: CommerceService) {}

  @Post(':provider/:tenantShortId')
  @HttpCode(HttpStatus.OK)
  async handlePaymentWebhook(
    @Param('provider') provider: string,
    @Param('tenantShortId') tenantShortId: string,
    @Headers() headers: Record<string, string | string[] | undefined>,
    @Body() body: Record<string, unknown>,
    @Req() req: Request & { rawBody?: Buffer },
  ) {
    const rawBodyStr = req.rawBody ? req.rawBody.toString('utf8') : JSON.stringify(body ?? {});
    return this.commerceService.processPaymentWebhook({
      provider,
      tenantShortId,
      headers,
      rawBody: rawBodyStr,
      body: body ?? {},
    });
  }
}
