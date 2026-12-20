import { randomBytes, scryptSync } from 'crypto';
import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  ForbiddenException,
  Get,
  NotFoundException,
  Param,
  Patch,
  Post,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import {
  IsBoolean,
  IsEmail,
  IsIn,
  IsOptional,
  IsString,
  MaxLength,
  MinLength,
} from 'class-validator';
import { and, desc, eq, isNull, ne, sql } from 'drizzle-orm';
import { AuditLogService } from '../../database/audit-log.service';
import { DatabaseService } from '../../database/database.service';
import { auditLogs, users } from '../../database/schema';
import { type AuthenticatedRequest, JwtAuthGuard } from '../auth/jwt-auth.guard';
import { Roles, RolesGuard } from '../auth/roles.guard';
import { RedisService } from '../redis/redis.service';

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SESSION_CACHE_TTL_SEC = 86400;

type TenantRole = 'owner' | 'admin' | 'supervisor' | 'agent';
type BriefingRole = 'none' | 'sales' | 'spv' | 'manager';

class CreateUserDto {
  @IsString()
  @MinLength(2, { message: 'Nama lengkap minimal 2 karakter.' })
  @MaxLength(150)
  fullName!: string;

  @IsEmail({}, { message: 'Format email tidak valid.' })
  @MaxLength(255)
  email!: string;

  @IsString()
  @MinLength(8, { message: 'Kata sandi minimal 8 karakter.' })
  password!: string;

  @IsOptional()
  @IsIn(['owner', 'admin', 'supervisor', 'agent'])
  role?: TenantRole;

  @IsOptional()
  @IsBoolean()
  isActive?: boolean;

  @IsOptional()
  @IsString()
  @MaxLength(32)
  whatsappPhone?: string | null;

  @IsOptional()
  @IsIn(['none', 'sales', 'spv', 'manager'])
  briefingRole?: BriefingRole;

  @IsOptional()
  @IsString()
  @MaxLength(64)
  erpSalesPersonCode?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(64)
  spvUserId?: string | null;

  @IsOptional()
  @IsBoolean()
  briefingOptIn?: boolean;
}

class UpdateUserDto {
  @IsOptional()
  @IsString()
  @MinLength(2, { message: 'Nama lengkap minimal 2 karakter.' })
  @MaxLength(150)
  fullName?: string;

  @IsOptional()
  @IsEmail({}, { message: 'Format email tidak valid.' })
  @MaxLength(255)
  email?: string;

  @IsOptional()
  @IsString()
  @MinLength(8, { message: 'Kata sandi minimal 8 karakter.' })
  password?: string;

  @IsOptional()
  @IsIn(['owner', 'admin', 'supervisor', 'agent'])
  role?: TenantRole;

  @IsOptional()
  @IsBoolean()
  isActive?: boolean;

  @IsOptional()
  @IsString()
  @MaxLength(32)
  whatsappPhone?: string | null;

  @IsOptional()
  @IsIn(['none', 'sales', 'spv', 'manager'])
  briefingRole?: BriefingRole;

  @IsOptional()
  @IsString()
  @MaxLength(64)
  erpSalesPersonCode?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(64)
  spvUserId?: string | null;

  @IsOptional()
  @IsBoolean()
  briefingOptIn?: boolean;
}

const USER_PUBLIC_SELECT = {
  id: users.id,
  fullName: users.fullName,
  email: users.email,
  role: users.role,
  isActive: users.isActive,
  whatsappPhone: users.whatsappPhone,
  briefingRole: users.briefingRole,
  erpSalesPersonCode: users.erpSalesPersonCode,
  spvUserId: users.spvUserId,
  briefingOptIn: users.briefingOptIn,
  createdAt: users.createdAt,
};

@Controller('users')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('owner', 'admin')
export class UsersController {
  constructor(
    private readonly databaseService: DatabaseService,
    private readonly redisService: RedisService,
    private readonly auditLogService: AuditLogService,
  ) {}

  private hashPassword(password: string): string {
    const salt = randomBytes(16).toString('hex');
    return `${salt}:${scryptSync(password, salt, 64).toString('hex')}`;
  }

  private assertUuid(id: string, message = 'ID pengguna tidak valid.'): void {
    if (!UUID_REGEX.test(id)) {
      throw new BadRequestException(message);
    }
  }

  private normalizeNullableText(value: string | null | undefined): string | null {
    if (value === null || value === undefined) return null;
    const trimmed = value.trim();
    return trimmed.length > 0 ? trimmed : null;
  }

