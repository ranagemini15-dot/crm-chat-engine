import { createHash, randomBytes, scryptSync } from 'crypto';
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
  OnModuleDestroy,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { Queue } from 'bullmq';
import {
  QUEUE_AI_ADVISOR,
  QUEUE_AI_ADVISOR_NIGHTLY,
  QUEUE_AI_BRIEFING_DISPATCHER,
  QUEUE_EXTERNAL_TRANSACTIONAL,
  QUEUE_INBOUND_REALTIME,
  QUEUE_OUTBOUND_BROADCAST,
  QUEUE_PARTNER_OFFER_SYNC,
} from '@crm/shared';
import { sql } from 'drizzle-orm';
import { z } from 'zod';
import {
  resolveEffectiveFavicon,
  validateBrandingImageUrl,
} from '../../common/branding-image.util';
import { resolveJwtSecret } from '../../common/runtime-secrets.util';
import { DatabaseService } from '../../database/database.service';
import { tenants } from '../../database/schema';
import { JwtAuthGuard, type JwtUserPayload } from '../auth/jwt-auth.guard';
import { Roles, RolesGuard } from '../auth/roles.guard';
import { InboxGateway } from '../inbox/inbox.gateway';
import { RedisService } from '../redis/redis.service';
import { StorageService } from '../storage/storage.service';

const SESSION_CACHE_TTL_SEC = 86400;

const mediaStorageSchema = z.object({
  provider: z.enum(['local', 'minio', 'rustfs', 'gcs', 'aws_s3', 'cloudflare_r2', 's3_custom']),
  endpoint: z.string().max(500).optional(),
  region: z.string().max(64).optional(),
  bucket: z.string().max(128).optional(),
  forcePathStyle: z.boolean().optional(),
  publicBaseUrl: z.string().max(500).optional(),
  keyPrefix: z.string().max(128).optional(),
  fallbackToLocal: z.boolean().optional(),
  accessKeyId: z.string().max(256).optional(),
  secretAccessKey: z.string().max(512).optional(),
  useEnvMinioCredentials: z.boolean().optional(),
  clearCredentials: z.boolean().optional(),
});

const quotasSchema = z.object({
  maxChannels: z.number().int().min(1).default(3),
  dailyBroadcastLimit: z.number().int().min(0).default(1000),
  monthlyAiTokens: z.number().int().min(0).default(500000),
  monthlyExternalApiCalls: z.number().int().min(0).default(5000),
});

const updateTenantSchema = z.object({
  name: z.string().min(2).max(150).optional(),
  logoUrl: z.string().max(500000).optional(),
  planCode: z.string().min(2).max(40).optional(),
  isActive: z.boolean().optional(),
  quotas: quotasSchema.partial().optional(),
});

const updateTenantAiAdvisorSchema = z.object({
  advisorEnabled: z.boolean().optional(),
  monthlyAdvisorTokenCap: z.number().int().min(0).max(500_000_000).nullable().optional(),
});
const updatePlatformBrandingSchema = z.object({
  appName: z.string().trim().min(2).max(150).optional(),
  appLogoUrl: z.string().max(650_000).nullable().optional(),
  appFaviconUrl: z.string().max(300_000).nullable().optional(),
  useAppLogoAsFavicon: z.boolean().optional(),
});
const updateTenantFlagsSchema = z.object({
  flags: z.record(z.string(), z.boolean()),
});

const createTenantSchema = z.object({
  companyName: z.string().min(2).max(150),
  fullName: z.string().min(2).max(150),
  email: z.string().email(),
  password: z.string().min(8),
  planCode: z.string().optional(),
});

const createUserSchema = z.object({
  tenantId: z.string().uuid(),
  fullName: z.string().min(2).max(150),
  email: z.string().email(),
  password: z.string().min(6),
  role: z.enum(['super_admin', 'owner', 'admin', 'supervisor', 'agent']).default('admin'),
});

const updateUserSchema = z.object({
  fullName: z.string().min(2).max(150).optional(),
  email: z.string().email().optional(),
  tenantId: z.string().uuid().optional(),
  role: z.enum(['super_admin', 'owner', 'admin', 'supervisor', 'agent']).optional(),
  isActive: z.boolean().optional(),
  password: z.string().min(6).optional(),
  whatsappPhone: z.string().max(32).nullable().optional(),
  briefingRole: z.enum(['manager', 'spv', 'sales', 'none']).optional(),
  erpSalesPersonCode: z.string().max(64).nullable().optional(),
});

const impersonateUserSchema = z.object({
  reason: z.string().trim().min(5, 'Alasan atau nomor tiket minimal 5 karakter.').max(300),
  ttlMinutes: z.coerce.number().int().min(5).max(30).default(15),
});

const planSchema = z.object({
  code: z
    .string()
    .min(2)
    .max(40)
    .regex(/^[a-z0-9_-]+$/),
  name: z.string().min(2).max(120),
  description: z.string().max(500).optional(),
  priceMonthly: z.number().int().min(0).default(0),
  quotas: quotasSchema,
});

interface PlatformQueueMeta {
  name: string;
  label: string;
  group: 'realtime' | 'outbound' | 'ai' | 'sync';
}

const PLATFORM_QUEUES: readonly PlatformQueueMeta[] = [
  { name: QUEUE_INBOUND_REALTIME, label: 'Inbound Webhook & Bot', group: 'realtime' },
  { name: QUEUE_EXTERNAL_TRANSACTIONAL, label: 'Outbound Transactional (ERP/POS)', group: 'outbound' },
  { name: QUEUE_OUTBOUND_BROADCAST, label: 'Outbound Broadcast', group: 'outbound' },
  { name: QUEUE_AI_ADVISOR, label: 'AI Advisor (On-demand)', group: 'ai' },
  { name: QUEUE_AI_ADVISOR_NIGHTLY, label: 'AI Advisor Nightly', group: 'ai' },
  { name: QUEUE_AI_BRIEFING_DISPATCHER, label: 'AI Briefing Dispatcher', group: 'ai' },
  { name: QUEUE_PARTNER_OFFER_SYNC, label: 'Partner Offer Sync', group: 'sync' },
];
interface AuthRequest {
  user?: {
    userId?: string;
    sub?: string;
    id?: string;
    email?: string;
  };
  ip?: string;
  headers?: Record<string, string | string[] | undefined>;
}

@Controller('super-admin')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('super_admin')
export class SuperAdminController implements OnModuleDestroy {
  private readonly queues = new Map<string, Queue>();

  constructor(
    private readonly databaseService: DatabaseService,
    private readonly redisService: RedisService,
    private readonly configService: ConfigService,
    private readonly inboxGateway: InboxGateway,
    private readonly jwtService: JwtService,
    private readonly storageService: StorageService,
  ) {
    const bullConnection = {
      host: this.configService.get<string>('REDIS_HOST', 'localhost'),
      port: Number(this.configService.get<string>('REDIS_PORT', '6379')),
      db: Number(this.configService.get<string>('REDIS_BULLMQ_DB', '0')),
      ...(this.configService.get<string>('REDIS_PASSWORD') ? { password: this.configService.get<string>('REDIS_PASSWORD') } : {}),
    };
    for (const meta of PLATFORM_QUEUES) {
      this.queues.set(meta.name, new Queue(meta.name, { connection: bullConnection }));
    }
  }

  async onModuleDestroy(): Promise<void> {
    await Promise.allSettled(Array.from(this.queues.values()).map((q) => q.close()));
  }

  private hashPassword(password: string): string {
    const salt = randomBytes(16).toString('hex');
    return `${salt}:${scryptSync(password, salt, 64).toString('hex')}`;
  }

