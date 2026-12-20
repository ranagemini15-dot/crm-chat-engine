import * as fs from 'node:fs';
import {
  Body,
  Controller,
  Get,
  Param,
  Patch,
  Post,
  Query,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import { Type } from 'class-transformer';
import {
  IsArray,
  IsBoolean,
  IsIn,
  IsInt,
  IsObject,
  IsOptional,
  IsString,
  Max,
  Min,
  ValidateNested,
} from 'class-validator';
import type { Response } from 'express';
import type { SlaDayKey, SlaDaySchedule } from '@crm/shared';
import { type AuthenticatedRequest, JwtAuthGuard } from '../auth/jwt-auth.guard';
import { Roles, RolesGuard } from '../auth/roles.guard';
import {
  ReportsService,
  type ReportExportFormat,
  type ReportQueryInput,
  type ReportType,
} from './reports.service';

class DayScheduleDto implements SlaDaySchedule {
  @IsBoolean()
  active!: boolean;

  @IsString()
  start!: string;

  @IsString()
  end!: string;
}

class UpdateSlaConfigDto {
  @IsOptional()
  @IsIn(['business_hours', '24_7'])
  mode?: 'business_hours' | '24_7';

  @IsOptional()
  @IsString()
  timezone?: string;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(1440)
  frtTargetMinutes?: number;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(1440)
  artTargetMinutes?: number;

  @IsOptional()
  @IsInt()
  @Min(5)
  @Max(10080)
  resolutionTargetMinutes?: number;

  @IsOptional()
  @IsObject()
  schedule?: Record<SlaDayKey, DayScheduleDto>;

  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  holidays?: string[];
}

class CreateReportExportDto {
  @IsOptional()
  @IsIn(['summary', 'agent_scorecard', 'sla_tickets', 'daily_trend', 'business_funnel'])
  reportType?: ReportType;

  @IsOptional()
  @IsIn(['csv', 'xlsx', 'pdf'])
  format?: ReportExportFormat;

  @IsOptional()
  @IsObject()
  filters?: ReportQueryInput;
}

// Keep Type import used cleanly when class-transformer reflects metadata
void Type;

@Controller('reports')
@UseGuards(JwtAuthGuard)
export class ReportsController {
  constructor(private readonly reportsService: ReportsService) {}

  @Get('overview')
  async getOverview(
    @Req() req: AuthenticatedRequest,
    @Query('days') days?: string,
    @Query('from') from?: string,
    @Query('to') to?: string,
    @Query('channelId') channelId?: string,
    @Query('supervisorId') supervisorId?: string,
    @Query('refresh') refresh?: string,
  ) {
    return this.reportsService.getOverview(req.tenantId!, req.user, {
      days,
      from,
      to,
      channelId,
      supervisorId,
      refresh,
    });
  }

  @Get('filters')
  async getFilters(@Req() req: AuthenticatedRequest) {
    return this.reportsService.getFilterOptions(req.tenantId!, req.user);
  }

  @Get('agent-scorecard')
  async getAgentScorecard(
    @Req() req: AuthenticatedRequest,
    @Query('days') days?: string,
    @Query('from') from?: string,
    @Query('to') to?: string,
    @Query('channelId') channelId?: string,
    @Query('supervisorId') supervisorId?: string,
  ) {
    const overview = await this.reportsService.getOverview(req.tenantId!, req.user, {
      days,
      from,
      to,
      channelId,
      supervisorId,
    });
    return {
      accessScope: overview.accessScope,
      dateRange: overview.dateRange,
      businessHoursMeta: overview.businessHoursMeta,
      agentScorecard: overview.agentScorecard,
    };
  }

  @Get('agents/:agentId')
  async getAgentDetail(
    @Req() req: AuthenticatedRequest,
    @Param('agentId') agentId: string,
    @Query('days') days?: string,
    @Query('from') from?: string,
    @Query('to') to?: string,
    @Query('channelId') channelId?: string,
  ) {
    return this.reportsService.getAgentDetail(req.tenantId!, req.user, agentId, {
      days,
      from,
      to,
      channelId,
    });
  }

  @Get('sla-config')
  async getSlaConfig(@Req() req: AuthenticatedRequest) {
    return this.reportsService.getSlaConfig(req.tenantId!);
  }

  @Patch('sla-config')
  @UseGuards(RolesGuard)
  @Roles('owner', 'admin')
  async updateSlaConfig(
    @Req() req: AuthenticatedRequest,
    @Body() dto: UpdateSlaConfigDto,
  ) {
    return this.reportsService.updateSlaConfig(req.tenantId!, req.user, dto);
  }

  @Get('export/stream')
  async streamCsvExport(
    @Req() req: AuthenticatedRequest,
    @Res() res: Response,
    @Query('reportType') reportType?: string,
    @Query('days') days?: string,
    @Query('from') from?: string,
    @Query('to') to?: string,
    @Query('channelId') channelId?: string,
    @Query('supervisorId') supervisorId?: string,
  ) {
    await this.reportsService.streamCsvExport(
      req.tenantId!,
      req.user,
      { reportType, days, from, to, channelId, supervisorId },
      res,
    );
  }

  @Post('exports')
  async createExportJob(
    @Req() req: AuthenticatedRequest,
    @Body() dto: CreateReportExportDto,
  ) {
    return this.reportsService.enqueueExportJob(req.tenantId!, req.user, dto);
  }

  @Get('exports')
  async listExportJobs(@Req() req: AuthenticatedRequest) {
    return this.reportsService.listExportJobs(req.tenantId!, req.user);
  }

  @Get('exports/:jobId/download')
  async downloadExportJob(
    @Req() req: AuthenticatedRequest,
    @Param('jobId') jobId: string,
    @Res() res: Response,
  ) {
    const file = await this.reportsService.getExportJobForDownload(
      req.tenantId!,
      req.user,
      jobId,
    );
    const mime =
      file.format === 'xlsx'
        ? 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
        : file.format === 'pdf'
          ? 'application/pdf'
          : 'text/csv; charset=utf-8';
    res.setHeader('Content-Type', mime);
    res.setHeader('Content-Disposition', `attachment; filename="${file.fileName}"`);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    fs.createReadStream(file.filePath).pipe(res);
  }
}

void ValidateNested;
