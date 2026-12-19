import {
  Body,
  Controller,
  Get,
  Param,
  Patch,
  Post,
  Query,
  Req,
  UnauthorizedException,
  UseGuards,
} from '@nestjs/common';
import { IsIn } from 'class-validator';
import { type AuthenticatedRequest, JwtAuthGuard } from '../auth/jwt-auth.guard';
import { PartnerOfferEngineService } from './partner-offer-engine.service';

class UpdatePartnerOfferStatusDto {
  @IsIn(['sent', 'converted', 'dismissed'])
  status!: 'sent' | 'converted' | 'dismissed';
}

@Controller('partner-offers')
@UseGuards(JwtAuthGuard)
export class PartnerOffersController {
  constructor(private readonly engineService: PartnerOfferEngineService) {}

  private requireTenantId(req: AuthenticatedRequest): string {
    if (!req.tenantId) {
      throw new UnauthorizedException('Konteks tenant tidak ditemukan.');
    }
    return req.tenantId;
  }

  @Get()
  list(
    @Req() req: AuthenticatedRequest,
    @Query('offer_type') offerType?: string,
    @Query('aging_status') agingStatus?: string,
    @Query('search') search?: string,
    @Query('status') status?: string,
    @Query('page') page?: string,
    @Query('limit') limit?: string,
  ) {
    return this.engineService.listOffers(this.requireTenantId(req), req.user, {
      offerType,
      agingStatus,
      search,
      status,
      page: page ? Number(page) : undefined,
      limit: limit ? Number(limit) : undefined,
    });
  }

  @Get('by-contact/:contactId')
  getByContact(@Req() req: AuthenticatedRequest, @Param('contactId') contactId: string) {
    return this.engineService.getByContactId(this.requireTenantId(req), req.user, contactId);
  }

  @Post('recalculate')
  recalculate(@Req() req: AuthenticatedRequest) {
    return this.engineService.recalculateForTenant(this.requireTenantId(req));
  }

  @Patch(':id/status')
  updateStatus(
    @Req() req: AuthenticatedRequest,
    @Param('id') id: string,
    @Body() dto: UpdatePartnerOfferStatusDto,
  ) {
    return this.engineService.updateStatus(this.requireTenantId(req), req.user, id, dto.status);
  }
}
