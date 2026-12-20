import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
  Req,
  UnauthorizedException,
  UseGuards,
} from '@nestjs/common';
import { QuotaGuard, RequireQuota } from '../../common/quota.guard';
import type { RequestWithTenant } from '../../common/tenant-context.middleware';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { Roles, RolesGuard } from '../auth/roles.guard';
import {
  CreateChannelDto,
  TestMessageDto,
  UpdateChannelDto,
  UpdateWebhookBulkDto,
} from './dto/channel.dto';
import { ChannelsService } from './channels.service';

@Controller('channels')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('owner', 'admin', 'supervisor')
export class ChannelsController {
  constructor(private readonly channelsService: ChannelsService) {}

  private requireTenantId(req: RequestWithTenant): string {
    if (!req.tenantId) {
      throw new UnauthorizedException('Header x-tenant-id wajib disertakan.');
    }
    return req.tenantId;
  }

  @Get()
  list(@Req() req: RequestWithTenant) {
    return this.channelsService.list(this.requireTenantId(req));
  }

  @Post()
  @UseGuards(QuotaGuard)
  @RequireQuota('maxChannels')
  create(@Req() req: RequestWithTenant, @Body() dto: CreateChannelDto) {
    return this.channelsService.create(this.requireTenantId(req), dto);
  }

  @Patch(':id')
  update(
    @Req() req: RequestWithTenant,
    @Param('id') id: string,
    @Body() dto: UpdateChannelDto,
  ) {
    return this.channelsService.update(this.requireTenantId(req), id, dto);
  }

  @Delete(':id')
  remove(@Req() req: RequestWithTenant, @Param('id') id: string) {
    const authReq = req as RequestWithTenant & { user?: { sub?: string; email?: string } };
    return this.channelsService.remove(this.requireTenantId(req), id, {
      userId: authReq.user?.sub ?? null,
      email: authReq.user?.email ?? null,
    });
  }

  @Get(':id/qr')
  getQr(@Req() req: RequestWithTenant, @Param('id') id: string) {
    return this.channelsService.getQrCode(this.requireTenantId(req), id);
  }

  @Get(':id/health')
  checkHealth(@Req() req: RequestWithTenant, @Param('id') id: string) {
    return this.channelsService.checkHealth(this.requireTenantId(req), id);
  }

  @Post(':id/restart')
  restart(@Req() req: RequestWithTenant, @Param('id') id: string) {
    return this.channelsService.restart(this.requireTenantId(req), id);
  }

  @Post(':id/test-message')
  sendTestMessage(
    @Req() req: RequestWithTenant,
    @Param('id') id: string,
    @Body() dto: TestMessageDto,
  ) {
    return this.channelsService.sendTestMessage(this.requireTenantId(req), id, dto);
  }

  @Post(':id/rotate-webhook-secret')
  rotateWebhookSecret(@Req() req: RequestWithTenant, @Param('id') id: string) {
    return this.channelsService.rotateWebhookSecret(this.requireTenantId(req), id);
  }

  @Post(':id/disconnect')
  disconnect(@Req() req: RequestWithTenant, @Param('id') id: string) {
    return this.channelsService.disconnect(this.requireTenantId(req), id);
  }

  @Post(':id/sync-contacts')
  syncContacts(@Req() req: RequestWithTenant, @Param('id') id: string) {
    return this.channelsService.syncContacts(this.requireTenantId(req), id);
  }

  @Post('sync-status')
  syncStatus(@Req() req: RequestWithTenant) {
    return this.channelsService.syncStatus(this.requireTenantId(req));
  }

  @Post('update-webhook')
  updateWebhook(@Req() req: RequestWithTenant, @Body() dto: UpdateWebhookBulkDto) {
    return this.channelsService.updateWebhookBulk(this.requireTenantId(req), dto.webhookUrl);
  }
}
