import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
  Query,
  Req,
  UnauthorizedException,
  UseGuards,
} from '@nestjs/common';
import { QuotaGuard, RequireQuota } from '../../common/quota.guard';
import type { RequestWithTenant } from '../../common/tenant-context.middleware';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { Roles, RolesGuard } from '../auth/roles.guard';
import { BroadcastCalendarService } from './broadcast-calendar.service';
import { BroadcastsService } from './broadcasts.service';
import {
  AnalyzeTargetDto,
  CreateCalendarItemDto,
  CreateCampaignDto,
  RescheduleCampaignDto,
  RetargetCampaignDto,
  TargetAudienceFilterDto,
  UpdateCalendarItemDto,
  UpdateCampaignDto,
} from './dto/broadcast.dto';

@Controller('broadcasts')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('owner', 'admin', 'supervisor')
export class BroadcastsController {
  constructor(
    private readonly broadcastsService: BroadcastsService,
    private readonly broadcastCalendarService: BroadcastCalendarService,
  ) {}

  private requireTenantId(req: RequestWithTenant): string {
    if (!req.tenantId) {
      throw new UnauthorizedException('Header x-tenant-id wajib disertakan.');
    }
    return req.tenantId;
  }

  private getActor(req: RequestWithTenant): { userId: string | null; email: string | null } {
    const authReq = req as RequestWithTenant & { user?: { sub?: string; email?: string } };
    return {
      userId: authReq.user?.sub ?? null,
      email: authReq.user?.email ?? null,
    };
  }

  @Get()
  list(@Req() req: RequestWithTenant) {
    return this.broadcastsService.list(this.requireTenantId(req));
  }

  @Get('calendar')
  getCalendar(
    @Req() req: RequestWithTenant,
    @Query('from') from?: string,
    @Query('to') to?: string,
    @Query('channelId') channelId?: string,
    @Query('status') status?: string,
    @Query('campaignTag') campaignTag?: string,
    @Query('ownerId') ownerId?: string,
    @Query('tz') tz?: string,
  ) {
    return this.broadcastCalendarService.getCalendar(this.requireTenantId(req), {
      from,
      to,
      channelId,
      status,
      campaignTag,
      ownerId,
      tz,
    });
  }

  @Post('calendar/items')
  createCalendarItem(@Req() req: RequestWithTenant, @Body() dto: CreateCalendarItemDto) {
    const actor = this.getActor(req);
    return this.broadcastCalendarService.createCalendarItem(
      this.requireTenantId(req),
      dto,
      actor.userId,
    );
  }

  @Patch('calendar/items/:itemId')
  updateCalendarItem(
    @Req() req: RequestWithTenant,
    @Param('itemId') itemId: string,
    @Body() dto: UpdateCalendarItemDto,
  ) {
    return this.broadcastCalendarService.updateCalendarItem(
      this.requireTenantId(req),
      itemId,
      dto,
    );
  }

  @Delete('calendar/items/:itemId')
  deleteCalendarItem(@Req() req: RequestWithTenant, @Param('itemId') itemId: string) {
    return this.broadcastCalendarService.deleteCalendarItem(this.requireTenantId(req), itemId);
  }

  @Get('audience-options')
  getAudienceOptions(@Req() req: RequestWithTenant) {
    return this.broadcastsService.getAudienceOptions(this.requireTenantId(req));
  }

  @Post('preview-targets')
  previewTargets(@Req() req: RequestWithTenant, @Body() dto: TargetAudienceFilterDto) {
    return this.broadcastsService.previewTargets(this.requireTenantId(req), dto);
  }

  @Post('analyze-target')
  analyzeTarget(@Req() req: RequestWithTenant, @Body() dto: AnalyzeTargetDto) {
    return this.broadcastsService.analyzeTargetWithAi(this.requireTenantId(req), dto);
  }

  @Get(':id/report')
  getCampaignReport(@Req() req: RequestWithTenant, @Param('id') id: string) {
    return this.broadcastsService.getCampaignReport(this.requireTenantId(req), id);
  }

  @Get(':id/logs')
  getCampaignLogs(
    @Req() req: RequestWithTenant,
    @Param('id') id: string,
    @Query('cursor') cursor?: string,
    @Query('limit') limit?: string,
    @Query('status') status?: string,
    @Query('search') search?: string,
  ) {
    return this.broadcastsService.getCampaignLogs(this.requireTenantId(req), id, {
      cursor,
      limit,
      status,
      search,
    });
  }

  @Get(':id/reschedule-logs')
  getRescheduleLogs(@Req() req: RequestWithTenant, @Param('id') id: string) {
    return this.broadcastsService.getRescheduleLogs(this.requireTenantId(req), id);
  }

  @Post()
  @UseGuards(QuotaGuard)
  @RequireQuota('dailyBroadcastLimit')
  create(@Req() req: RequestWithTenant, @Body() dto: CreateCampaignDto) {
    return this.broadcastsService.create(this.requireTenantId(req), dto, this.getActor(req));
  }

  @Patch(':id/reschedule')
  reschedule(
    @Req() req: RequestWithTenant,
    @Param('id') id: string,
    @Body() dto: RescheduleCampaignDto,
  ) {
    return this.broadcastsService.reschedule(
      this.requireTenantId(req),
      id,
      dto,
      this.getActor(req),
    );
  }

  @Patch(':id')
  update(
    @Req() req: RequestWithTenant,
    @Param('id') id: string,
    @Body() dto: UpdateCampaignDto,
  ) {
    return this.broadcastsService.update(
      this.requireTenantId(req),
      id,
      dto,
      this.getActor(req),
    );
  }

  @Post(':id/launch')
  @UseGuards(QuotaGuard)
  @RequireQuota('dailyBroadcastLimit')
  launch(@Req() req: RequestWithTenant, @Param('id') id: string) {
    return this.broadcastsService.launch(
      this.requireTenantId(req),
      id,
      req.header('idempotency-key'),
    );
  }

  @Post(':id/pause')
  pause(@Req() req: RequestWithTenant, @Param('id') id: string) {
    return this.broadcastsService.pause(this.requireTenantId(req), id);
  }

  @Post(':id/resume')
  resume(@Req() req: RequestWithTenant, @Param('id') id: string) {
    return this.broadcastsService.resume(this.requireTenantId(req), id);
  }

  @Post(':id/cancel')
  cancel(@Req() req: RequestWithTenant, @Param('id') id: string) {
    return this.broadcastsService.cancel(this.requireTenantId(req), id);
  }

  @Post(':id/retry-failed')
  retryFailed(@Req() req: RequestWithTenant, @Param('id') id: string) {
    return this.broadcastsService.retryFailed(this.requireTenantId(req), id);
  }

  @Post(':id/retarget')
  @UseGuards(QuotaGuard)
  @RequireQuota('dailyBroadcastLimit')
  retarget(
    @Req() req: RequestWithTenant,
    @Param('id') id: string,
    @Body() dto: RetargetCampaignDto,
  ) {
    return this.broadcastsService.retarget(this.requireTenantId(req), id, dto);
  }
}
