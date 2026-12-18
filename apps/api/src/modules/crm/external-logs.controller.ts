import { Controller, Get, Req, UseGuards } from '@nestjs/common';
import { desc } from 'drizzle-orm';
import { DatabaseService } from '../../database/database.service';
import { externalApiLogs } from '../../database/schema';
import { type AuthenticatedRequest, JwtAuthGuard } from '../auth/jwt-auth.guard';
import { Roles, RolesGuard } from '../auth/roles.guard';

@Controller('external/logs')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('owner', 'admin')
export class ExternalLogsController {
  constructor(private readonly databaseService: DatabaseService) {}

  @Get()
  async list(@Req() req: AuthenticatedRequest) {
    const tenantId = req.tenantId!;
    return this.databaseService.runInTenantTransaction(tenantId, async (tx) => {
      return tx
        .select()
        .from(externalApiLogs)
        .orderBy(desc(externalApiLogs.createdAt))
        .limit(50);
    });
  }
}
