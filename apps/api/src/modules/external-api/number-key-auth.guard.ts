import { createHash } from 'crypto';
import {
  CanActivate,
  ExecutionContext,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { and, eq, isNull, sql } from 'drizzle-orm';
import type { RequestWithTenant } from '../../common/tenant-context.middleware';
import { DatabaseService } from '../../database/database.service';
import { tenants, waChannels } from '../../database/schema';
import { RedisService } from '../redis/redis.service';

export interface ExternalAuthRequest extends RequestWithTenant {
  externalChannelId?: string;
}

@Injectable()
export class NumberKeyAuthGuard implements CanActivate {
  constructor(
    private readonly databaseService: DatabaseService,
    private readonly redisService: RedisService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const req = context.switchToHttp().getRequest<ExternalAuthRequest>();
    const numberKey = req.header('x-number-key')?.trim();
    const apiKey = req.header('x-api-key')?.trim();

    if (!numberKey && !apiKey) {
      throw new UnauthorizedException('Header X-Number-Key atau X-API-Key wajib disertakan.');
    }

    if (numberKey) {
      const nkHash = createHash('sha256').update(numberKey).digest('hex');
      const cacheKey = `ext_auth:nk:${nkHash}`;
      let resolved: { tenantId: string; channelId: string } | null = null;

      const cachedRaw = await this.redisService.client.get(cacheKey).catch(() => null);
      if (cachedRaw) {
        try {
          const parsed = JSON.parse(cachedRaw) as { tenantId?: string; channelId?: string };
          if (parsed.tenantId && parsed.channelId) {
            resolved = { tenantId: parsed.tenantId, channelId: parsed.channelId };
          }
        } catch {
          resolved = null;
        }
      }

      if (!resolved) {
        const result = await this.databaseService.db.execute<{
          tenant_id: string;
          channel_id: string;
        }>(sql`SELECT tenant_id, channel_id FROM resolve_channel_by_number_key(${numberKey})`);

        const row = result.rows[0];
        if (!row) {
          throw new UnauthorizedException('X-Number-Key tidak valid.');
        }

        const [tenant] = await this.databaseService.db
          .select({ id: tenants.id, isActive: tenants.isActive })
          .from(tenants)
          .where(eq(tenants.id, row.tenant_id))
          .limit(1);

        if (!tenant || !tenant.isActive) {
          throw new UnauthorizedException('Organisasi tidak aktif atau tidak ditemukan.');
        }

        const activeChannel = await this.databaseService.runInTenantTransaction(
          row.tenant_id,
          async (tx) => {
            const [ch] = await tx
              .select({ id: waChannels.id })
              .from(waChannels)
              .where(and(eq(waChannels.id, row.channel_id), isNull(waChannels.deletedAt)))
              .limit(1);
            return ch ?? null;
          },
        );

        if (!activeChannel) {
          throw new UnauthorizedException('X-Number-Key tidak valid atau saluran sudah dihapus.');
        }

        resolved = { tenantId: row.tenant_id, channelId: row.channel_id };
        await this.redisService.client
          .set(cacheKey, JSON.stringify(resolved), 'EX', 60)
          .catch(() => null);
      }

      if (req.tenantId && req.tenantId !== resolved.tenantId) {
        throw new UnauthorizedException('X-Number-Key tidak sesuai dengan konteks tenant.');
      }

      req.tenantId = resolved.tenantId;
      req.externalChannelId = resolved.channelId;
      return true;
    }

    const hash = createHash('sha256').update(apiKey!).digest('hex');
    const cacheKey = `ext_auth:ak:${hash}`;
    let tenantId = await this.redisService.client.get(cacheKey).catch(() => null);

    if (!tenantId) {
      const [tenant] = await this.databaseService.db
        .select({ id: tenants.id, isActive: tenants.isActive })
        .from(tenants)
        .where(eq(tenants.apiKeyHash, hash))
        .limit(1);

      if (!tenant || !tenant.isActive) {
        throw new UnauthorizedException('X-API-Key tidak valid atau tenant nonaktif.');
      }

      tenantId = tenant.id;
      await this.redisService.client.set(cacheKey, tenantId, 'EX', 60).catch(() => null);
    }

    if (req.tenantId && req.tenantId !== tenantId) {
      throw new UnauthorizedException('X-API-Key tidak sesuai dengan konteks tenant.');
    }

    req.tenantId = tenantId;
    return true;
  }
}
