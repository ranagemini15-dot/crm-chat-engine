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
import { DatabaseService, type TenantDb } from '../../database/database.service';
import { auditLogs, users } from '../../database/schema';
import { type AuthenticatedRequest, JwtAuthGuard } from '../auth/jwt-auth.guard';
import { Roles, RolesGuard } from '../auth/roles.guard';
import { InboxGateway } from '../inbox/inbox.gateway';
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

  @IsOptional()
  @IsString()
  @MaxLength(64)
  reassignToUserId?: string | null;
}

class ReassignUserWorkDto {
  @IsOptional()
  @IsString()
  @MaxLength(64)
  targetUserId?: string | null;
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
    private readonly inboxGateway: InboxGateway,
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

  private async getWorkSummaryInTx(tx: TenantDb, userId: string) {
    const [convRes, dealRes, subRes, recRes] = await Promise.all([
      tx.execute<{ cnt: number }>(sql`
        SELECT count(*)::int AS cnt
        FROM conversations
        WHERE assigned_agent_id = ${userId}::uuid
          AND lower(COALESCE(status, 'open')) NOT IN ('resolved', 'closed')
          AND lower(COALESCE(ticket_status, 'open')) NOT IN ('resolved', 'closed')
      `),
      tx.execute<{ cnt: number }>(sql`
        SELECT count(*)::int AS cnt
        FROM sales_deals
        WHERE assigned_user_id = ${userId}::uuid
          AND lower(COALESCE(stage, 'new')) NOT IN ('won', 'lost', 'closed_won', 'closed_lost')
      `),
      tx.execute<{ cnt: number }>(sql`
        SELECT count(*)::int AS cnt
        FROM users
        WHERE spv_user_id = ${userId}::uuid
          AND deleted_at IS NULL
      `),
      tx.execute<{ cnt: number }>(sql`
        SELECT count(*)::int AS cnt
        FROM ai_recommendations
        WHERE assigned_user_id = ${userId}::uuid
          AND lower(COALESCE(status, 'unread')) NOT IN ('dismissed', 'completed', 'done', 'executed', 'applied', 'expired', 'archived')
      `),
    ]);

    const openConversations = Number(convRes.rows[0]?.cnt ?? 0);
    const openDeals = Number(dealRes.rows[0]?.cnt ?? 0);
    const subordinates = Number(subRes.rows[0]?.cnt ?? 0);
    const activeRecommendations = Number(recRes.rows[0]?.cnt ?? 0);

    return {
      userId,
      openConversations,
      openDeals,
      subordinates,
      activeRecommendations,
      totalActive: openConversations + openDeals + subordinates + activeRecommendations,
    };
  }

