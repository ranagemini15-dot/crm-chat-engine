import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { sql } from 'drizzle-orm';
import { resolveJwtSecret } from '../../common/runtime-secrets.util';
import type { RequestWithTenant } from '../../common/tenant-context.middleware';
import { DatabaseService } from '../../database/database.service';
import { RedisService } from '../redis/redis.service';

export interface JwtUserPayload {
  sub: string;
  tenantId: string;
  email: string;
  role: string;
  tv?: number;
  imp?: boolean;
  impBy?: string;
  impByEmail?: string;
  impReason?: string;
}

export interface AuthenticatedRequest extends RequestWithTenant {
  user?: JwtUserPayload;
}

const SESSION_CACHE_TTL_SEC = 300;

@Injectable()
export class JwtAuthGuard implements CanActivate {
  constructor(
    private readonly jwtService: JwtService,
    private readonly configService: ConfigService,
    private readonly databaseService: DatabaseService,
    private readonly redisService: RedisService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const req = context.switchToHttp().getRequest<AuthenticatedRequest>();
    const authHeader = req.header('authorization');

    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      throw new UnauthorizedException('Sesi Anda telah berakhir. Silakan masuk kembali.');
    }

    const token = authHeader.slice(7).trim();
    let payload: JwtUserPayload;
    try {
      payload = await this.jwtService.verifyAsync<JwtUserPayload>(token, {
        secret: resolveJwtSecret(this.configService),
      });
    } catch {
      throw new UnauthorizedException('Token autentikasi tidak valid atau kedaluwarsa.');
    }

    const reqPath = req.originalUrl ?? req.url ?? '';
    if (payload.imp && reqPath.includes('/super-admin')) {
      throw new ForbiddenException(
        'Token impersonasi tidak diizinkan mengakses halaman Super Admin.',
      );
    }

    const cacheKey = `auth:tv:${payload.sub}`;
    const cached = await this.redisService.client.get(cacheKey).catch(() => null);
    let currentTv: number;

    if (cached === 'revoked') {
      throw new UnauthorizedException('Sesi Anda telah dicabut. Silakan masuk kembali.');
    } else if (cached !== null && /^\d+$/.test(cached)) {
      currentTv = Number(cached);
    } else {
      const stateRes = await this.databaseService.db.execute<{
        is_active: boolean;
        is_deleted: boolean;
        token_version: number;
      }>(sql`SELECT * FROM auth_get_user_session_state(${payload.sub}::uuid)`);
      const state = stateRes.rows[0];
      if (!state || !state.is_active || state.is_deleted) {
        await this.redisService.client
          .set(cacheKey, 'revoked', 'EX', SESSION_CACHE_TTL_SEC)
          .catch(() => null);
        throw new UnauthorizedException('Akun Anda tidak aktif atau telah dihapus.');
      }
      currentTv = Number(state.token_version ?? 1);
      await this.redisService.client
        .set(cacheKey, String(currentTv), 'EX', SESSION_CACHE_TTL_SEC)
        .catch(() => null);
    }

    const tokenTv = Number(payload.tv ?? 1);
    if (tokenTv !== currentTv) {
      throw new UnauthorizedException(
        'Sesi Anda telah dihentikan oleh Super Admin. Silakan masuk kembali.',
      );
    }

    req.user = payload;
    req.tenantId = payload.tenantId;
    return true;
  }
}
