import { createHash, randomBytes, scryptSync } from 'crypto';
import {
  BadRequestException,
  Body,
  Controller,
  Delete,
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
import { DatabaseService } from '../../database/database.service';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { Roles, RolesGuard } from '../auth/roles.guard';
import { RedisService } from '../redis/redis.service';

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
  ) {
    const bullConnection = {
      host: this.configService.get<string>('REDIS_HOST', 'localhost'),
      port: Number(this.configService.get<string>('REDIS_PORT', '6379')),
      db: Number(this.configService.get<string>('REDIS_BULLMQ_DB', '0')),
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

    await this.writeAudit(req, 'user.update', 'user', id, d.tenantId ?? null, {
      role: d.role,
      isActive: d.isActive,
      passwordReset: Boolean(d.password),
      briefingRole: d.briefingRole,
      erpSalesPersonCode: d.erpSalesPersonCode,
    });

    return { ok: true, passwordReset: Boolean(d.password) };
  }

  @Delete('users/:id')
  async deleteUser(@Req() req: AuthRequest, @Param('id') id: string) {
    const res = await this.databaseService.db.execute<{ tenant_id: string | null }>(
      sql`SELECT super_admin_soft_delete_user(${id}::uuid) AS tenant_id`,
    );
    if (!res.rows[0]?.tenant_id) {
      throw new NotFoundException('User tidak ditemukan.');
    }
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
  private async checkInfrastructure() {
    let postgres = 'down';
    let redis = 'down';
    let evolution = 'down';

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
      const res = await fetch(evoUrl);
      evolution = res.ok ? 'up' : 'down';
    } catch {
      evolution = 'down';
    }

    return { postgres, redis, evolution };
  }
}