  @Get('overview')
  async getOverview() {
    const [tenantsRes, channelsRes, usersRes, plansRes, infra] = await Promise.all([
      this.databaseService.db.execute<{
        id: string;
        short_id: string;
        name: string;
        slug: string;
        timezone: string;
        quotas: Record<string, number>;
        is_active: boolean;
        created_at: string;
        users_count: number;
        channels_count: number;
        connected_channels_count: number;
        contacts_count: number;
        plan_code: string | null;
        feature_flags: Record<string, boolean> | null;
        logo_url: string | null;
        favicon_url: string | null;
        use_logo_as_favicon: boolean | null;
      }>(sql`SELECT * FROM super_admin_list_tenants()`),
      this.databaseService.db.execute<{
        id: string;
        tenant_id: string;
        tenant_name: string;
        tenant_short_id: string;
        name: string;
        phone_number: string | null;
        engine_type: string;
        status: string;
        instance_name: string;
        number_key: string;
        created_at: string;
      }>(sql`SELECT * FROM super_admin_list_all_channels()`),
      this.databaseService.db.execute<{
        id: string;
        tenant_id: string;
        tenant_name: string;
        tenant_short_id: string;
        full_name: string;
        email: string;
        role: string;
        is_active: boolean;
        created_at: string;
      }>(sql`SELECT * FROM super_admin_list_all_users()`),
      this.databaseService.db.execute<{
        id: string;
        code: string;
        name: string;
        description: string | null;
        price_monthly: number;
        quotas: Record<string, number>;
        is_active: boolean;
      }>(sql`SELECT id, code, name, description, price_monthly, quotas, is_active FROM platform_plans ORDER BY price_monthly ASC`),
      this.checkInfrastructure(),
    ]);

    const tenants = tenantsRes.rows;
    const channels = channelsRes.rows;
    const allUsers = usersRes.rows;

    return {
      totals: {
        totalTenants: tenants.length,
        activeTenants: tenants.filter((t) => t.is_active).length,
        totalChannels: channels.length,
        onlineChannels: channels.filter((c) => c.status === 'open').length,
        totalUsers: allUsers.length,
        totalContacts: tenants.reduce((acc, t) => acc + (t.contacts_count ?? 0), 0),
      },
      infrastructure: infra,
      tenants: tenants.map((t) => ({
        id: t.id,
        shortId: t.short_id,
        name: t.name,
        slug: t.slug,
        timezone: t.timezone,
        quotas: t.quotas,
        isActive: t.is_active,
        createdAt: t.created_at,
        usersCount: t.users_count,
        channelsCount: t.channels_count,
        connectedChannelsCount: t.connected_channels_count,
        contactsCount: t.contacts_count,
        planCode: t.plan_code ?? null,
        featureFlags: t.feature_flags ?? {},
        logoUrl: t.logo_url ?? null,
        faviconUrl: t.favicon_url ?? null,
        useLogoAsFavicon: Boolean(t.use_logo_as_favicon),
      })),
      channels: channels.map((c) => ({
        id: c.id,
        tenantId: c.tenant_id,
        tenantName: c.tenant_name,
        tenantShortId: c.tenant_short_id,
        name: c.name,
        phoneNumber: c.phone_number,
        engineType: c.engine_type,
        status: c.status,
        instanceName: c.instance_name,
        numberKey: c.number_key,
        createdAt: c.created_at,
      })),
      users: allUsers.map((u) => ({
        id: u.id,
        tenantId: u.tenant_id,
        tenantName: u.tenant_name,
        tenantShortId: u.tenant_short_id,
        fullName: u.full_name,
        email: u.email,
        role: u.role,
        isActive: u.is_active,
        createdAt: u.created_at,
      })),
      plans: plansRes.rows.map((p) => ({
        id: p.id,
        code: p.code,
        name: p.name,
        description: p.description,
        priceMonthly: p.price_monthly,
        quotas: p.quotas,
        isActive: p.is_active,
      })),
    };
  }

  private async writeAudit(
    req: AuthRequest | undefined,
    action: string,
    targetType: string,
    targetId: string | null,
    targetTenantId: string | null,
    metadata: Record<string, unknown> = {},
  ): Promise<void> {
    try {
      const actorId = req?.user?.userId ?? req?.user?.sub ?? req?.user?.id ?? null;
      const actorEmail = req?.user?.email ?? null;
      const forwarded = req?.headers?.['x-forwarded-for'];
      const ipAddress =
        (Array.isArray(forwarded) ? forwarded[0] : forwarded?.split(',')[0]?.trim()) ||
        req?.ip ||
        null;

      await this.databaseService.db.execute(
        sql`SELECT super_admin_write_audit(
          ${actorId}::uuid,
          ${actorEmail},
          ${action},
          ${targetType},
          ${targetId},
          ${targetTenantId}::uuid,
          ${JSON.stringify(metadata)}::jsonb,
          ${ipAddress}
        )`,
      );
    } catch (err) {
      // Jangan menggagalkan aksi utama jika penulisan audit sementara terkendala
      console.error('[SuperAdminAudit] gagal menulis log:', err);
    }
  }

  @Get('audit-logs')
  async getAuditLogs(@Query('limit') limitRaw?: string) {
    const parsedLimit = Number(limitRaw);
    const limit = Number.isFinite(parsedLimit)
      ? Math.min(Math.max(Math.floor(parsedLimit), 1), 500)
      : 100;

    const res = await this.databaseService.db.execute<{
      id: string;
      actor_email: string | null;
      action: string;
      target_type: string;
      target_id: string | null;
      target_tenant_id: string | null;
      metadata: Record<string, unknown>;
      ip_address: string | null;
      created_at: string;
    }>(sql`SELECT * FROM super_admin_list_audit_logs(${limit})`);

    return res.rows.map((r) => ({
      id: r.id,
      actorEmail: r.actor_email,
      action: r.action,
      targetType: r.target_type,
      targetId: r.target_id,
      targetTenantId: r.target_tenant_id,
      metadata: r.metadata ?? {},
      ipAddress: r.ip_address,
      createdAt: r.created_at,
    }));
  }

  @Post('tenants')
  async createTenant(@Req() req: AuthRequest, @Body() body: unknown) {
    const parsed = createTenantSchema.safeParse(body);
    if (!parsed.success) {
      throw new BadRequestException(parsed.error.flatten());
    }
    const d = parsed.data;
    const shortId = `t_${randomBytes(4).toString('hex')}`;
    const baseSlug =
      d.companyName
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-|-$/g, '')
        .slice(0, 40) || 'workspace';
    const slug = `${baseSlug}-${randomBytes(3).toString('hex')}`;
    const rawApiKey = `wb_${randomBytes(24).toString('hex')}`;
    const apiKeyPrefix = rawApiKey.slice(0, 16);
    const apiKeyHash = createHash('sha256').update(rawApiKey).digest('hex');
    const passwordHash = this.hashPassword(d.password);

    let tenantId: string;
    try {
      const res = await this.databaseService.db.execute<{ tenant_id: string }>(
        sql`SELECT tenant_id FROM register_tenant_workspace(${d.companyName.trim()}, ${shortId}, ${slug}, ${apiKeyPrefix}, ${apiKeyHash}, ${d.fullName.trim()}, ${d.email.trim().toLowerCase()}, ${passwordHash})`,
      );
      tenantId = res.rows[0].tenant_id;
    } catch (err) {
      if (err instanceof Error && err.message.includes('EMAIL_EXISTS')) {
        throw new BadRequestException('Email tersebut sudah terdaftar.');
      }
      throw err;
    }

