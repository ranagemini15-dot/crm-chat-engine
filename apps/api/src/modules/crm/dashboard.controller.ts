import { Controller, Get, Query, Req, UseGuards } from '@nestjs/common';
import { type AuthenticatedRequest, JwtAuthGuard } from '../auth/jwt-auth.guard';
import { DashboardService } from './dashboard.service';

@Controller('dashboard')
@UseGuards(JwtAuthGuard)
export class DashboardController {
  constructor(private readonly dashboardService: DashboardService) {}

  @Get('summary')
  async getSummary(
    @Req() req: AuthenticatedRequest,
    @Query('range') range?: string,
    @Query('channelId') channelId?: string,
    @Query('refresh') refresh?: string,
  ) {
    return this.dashboardService.getSummary(req.tenantId!, req.user!, {
      range,
      channelId,
      refresh,
    });
  }

  @Get('operations')
  async getOperations(
    @Req() req: AuthenticatedRequest,
    @Query('range') range?: string,
    @Query('channelId') channelId?: string,
    @Query('refresh') refresh?: string,
  ) {
    return this.dashboardService.getOperations(req.tenantId!, req.user!, {
      range,
      channelId,
      refresh,
    });
  }

  @Get('analytics')
  async getAnalytics(
    @Req() req: AuthenticatedRequest,
    @Query('range') range?: string,
    @Query('channelId') channelId?: string,
    @Query('refresh') refresh?: string,
  ) {
    return this.dashboardService.getAnalytics(req.tenantId!, req.user!, {
      range,
      channelId,
      refresh,
    });
  }

  @Get('quota-usage')
  async getQuotaUsage(@Req() req: AuthenticatedRequest) {
    return this.dashboardService.getQuotaUsage(req.tenantId!);
  }
}
