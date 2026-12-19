import {
  Body,
  Controller,
  Get,
  Param,
  Patch,
  Post,
  Put,
  Query,
  Req,
  UnauthorizedException,
  UseGuards,
} from '@nestjs/common';
import { QuotaGuard, RequireQuota } from '../../common/quota.guard';
import type { RequestWithTenant } from '../../common/tenant-context.middleware';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { Roles, RolesGuard } from '../auth/roles.guard';
import {
  AskStrategistDto,
  UpdateRecommendationStatusDto,
  UpsertAiProfileDto,
} from './ai-advisor.dto';
import { AiAdvisorService } from './ai-advisor.service';

@Controller('ai-advisor')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('owner', 'admin', 'supervisor')
export class AiAdvisorController {
  constructor(private readonly advisorService: AiAdvisorService) {}

  private requireTenantId(req: RequestWithTenant): string {
    if (!req.tenantId) {
      throw new UnauthorizedException('Konteks tenant tidak ditemukan.');
    }
    return req.tenantId;
  }

  @Get('profile')
  getProfile(@Req() req: RequestWithTenant) {
    return this.advisorService.getProfile(this.requireTenantId(req));
  }

  @Put('profile')
  upsertProfile(@Req() req: RequestWithTenant, @Body() dto: UpsertAiProfileDto) {
    return this.advisorService.upsertProfile(this.requireTenantId(req), dto);
  }

  @Get('recommendations')
  listRecommendations(
    @Req() req: RequestWithTenant,
    @Query('status') status?: string,
    @Query('category') category?: string,
  ) {
    return this.advisorService.listRecommendations(this.requireTenantId(req), {
      status,
      category,
    });
  }

  @Post('analyze-now')
  @UseGuards(QuotaGuard)
  @RequireQuota('monthlyAiTokens')
  analyzeNow(@Req() req: RequestWithTenant) {
    return this.advisorService.requestManualAnalysis(this.requireTenantId(req));
  }

  @Post('ask')
  @UseGuards(QuotaGuard)
  @RequireQuota('monthlyAiTokens')
  askStrategist(@Req() req: RequestWithTenant, @Body() dto: AskStrategistDto) {
    return this.advisorService.askStrategist(this.requireTenantId(req), dto.question);
  }

  @Patch('recommendations/:id/status')
  updateRecommendationStatus(
    @Req() req: RequestWithTenant,
    @Param('id') id: string,
    @Body() dto: UpdateRecommendationStatusDto,
  ) {
    return this.advisorService.updateRecommendationStatus(this.requireTenantId(req), id, dto);
  }
}
