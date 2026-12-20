import { createHash, randomBytes, scryptSync, timingSafeEqual } from 'crypto';
import { BadRequestException, Injectable, UnauthorizedException } from '@nestjs/common';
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

  async registerTenant(params: {
    companyName: string;
    fullName: string;
    email: string;
    password: string;
  }) {
    const cleanEmail = params.email.trim().toLowerCase();
    const shortId = `t_${randomBytes(4).toString('hex')}`;
    const baseSlug =
      params.companyName
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-|-$/g, '')
        .slice(0, 40) || 'workspace';
    const slug = `${baseSlug}-${randomBytes(3).toString('hex')}`;
    const rawApiKey = `wb_${randomBytes(24).toString('hex')}`;
    const apiKeyPrefix = rawApiKey.slice(0, 16);
    const apiKeyHash = createHash('sha256').update(rawApiKey).digest('hex');
    const salt = randomBytes(16).toString('hex');
    const passwordHash = `${salt}:${scryptSync(params.password, salt, 64).toString('hex')}`;

    let row: {
      tenant_id: string;
      user_id: string;
      email: string;
      full_name: string;
      role: string;
    } | undefined;

    try {
      const res = await this.databaseService.db.execute<{
        tenant_id: string;
        user_id: string;
        email: string;
        full_name: string;
        role: string;
      }>(
        sql`SELECT * FROM register_tenant_workspace(${params.companyName.trim()}, ${shortId}, ${slug}, ${apiKeyPrefix}, ${apiKeyHash}, ${params.fullName.trim()}, ${cleanEmail}, ${passwordHash})`,
      );
      row = res.rows[0];
    } catch (err) {
      if (err instanceof Error && err.message.includes('EMAIL_EXISTS')) {
        throw new BadRequestException('Email tersebut sudah terdaftar.');
      }
      throw err;
    }

    if (!row) {
      throw new BadRequestException('Gagal mendaftarkan workspace baru.');
    }

    const payload: JwtUserPayload = {
      sub: row.user_id,
      tenantId: row.tenant_id,
      email: row.email,
      role: row.role,
      tv: 1,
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
        id: row.user_id,
        tenantId: row.tenant_id,
        email: row.email,
        fullName: row.full_name,
        role: row.role,
      },
    };
  }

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

    const stateRes = await this.databaseService.db.execute<{
      is_active: boolean;
      is_deleted: boolean;
      token_version: number;
    }>(sql`SELECT * FROM auth_get_user_session_state(${user.id}::uuid)`);
    const tokenVersion = Number(stateRes.rows[0]?.token_version ?? 1);

    const payload: JwtUserPayload = {
      sub: user.id,
      tenantId: user.tenant_id,
      email: user.email,
      role: user.role,
      tv: tokenVersion,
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

      if (decoded.type !== 'refresh' || decoded.imp) {
        throw new UnauthorizedException('Refresh token tidak valid.');
      }

      const stateRes = await this.databaseService.db.execute<{
        is_active: boolean;
        is_deleted: boolean;
        token_version: number;
      }>(sql`SELECT * FROM auth_get_user_session_state(${decoded.sub}::uuid)`);
      const state = stateRes.rows[0];
      if (!state || !state.is_active || state.is_deleted) {
        throw new UnauthorizedException('Akun Anda tidak aktif atau telah dihapus.');
      }

      const currentTv = Number(state.token_version ?? 1);
      if (Number(decoded.tv ?? 1) !== currentTv) {
        throw new UnauthorizedException(
          'Sesi Anda telah dihentikan oleh Super Admin. Silakan masuk kembali.',
        );
      }

      const payload: JwtUserPayload = {
        sub: decoded.sub,
        tenantId: decoded.tenantId,
        email: decoded.email,
        role: decoded.role,
        tv: currentTv,
      };

      const accessToken = await this.jwtService.signAsync(payload, {
        secret: this.configService.get<string>('JWT_SECRET', 'change_me_jwt_secret_dev_only'),
        expiresIn: '12h',
      });

      return { accessToken };
    } catch (err) {
      if (err instanceof UnauthorizedException) {
        throw err;
      }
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
