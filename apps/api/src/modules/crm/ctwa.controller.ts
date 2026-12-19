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
import { AuditLogService } from '../../database/audit-log.service';
import { DatabaseService } from '../../database/database.service';
import { contacts, ctwaCampaigns, ctwaEvents, waChannels, waFlows } from '../../database/schema';
import { type AuthenticatedRequest, JwtAuthGuard } from '../auth/jwt-auth.guard';
import { Roles, RolesGuard } from '../auth/roles.guard';

const ctwaCampaignSchema = z.object({
  name: z.string().min(2).max(150),
  platform: z
    .enum(['meta_ads', 'instagram_ads', 'tiktok_ads', 'google_ads', 'custom_link'])
    .default('meta_ads'),
  adCode: z
    .string()
    .min(3)
    .max(100)
    .regex(/^[a-zA-Z0-9_-]+$/, 'Kode iklan hanya boleh huruf, angka, _ dan -')
    .optional(),
  triggerKeyword: z.string().max(300).nullable().optional(),
  autoTag: z.string().min(1).max(80),
  channelId: z.string().uuid().nullable().optional(),
  flowId: z.string().uuid().nullable().optional(),
  defaultGreeting: z.string().max(2000).nullable().optional(),
  isActive: z.boolean().optional().default(true),
});

@Controller('ctwa')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('owner', 'admin', 'supervisor')
export class CtwaController {
  constructor(
    private readonly databaseService: DatabaseService,
    private readonly auditLogService: AuditLogService,
  ) {}

  @Get()
  async list(@Req() req: AuthenticatedRequest) {
    const tenantId = req.tenantId!;
    return this.databaseService.runInTenantTransaction(tenantId, async (tx) => {
      const campaigns = await tx
        .select({
          id: ctwaCampaigns.id,
          name: ctwaCampaigns.name,
          platform: ctwaCampaigns.platform,
          adCode: ctwaCampaigns.adCode,
          triggerKeyword: ctwaCampaigns.triggerKeyword,
          autoTag: ctwaCampaigns.autoTag,
          channelId: ctwaCampaigns.channelId,
          channelName: waChannels.name,
          channelPhone: waChannels.phoneNumber,
          flowId: ctwaCampaigns.flowId,
          flowName: waFlows.name,
          defaultGreeting: ctwaCampaigns.defaultGreeting,
          clicksCount: ctwaCampaigns.clicksCount,
          leadsCount: ctwaCampaigns.leadsCount,
          dealsCount: ctwaCampaigns.dealsCount,
          revenueAmount: ctwaCampaigns.revenueAmount,
          isActive: ctwaCampaigns.isActive,
          createdAt: ctwaCampaigns.createdAt,
        })
        .from(ctwaCampaigns)
        .leftJoin(waChannels, eq(ctwaCampaigns.channelId, waChannels.id))
        .leftJoin(waFlows, eq(ctwaCampaigns.flowId, waFlows.id))
        .orderBy(desc(ctwaCampaigns.createdAt));

      const totals = campaigns.reduce(
        (acc, c) => ({
          totalClicks: acc.totalClicks + c.clicksCount,
          totalLeads: acc.totalLeads + c.leadsCount,
          totalDeals: acc.totalDeals + c.dealsCount,
          totalRevenue: acc.totalRevenue + c.revenueAmount,
        }),
        { totalClicks: 0, totalLeads: 0, totalDeals: 0, totalRevenue: 0 },
      );

      return { campaigns, totals };
    });
  }

  @Post()
  async create(@Req() req: AuthenticatedRequest, @Body() body: unknown) {
    const parsed = ctwaCampaignSchema.safeParse(body);
    if (!parsed.success) {
      throw new BadRequestException(parsed.error.flatten());
    }

    const data = parsed.data;
    const adCode =
      data.adCode?.trim() ||
      `ad_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;

    return this.databaseService.runInTenantTransaction(req.tenantId!, async (tx) => {
      const [existing] = await tx
        .select({ id: ctwaCampaigns.id })
        .from(ctwaCampaigns)
        .where(eq(ctwaCampaigns.adCode, adCode))
        .limit(1);

      if (existing) {
        throw new BadRequestException('Kode iklan (adCode) sudah digunakan.');
      }

      const [created] = await tx
        .insert(ctwaCampaigns)
        .values({
          tenantId: req.tenantId!,
          name: data.name.trim(),
          platform: data.platform,
          adCode,
          triggerKeyword: data.triggerKeyword?.trim() || null,
          autoTag: data.autoTag.trim(),
          channelId: data.channelId || null,
          flowId: data.flowId || null,
          defaultGreeting: data.defaultGreeting?.trim() || null,
          isActive: data.isActive ?? true,
        })
        .returning();

      return created;
    });
  }

  @Patch(':id')
  async update(
    @Req() req: AuthenticatedRequest,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    const parsed = ctwaCampaignSchema.partial().safeParse(body);
    if (!parsed.success) {
      throw new BadRequestException(parsed.error.flatten());
    }

    return this.databaseService.runInTenantTransaction(req.tenantId!, async (tx) => {
      const [updated] = await tx
        .update(ctwaCampaigns)
        .set({
          ...parsed.data,
          updatedAt: new Date(),
        })
        .where(eq(ctwaCampaigns.id, id))
        .returning();

      if (!updated) {
        throw new NotFoundException('Kampanye iklan CTWA tidak ditemukan.');
      }
      return updated;
    });
  }

  @Delete(':id')
  async remove(@Req() req: AuthenticatedRequest, @Param('id') id: string) {
    return this.databaseService.runInTenantTransaction(req.tenantId!, async (tx) => {
      const deleted = await tx
        .update(ctwaCampaigns)
        .set({
          deletedAt: new Date(),
          deletedBy: req.user?.sub ?? null,
          isActive: false,
          updatedAt: new Date(),
        })
        .where(and(eq(ctwaCampaigns.id, id), isNull(ctwaCampaigns.deletedAt)))
        .returning({ id: ctwaCampaigns.id, name: ctwaCampaigns.name });

      if (!deleted.length) {
        throw new NotFoundException('Kampanye iklan CTWA tidak ditemukan.');
      }

      await this.auditLogService.log(tx, {
        tenantId: req.tenantId!,
        actorUserId: req.user?.sub,
        actorEmail: req.user?.email,
        action: 'ctwa_campaign.deleted',
        targetType: 'ctwa_campaign',
        targetId: id,
        metadata: { name: deleted[0].name },
      });

      return { deleted: true };
    });
  }

  @Get(':id/events')
  async events(@Req() req: AuthenticatedRequest, @Param('id') id: string) {
    return this.databaseService.runInTenantTransaction(req.tenantId!, async (tx) => {
      return tx
        .select({
          id: ctwaEvents.id,
          eventType: ctwaEvents.eventType,
          referralData: ctwaEvents.referralData,
          createdAt: ctwaEvents.createdAt,
          contactName: contacts.name,
          contactPhone: contacts.phone,
        })
        .from(ctwaEvents)
        .leftJoin(contacts, eq(ctwaEvents.contactId, contacts.id))
        .where(eq(ctwaEvents.ctwaCampaignId, id))
        .orderBy(desc(ctwaEvents.createdAt))
        .limit(50);
    });
  }
}
