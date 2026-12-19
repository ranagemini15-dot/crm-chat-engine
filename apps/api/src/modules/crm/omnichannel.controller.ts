import { randomBytes } from 'crypto';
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
  Req,
  UseGuards,
} from '@nestjs/common';
import { and, desc, eq, isNull } from 'drizzle-orm';
import { z } from 'zod';
import { ChannelStatus } from '@crm/shared';
import { AuditLogService } from '../../database/audit-log.service';
import { DatabaseService } from '../../database/database.service';
import { omnichannelConnectors, waChannels } from '../../database/schema';
import { type AuthenticatedRequest, JwtAuthGuard } from '../auth/jwt-auth.guard';
import { Roles, RolesGuard } from '../auth/roles.guard';

const connectorSchema = z.object({
  channelType: z.enum([
    'web_chat',
    'telegram',
    'meta_capi',
    'instagram',
    'messenger',
    'shopee',
    'tokopedia',
    'email',
  ]),
  name: z.string().min(2).max(150),
  config: z.record(z.unknown()).default({}),
  isActive: z.boolean().default(true),
});

@Controller('omnichannel')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('owner', 'admin', 'supervisor')
export class OmnichannelController {
  constructor(
    private readonly databaseService: DatabaseService,
    private readonly auditLogService: AuditLogService,
  ) {}

  @Get()
  async list(@Req() req: AuthenticatedRequest) {
    return this.databaseService.runInTenantTransaction(req.tenantId!, async (tx) => {
      const rows = await tx
        .select()
        .from(omnichannelConnectors)
        .where(isNull(omnichannelConnectors.deletedAt))
        .orderBy(desc(omnichannelConnectors.createdAt));

      return rows.map((row) => ({
        ...row,
        config: this.maskSecrets(row.config),
      }));
    });
  }

  @Post()
  async create(@Req() req: AuthenticatedRequest, @Body() body: unknown) {
    const parsed = connectorSchema.safeParse(body);
    if (!parsed.success) {
      throw new BadRequestException(parsed.error.flatten());
    }

    const tenantId = req.tenantId!;
    const data = parsed.data;

    return this.databaseService.runInTenantTransaction(tenantId, async (tx) => {
      let linkedChannelId: string | null = null;
      const publicKey =
        data.channelType === 'web_chat'
          ? `wc_${randomBytes(10).toString('hex')}`
          : null;

      if (data.channelType === 'web_chat' || data.channelType === 'telegram') {
        const engineType = data.channelType === 'web_chat' ? 'WEB_CHAT' : 'TELEGRAM';
        const instanceName = `t_${tenantId.slice(0, 8)}_${data.channelType}_${Date.now().toString(36)}`;
        const numberKey = `nk_${randomBytes(8).toString('hex')}`;

        const [ch] = await tx
          .insert(waChannels)
          .values({
            tenantId,
            name: data.name.trim(),
            engineType,
            instanceName,
            numberKey,
            status: ChannelStatus.CONNECTED,
          })
          .returning({ id: waChannels.id });

        linkedChannelId = ch?.id ?? null;
      }

      const [created] = await tx
        .insert(omnichannelConnectors)
        .values({
          tenantId,
          channelType: data.channelType,
          name: data.name.trim(),
          channelId: linkedChannelId,
          publicKey,
          config: data.config,
          isActive: data.isActive,
        })
        .returning();

      return {
        ...created,
        config: this.maskSecrets(created.config),
      };
    });
  }

  @Patch(':id')
  async update(
    @Req() req: AuthenticatedRequest,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    const parsed = connectorSchema.partial().safeParse(body);
    if (!parsed.success) {
      throw new BadRequestException(parsed.error.flatten());
    }

    return this.databaseService.runInTenantTransaction(req.tenantId!, async (tx) => {
      const [existing] = await tx
        .select()
        .from(omnichannelConnectors)
        .where(eq(omnichannelConnectors.id, id))
        .limit(1);

      if (!existing) {
        throw new NotFoundException('Konektor saluran tidak ditemukan.');
      }

      const mergedConfig = parsed.data.config
        ? { ...(existing.config ?? {}), ...parsed.data.config }
        : existing.config;

      const [updated] = await tx
        .update(omnichannelConnectors)
        .set({
          name: parsed.data.name ?? existing.name,
          isActive: parsed.data.isActive ?? existing.isActive,
          config: mergedConfig,
          updatedAt: new Date(),
        })
        .where(eq(omnichannelConnectors.id, id))
        .returning();

      return {
        ...updated,
        config: this.maskSecrets(updated.config),
      };
    });
  }