  private normalizePhone(value: string | null | undefined): string | null {
    const trimmed = this.normalizeNullableText(value);
    if (!trimmed) return null;
    const cleaned = trimmed.replace(/[\s\-()]/g, '');
    if (!/^\+?\d{8,20}$/.test(cleaned)) {
      throw new BadRequestException(
        'Format nomor WhatsApp tidak valid. Gunakan angka 8–20 digit (contoh: 6281234567890).',
      );
    }
    return cleaned;
  }

  private isUniqueViolation(err: unknown): boolean {
    if (!err || typeof err !== 'object') return false;
    const e = err as { code?: string; cause?: { code?: string }; message?: string };
    return (
      e.code === '23505' ||
      e.cause?.code === '23505' ||
      (typeof e.message === 'string' && e.message.includes('duplicate key value'))
    );
  }

  private withImpersonationMeta(
    req: AuthenticatedRequest,
    metadata: Record<string, unknown>,
  ): Record<string, unknown> {
    if (!req.user?.imp) return metadata;
    return {
      ...metadata,
      impersonatedBy: req.user.impByEmail || req.user.impBy || 'super_admin',
      impersonationReason: req.user.impReason ?? null,
    };
  }

  @Get()
  async list(@Req() req: AuthenticatedRequest) {
    const callerRole = (req.user?.role ?? 'agent').toLowerCase();
    return this.databaseService.runInTenantTransaction(req.tenantId!, async (tx) => {
      return tx
        .select(USER_PUBLIC_SELECT)
        .from(users)
        .where(
          callerRole === 'super_admin'
            ? isNull(users.deletedAt)
            : and(isNull(users.deletedAt), ne(users.role, 'super_admin')),
        )
        .orderBy(desc(users.createdAt));
    });
  }

  @Get('audit-logs')
  async getAuditLogs(@Req() req: AuthenticatedRequest, @Query('limit') limitRaw?: string) {
    const parsedLimit = Number(limitRaw);
    const limit = Number.isFinite(parsedLimit)
      ? Math.min(Math.max(Math.floor(parsedLimit), 1), 500)
      : 100;

    return this.databaseService.runInTenantTransaction(req.tenantId!, async (tx) => {
      return tx.select().from(auditLogs).orderBy(desc(auditLogs.createdAt)).limit(limit);
    });
  }

  @Post()
  async create(@Req() req: AuthenticatedRequest, @Body() dto: CreateUserDto) {
    const tenantId = req.tenantId!;
    const cleanEmail = dto.email.trim().toLowerCase();
    const targetRole: TenantRole = dto.role ?? 'agent';
    const callerRole = (req.user?.role ?? 'agent').toLowerCase();

    if (targetRole === 'owner' && callerRole !== 'owner' && callerRole !== 'super_admin') {
      throw new ForbiddenException('Hanya Owner yang dapat menambahkan akun Owner baru.');
    }

    const whatsappPhone = this.normalizePhone(dto.whatsappPhone);
    const erpSalesPersonCode = this.normalizeNullableText(dto.erpSalesPersonCode);
    const briefingRole: BriefingRole = dto.briefingRole ?? 'none';
    const briefingOptIn = Boolean(dto.briefingOptIn);
    const spvUserId = this.normalizeNullableText(dto.spvUserId);

    if (briefingOptIn && !whatsappPhone) {
      throw new BadRequestException(
        'Nomor WhatsApp wajib diisi apabila Morning WA Briefing diaktifkan.',
      );
    }
    if (spvUserId) {
      this.assertUuid(spvUserId, 'ID atasan (SPV) tidak valid.');
    }

    try {
      return await this.databaseService.runInTenantTransaction(tenantId, async (tx) => {
        const [existing] = await tx
          .select({ id: users.id, deletedAt: users.deletedAt })
          .from(users)
          .where(eq(users.email, cleanEmail))
          .limit(1);
        if (existing) {
          throw new BadRequestException(
            existing.deletedAt
              ? 'Email tersebut pernah digunakan oleh akun yang sudah dihapus (arsip). Gunakan email lain atau hubungi Super Admin.'
              : 'Email tersebut sudah terdaftar di workspace ini.',
          );
        }

        if (spvUserId) {
          const [spv] = await tx
            .select({ id: users.id })
            .from(users)
            .where(and(eq(users.id, spvUserId), isNull(users.deletedAt)))
            .limit(1);
          if (!spv) {
            throw new BadRequestException('Akun atasan (SPV) tidak ditemukan di workspace ini.');
          }
        }

        const [created] = await tx
          .insert(users)
          .values({
            tenantId,
            fullName: dto.fullName.trim(),
            email: cleanEmail,
            passwordHash: this.hashPassword(dto.password),
            role: targetRole,
            isActive: dto.isActive ?? true,
            whatsappPhone,
            briefingRole,
            erpSalesPersonCode,
            spvUserId,
            briefingOptIn,
          })
          .returning(USER_PUBLIC_SELECT);

        await this.auditLogService.log(tx, {
          tenantId,
          actorUserId: req.user?.sub ?? null,
          actorEmail: req.user?.email ?? null,
          action: 'user.created',
          targetType: 'user',
          targetId: created.id,
          metadata: this.withImpersonationMeta(req, {
            email: created.email,
            role: created.role,
            isActive: created.isActive,
            briefingRole: created.briefingRole,
            briefingOptIn: created.briefingOptIn,
            ...(created.erpSalesPersonCode ? { erpSalesPersonCode: created.erpSalesPersonCode } : {}),
          }),
        });

        return created;
      });
    } catch (err) {
      if (this.isUniqueViolation(err)) {
        throw new BadRequestException(
          'Email tersebut sudah terdaftar atau masih tersimpan di arsip akun terhapus.',
        );
      }
      throw err;
    }
  }

