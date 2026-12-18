import {
  BadRequestException,
  Body,
  Controller,
  Get,
  NotFoundException,
  Param,
  Patch,
  UseGuards,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { sql } from 'drizzle-orm';
import { z } from 'zod';
import { DatabaseService } from '../../database/database.service';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { Roles, RolesGuard } from '../auth/roles.guard';
import { RedisService } from '../redis/redis.service';

const updateTenantSchema = z.object({
  isActive: z.boolean().optional(),
  quotas: z
    .object({
      maxChannels: z.number().int().min(1).optional(),
      dailyBroadcastLimit: z.number().int().min(0).optional(),
      monthlyAiTokens: z.number().int().min(0).optional(),
      monthlyExternalApiCalls: z.number().int().min(0).optional(),
    })
    .optional(),
});

@Controller('super-admin')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('super_admin')
export class SuperAdminController {
  constructor(
    private readonly databaseService: DatabaseService,
    private readonly redisService: RedisService,
    private readonly configService: ConfigService,
  ) {}

  @Get('overview')
  async getOverview() {
    const [tenantsRes, channelsRes, infra] = await Promise.all([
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
      this.checkInfrastructure(),
    ]);

    const tenants = tenantsRes.rows;
    const channels = channelsRes.rows;

    return {
      totals: {
        totalTenants: tenants.length,
        activeTenants: tenants.filter((t) => t.is_active).length,
        totalChannels: channels.length,
        onlineChannels: channels.filter((c) => c.status === 'open').length,
        totalUsers: tenants.reduce((acc, t) => acc + (t.users_count ?? 0), 0),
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
    };
  }

  @Patch('tenants/:id')
  async updateTenant(@Param('id') id: string, @Body() body: unknown) {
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

    return { ok: true };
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
      const evoUrl = this.configService.get<string>('EVOLUTION_API_URL', 'http://localhost:8080');
      const res = await fetch(evoUrl);
      evolution = res.ok ? 'up' : 'down';
    } catch {
      evolution = 'down';
    }

    return { postgres, redis, evolution };
  }
}
