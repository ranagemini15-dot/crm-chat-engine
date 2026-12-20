import {
  Controller,
  Get,
  Param,
  Post,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import { and, desc, eq, ilike, or, sql } from 'drizzle-orm';
import { QuotaGuard, RequireQuota } from '../../common/quota.guard';
import { DatabaseService } from '../../database/database.service';
import { externalApiLogs, waChannels } from '../../database/schema';
import { type AuthenticatedRequest, JwtAuthGuard } from '../auth/jwt-auth.guard';
import { Roles, RolesGuard } from '../auth/roles.guard';
import { ExternalApiService } from '../external-api/external-api.service';

@Controller('external/logs')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('owner', 'admin')
export class ExternalLogsController {
  constructor(
    private readonly databaseService: DatabaseService,
    private readonly externalApiService: ExternalApiService,
  ) {}

  @Get()
  async list(
    @Req() req: AuthenticatedRequest,
    @Query('status') status?: string,
    @Query('search') search?: string,
    @Query('limit') limitRaw?: string,
  ) {
    const tenantId = req.tenantId!;
    const limit = limitRaw ? Math.min(Math.max(Number(limitRaw) || 50, 1), 100) : 50;
    const normalizedStatus =
      status === 'queued' || status === 'sent' || status === 'failed' ? status : undefined;
    const cleanSearch = search?.trim() || '';

    return this.databaseService.runInTenantTransaction(tenantId, async (tx) => {
      const [summaryRow] = await tx
        .select({
          total: sql<number>`count(*)::int`,
          sent: sql<number>`count(*) filter (where ${externalApiLogs.status} = 'sent')::int`,
          queued: sql<number>`count(*) filter (where ${externalApiLogs.status} = 'queued')::int`,
          failed: sql<number>`count(*) filter (where ${externalApiLogs.status} = 'failed')::int`,
        })
        .from(externalApiLogs);

      const conditions = [];
      if (normalizedStatus) {
        conditions.push(eq(externalApiLogs.status, normalizedStatus));
      }
      if (cleanSearch) {
        const pattern = `%${cleanSearch}%`;
        conditions.push(
          or(
            ilike(externalApiLogs.idempotencyKey, pattern),
            ilike(externalApiLogs.endpoint, pattern),
            sql`${externalApiLogs.requestPayload}->>'phone' ILIKE ${pattern}`,
          )!,
        );
      }

      const query = tx
        .select({
          id: externalApiLogs.id,
          endpoint: externalApiLogs.endpoint,
          channelId: externalApiLogs.channelId,
          channelName: waChannels.name,
          idempotencyKey: externalApiLogs.idempotencyKey,
          status: externalApiLogs.status,
          errorMessage: externalApiLogs.errorMessage,
          requestPayload: externalApiLogs.requestPayload,
          responsePayload: externalApiLogs.responsePayload,
          createdAt: externalApiLogs.createdAt,
        })
        .from(externalApiLogs)
        .leftJoin(waChannels, eq(externalApiLogs.channelId, waChannels.id));

      const rows = await (conditions.length > 0 ? query.where(and(...conditions)) : query)
        .orderBy(desc(externalApiLogs.createdAt))
        .limit(limit);

      const items = rows.map((row) => {
        const reqPayload = (row.requestPayload ?? {}) as Record<string, unknown>;
        const phone = typeof reqPayload.phone === 'string' ? reqPayload.phone : null;
        const invoiceNumber =
          typeof reqPayload.invoiceNumber === 'string' ? reqPayload.invoiceNumber : null;
        const isSendEndpoint =
          row.endpoint === '/api/v1/external/send-message' ||
          row.endpoint === '/api/v1/external/send-invoice';
        const hasOnlyBase64 =
          Boolean(reqPayload.hasBase64Media) &&
          !reqPayload.pdfUrl &&
          !reqPayload.mediaUrl &&
          !reqPayload.message;

        return {
          id: row.id,
          endpoint: row.endpoint,
          channelId: row.channelId,
          channelName: row.channelName ?? null,
          idempotencyKey: row.idempotencyKey,
          status: row.status,
          errorMessage: row.errorMessage,
          requestPayload: reqPayload,
          responsePayload: row.responsePayload ?? null,
          createdAt: row.createdAt,
          phone,
          invoiceNumber,
          canRetry: row.status === 'failed' && isSendEndpoint && !hasOnlyBase64,
        };
      });

      return {
        summary: {
          total: summaryRow?.total ?? 0,
          sent: summaryRow?.sent ?? 0,
          queued: summaryRow?.queued ?? 0,
          failed: summaryRow?.failed ?? 0,
        },
        items,
      };
    });
  }

  @Post(':id/retry')
  @UseGuards(QuotaGuard)
  @RequireQuota('monthlyExternalApiCalls')
  retry(@Req() req: AuthenticatedRequest, @Param('id') id: string) {
    return this.externalApiService.retryFailedLog(req.tenantId!, id);
  }
}
