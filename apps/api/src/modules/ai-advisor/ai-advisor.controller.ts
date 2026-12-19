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
import { type AuthenticatedRequest, JwtAuthGuard } from '../auth/jwt-auth.guard';
import { Roles, RolesGuard } from '../auth/roles.guard';
import {
  AskStrategistDto,
  BotDirectiveDecisionDto,
  UpdateBriefingRecipientDto,
  UpdateRecommendationStatusDto,
  UpsertAiProfileDto,
  UpsertErpIntegrationDto,
} from './ai-advisor.dto';
import { AiAdvisorService } from './ai-advisor.service';
import { SysproErpClientService } from './syspro-erp-client.service';

@Controller('ai-advisor')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('owner', 'admin', 'supervisor')
export class AiAdvisorController {
  constructor(
    private readonly advisorService: AiAdvisorService,
    private readonly sysproClient: SysproErpClientService,
  ) {}

  private requireTenantId(req: AuthenticatedRequest): string {
    if (!req.tenantId) {
      throw new UnauthorizedException('Konteks tenant tidak ditemukan.');
    }
    return req.tenantId;
  }

  @Get('profile')
  getProfile(@Req() req: AuthenticatedRequest) {
    return this.advisorService.getProfile(this.requireTenantId(req));
  }

  @Put('profile')
  upsertProfile(@Req() req: AuthenticatedRequest, @Body() dto: UpsertAiProfileDto) {
    return this.advisorService.upsertProfile(this.requireTenantId(req), dto);
  }

  @Get('erp-integration')
  getErpIntegration(@Req() req: AuthenticatedRequest) {
    return this.sysproClient.getIntegrationStatus(this.requireTenantId(req));
  }

  @Put('erp-integration')
  upsertErpIntegration(@Req() req: AuthenticatedRequest, @Body() dto: UpsertErpIntegrationDto) {
    return this.sysproClient.upsertIntegration(this.requireTenantId(req), dto);
  }

  @Post('erp-integration/test-connection')
  testErpConnection(@Req() req: AuthenticatedRequest) {
    return this.sysproClient.testConnection(this.requireTenantId(req));
  }

  @Get('erp-integration/preview-partners')
  previewErpPartners(@Req() req: AuthenticatedRequest) {
    return this.sysproClient.previewPartners(this.requireTenantId(req), 10);
  }

  @Get('erp-integration/tenants')
  listErpTenants(@Req() req: AuthenticatedRequest) {
    return this.sysproClient.listErpTenants(this.requireTenantId(req));
  }

  @Get('recommendations')
  listRecommendations(
    @Req() req: AuthenticatedRequest,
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
  analyzeNow(@Req() req: AuthenticatedRequest) {
    return this.advisorService.requestManualAnalysis(this.requireTenantId(req));
  }

  @Post('ask')
  @UseGuards(QuotaGuard)
  @RequireQuota('monthlyAiTokens')
  askStrategist(@Req() req: AuthenticatedRequest, @Body() dto: AskStrategistDto) {
    return this.advisorService.askStrategist(this.requireTenantId(req), dto.question);
  }

  @Patch('recommendations/:id/status')
  updateRecommendationStatus(
    @Req() req: AuthenticatedRequest,
    @Param('id') id: string,
    @Body() dto: UpdateRecommendationStatusDto,
  ) {
    return this.advisorService.updateRecommendationStatus(this.requireTenantId(req), id, dto);
  }

  @Get('briefing-recipients')
  listBriefingRecipients(@Req() req: AuthenticatedRequest) {
    return this.advisorService.listBriefingRecipients(this.requireTenantId(req));
  }

  @Patch('briefing-recipients/:userId')
  updateBriefingRecipient(
    @Req() req: AuthenticatedRequest,
    @Param('userId') userId: string,
    @Body() dto: UpdateBriefingRecipientDto,
  ) {
    return this.advisorService.updateBriefingRecipient(this.requireTenantId(req), userId, dto);
  }

  @Get('briefings')
  listBriefings(@Req() req: AuthenticatedRequest) {
    return this.advisorService.listBriefings(this.requireTenantId(req));
  }

  @Post('briefings/send-test')
  sendTestBriefing(@Req() req: AuthenticatedRequest) {
    const userId = req.user?.sub;
    if (!userId) throw new UnauthorizedException('User tidak ditemukan.');
    return this.advisorService.sendTestBriefing(this.requireTenantId(req), userId);
  }

  @Get('bot-directives')
  listBotDirectives(@Req() req: AuthenticatedRequest) {
    return this.advisorService.listBotDirectives(this.requireTenantId(req));
  }

  @Patch('bot-directives/:id/decision')
  decideBotDirective(
    @Req() req: AuthenticatedRequest,
    @Param('id') id: string,
    @Body() dto: BotDirectiveDecisionDto,
  ) {
    const userId = req.user?.sub;
    if (!userId) throw new UnauthorizedException('User tidak ditemukan.');
    return this.advisorService.decideBotDirective(
      this.requireTenantId(req),
      id,
      userId,
      dto.decision,
    );
  }
}
