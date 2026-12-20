import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
  SetMetadata,
  UnauthorizedException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { eq, isNull, sql } from 'drizzle-orm';
import type { TenantQuotas } from '@crm/shared';
import { DatabaseService } from '../database/database.service';
import { tenants, waChannels, broadcastLogs, externalApiLogs } from '../database/schema';
import { RedisService } from '../modules/redis/redis.service';
import type { RequestWithTenant } from './tenant-context.middleware';

export type QuotaMetric = keyof TenantQuotas;
export const QUOTA_METRIC_KEY = 'quota_metric';
export const RequireQuota = (metric: QuotaMetric) => SetMetadata(QUOTA_METRIC_KEY, metric);

@Injectable()
export class QuotaGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly databaseService: DatabaseService,
    private readonly redisService: RedisService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const metric = this.reflector.getAllAndOverride<QuotaMetric | undefined>(QUOTA_METRIC_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);

    if (!metric) {
      return true;
    }

    const request = context.switchToHttp().getRequest<RequestWithTenant>();
    const tenantId = request.tenantId;

    if (!tenantId) {
      throw new UnauthorizedException('Konteks tenant tidak ditemukan.');
    }

    const [tenant] = await this.databaseService.db
      .select({ quotas: tenants.quotas, isActive: tenants.isActive })
      .from(tenants)
      .where(eq(tenants.id, tenantId))
      .limit(1);

    if (!tenant || !tenant.isActive) {
      throw new ForbiddenException('Akun organisasi tidak aktif atau tidak ditemukan.');
    }

    const limit = tenant.quotas[metric];
    if (limit === undefined) {
      return true;
    }

    const currentUsage = await this.getCurrentUsage(tenantId, metric);

    if (currentUsage >= limit) {
      throw new ForbiddenException(
        `Kuota paket Anda untuk ${metric} (${limit}) telah tercapai. Silakan upgrade paket untuk melanjutkan.`,
      );
    }

    return true;
  }

  private async getCurrentUsage(tenantId: string, metric: QuotaMetric): Promise<number> {
    if (metric === 'monthlyAiTokens') {
      const monthKey = new Date().toISOString().slice(0, 7);
      const val = await this.redisService.client.get(`ai_tokens:${tenantId}:${monthKey}`);
      return val ? Number(val) : 0;
    }

    return this.databaseService.runInTenantTransaction(tenantId, async (tx) => {
      if (metric === 'maxChannels') {
        const res = await tx
          .select({ count: sql<number>`count(*)::int` })
          .from(waChannels)
          .where(isNull(waChannels.deletedAt));
        return res[0]?.count ?? 0;
      }

      if (metric === 'dailyBroadcastLimit') {
        const res = await tx
          .select({ count: sql<number>`count(*)::int` })
          .from(broadcastLogs)
          .where(sql`created_at >= date_trunc('day', now())`);
        return res[0]?.count ?? 0;
      }

      if (metric === 'monthlyBroadcastLimit') {
        const res = await tx
          .select({ count: sql<number>`count(*)::int` })
          .from(broadcastLogs)
          .where(sql`created_at >= date_trunc('month', now())`);
        return res[0]?.count ?? 0;
      }

      if (metric === 'monthlyExternalApiCalls') {
        const res = await tx
          .select({ count: sql<number>`count(*)::int` })
          .from(externalApiLogs)
          .where(sql`created_at >= date_trunc('month', now())`);
        return res[0]?.count ?? 0;
      }

      return 0;
    });
  }
}
