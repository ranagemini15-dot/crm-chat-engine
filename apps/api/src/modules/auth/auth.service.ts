import { scryptSync, timingSafeEqual } from 'crypto';
import { Injectable, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { eq, sql } from 'drizzle-orm';
import { DatabaseService } from '../../database/database.service';
import { tenants, users } from '../../database/schema';
import type { JwtUserPayload } from './jwt-auth.guard';

@Injectable()
export class AuthService {
  constructor(
    private readonly databaseService: DatabaseService,
    private readonly jwtService: JwtService,
    private readonly configService: ConfigService,
  ) {}

  async login(email: string, password: string) {
    const res = await this.databaseService.db.execute<{
      id: string;
      tenant_id: string;
      email: string;
      password_hash: string;
      full_name: string;
      role: string;
      is_active: boolean;
    }>(sql`SELECT * FROM resolve_user_for_login(${email})`);

    const user = res.rows[0];
    if (!user || !user.is_active || !this.verifyPassword(password, user.password_hash)) {
      throw new UnauthorizedException('Email atau kata sandi salah.');
    }

    const payload: JwtUserPayload = {
      sub: user.id,
      tenantId: user.tenant_id,
      email: user.email,
      role: user.role,
    };

    const accessToken = await this.jwtService.signAsync(payload, {
      secret: this.configService.get<string>('JWT_SECRET', 'change_me_jwt_secret_dev_only'),
      expiresIn: '12h',
    });

    const refreshToken = await this.jwtService.signAsync(
      { ...payload, type: 'refresh' },
      {
        secret: this.configService.get<string>('JWT_SECRET', 'change_me_jwt_secret_dev_only'),
        expiresIn: '7d',
      },
    );

    return {
      accessToken,
      refreshToken,
      user: {
        id: user.id,
        tenantId: user.tenant_id,
        email: user.email,
        fullName: user.full_name,
        role: user.role,
      },
    };
  }

  async getMe(userPayload: JwtUserPayload) {
    const userRow = await this.databaseService.runInTenantTransaction(
      userPayload.tenantId,
      async (tx) => {
        const [u] = await tx
          .select({
            id: users.id,
            tenantId: users.tenantId,
            email: users.email,
            fullName: users.fullName,
            role: users.role,
          })
          .from(users)
          .where(eq(users.id, userPayload.sub))
          .limit(1);
        return u;
      },
    );

    const [tenant] = await this.databaseService.db
      .select({
        id: tenants.id,
        shortId: tenants.shortId,
        name: tenants.name,
        timezone: tenants.timezone,
        apiKeyPrefix: tenants.apiKeyPrefix,
        quotas: tenants.quotas,
      })
      .from(tenants)
      .where(eq(tenants.id, userPayload.tenantId))
      .limit(1);

    return { user: userRow, tenant };
  }

  async refresh(refreshToken: string) {
    try {
      const decoded = await this.jwtService.verifyAsync<JwtUserPayload & { type?: string }>(
        refreshToken,
        {
          secret: this.configService.get<string>('JWT_SECRET', 'change_me_jwt_secret_dev_only'),
        },
      );

      if (decoded.type !== 'refresh') {
        throw new UnauthorizedException('Refresh token tidak valid.');
      }

      const payload: JwtUserPayload = {
        sub: decoded.sub,
        tenantId: decoded.tenantId,
        email: decoded.email,
        role: decoded.role,
      };

      const accessToken = await this.jwtService.signAsync(payload, {
        secret: this.configService.get<string>('JWT_SECRET', 'change_me_jwt_secret_dev_only'),
        expiresIn: '12h',
      });

      return { accessToken };
    } catch {
      throw new UnauthorizedException('Refresh token tidak valid atau kedaluwarsa.');
    }
  }

  private verifyPassword(password: string, storedHash: string): boolean {
    const parts = storedHash.split(':');
    if (parts.length !== 2) return false;
    const [salt, keyHex] = parts;
    const derived = scryptSync(password, salt, 64);
    const storedBuf = Buffer.from(keyHex, 'hex');
    if (derived.length !== storedBuf.length) return false;
    return timingSafeEqual(derived, storedBuf);
  }
}