  @Patch(':id')
  async update(
    @Req() req: AuthenticatedRequest,
    @Param('id') id: string,
    @Body() dto: UpdateUserDto,
  ) {
    this.assertUuid(id);
    const tenantId = req.tenantId!;
    const callerRole = (req.user?.role ?? 'agent').toLowerCase();
    const isPrivileged = callerRole === 'owner' || callerRole === 'super_admin';

    const parsedPhone =
      dto.whatsappPhone !== undefined ? this.normalizePhone(dto.whatsappPhone) : undefined;
    const parsedErpCode =
      dto.erpSalesPersonCode !== undefined
        ? this.normalizeNullableText(dto.erpSalesPersonCode)
        : undefined;
    const parsedSpvId =
      dto.spvUserId !== undefined ? this.normalizeNullableText(dto.spvUserId) : undefined;

    if (parsedSpvId) {
      this.assertUuid(parsedSpvId, 'ID atasan (SPV) tidak valid.');
      if (parsedSpvId === id) {
        throw new BadRequestException('Pengguna tidak dapat menjadi atasan (SPV) dirinya sendiri.');
      }
    }

    type CacheAction = { kind: 'set'; value: string } | { kind: 'del' } | null;

    let txResult: {
      updated: {
        id: string;
        fullName: string;
        email: string;
        role: string;
        isActive: boolean;
        whatsappPhone: string | null;
        briefingRole: string;
        erpSalesPersonCode: string | null;
        spvUserId: string | null;
        briefingOptIn: boolean;
        createdAt: Date;
      };
      cacheAction: CacheAction;
    };

    try {
      txResult = await this.databaseService.runInTenantTransaction(tenantId, async (tx) => {
        const [existing] = await tx
          .select()
          .from(users)
          .where(and(eq(users.id, id), isNull(users.deletedAt)))
          .limit(1);
        if (!existing) {
          throw new NotFoundException('Pengguna tidak ditemukan.');
        }

        const targetRole = (existing.role ?? '').toLowerCase();
        if (targetRole === 'super_admin' && callerRole !== 'super_admin') {
          throw new ForbiddenException('Tidak diizinkan mengubah akun Super Admin.');
        }
        if (targetRole === 'owner' && !isPrivileged) {
          throw new ForbiddenException('Hanya Owner yang dapat mengubah akun Owner.');
        }
        if (dto.role === 'owner' && targetRole !== 'owner' && !isPrivileged) {
          throw new ForbiddenException('Hanya Owner yang dapat menetapkan peran Owner.');
        }
        if (req.user?.sub === id && dto.isActive === false) {
          throw new BadRequestException('Tidak dapat menonaktifkan akun yang sedang Anda gunakan.');
        }

        const nextRole = dto.role ?? existing.role;
        const nextActive = dto.isActive ?? existing.isActive;
        const nextEmail = dto.email !== undefined ? dto.email.trim().toLowerCase() : existing.email;
        const nextPhone = parsedPhone !== undefined ? parsedPhone : existing.whatsappPhone;
        const nextBriefingRole = dto.briefingRole ?? existing.briefingRole;
        const nextErpCode =
          parsedErpCode !== undefined ? parsedErpCode : existing.erpSalesPersonCode;
        const nextSpvId = parsedSpvId !== undefined ? parsedSpvId : existing.spvUserId;
        const nextBriefingOptIn = dto.briefingOptIn ?? existing.briefingOptIn;

        if (
          nextBriefingOptIn &&
          !nextPhone &&
          (dto.briefingOptIn === true || dto.whatsappPhone !== undefined)
        ) {
          throw new BadRequestException(
            'Nomor WhatsApp wajib diisi apabila Morning WA Briefing diaktifkan.',
          );
        }

        if (nextEmail !== existing.email) {
          const [dup] = await tx
            .select({ id: users.id, deletedAt: users.deletedAt })
            .from(users)
            .where(and(eq(users.email, nextEmail), ne(users.id, id)))
            .limit(1);
          if (dup) {
            throw new BadRequestException(
              dup.deletedAt
                ? 'Email tersebut pernah digunakan oleh akun yang sudah dihapus (arsip). Gunakan email lain.'
                : 'Email tersebut sudah digunakan oleh akun lain.',
            );
          }
        }

        if (parsedSpvId) {
          const [spv] = await tx
            .select({ id: users.id })
            .from(users)
            .where(and(eq(users.id, parsedSpvId), isNull(users.deletedAt)))
            .limit(1);
          if (!spv) {
            throw new BadRequestException('Akun atasan (SPV) tidak ditemukan di workspace ini.');
          }
        }

        if (targetRole === 'owner' && (nextRole !== 'owner' || !nextActive)) {
          const ownersRes = await tx.execute<{ cnt: number }>(
            sql`SELECT count(*)::int AS cnt FROM users WHERE role = 'owner' AND is_active = TRUE AND deleted_at IS NULL AND id <> ${id}::uuid`,
          );
          if ((ownersRes.rows[0]?.cnt ?? 0) === 0) {
            throw new BadRequestException(
              'Workspace harus memiliki minimal satu akun Owner aktif.',
            );
          }
        }

        const [updated] = await tx
          .update(users)
          .set({
            fullName: dto.fullName !== undefined ? dto.fullName.trim() : existing.fullName,
            email: nextEmail,
            role: nextRole,
            isActive: nextActive,
            whatsappPhone: nextPhone,
            briefingRole: nextBriefingRole,
            erpSalesPersonCode: nextErpCode,
            spvUserId: nextSpvId,
            briefingOptIn: nextBriefingOptIn,
            passwordHash: dto.password ? this.hashPassword(dto.password) : existing.passwordHash,
            updatedAt: new Date(),
          })
          .where(and(eq(users.id, id), isNull(users.deletedAt)))
          .returning(USER_PUBLIC_SELECT);

        const passwordReset = Boolean(dto.password);
        const roleChanged = nextRole !== existing.role;
        const activeChanged = nextActive !== existing.isActive;
        const briefingChanged =
          nextBriefingRole !== existing.briefingRole ||
          nextBriefingOptIn !== existing.briefingOptIn ||
          nextPhone !== existing.whatsappPhone ||
          nextErpCode !== existing.erpSalesPersonCode ||
          nextSpvId !== existing.spvUserId;

        let cacheAction: CacheAction = null;
        if (passwordReset || roleChanged || activeChanged) {
          const tvRes = await tx.execute<{ token_version: number }>(
            sql`UPDATE users SET token_version = COALESCE(token_version, 1) + 1, updated_at = NOW() WHERE id = ${id}::uuid AND deleted_at IS NULL RETURNING token_version`,
          );
          const newTv = Number(tvRes.rows[0]?.token_version ?? 1);
          if (!nextActive) {
            cacheAction = { kind: 'set', value: 'revoked' };
          } else if (activeChanged && nextActive) {
            cacheAction = { kind: 'del' };
          } else {
            cacheAction = { kind: 'set', value: String(newTv) };
          }
        }

        await this.auditLogService.log(tx, {
          tenantId,
          actorUserId: req.user?.sub ?? null,
          actorEmail: req.user?.email ?? null,
          action: 'user.updated',
          targetType: 'user',
          targetId: updated.id,
          metadata: this.withImpersonationMeta(req, {
            email: updated.email,
            role: updated.role,
            isActive: updated.isActive,
            ...(roleChanged ? { previousRole: existing.role } : {}),
            ...(activeChanged ? { previousActive: existing.isActive } : {}),
            ...(passwordReset ? { passwordReset: true } : {}),
            ...(briefingChanged
              ? {
                  briefingRole: updated.briefingRole,
                  briefingOptIn: updated.briefingOptIn,
                  erpSalesPersonCode: updated.erpSalesPersonCode,
                }
              : {}),
          }),
        });

        return { updated, cacheAction };
      });
    } catch (err) {
      if (this.isUniqueViolation(err)) {
        throw new BadRequestException(
          'Email tersebut sudah digunakan oleh akun lain atau masih tersimpan di arsip akun terhapus.',
        );
      }
      throw err;
    }

    if (txResult.cacheAction) {
      if (txResult.cacheAction.kind === 'del') {
        await this.redisService.client.del(`auth:tv:${id}`).catch(() => null);
      } else {
        await this.redisService.client
          .set(`auth:tv:${id}`, txResult.cacheAction.value, 'EX', SESSION_CACHE_TTL_SEC)
          .catch(() => null);
      }
    }

    return txResult.updated;
  }

