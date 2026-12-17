import { createHash } from 'crypto';
import {
  CanActivate,
  ExecutionContext,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { eq, sql } from 'drizzle-orm';
import type { RequestWithTenant } from '../../common/tenant-context.middleware';
import { DatabaseService } from '../../database/database.service';
import { tenants } from '../../database/schema';

export interface ExternalAuthRequest extends RequestWithTenant {
  externalChannelId?: string;
}

@Injectable()
export class NumberKeyAuthGuard implements CanActivate {
  constructor(private readonly databaseService: DatabaseService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const req = context.switchToHttp().getRequest<ExternalAuthRequest>();
    const numberKey = req.header('x-number-key')?.trim();
    const apiKey = req.header('x-api-key')?.trim();

    if (!numberKey && !apiKey) {
      throw new UnauthorizedException('Header X-Number-Key atau X-API-Key wajib disertakan.');
    }

    if (numberKey) {
      const result = await this.databaseService.db.execute<{
        tenant_id: string;
        channel_id: string;
      }>(sql`SELECT tenant_id, channel_id FROM resolve_channel_by_number_key(${numberKey})`);

      const row = result.rows[0];
      if (!row) {
        throw new UnauthorizedException('X-Number-Key tidak valid.');
      }

      if (req.tenantId && req.tenantId !== row.tenant_id) {
        throw new UnauthorizedException('X-Number-Key tidak sesuai dengan konteks tenant.');
      }

      req.tenantId = row.tenant_id;
      req.externalChannelId = row.channel_id;
      return true;
    }

    const hash = createHash('sha256').update(apiKey!).digest('hex');
    const [tenant] = await this.databaseService.db
      .select({ id: tenants.id, isActive: tenants.isActive })
      .from(tenants)
      .where(eq(tenants.apiKeyHash, hash))
      .limit(1);

    if (!tenant || !tenant.isActive) {
      throw new UnauthorizedException('X-API-Key tidak valid atau tenant nonaktif.');
    }

    if (req.tenantId && req.tenantId !== tenant.id) {
      throw new UnauthorizedException('X-API-Key tidak sesuai dengan konteks tenant.');
    }

    req.tenantId = tenant.id;
    return true;
  }
}