  @Post(':id/test-telegram')
  async testTelegram(
    @Req() req: AuthenticatedRequest,
    @Param('id') id: string,
    @Body() body: { webhookBaseUrl?: string },
  ) {
    const row = await this.databaseService.runInTenantTransaction(req.tenantId!, async (tx) => {
      const [found] = await tx
        .select()
        .from(omnichannelConnectors)
        .where(eq(omnichannelConnectors.id, id))
        .limit(1);
      return found;
    });

    if (!row || row.channelType !== 'telegram') {
      throw new NotFoundException('Konektor Telegram tidak ditemukan.');
    }

    const botToken = String(row.config?.botToken ?? '').trim();
    if (!botToken) {
      throw new BadRequestException('Bot Token Telegram belum diisi.');
    }

    const meRes = await fetch(`https://api.telegram.org/bot${botToken}/getMe`);
    const meJson = (await meRes.json()) as {
      ok: boolean;
      result?: { username?: string; first_name?: string };
      description?: string;
    };

    if (!meJson.ok) {
      throw new BadRequestException(meJson.description || 'Token Telegram tidak valid.');
    }

    let webhookSet = false;
    if (body?.webhookBaseUrl?.trim()) {
      const cleanBase = body.webhookBaseUrl.trim().replace(/\/$/, '');
      const whUrl = `${cleanBase}/api/v1/webhooks/telegram/${row.id}`;
      const whRes = await fetch(
        `https://api.telegram.org/bot${botToken}/setWebhook?url=${encodeURIComponent(whUrl)}`,
      );
      const whJson = (await whRes.json()) as { ok: boolean };
      webhookSet = Boolean(whJson.ok);
    }

    return {
      ok: true,
      botUsername: meJson.result?.username,
      botName: meJson.result?.first_name,
      webhookSet,
    };
  }

  @Delete(':id')
  async remove(@Req() req: AuthenticatedRequest, @Param('id') id: string) {
    return this.databaseService.runInTenantTransaction(req.tenantId!, async (tx) => {
      const [deleted] = await tx
        .update(omnichannelConnectors)
        .set({
          deletedAt: new Date(),
          deletedBy: req.user?.sub ?? null,
          isActive: false,
          updatedAt: new Date(),
        })
        .where(and(eq(omnichannelConnectors.id, id), isNull(omnichannelConnectors.deletedAt)))
        .returning();

      if (!deleted) {
        throw new NotFoundException('Konektor saluran tidak ditemukan.');
      }

      if (deleted.channelId) {
        await tx
          .update(waChannels)
          .set({ status: ChannelStatus.DISCONNECTED, updatedAt: new Date() })
          .where(eq(waChannels.id, deleted.channelId));
      }

      await this.auditLogService.log(tx, {
        tenantId: req.tenantId!,
        actorUserId: req.user?.sub,
        actorEmail: req.user?.email,
        action: 'omnichannel_connector.deleted',
        targetType: 'omnichannel_connector',
        targetId: id,
        metadata: { name: deleted.name, channelType: deleted.channelType },
      });

      return { deleted: true };
    });
  }

  private maskSecrets(config: Record<string, unknown> | null): Record<string, unknown> {
    if (!config) return {};
    const copy = { ...config };
    for (const key of ['botToken', 'accessToken', 'appSecret', 'apiPassword']) {
      if (typeof copy[key] === 'string' && (copy[key] as string).length > 8) {
        const val = copy[key] as string;
        copy[key] = `${val.slice(0, 4)}••••${val.slice(-4)}`;
      }
    }
    return copy;
  }
}