  @Post(':id/force-logout')
  async forceLogout(@Req() req: AuthenticatedRequest, @Param('id') id: string) {
    this.assertUuid(id);
    if (req.user?.sub === id) {
      throw new BadRequestException('Gunakan tombol Keluar untuk mengakhiri sesi Anda sendiri.');
    }

    const tenantId = req.tenantId!;
    const callerRole = (req.user?.role ?? 'agent').toLowerCase();
    const isPrivileged = callerRole === 'owner' || callerRole === 'super_admin';

    const result = await this.databaseService.runInTenantTransaction(tenantId, async (tx) => {
      const [existing] = await tx
        .select({ id: users.id, email: users.email, role: users.role })
        .from(users)
        .where(and(eq(users.id, id), isNull(users.deletedAt)))
        .limit(1);
      if (!existing) {
        throw new NotFoundException('Pengguna tidak ditemukan.');
      }

      const targetRole = (existing.role ?? '').toLowerCase();
      if (targetRole === 'super_admin' && callerRole !== 'super_admin') {
        throw new ForbiddenException('Tidak diizinkan menghentikan sesi Super Admin.');
      }
      if (targetRole === 'owner' && !isPrivileged) {
        throw new ForbiddenException('Hanya Owner yang dapat melakukan force logout akun Owner.');
      }

      const tvRes = await tx.execute<{ token_version: number }>(
        sql`UPDATE users SET token_version = COALESCE(token_version, 1) + 1, updated_at = NOW() WHERE id = ${id}::uuid AND deleted_at IS NULL RETURNING token_version`,
      );
      const newTokenVersion = Number(tvRes.rows[0]?.token_version ?? 1);

      await this.auditLogService.log(tx, {
        tenantId,
        actorUserId: req.user?.sub ?? null,
        actorEmail: req.user?.email ?? null,
        action: 'user.force_logout',
        targetType: 'user',
        targetId: id,
        metadata: this.withImpersonationMeta(req, {
          email: existing.email,
          newTokenVersion,
        }),
      });

      return { newTokenVersion };
    });

    await this.redisService.client
      .set(`auth:tv:${id}`, String(result.newTokenVersion), 'EX', SESSION_CACHE_TTL_SEC)
      .catch(() => null);

    return { ok: true, userId: id, newTokenVersion: result.newTokenVersion };
  }

