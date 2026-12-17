import { Controller, Get, Req, UseGuards } from '@nestjs/common';
import { desc } from 'drizzle-orm';
import { DatabaseService } from '../../database/database.service';
import { externalApiLogs } from '../../database/schema';
import { type AuthenticatedRequest, JwtAuthGuard } from '../auth/jwt-auth.guard';

@Controller('external/logs')
@UseGuards(JwtAuthGuard)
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