  private async reassignWorkInTx(
    tx: TenantDb,
    req: AuthenticatedRequest,
    tenantId: string,
    sourceUser: { id: string; email: string },
    rawTargetUserId: string | null,
  ) {
    const targetUserId = this.normalizeNullableText(rawTargetUserId);
    let targetEmail: string | null = null;

    if (targetUserId) {
      this.assertUuid(targetUserId, 'ID pengguna pengganti tidak valid.');
      if (targetUserId === sourceUser.id) {
        throw new BadRequestException('Pengguna pengganti tidak boleh sama dengan pengguna asal.');
      }
      const [target] = await tx
        .select({ id: users.id, email: users.email, isActive: users.isActive })
        .from(users)
        .where(and(eq(users.id, targetUserId), isNull(users.deletedAt)))
        .limit(1);
      if (!target || !target.isActive) {
        throw new BadRequestException(
          'Pengguna pengganti tidak ditemukan atau sedang nonaktif di workspace ini.',
        );
      }
      targetEmail = target.email;
    }

    const [convRes, dealRes, subRes, recRes] = await Promise.all([
      tx.execute<{ id: string }>(sql`
        UPDATE conversations
        SET assigned_agent_id = ${targetUserId}::uuid,
            updated_at = NOW()
        WHERE assigned_agent_id = ${sourceUser.id}::uuid
          AND lower(COALESCE(status, 'open')) NOT IN ('resolved', 'closed')
          AND lower(COALESCE(ticket_status, 'open')) NOT IN ('resolved', 'closed')
        RETURNING id
      `),
      tx.execute<{ id: string }>(sql`
        UPDATE sales_deals
        SET assigned_user_id = ${targetUserId}::uuid,
            updated_at = NOW()
        WHERE assigned_user_id = ${sourceUser.id}::uuid
          AND lower(COALESCE(stage, 'new')) NOT IN ('won', 'lost', 'closed_won', 'closed_lost')
        RETURNING id
      `),
      tx.execute<{ id: string }>(sql`
        UPDATE users
        SET spv_user_id = ${targetUserId}::uuid,
            updated_at = NOW()
        WHERE spv_user_id = ${sourceUser.id}::uuid
          AND deleted_at IS NULL
        RETURNING id
      `),
      tx.execute<{ id: string }>(sql`
        UPDATE ai_recommendations
        SET assigned_user_id = ${targetUserId}::uuid
        WHERE assigned_user_id = ${sourceUser.id}::uuid
          AND lower(COALESCE(status, 'unread')) NOT IN ('dismissed', 'completed', 'done', 'executed', 'applied', 'expired', 'archived')
        RETURNING id
      `),
    ]);

    const movedConversations = convRes.rows.length;
    const movedDeals = dealRes.rows.length;
    const movedSubordinates = subRes.rows.length;
    const movedRecommendations = recRes.rows.length;
    const totalMoved =
      movedConversations + movedDeals + movedSubordinates + movedRecommendations;

    if (totalMoved > 0) {
      await this.auditLogService.log(tx, {
        tenantId,
        actorUserId: req.user?.sub ?? null,
        actorEmail: req.user?.email ?? null,
        action: 'user.reassigned',
        targetType: 'user',
        targetId: sourceUser.id,
        metadata: this.withImpersonationMeta(req, {
          email: sourceUser.email,
          targetUserId,
          targetEmail,
          movedConversations,
          movedDeals,
          movedSubordinates,
          movedRecommendations,
        }),
      });
    }

    return {
      sourceUserId: sourceUser.id,
      targetUserId,
      targetEmail,
      movedConversations,
      movedDeals,
      movedSubordinates,
      movedRecommendations,
      totalMoved,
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

  @Get(':id/work-summary')
  async getWorkSummary(@Req() req: AuthenticatedRequest, @Param('id') id: string) {
    this.assertUuid(id);
    return this.databaseService.runInTenantTransaction(req.tenantId!, async (tx) => {
      const [existing] = await tx
        .select({ id: users.id })
        .from(users)
        .where(and(eq(users.id, id), isNull(users.deletedAt)))
        .limit(1);
      if (!existing) {
        throw new NotFoundException('Pengguna tidak ditemukan.');
      }
      return this.getWorkSummaryInTx(tx, id);
    });
  }

  @Post(':id/reassign')
  async reassignWork(
    @Req() req: AuthenticatedRequest,
    @Param('id') id: string,
    @Body() dto: ReassignUserWorkDto,
  ) {
    this.assertUuid(id);
    const tenantId = req.tenantId!;
    const callerRole = (req.user?.role ?? 'agent').toLowerCase();
    const isPrivileged = callerRole === 'owner' || callerRole === 'super_admin';

    return this.databaseService.runInTenantTransaction(tenantId, async (tx) => {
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
        throw new ForbiddenException('Tidak diizinkan mengalihkan tugas milik Super Admin.');
      }
      if (targetRole === 'owner' && !isPrivileged) {
        throw new ForbiddenException('Hanya Owner yang dapat mengalihkan tugas akun Owner.');
      }

      const result = await this.reassignWorkInTx(
        tx,
        req,
        tenantId,
        { id: existing.id, email: existing.email },
        dto.targetUserId ?? null,
      );
      return { ok: true, ...result };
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
          .select({ id: users.id })
          .from(users)
          .where(and(sql`lower(${users.email}) = ${cleanEmail}`, isNull(users.deletedAt)))
          .limit(1);
        if (existing) {
          throw new BadRequestException('Email tersebut sudah terdaftar aktif di workspace ini.');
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
        throw new BadRequestException('Email tersebut sudah terdaftar aktif di workspace ini.');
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
            .select({ id: users.id })
            .from(users)
            .where(
              and(
                sql`lower(${users.email}) = ${nextEmail}`,
                ne(users.id, id),
                isNull(users.deletedAt),
              ),
            )
            .limit(1);
          if (dup) {
            throw new BadRequestException('Email tersebut sudah digunakan oleh akun aktif lain.');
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

        if (dto.reassignToUserId !== undefined) {
          await this.reassignWorkInTx(
            tx,
            req,
            tenantId,
            { id: existing.id, email: existing.email },
            dto.reassignToUserId,
          );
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
        throw new BadRequestException('Email tersebut sudah digunakan oleh akun aktif lain.');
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
        await this.inboxGateway.disconnectUserSockets(
          id,
          txResult.cacheAction.value === 'revoked' ? 'user_deactivated' : 'session_invalidated',
        );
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
    await this.inboxGateway.disconnectUserSockets(id, 'force_logout');

    return { ok: true, userId: id, newTokenVersion: result.newTokenVersion };
  }

  @Delete(':id')
  async remove(
    @Req() req: AuthenticatedRequest,
    @Param('id') id: string,
    @Query('reassignToUserId') reassignToUserId?: string,
  ) {
    this.assertUuid(id);
    if (req.user?.sub === id) {
      throw new BadRequestException('Tidak dapat menghapus akun yang sedang Anda gunakan.');
    }

    const tenantId = req.tenantId!;
    const out = await this.databaseService.runInTenantTransaction(tenantId, async (tx) => {
      const [existing] = await tx
        .select({ id: users.id, role: users.role, email: users.email })
        .from(users)
        .where(and(eq(users.id, id), isNull(users.deletedAt)))
        .limit(1);
      if (!existing) {
        throw new NotFoundException('Pengguna tidak ditemukan.');
      }
      if (existing.role === 'owner' || existing.role === 'super_admin') {
        throw new ForbiddenException('Akun Owner utama atau Super Admin tidak dapat dihapus.');
      }

      if (reassignToUserId !== undefined) {
        const target = reassignToUserId === 'unassign' ? null : reassignToUserId;
        await this.reassignWorkInTx(
          tx,
          req,
          tenantId,
          { id: existing.id, email: existing.email },
          target,
        );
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
    await this.inboxGateway.disconnectUserSockets(id, 'user_deleted');

    return out;
  }
}