  @Delete(':id')
  async remove(@Req() req: AuthenticatedRequest, @Param('id') id: string) {
    this.assertUuid(id);
    if (req.user?.sub === id) {
      throw new BadRequestException('Tidak dapat menghapus akun yang sedang Anda gunakan.');
    }

    const tenantId = req.tenantId!;
    const out = await this.databaseService.runInTenantTransaction(tenantId, async (tx) => {
      const [existing] = await tx
        .select({ role: users.role, email: users.email })
        .from(users)
        .where(and(eq(users.id, id), isNull(users.deletedAt)))
        .limit(1);
      if (!existing) {
        throw new NotFoundException('Pengguna tidak ditemukan.');
      }
      if (existing.role === 'owner' || existing.role === 'super_admin') {
        throw new ForbiddenException('Akun Owner utama atau Super Admin tidak dapat dihapus.');
      }

      await tx.execute(
        sql`UPDATE users SET deleted_at = NOW(), deleted_by = ${req.user?.sub ?? null}::uuid, is_active = FALSE, token_version = COALESCE(token_version, 1) + 1, updated_at = NOW() WHERE id = ${id}::uuid AND deleted_at IS NULL`,
      );

      await this.auditLogService.log(tx, {
        tenantId,
        actorUserId: req.user?.sub ?? null,
        actorEmail: req.user?.email ?? null,
        action: 'user.deleted',
        targetType: 'user',
        targetId: id,
        metadata: this.withImpersonationMeta(req, { email: existing.email }),
      });

      return { deleted: true, id };
    });

    await this.redisService.client
      .set(`auth:tv:${id}`, 'revoked', 'EX', SESSION_CACHE_TTL_SEC)
      .catch(() => null);

    return out;
  }
}