    if (d.planCode) {
      const planRes = await this.databaseService.db.execute<{ quotas: Record<string, number> }>(
        sql`SELECT quotas FROM platform_plans WHERE code = ${d.planCode} LIMIT 1`,
      );
      const planQuotas = planRes.rows[0]?.quotas;
      if (planQuotas) {
        await this.databaseService.db.execute(
          sql`SELECT super_admin_update_tenant(${tenantId}::uuid, true, ${JSON.stringify(planQuotas)}::jsonb)`,
        );
      }
      await this.databaseService.db.execute(
        sql`SELECT super_admin_update_tenant_meta(${tenantId}::uuid, NULL, NULL, ${d.planCode})`,
      );
    }

    await this.writeAudit(req, 'tenant.create', 'tenant', tenantId, tenantId, {
      companyName: d.companyName.trim(),
      ownerEmail: d.email.trim().toLowerCase(),
      planCode: d.planCode ?? null,
    });

    return { ok: true, tenantId };
  }

  @Patch('tenants/:id')
  async updateTenant(@Req() req: AuthRequest, @Param('id') id: string, @Body() body: unknown) {
    const parsed = updateTenantSchema.safeParse(body);
    if (!parsed.success) {
      throw new BadRequestException(parsed.error.flatten());
    }

    const res = await this.databaseService.db.execute<{ super_admin_update_tenant: boolean }>(
      sql`SELECT super_admin_update_tenant(${id}::uuid, ${parsed.data.isActive ?? null}, ${parsed.data.quotas ? JSON.stringify(parsed.data.quotas) : null}::jsonb)`,
    );

    if (!res.rows[0]?.super_admin_update_tenant) {
      throw new NotFoundException('Tenant tidak ditemukan.');
    }

    if (
      parsed.data.name !== undefined ||
      parsed.data.logoUrl !== undefined ||
      parsed.data.planCode !== undefined
    ) {
      await this.databaseService.db.execute(
        sql`SELECT super_admin_update_tenant_meta(
          ${id}::uuid,
          ${parsed.data.name?.trim() ?? null},
          ${parsed.data.logoUrl !== undefined ? parsed.data.logoUrl.trim() : null},
          ${parsed.data.planCode?.trim() ?? null}
        )`,
      );
    }

    await this.writeAudit(req, 'tenant.update', 'tenant', id, id, {
      name: parsed.data.name?.trim(),
      isActive: parsed.data.isActive,
      quotasUpdated: Boolean(parsed.data.quotas),
      logoUpdated: parsed.data.logoUrl !== undefined,
    });

    return { ok: true };
  }

  @Patch('tenants/:id/flags')
  async updateTenantFlags(@Req() req: AuthRequest, @Param('id') id: string, @Body() body: unknown) {
    const parsed = updateTenantFlagsSchema.safeParse(body);
    if (!parsed.success) {
      throw new BadRequestException(parsed.error.flatten());
    }

    const res = await this.databaseService.db.execute<{ feature_flags: Record<string, boolean> | null }>(
      sql`SELECT super_admin_update_tenant_flags(${id}::uuid, ${JSON.stringify(parsed.data.flags)}::jsonb) AS feature_flags`,
    );

    const updatedFlags = res.rows[0]?.feature_flags;
    if (!updatedFlags) {
      throw new NotFoundException('Tenant tidak ditemukan.');
    }

    await this.writeAudit(req, 'tenant.flags.update', 'tenant', id, id, { flags: parsed.data.flags });
    return { ok: true, featureFlags: updatedFlags };
  }

  @Post('users')
  async createUser(@Req() req: AuthRequest, @Body() body: unknown) {
    const parsed = createUserSchema.safeParse(body);
    if (!parsed.success) {
      throw new BadRequestException(parsed.error.flatten());
    }
    const d = parsed.data;
    const passwordHash = this.hashPassword(d.password);
    try {
      const res = await this.databaseService.db.execute<{ super_admin_create_user: string }>(
        sql`SELECT super_admin_create_user(${d.tenantId}::uuid, ${d.fullName.trim()}, ${d.email.trim().toLowerCase()}, ${passwordHash}, ${d.role})`,
      );
      const newUserId = res.rows[0]?.super_admin_create_user ?? null;
      await this.writeAudit(req, 'user.create', 'user', newUserId, d.tenantId, {
        email: d.email.trim().toLowerCase(),
        role: d.role,
      });
      return { ok: true, id: newUserId };
    } catch (err) {
      if (err instanceof Error && err.message.includes('EMAIL_EXISTS')) {
        throw new BadRequestException('Email tersebut sudah terdaftar.');
      }
      throw err;
    }
  }

  @Patch('users/:id')
  async updateUser(@Req() req: AuthRequest, @Param('id') id: string, @Body() body: unknown) {
    const parsed = updateUserSchema.safeParse(body);
    if (!parsed.success) {
      throw new BadRequestException(parsed.error.flatten());
    }
    const d = parsed.data;
    const passwordHash = d.password ? this.hashPassword(d.password) : null;

    const res = await this.databaseService.db.execute<{ super_admin_update_user: boolean }>(
      sql`SELECT super_admin_update_user(${id}::uuid, ${d.role ?? null}, ${d.isActive ?? null}, ${passwordHash})`,
    );
    if (!res.rows[0]?.super_admin_update_user) {
      throw new NotFoundException('User tidak ditemukan.');
    }

    if (
      d.fullName !== undefined ||
      d.email !== undefined ||
      d.tenantId !== undefined ||
      d.whatsappPhone !== undefined ||
      d.briefingRole !== undefined ||
      d.erpSalesPersonCode !== undefined
    ) {
      try {
        await this.databaseService.db.execute(
          sql`SELECT super_admin_update_user_profile(
            ${id}::uuid,
            ${d.fullName?.trim() ?? null},
            ${d.email ? d.email.trim().toLowerCase() : null},
            ${d.tenantId ?? null}::uuid,
            ${d.whatsappPhone !== undefined},
            ${d.whatsappPhone?.trim() || null},
            ${d.briefingRole ?? null},
            ${d.erpSalesPersonCode !== undefined},
            ${d.erpSalesPersonCode?.trim() || null}
          )`,
        );
      } catch (err) {
        if (err instanceof Error && err.message.includes('EMAIL_EXISTS')) {
          throw new BadRequestException('Email tersebut sudah digunakan oleh akun lain.');
        }
        throw err;
      }
    }

    if (d.isActive === false) {
      await this.redisService.client
        .set(`auth:tv:${id}`, 'revoked', 'EX', SESSION_CACHE_TTL_SEC)
        .catch(() => null);
      await this.inboxGateway.disconnectUserSockets(id, 'user_deactivated');
    } else if (d.password || d.role !== undefined) {
      const bumpRes = await this.databaseService.db.execute<{
        tenant_id: string;
        new_token_version: number;
      }>(sql`SELECT * FROM super_admin_force_logout_user(${id}::uuid)`);
      const bumped = bumpRes.rows[0];
      if (bumped) {
        await this.redisService.client
          .set(`auth:tv:${id}`, String(Number(bumped.new_token_version ?? 1)), 'EX', SESSION_CACHE_TTL_SEC)
          .catch(() => null);
      } else {
        await this.redisService.client.del(`auth:tv:${id}`).catch(() => null);
      }
      await this.inboxGateway.disconnectUserSockets(id, 'session_invalidated');
    } else if (d.isActive === true) {
      await this.redisService.client.del(`auth:tv:${id}`).catch(() => null);
    }

    await this.writeAudit(req, 'user.update', 'user', id, d.tenantId ?? null, {
      role: d.role,
      isActive: d.isActive,
      passwordReset: Boolean(d.password),
      briefingRole: d.briefingRole,
      erpSalesPersonCode: d.erpSalesPersonCode,
    });

    return { ok: true, passwordReset: Boolean(d.password) };
  }

  @Post('users/:id/force-logout')
  async forceLogoutUser(@Req() req: AuthRequest, @Param('id') id: string) {
    if (!this.extractSafeUuid(id)) {
      throw new BadRequestException('ID pengguna tidak valid.');
    }

    const res = await this.databaseService.db.execute<{
      tenant_id: string;
      new_token_version: number;
    }>(sql`SELECT * FROM super_admin_force_logout_user(${id}::uuid)`);

    const row = res.rows[0];
    if (!row) {
      throw new NotFoundException('User tidak ditemukan.');
    }

    const newTokenVersion = Number(row.new_token_version ?? 1);
    const targetTenantId = row.tenant_id;

    await this.redisService.client
      .set(`auth:tv:${id}`, String(newTokenVersion), 'EX', SESSION_CACHE_TTL_SEC)
      .catch(() => null);
    const disconnectedSockets = await this.inboxGateway.disconnectUserSockets(id, 'force_logout');

    await this.writeAudit(req, 'user.force_logout', 'user', id, targetTenantId, {
      newTokenVersion,
      disconnectedSockets,
    });

    return { ok: true, userId: id, newTokenVersion, disconnectedSockets };
  }

  @Post('users/:id/impersonate')
  async impersonateUser(@Req() req: AuthRequest, @Param('id') id: string, @Body() body: unknown) {
    if (!this.extractSafeUuid(id)) {
      throw new BadRequestException('ID pengguna tidak valid.');
    }

    const parsed = impersonateUserSchema.safeParse(body);
    if (!parsed.success) {
      throw new BadRequestException(parsed.error.flatten());
    }

    const actorId = req.user?.userId ?? req.user?.sub ?? req.user?.id ?? null;
    if (actorId === id) {
      throw new BadRequestException('Tidak dapat melakukan impersonasi akun Anda sendiri.');
    }

    const res = await this.databaseService.db.execute<{
      id: string;
      tenant_id: string;
      tenant_name: string;
      tenant_short_id: string;
      tenant_is_active: boolean;
      email: string;
      full_name: string;
      role: string;
      is_active: boolean;
      is_deleted: boolean;
      token_version: number;
    }>(sql`SELECT * FROM super_admin_get_impersonation_target(${id}::uuid)`);

    const target = res.rows[0];
    if (!target || target.is_deleted) {
      throw new NotFoundException('User tidak ditemukan.');
    }
    if ((target.role ?? '').toLowerCase() === 'super_admin') {
      throw new ForbiddenException('Tidak dapat melakukan impersonasi terhadap akun Super Admin.');
    }
    if (!target.is_active) {
      throw new BadRequestException('Tidak dapat impersonasi akun yang sedang nonaktif.');
    }
    if (!target.tenant_is_active) {
      throw new BadRequestException(
        'Tidak dapat impersonasi user pada tenant yang sedang disuspend.',
      );
    }

    const { reason, ttlMinutes } = parsed.data;
    const payload: JwtUserPayload = {
      sub: target.id,
      tenantId: target.tenant_id,
      email: target.email,
      role: target.role,
      tv: Number(target.token_version ?? 1),
      imp: true,
      impBy: actorId ?? undefined,
      impByEmail: req.user?.email ?? undefined,
      impReason: reason,
    };

    const accessToken = await this.jwtService.signAsync(payload, {
      secret: resolveJwtSecret(this.configService),
      expiresIn: `${ttlMinutes}m`,
    });
    const expiresAt = new Date(Date.now() + ttlMinutes * 60 * 1000).toISOString();

    await this.writeAudit(req, 'user.impersonate', 'user', target.id, target.tenant_id, {
      targetEmail: target.email,
      targetRole: target.role,
      reason,
      ttlMinutes,
      expiresAt,
    });

    return {
      ok: true,
      accessToken,
      expiresAt,
      user: {
        id: target.id,
        tenantId: target.tenant_id,
        email: target.email,
        fullName: target.full_name,
        role: target.role,
      },
      tenant: {
        id: target.tenant_id,
        shortId: target.tenant_short_id,
        name: target.tenant_name,
      },
    };
  }

  @Post('tenants/:id/force-logout')
  async forceLogoutTenant(@Req() req: AuthRequest, @Param('id') id: string) {
    if (!this.extractSafeUuid(id)) {
      throw new BadRequestException('Tenant ID tidak valid.');
    }

    const tenantRes = await this.databaseService.db.execute<{ id: string }>(
      sql`SELECT id FROM tenants WHERE id = ${id}::uuid LIMIT 1`,
    );
    if (tenantRes.rows.length === 0) {
      throw new NotFoundException('Tenant tidak ditemukan.');
    }

    const res = await this.databaseService.db.execute<{
      user_id: string;
      new_token_version: number;
    }>(sql`SELECT * FROM super_admin_force_logout_tenant(${id}::uuid)`);

    const rows = res.rows;
    await Promise.allSettled(
      rows.map((r) =>
        this.redisService.client.set(
          `auth:tv:${r.user_id}`,
          String(Number(r.new_token_version ?? 1)),
          'EX',
          SESSION_CACHE_TTL_SEC,
        ),
      ),
    );

    const disconnectedSockets = await this.inboxGateway.disconnectUsersSockets(
      rows.map((r) => r.user_id),
      'tenant_force_logout',
    );

    await this.writeAudit(req, 'tenant.force_logout', 'tenant', id, id, {
      affectedUsers: rows.length,
      disconnectedSockets,
    });

    return { ok: true, tenantId: id, affectedUsers: rows.length, disconnectedSockets };
  }

  @Delete('users/:id')
  async deleteUser(@Req() req: AuthRequest, @Param('id') id: string) {
    const res = await this.databaseService.db.execute<{ tenant_id: string | null }>(
      sql`SELECT super_admin_soft_delete_user(${id}::uuid) AS tenant_id`,
    );
    if (!res.rows[0]?.tenant_id) {
      throw new NotFoundException('User tidak ditemukan.');
    }
    await this.redisService.client
      .set(`auth:tv:${id}`, 'revoked', 'EX', SESSION_CACHE_TTL_SEC)
      .catch(() => null);
    await this.inboxGateway.disconnectUserSockets(id, 'user_deleted');
    await this.writeAudit(req, 'user.delete', 'user', id, null, {});
    return { deleted: true, id };
  }

  @Patch('plans/:id')
  async updatePlan(@Req() req: AuthRequest, @Param('id') id: string, @Body() body: unknown) {
    const parsed = planSchema.partial().safeParse(body);
    if (!parsed.success) {
      throw new BadRequestException(parsed.error.flatten());
    }
    const d = parsed.data;
    const res = await this.databaseService.db.execute<{ id: string }>(
      sql`UPDATE platform_plans SET
        name = COALESCE(${d.name?.trim() ?? null}, name),
        description = CASE WHEN ${d.description !== undefined} THEN ${d.description?.trim() || null} ELSE description END,
        price_monthly = COALESCE(${d.priceMonthly ?? null}, price_monthly),
        quotas = COALESCE(${d.quotas ? JSON.stringify(d.quotas) : null}::jsonb, quotas),
        updated_at = NOW()
      WHERE id = ${id}::uuid
      RETURNING id`,
    );
    if (res.rows.length === 0) {
      throw new NotFoundException('Paket tidak ditemukan.');
    }
    await this.writeAudit(req, 'plan.update', 'plan', id, null, {
      name: d.name?.trim(),
      priceMonthly: d.priceMonthly,
      quotasUpdated: Boolean(d.quotas),
    });
    return { ok: true };
  }

  @Post('plans')
  async createPlan(@Req() req: AuthRequest, @Body() body: unknown) {
    const parsed = planSchema.safeParse(body);
    if (!parsed.success) {
      throw new BadRequestException(parsed.error.flatten());
    }
    const d = parsed.data;
    const res = await this.databaseService.db.execute<{ id: string }>(
      sql`INSERT INTO platform_plans (code, name, description, price_monthly, quotas)
          VALUES (${d.code}, ${d.name.trim()}, ${d.description?.trim() ?? null}, ${d.priceMonthly}, ${JSON.stringify(d.quotas)}::jsonb)
          RETURNING id`,
    );
    const newPlanId = res.rows[0]?.id ?? null;
    await this.writeAudit(req, 'plan.create', 'plan', newPlanId, null, {
      code: d.code,
      name: d.name.trim(),
      priceMonthly: d.priceMonthly,
    });
    return { ok: true, id: newPlanId };
  }

  @Delete('plans/:id')
  async deletePlan(@Req() req: AuthRequest, @Param('id') id: string) {
    const usage = await this.databaseService.db.execute<{ cnt: number }>(
      sql`SELECT super_admin_count_tenants_by_plan(${id}::uuid) AS cnt`,
    );
    if ((usage.rows[0]?.cnt ?? 0) > 0) {
      throw new BadRequestException(
        `Paket masih digunakan oleh ${usage.rows[0].cnt} tenant. Pindahkan tenant ke paket lain terlebih dahulu.`,
      );
    }
    await this.databaseService.db.execute(
      sql`DELETE FROM platform_plans WHERE id = ${id}::uuid`,
    );
    await this.writeAudit(req, 'plan.delete', 'plan', id, null, {});
    return { deleted: true };
  }

  private getManagedQueue(queueName: string): Queue {
    const queue = this.queues.get(queueName);
    if (!queue) {
      throw new BadRequestException(`Antrean "${queueName}" tidak dikenali.`);
    }
    return queue;
  }

  private extractSafeUuid(value: unknown): string | null {
    if (typeof value !== 'string') return null;
    return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value)
      ? value
      : null;
  }

  private sanitizeJobData(raw: unknown): Record<string, unknown> {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
      return {};
    }
    const allowed = new Set([
      'tenantId',
      'channelId',
      'campaignId',
      'broadcastId',
      'recipientId',
      'contactId',
      'messageId',
      'conversationId',
      'requestId',
      'correlationId',
      'dateYmd',
      'purpose',
      'type',
      'action',
      'source',
      'jobKind',
      'partnerCode',
      'erpCompanyCode',
      'mode',
    ]);
    const out: Record<string, unknown> = {};
    for (const [key, val] of Object.entries(raw as Record<string, unknown>)) {
      if (!allowed.has(key)) continue;
      if (typeof val === 'string') {
        out[key] = val.length > 120 ? `${val.slice(0, 120)}...` : val;
      } else if (typeof val === 'number' || typeof val === 'boolean' || val === null) {
        out[key] = val;
      }
    }
    return out;
  }

  @Get('queues')
  async getQueueHealth() {
    const infraPromise = this.checkInfrastructure();
    const queueResults = await Promise.all(
      PLATFORM_QUEUES.map(async (meta) => {
        const queue = this.getManagedQueue(meta.name);
        const [counts, paused, failed] = await Promise.all([
          queue.getJobCounts('waiting', 'active', 'delayed', 'failed', 'completed'),
          queue.isPaused(),
          queue.getFailed(0, 19),
        ]);
        return {
          summary: {
            name: meta.name,
            label: meta.label,
            group: meta.group,
            paused,
            counts: {
              waiting: counts.waiting ?? 0,
              active: counts.active ?? 0,
              delayed: counts.delayed ?? 0,
              failed: counts.failed ?? 0,
              completed: counts.completed ?? 0,
            },
          },
          failedJobs: failed.map((job) => {
            const dataObj =
              job.data && typeof job.data === 'object' && !Array.isArray(job.data)
                ? (job.data as Record<string, unknown>)
                : {};
            return {
              id: String(job.id ?? ''),
              queueName: meta.name,
              name: job.name,
              tenantId: typeof dataObj.tenantId === 'string' ? dataObj.tenantId : null,
              attemptsMade: job.attemptsMade ?? 0,
              failedReason: String(job.failedReason ?? 'Unknown error').slice(0, 1000),
              timestamp: job.timestamp ?? Date.now(),
              finishedOn: job.finishedOn ?? null,
              dataPreview: this.sanitizeJobData(job.data),
            };
          }),
        };
      }),
    );

    const infrastructure = await infraPromise;
    const failedJobs = queueResults
      .flatMap((r) => r.failedJobs)
      .sort((a, b) => (b.finishedOn ?? b.timestamp) - (a.finishedOn ?? a.timestamp))
      .slice(0, 100);

    return {
      checkedAt: new Date().toISOString(),
      infrastructure,
      queues: queueResults.map((r) => r.summary),
      failedJobs,
    };
  }

  @Post('queues/:name/pause')
  async pauseQueue(@Req() req: AuthRequest, @Param('name') name: string) {
    const queue = this.getManagedQueue(name);
    await queue.pause();
    await this.writeAudit(req, 'queue.pause', 'queue', name, null, { queueName: name });
    return { ok: true, name, paused: true };
  }

  @Post('queues/:name/resume')
  async resumeQueue(@Req() req: AuthRequest, @Param('name') name: string) {
    const queue = this.getManagedQueue(name);
    await queue.resume();
    await this.writeAudit(req, 'queue.resume', 'queue', name, null, { queueName: name });
    return { ok: true, name, paused: false };
  }

  @Post('queues/:name/jobs/:jobId/retry')
  async retryQueueJob(
    @Req() req: AuthRequest,
    @Param('name') name: string,
    @Param('jobId') jobId: string,
  ) {
    const queue = this.getManagedQueue(name);
    const job = await queue.getJob(jobId);
    if (!job) {
      throw new NotFoundException(`Job #${jobId} tidak ditemukan di antrean "${name}".`);
    }
    await job.retry('failed', { resetAttemptsMade: true, resetAttemptsStarted: true });
    const dataObj =
      job.data && typeof job.data === 'object' && !Array.isArray(job.data)
        ? (job.data as Record<string, unknown>)
        : {};
    await this.writeAudit(
      req,
      'queue.job.retry',
      'queue',
      `${name}:${jobId}`,
      this.extractSafeUuid(dataObj.tenantId),
      { queueName: name, jobId, jobName: job.name },
    );
    return { ok: true, name, jobId };
  }

  @Delete('queues/:name/jobs/:jobId')
  async removeQueueJob(
    @Req() req: AuthRequest,
    @Param('name') name: string,
    @Param('jobId') jobId: string,
  ) {
    const queue = this.getManagedQueue(name);
    const job = await queue.getJob(jobId);
    if (!job) {
      throw new NotFoundException(`Job #${jobId} tidak ditemukan di antrean "${name}".`);
    }
    await job.remove();
    await this.writeAudit(req, 'queue.job.remove', 'queue', `${name}:${jobId}`, null, {
      queueName: name,
      jobId,
      jobName: job.name,
    });
    return { ok: true, deleted: true, name, jobId };
  }

  private async syncEvolutionChannelStatus(channel: {
    id: string;
    tenant_id: string;
    instance_name: string;
    engine_type: string;
    status: string;
  }) {
    const engine = (channel.engine_type ?? '').toLowerCase();
    if (!channel.instance_name || engine === 'cloud_api' || engine === 'meta_cloud') {
      return {
        id: channel.id,
        previousStatus: channel.status,
        status: channel.status,
        updated: false,
        reason: 'skipped_non_evolution',
      };
    }

    const evoBase = this.configService
      .get<string>('EVOLUTION_BASE_URL', 'http://localhost:8085')
      .replace(/\/+$/, '');
    const evoKey = this.configService.get<string>('EVOLUTION_API_KEY', '');
    if (!evoKey) {
      throw new BadRequestException('EVOLUTION_API_KEY belum dikonfigurasi di server.');
    }

    try {
      const url = `${evoBase}/instance/connectionState/${encodeURIComponent(channel.instance_name)}`;
      const res = await fetch(url, {
        method: 'GET',
        headers: { apikey: evoKey },
        signal: AbortSignal.timeout(8000),
      });
      if (!res.ok) {
        return {
          id: channel.id,
          previousStatus: channel.status,
          status: channel.status,
          updated: false,
          reason: `http_${res.status}`,
        };
      }
      const payload = (await res.json()) as { instance?: { state?: string } };
      const nextState = payload?.instance?.state?.trim();
      if (!nextState) {
        return {
          id: channel.id,
          previousStatus: channel.status,
          status: channel.status,
          updated: false,
          reason: 'empty_state',
        };
      }

      if (nextState !== channel.status) {
        await this.databaseService.db.execute(
          sql`SELECT super_admin_update_channel_status(${channel.id}::uuid, ${nextState})`,
        );
      }
      return {
        id: channel.id,
        previousStatus: channel.status,
        status: nextState,
        updated: nextState !== channel.status,
      };
    } catch (err) {
      return {
        id: channel.id,
        previousStatus: channel.status,
        status: channel.status,
        updated: false,
        reason: err instanceof Error ? err.message.slice(0, 120) : 'fetch_error',
      };
    }
  }

  @Post('channels/sync-status')
  async syncAllChannels(@Req() req: AuthRequest) {
    const channelsRes = await this.databaseService.db.execute<{
      id: string;
      tenant_id: string;
      instance_name: string;
      engine_type: string;
      status: string;
    }>(sql`SELECT * FROM super_admin_list_all_channels()`);

    const results: Array<{
      id: string;
      previousStatus: string;
      status: string;
      updated: boolean;
      reason?: string;
    }> = [];
    const batchSize = 5;
    for (let i = 0; i < channelsRes.rows.length; i += batchSize) {
      const slice = channelsRes.rows.slice(i, i + batchSize);
      const batchOut = await Promise.all(slice.map((ch) => this.syncEvolutionChannelStatus(ch)));
      results.push(...batchOut);
    }

    const updatedCount = results.filter((r) => r.updated).length;
    await this.writeAudit(req, 'channel.sync_all', 'channel', 'all', null, {
      total: results.length,
      updatedCount,
    });
    return { ok: true, total: results.length, updatedCount, results };
  }

  @Post('channels/:id/sync-status')
  async syncSingleChannel(@Req() req: AuthRequest, @Param('id') id: string) {
    if (!this.extractSafeUuid(id)) {
      throw new BadRequestException('Channel ID tidak valid.');
    }
    const channelsRes = await this.databaseService.db.execute<{
      id: string;
      tenant_id: string;
      instance_name: string;
      engine_type: string;
      status: string;
    }>(sql`SELECT * FROM super_admin_list_all_channels()`);

    const target = channelsRes.rows.find((ch) => ch.id === id);
    if (!target) {
      throw new NotFoundException('Channel tidak ditemukan.');
    }
    const result = await this.syncEvolutionChannelStatus(target);
    await this.writeAudit(
      req,
      'channel.sync',
      'channel',
      target.id,
      this.extractSafeUuid(target.tenant_id),
      result,
    );
    return { ok: true, ...result };
  }
  private sanitizeUrlOrigin(rawUrl: string | null): string | null {
    if (!rawUrl || !rawUrl.trim()) return null;
    try {
      const parsed = new URL(rawUrl.trim());
      return parsed.origin !== 'null' ? parsed.origin : null;
    } catch {
      return null;
    }
  }

  private toIsoString(val: Date | string | null | undefined): string | null {
    if (!val) return null;
    if (val instanceof Date) return Number.isNaN(val.getTime()) ? null : val.toISOString();
    const d = new Date(val);
    return Number.isNaN(d.getTime()) ? String(val) : d.toISOString();
  }

  @Get('erp-hub')
  async getErpHub() {
    const [integrationsRes, statsRes, errorsRes] = await Promise.all([
      this.databaseService.db.execute<{
        id: string;
        tenant_id: string;
        tenant_name: string;
        tenant_short_id: string;
        provider: string;
        base_url: string | null;
        tenant_code: string | null;
        has_api_key: boolean;
        is_active: boolean;
        last_sync_at: Date | string | null;
        last_health_status: string | null;
        updated_at: Date | string;
      }>(sql`SELECT * FROM super_admin_list_erp_integrations()`),
      this.databaseService.db.execute<{
        tenant_id: string;
        tenant_name: string;
        tenant_short_id: string;
        total_24h: number;
        failed_24h: number;
        total_7d: number;
        failed_7d: number;
        last_request_at: Date | string | null;
        last_error_at: Date | string | null;
      }>(sql`SELECT * FROM super_admin_list_external_api_stats()`),
      this.databaseService.db.execute<{
        id: string;
        tenant_id: string;
        tenant_name: string;
        tenant_short_id: string;
        endpoint: string;
        status: string;
        error_message: string | null;
        created_at: Date | string;
      }>(sql`SELECT * FROM super_admin_list_external_api_errors(25)`),
    ]);

    const integrations = integrationsRes.rows.map((r) => ({
      id: r.id,
      tenantId: r.tenant_id,
      tenantName: r.tenant_name,
      tenantShortId: r.tenant_short_id,
      provider: r.provider,
      baseUrlOrigin: this.sanitizeUrlOrigin(r.base_url),
      tenantCode: r.tenant_code ?? null,
      hasApiKey: Boolean(r.has_api_key),
      isActive: Boolean(r.is_active),
      lastSyncAt: this.toIsoString(r.last_sync_at),
      lastHealthStatus: r.last_health_status ?? null,
      updatedAt: this.toIsoString(r.updated_at) ?? new Date().toISOString(),
    }));

    const apiUsageByTenant = statsRes.rows.map((r) => {
      const total24h = Number(r.total_24h ?? 0);
      const failed24h = Number(r.failed_24h ?? 0);
      return {
        tenantId: r.tenant_id,
        tenantName: r.tenant_name,
        tenantShortId: r.tenant_short_id,
        total24h,
        failed24h,
        total7d: Number(r.total_7d ?? 0),
        failed7d: Number(r.failed_7d ?? 0),
        errorRate24h: total24h > 0 ? Math.round((failed24h / total24h) * 100) : 0,
        lastRequestAt: this.toIsoString(r.last_request_at),
        lastErrorAt: this.toIsoString(r.last_error_at),
      };
    });

    const recentErrors = errorsRes.rows.map((r) => ({
      id: r.id,
      tenantId: r.tenant_id,
      tenantName: r.tenant_name,
      tenantShortId: r.tenant_short_id,
      endpoint: r.endpoint,
      status: r.status,
      errorMessage: r.error_message ?? '',
      createdAt: this.toIsoString(r.created_at) ?? new Date().toISOString(),
    }));

    const isHealthy = (status: string | null) => {
      const s = (status ?? '').trim().toLowerCase();
      return s === 'healthy' || s === 'ok' || s === 'up' || s === 'connected';
    };

    return {
      checkedAt: new Date().toISOString(),
      summary: {
        totalIntegrations: integrations.length,
        activeIntegrations: integrations.filter((i) => i.isActive).length,
        healthyIntegrations: integrations.filter((i) => i.isActive && isHealthy(i.lastHealthStatus)).length,
        unhealthyIntegrations: integrations.filter(
          (i) => i.isActive && i.lastHealthStatus !== null && !isHealthy(i.lastHealthStatus),
        ).length,
        externalApiTotal24h: apiUsageByTenant.reduce((sum, s) => sum + s.total24h, 0),
        externalApiFailed24h: apiUsageByTenant.reduce((sum, s) => sum + s.failed24h, 0),
        externalApiTotal7d: apiUsageByTenant.reduce((sum, s) => sum + s.total7d, 0),
        externalApiFailed7d: apiUsageByTenant.reduce((sum, s) => sum + s.failed7d, 0),
      },
      integrations,
      apiUsageByTenant,
      recentErrors,
    };
  }

  @Get('ai-governance')
  async getAiGovernance() {
    const monthKey = new Date().toISOString().slice(0, 7);
    const [tenantsRes, govRes, tenantKeyRows] = await Promise.all([
      this.databaseService.db.execute<{
        id: string;
        short_id: string;
        name: string;
        is_active: boolean;
        plan_code: string | null;
      }>(sql`SELECT id, short_id, name, is_active, plan_code FROM super_admin_list_tenants()`),
      this.databaseService.db.execute<{
        tenant_id: string;
        has_profile: boolean;
        advisor_enabled: boolean;
        monthly_advisor_token_cap: number | null;
        bot_directive_mode: string | null;
        last_analyzed_at: Date | string | null;
        morning_briefing_time: string | null;
        nightly_analysis_time: string | null;
        active_bots_count: number;
        bot_models: string[] | null;
        has_bot_byok: boolean;
        recs_7d: number;
        recs_pending: number;
        briefings_sent_7d: number;
        briefings_failed_7d: number;
        directives_pending: number;
        partner_offers_7d: number;
      }>(sql`SELECT * FROM super_admin_list_ai_governance()`),
      this.databaseService.db
        .select({
          id: tenants.id,
          quotas: tenants.quotas,
          encryptedAiApiKey: tenants.encryptedAiApiKey,
          aiApiKeys: tenants.aiApiKeys,
        })
        .from(tenants),
    ]);

    const tenantIds = tenantsRes.rows.map((t) => t.id);
    const [tokenVals, advisorVals] = tenantIds.length
      ? await Promise.all([
          this.redisService.client
            .mget(...tenantIds.map((id) => `ai_tokens:${id}:${monthKey}`))
            .catch(() => tenantIds.map(() => null)),
          this.redisService.client
            .mget(...tenantIds.map((id) => `ai_advisor_tokens:${id}:${monthKey}`))
            .catch(() => tenantIds.map(() => null)),
        ])
      : [[], []];

    const govMap = new Map(govRes.rows.map((g) => [g.tenant_id, g]));
    const keyMap = new Map(tenantKeyRows.map((r) => [r.id, r]));

    const items = tenantsRes.rows.map((t, idx) => {
      const gov = govMap.get(t.id);
      const tRow = keyMap.get(t.id);
      const apiKeysArr = Array.isArray(tRow?.aiApiKeys) ? tRow.aiApiKeys : [];
      const activeByokKeyCount = apiKeysArr.filter((k) => Boolean(k?.isActive)).length;
      const hasTenantByok = Boolean(tRow?.encryptedAiApiKey || activeByokKeyCount > 0);
      const tokenLimit = Number(tRow?.quotas?.monthlyAiTokens ?? 500000);
      const tokensUsed = Number(tokenVals[idx] ?? 0) || 0;
      const advisorTokensUsed = Number(advisorVals[idx] ?? 0) || 0;
      const advisorTokenCap = gov?.monthly_advisor_token_cap ?? null;
      const tokenUsedPct = tokenLimit > 0 ? Math.min(100, Math.round((tokensUsed / tokenLimit) * 100)) : 0;
      const isExhausted =
        tokensUsed >= tokenLimit || (advisorTokenCap !== null && advisorTokensUsed >= advisorTokenCap);
      const isLowToken =
        !isExhausted &&
        (tokenUsedPct >= 80 || (advisorTokenCap !== null && advisorTokensUsed >= advisorTokenCap * 0.8));

      return {
        tenantId: t.id,
        tenantName: t.name,
        tenantShortId: t.short_id,
        planCode: t.plan_code ?? null,
        isActive: Boolean(t.is_active),
        hasProfile: Boolean(gov?.has_profile),
        advisorEnabled: Boolean(gov?.advisor_enabled),
        botDirectiveMode: gov?.bot_directive_mode ?? null,
        morningBriefingTime: gov?.morning_briefing_time ?? null,
        nightlyAnalysisTime: gov?.nightly_analysis_time ?? null,
        lastAnalyzedAt: this.toIsoString(gov?.last_analyzed_at),
        hasTenantByok,
        activeByokKeyCount,
        hasBotByok: Boolean(gov?.has_bot_byok),
        activeBotsCount: Number(gov?.active_bots_count ?? 0),
        botModels: Array.isArray(gov?.bot_models) ? gov.bot_models : [],
        tokensUsed,
        tokenLimit,
        tokenUsedPct,
        advisorTokensUsed,
        advisorTokenCap,
        isLowToken,
        isExhausted,
        recs7d: Number(gov?.recs_7d ?? 0),
        recsPending: Number(gov?.recs_pending ?? 0),
        briefingsSent7d: Number(gov?.briefings_sent_7d ?? 0),
        briefingsFailed7d: Number(gov?.briefings_failed_7d ?? 0),
        directivesPending: Number(gov?.directives_pending ?? 0),
        partnerOffers7d: Number(gov?.partner_offers_7d ?? 0),
      };
    });

    return {
      monthKey,
      checkedAt: new Date().toISOString(),
      summary: {
        totalUsedTokens: items.reduce((s, x) => s + x.tokensUsed, 0),
        totalLimitTokens: items.reduce((s, x) => s + x.tokenLimit, 0),
        totalAdvisorUsedTokens: items.reduce((s, x) => s + x.advisorTokensUsed, 0),
        byokTenantsCount: items.filter((x) => x.hasTenantByok || x.hasBotByok).length,
        advisorEnabledCount: items.filter((x) => x.advisorEnabled).length,
        lowQuotaTenantsCount: items.filter((x) => x.isLowToken).length,
        exhaustedTenantsCount: items.filter((x) => x.isExhausted).length,
        briefingsSent7d: items.reduce((s, x) => s + x.briefingsSent7d, 0),
        briefingsFailed7d: items.reduce((s, x) => s + x.briefingsFailed7d, 0),
        recsPendingCount: items.reduce((s, x) => s + x.recsPending, 0),
      },
      tenants: items,
    };
  }

  @Patch('tenants/:id/ai-advisor')
  async updateTenantAiAdvisor(
    @Req() req: AuthRequest,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    if (!this.extractSafeUuid(id)) {
      throw new BadRequestException('Tenant ID tidak valid.');
    }
    const parsed = updateTenantAiAdvisorSchema.safeParse(body);
    if (!parsed.success) {
      throw new BadRequestException(parsed.error.flatten());
    }
    const { advisorEnabled, monthlyAdvisorTokenCap } = parsed.data;
    const hasCapUpdate = monthlyAdvisorTokenCap !== undefined;
    if (advisorEnabled === undefined && !hasCapUpdate) {
      throw new BadRequestException('Minimal satu field harus diubah.');
    }

    const res = await this.databaseService.db.execute<{ updated: boolean }>(
      sql`SELECT super_admin_set_ai_advisor_state(
        ${id}::uuid,
        ${advisorEnabled ?? null}::boolean,
        ${hasCapUpdate}::boolean,
        ${hasCapUpdate ? monthlyAdvisorTokenCap : null}::integer
      ) AS updated`,
    );

    if (!res.rows[0]?.updated) {
      throw new NotFoundException('Profil AI Advisor tenant belum dikonfigurasi.');
    }

    await this.writeAudit(req, 'tenant.ai_advisor.update', 'tenant', id, id, {
      ...(advisorEnabled !== undefined ? { advisorEnabled } : {}),
      ...(hasCapUpdate ? { monthlyAdvisorTokenCap } : {}),
    });

    return { ok: true, tenantId: id, advisorEnabled, monthlyAdvisorTokenCap };
  }

  private formatPlatformBranding(
    row:
      | {
          app_name: string | null;
          app_logo_url: string | null;
          app_favicon_url: string | null;
          use_app_logo_as_favicon: boolean | null;
          updated_at: string | null;
        }
      | undefined,
  ) {
    const appName = row?.app_name || 'CRMChatEngineBroadcast';
    const appLogoUrl = row?.app_logo_url ?? '';
    const appFaviconUrl = row?.app_favicon_url ?? '';
    const useAppLogoAsFavicon = Boolean(row?.use_app_logo_as_favicon);
    const effective = resolveEffectiveFavicon({
      appLogoUrl,
      appFaviconUrl,
      useAppLogoAsFavicon,
    });
    return {
      appName,
      appLogoUrl,
      appFaviconUrl,
      useAppLogoAsFavicon,
      effectiveFaviconUrl: effective.faviconUrl,
      effectiveFaviconSource: effective.source,
      updatedAt: row?.updated_at ?? null,
    };
  }

  @Get('branding')
  async getPlatformBranding() {
    const res = await this.databaseService.db.execute<{
      app_name: string | null;
      app_logo_url: string | null;
      app_favicon_url: string | null;
      use_app_logo_as_favicon: boolean | null;
      updated_at: string | null;
    }>(sql`SELECT * FROM get_platform_branding()`);
    return this.formatPlatformBranding(res.rows[0]);
  }

  @Patch('branding')
  async updatePlatformBranding(@Req() req: AuthRequest, @Body() body: unknown) {
    const parsed = updatePlatformBrandingSchema.safeParse(body);
    if (!parsed.success) {
      throw new BadRequestException(parsed.error.flatten());
    }
    const d = parsed.data;
    const setAppName = d.appName !== undefined;
    const setAppLogo = d.appLogoUrl !== undefined;
    const setAppFavicon = d.appFaviconUrl !== undefined;

    const validatedLogo = setAppLogo
      ? validateBrandingImageUrl(d.appLogoUrl ?? '', 'logo')
      : null;
    const validatedFavicon = setAppFavicon
      ? validateBrandingImageUrl(d.appFaviconUrl ?? '', 'favicon')
      : null;

    const res = await this.databaseService.db.execute<{
      app_name: string | null;
      app_logo_url: string | null;
      app_favicon_url: string | null;
      use_app_logo_as_favicon: boolean | null;
      updated_at: string | null;
    }>(
      sql`SELECT * FROM super_admin_update_platform_branding(
        ${setAppName}::boolean,
        ${setAppName ? d.appName ?? null : null}::varchar,
        ${setAppLogo}::boolean,
        ${validatedLogo}::text,
        ${setAppFavicon}::boolean,
        ${validatedFavicon}::text,
        ${d.useAppLogoAsFavicon ?? null}::boolean
      )`,
    );

    await this.writeAudit(req, 'platform.branding.update', 'platform_settings', 'global', null, {
      appNameUpdated: setAppName,
      appLogoUpdated: setAppLogo,
      appLogoCleared: setAppLogo && !validatedLogo,
      appFaviconUpdated: setAppFavicon,
      appFaviconCleared: setAppFavicon && !validatedFavicon,
      ...(d.useAppLogoAsFavicon !== undefined
        ? { useAppLogoAsFavicon: d.useAppLogoAsFavicon }
        : {}),
    });

    return this.formatPlatformBranding(res.rows[0]);
  }

  @Get('storage')
  async getMediaStorageSettings() {
    return this.storageService.getPublicSettings();
  }

  @Patch('storage')
  async updateMediaStorageSettings(@Req() req: AuthRequest, @Body() body: unknown) {
    const parsed = mediaStorageSchema.safeParse(body);
    if (!parsed.success) {
      throw new BadRequestException(parsed.error.flatten());
    }
    try {
      const updated = await this.storageService.updateSettings(parsed.data);
      await this.writeAudit(req, 'platform.storage.update', 'platform_settings', 'media_storage', null, {
        provider: updated.provider,
        bucket: updated.bucket || null,
        endpoint: updated.endpoint || null,
        fallbackToLocal: updated.fallbackToLocal,
        credentialsUpdated: Boolean(
          parsed.data.accessKeyId ||
            parsed.data.secretAccessKey ||
            parsed.data.useEnvMinioCredentials ||
            parsed.data.clearCredentials,
        ),
      });
      return updated;
    } catch (err) {
      throw new BadRequestException(
        err instanceof Error ? err.message : 'Gagal menyimpan pengaturan penyimpanan media.',
      );
    }
  }

  @Post('storage/test')
  async testMediaStorageSettings(@Req() req: AuthRequest, @Body() body: unknown) {
    const parsed =
      body && typeof body === 'object' && Object.keys(body as Record<string, unknown>).length > 0
        ? mediaStorageSchema.partial().safeParse(body)
        : null;
    if (parsed && !parsed.success) {
      throw new BadRequestException(parsed.error.flatten());
    }
    const result = await this.storageService.testConnection(parsed?.data);
    await this.writeAudit(req, 'platform.storage.test', 'platform_settings', 'media_storage', null, {
      provider: result.provider,
      ok: result.ok,
      latencyMs: result.latencyMs,
    });
    return result;
  }

  private async checkInfrastructure() {
    let postgres = 'down';
    let redis = 'down';
    let evolution = 'down';
    let minio = 'down';

    try {
      await this.databaseService.db.execute(sql`SELECT 1`);
      postgres = 'up';
    } catch {
      postgres = 'down';
    }

    try {
      const pong = await this.redisService.client.ping();
      redis = pong === 'PONG' ? 'up' : 'down';
    } catch {
      redis = 'down';
    }

    try {
      const evoUrl = this.configService.get<string>('EVOLUTION_BASE_URL', 'http://localhost:8085');
      const res = await fetch(evoUrl, { signal: AbortSignal.timeout(5000) });
      evolution = res.ok ? 'up' : 'down';
    } catch {
      evolution = 'down';
    }

    try {
      minio = await this.storageService.checkHealth();
    } catch {
      minio = 'down';
    }

    return { postgres, redis, evolution, minio };
  }
}
