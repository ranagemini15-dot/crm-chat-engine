import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
  Req,
  UseGuards,
} from '@nestjs/common';
import { type AuthenticatedRequest, JwtAuthGuard } from '../auth/jwt-auth.guard';
import { Roles, RolesGuard } from '../auth/roles.guard';
import { OmnichannelService } from './omnichannel.service';

@Controller('omnichannel')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('owner', 'admin', 'supervisor')
export class OmnichannelController {
  constructor(private readonly omnichannelService: OmnichannelService) {}

  @Get()
  async list(@Req() req: AuthenticatedRequest) {
    return this.omnichannelService.list(req.tenantId!);
  }

  @Get('summary')
  async summary(@Req() req: AuthenticatedRequest) {
    return this.omnichannelService.getSummary(req.tenantId!);
  }

  @Post()
  async create(@Req() req: AuthenticatedRequest, @Body() body: unknown) {
    return this.omnichannelService.create(req.tenantId!, body, {
      userId: req.user?.sub,
      email: req.user?.email,
    });
  }

  @Patch(':id')
  async update(
    @Req() req: AuthenticatedRequest,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    return this.omnichannelService.update(req.tenantId!, id, body, {
      userId: req.user?.sub,
      email: req.user?.email,
    });
  }

  @Post(':id/rotate-key')
  async rotateKey(@Req() req: AuthenticatedRequest, @Param('id') id: string) {
    return this.omnichannelService.rotatePublicKey(req.tenantId!, id, {
      userId: req.user?.sub,
      email: req.user?.email,
    });
  }

  @Post(':id/test-telegram')
  async testTelegram(
    @Req() req: AuthenticatedRequest,
    @Param('id') id: string,
    @Body() body: { webhookBaseUrl?: string },
  ) {
    return this.omnichannelService.testTelegram(
      req.tenantId!,
      id,
      body?.webhookBaseUrl,
    );
  }

  @Delete(':id')
  async remove(@Req() req: AuthenticatedRequest, @Param('id') id: string) {
    return this.omnichannelService.remove(req.tenantId!, id, {
      userId: req.user?.sub,
      email: req.user?.email,
    });
  }
}
