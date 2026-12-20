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
} from '@nestjs/common';
import { and, asc, desc, eq, isNull, sql } from 'drizzle-orm';
import { z } from 'zod';
import { AuditLogService } from '../../database/audit-log.service';
import { DatabaseService } from '../../database/database.service';
import {
  contacts,
  ctwaCapiLogs,
  ctwaCampaigns,
  ctwaEvents,
  users,
  waChannels,
  waFlows,
} from '../../database/schema';
import { type AuthenticatedRequest, JwtAuthGuard } from '../auth/jwt-auth.guard';
import { Roles, RolesGuard } from '../auth/roles.guard';
import { CtwaCapiService, isCtwaMissingSchemaError } from './ctwa-capi.service';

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
  metaAdId: z.string().max(120).nullable().optional(),
  triggerKeyword: z.string().max(300).nullable().optional(),
  autoTag: z.string().min(1).max(80),
  channelId: z.string().uuid().nullable().optional(),
  flowId: z.string().uuid().nullable().optional(),
  defaultGreeting: z.string().max(2000).nullable().optional(),
  assignMode: z.enum(['none', 'specific_agent', 'round_robin']).optional().default('none'),
  assignedAgentId: z.string().uuid().nullable().optional(),
  assignedAgentIds: z.array(z.string().uuid()).optional().default([]),
  handoverToHuman: z.boolean().optional().default(false),
  capiAutoLead: z.boolean().optional().default(true),
  capiAutoPurchase: z.boolean().optional().default(true),
  capiLeadEventName: z.string().min(1).max(64).optional().default('LeadSubmitted'),
  isActive: z.boolean().optional().default(true),
});

const capiConfigSchema = z.object({
  datasetId: z.string().max(100).nullable().optional(),
  pageId: z.string().max(100).nullable().optional(),
  wabaId: z.string().max(100).nullable().optional(),
  graphApiVersion: z.string().max(16).optional(),
  accessToken: z.string().max(1000).optional(),
  appSecret: z.string().max(255).optional(),
  testEventCode: z.string().max(80).nullable().optional(),
  isEnabled: z.boolean().optional(),
});

const manualCapiEventSchema = z.object({
  campaignId: z.string().uuid().nullable().optional(),
  contactId: z.string().uuid().nullable().optional(),
  ctwaClid: z.string().min(3).max(255).optional(),
  eventName: z.string().min(2).max(64).default('Purchase'),
  valueAmount: z.number().nonnegative().nullable().optional(),
  currency: z.string().length(3).optional().default('IDR'),
});

@Controller('ctwa')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('owner', 'admin', 'supervisor')
export class CtwaController {
  constructor(
    private readonly databaseService: DatabaseService,
    private readonly auditLogService: AuditLogService,
    private readonly capiService: CtwaCapiService,
  ) {}

  @Get()
  async list(@Req() req: AuthenticatedRequest) {
    const tenantId = req.tenantId!;

    const loadExtended = async (extended: boolean) =>
      this.databaseService.runInTenantTransaction(tenantId, async (tx) => {
        const campaigns = extended
          ? await tx
              .select({
                id: ctwaCampaigns.id,
                name: ctwaCampaigns.name,
                platform: ctwaCampaigns.platform,
                adCode: ctwaCampaigns.adCode,
                metaAdId: ctwaCampaigns.metaAdId,
                triggerKeyword: ctwaCampaigns.triggerKeyword,
                autoTag: ctwaCampaigns.autoTag,
                channelId: ctwaCampaigns.channelId,
                channelName: waChannels.name,
                channelPhone: waChannels.phoneNumber,
                flowId: ctwaCampaigns.flowId,
                flowName: waFlows.name,
                defaultGreeting: ctwaCampaigns.defaultGreeting,
                assignMode: ctwaCampaigns.assignMode,
                assignedAgentId: ctwaCampaigns.assignedAgentId,
                assignedAgentIds: ctwaCampaigns.assignedAgentIds,
                handoverToHuman: ctwaCampaigns.handoverToHuman,
                capiAutoLead: ctwaCampaigns.capiAutoLead,
                capiAutoPurchase: ctwaCampaigns.capiAutoPurchase,
                capiLeadEventName: ctwaCampaigns.capiLeadEventName,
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
              .where(isNull(ctwaCampaigns.deletedAt))
              .orderBy(desc(ctwaCampaigns.createdAt))
          : await tx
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
              .where(isNull(ctwaCampaigns.deletedAt))
              .orderBy(desc(ctwaCampaigns.createdAt));

        const respondedByCampaign = new Map<string, number>();
        const capiSentByCampaign = new Map<string, number>();
        const capiFailedByCampaign = new Map<string, number>();

        if (extended) {
          const respRes = await tx.execute<{ campaign_id: string; responded_count: number }>(sql`
            SELECT cv.ctwa_campaign_id AS campaign_id, COUNT(DISTINCT cv.id)::int AS responded_count
            FROM conversations cv
            WHERE cv.ctwa_campaign_id IS NOT NULL
              AND EXISTS (
                SELECT 1 FROM messages m
                WHERE m.conversation_id = cv.id AND m.direction = 'outbound'
              )
            GROUP BY cv.ctwa_campaign_id
          `);
          for (const r of respRes.rows ?? []) {
            if (r.campaign_id) respondedByCampaign.set(r.campaign_id, Number(r.responded_count ?? 0));
          }

          const capiRes = await tx
            .select({
              campaignId: ctwaCapiLogs.ctwaCampaignId,
              sent: sql<number>`count(*) filter (where ${ctwaCapiLogs.status} = 'sent')::int`,
              failed: sql<number>`count(*) filter (where ${ctwaCapiLogs.status} in ('failed', 'token_expired'))::int`,
            })
            .from(ctwaCapiLogs)
            .where(sql`${ctwaCapiLogs.ctwaCampaignId} IS NOT NULL`)
            .groupBy(ctwaCapiLogs.ctwaCampaignId);

          for (const r of capiRes) {
            if (r.campaignId) {
              capiSentByCampaign.set(r.campaignId, Number(r.sent ?? 0));
              capiFailedByCampaign.set(r.campaignId, Number(r.failed ?? 0));
            }
          }
        }

        const enriched = campaigns.map((c) => {
          const respondedCount = respondedByCampaign.get(c.id) ?? 0;
          const responseRate =
            c.leadsCount > 0 ? Math.min(100, Math.round((respondedCount / c.leadsCount) * 100)) : 0;
          return {
            ...c,
            revenueAmount: Number(c.revenueAmount ?? 0),
            respondedCount,
            responseRate,
            capiSentCount: capiSentByCampaign.get(c.id) ?? 0,
            capiFailedCount: capiFailedByCampaign.get(c.id) ?? 0,
          };
        });

        const totals = enriched.reduce(
          (acc, c) => ({
            totalClicks: acc.totalClicks + c.clicksCount,
            totalLeads: acc.totalLeads + c.leadsCount,
            totalResponded: acc.totalResponded + c.respondedCount,
            totalDeals: acc.totalDeals + c.dealsCount,
            totalRevenue: acc.totalRevenue + Number(c.revenueAmount ?? 0),
          }),
          { totalClicks: 0, totalLeads: 0, totalResponded: 0, totalDeals: 0, totalRevenue: 0 },
        );

        const avgResponseRate =
          totals.totalLeads > 0
            ? Math.min(100, Math.round((totals.totalResponded / totals.totalLeads) * 100))
            : 0;

        return {
          campaigns: enriched,
          totals: {
            ...totals,
            avgResponseRate,
          },
        };
      });

    let payload: Awaited<ReturnType<typeof loadExtended>>;
    try {
      payload = await loadExtended(true);
    } catch (err) {
      if (isCtwaMissingSchemaError(err)) {
        payload = await loadExtended(false);
      } else {
        throw err;
      }
    }

    const capiCfg = await this.capiService.getConfigMasked(tenantId);
    const capiSummary = await this.capiService.getCapiSummaryCounts(tenantId);

    return {
      campaigns: payload.campaigns,
      totals: {
        ...payload.totals,
        capiSent: capiSummary.sent,
        capiFailed: capiSummary.failed,
      },
      capiStatus: {
        isEnabled: capiCfg.isEnabled,
        tokenStatus: capiCfg.tokenStatus,
        tokenLastError: capiCfg.tokenLastError,
      },
    };
  }

  // =========================================================================
  // STATIC ROUTES (MUST BE DECLARED BEFORE :id ROUTES)
  // =========================================================================

  @Get('agents')
  async listAgents(@Req() req: AuthenticatedRequest) {
    return this.databaseService.runInTenantTransaction(req.tenantId!, async (tx) =>
      tx
        .select({
          id: users.id,
          fullName: users.fullName,
          email: users.email,
          role: users.role,
        })
        .from(users)
        .where(and(eq(users.isActive, true), isNull(users.deletedAt)))
        .orderBy(asc(users.fullName)),
    );
  }

  @Get('capi-config')
  @Roles('owner', 'admin')
  async getCapiConfig(@Req() req: AuthenticatedRequest) {
    return this.capiService.getConfigMasked(req.tenantId!);
  }

  @Patch('capi-config')
  @Roles('owner', 'admin')
  async updateCapiConfig(@Req() req: AuthenticatedRequest, @Body() body: unknown) {
    const parsed = capiConfigSchema.safeParse(body);
    if (!parsed.success) {
      throw new BadRequestException(parsed.error.flatten());
    }
    return this.capiService.upsertConfig(req.tenantId!, parsed.data);
  }

  @Post('capi-config/verify')
  @Roles('owner', 'admin')
  async verifyCapiConfig(@Req() req: AuthenticatedRequest) {
    return this.capiService.verifyCredentials(req.tenantId!);
  }

  @Get('capi-logs')
  async getCapiLogs(
    @Req() req: AuthenticatedRequest,
    @Query('status') status?: string,
    @Query('limit') limit?: string,
  ) {
    return this.capiService.listLogs(req.tenantId!, Number(limit) || 50, status);
  }

  @Post('capi-logs/:logId/retry')
  @Roles('owner', 'admin', 'supervisor')
  async retryCapiLog(@Req() req: AuthenticatedRequest, @Param('logId') logId: string) {
    return this.capiService.retryLog(req.tenantId!, logId);
  }

  @Post('capi-events/manual')
  @Roles('owner', 'admin', 'supervisor')
  async sendManualCapiEvent(@Req() req: AuthenticatedRequest, @Body() body: unknown) {
    const parsed = manualCapiEventSchema.safeParse(body);
    if (!parsed.success) {
      throw new BadRequestException(parsed.error.flatten());
    }
    const tenantId = req.tenantId!;
    let clid = parsed.data.ctwaClid?.trim() || '';

    if (!clid && parsed.data.contactId) {
      const [c] = await this.databaseService.runInTenantTransaction(tenantId, async (tx) =>
        tx
          .select({
            lastTouch: contacts.lastTouchAttribution,
            firstTouch: contacts.firstTouchAttribution,
          })
          .from(contacts)
          .where(eq(contacts.id, parsed.data.contactId!))
          .limit(1),
      );
      const attr =
        (c?.lastTouch as { ctwaClid?: string | null } | null) ??
        (c?.firstTouch as { ctwaClid?: string | null } | null);
      clid = attr?.ctwaClid?.trim() || '';
    }

    if (!clid) {
      throw new BadRequestException(
        'ctwa_clid tidak ditemukan. Masukkan ctwa_clid secara manual atau pilih kontak dari klik iklan Meta.',
      );
    }

    const res = await this.capiService.enqueueConversionEvent({
      tenantId,
      ctwaCampaignId: parsed.data.campaignId ?? null,
      contactId: parsed.data.contactId ?? null,
      ctwaClid: clid,
      eventName: parsed.data.eventName,
      valueAmount: parsed.data.valueAmount ?? null,
      currency: parsed.data.currency || 'IDR',
    });

    if (!res.enqueued) {
      throw new BadRequestException(
        res.reason === 'capi_not_configured'
          ? 'Meta CAPI belum diaktifkan atau Dataset ID / Access Token belum diisi.'
          : res.reason === 'token_expired'
            ? 'Meta Access Token kedaluwarsa. Perbarui token terlebih dahulu di tab Pengaturan Meta CAPI.'
            : 'Event gagal dimasukkan ke antrean pengiriman Meta CAPI.',
      );
    }

    return { ok: true, logId: res.logId };
  }

  // =========================================================================
  // CAMPAIGN CRUD & EVENTS
  // =========================================================================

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
          metaAdId: data.metaAdId?.trim() || null,
          triggerKeyword: data.triggerKeyword?.trim() || null,
          autoTag: data.autoTag.trim(),
          channelId: data.channelId || null,
          flowId: data.flowId || null,
          defaultGreeting: data.defaultGreeting?.trim() || null,
          assignMode: data.assignMode ?? 'none',
          assignedAgentId: data.assignedAgentId || null,
          assignedAgentIds: data.assignedAgentIds ?? [],
          handoverToHuman: data.handoverToHuman ?? false,
          capiAutoLead: data.capiAutoLead ?? true,
          capiAutoPurchase: data.capiAutoPurchase ?? true,
          capiLeadEventName: data.capiLeadEventName?.trim() || 'LeadSubmitted',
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
          ...(parsed.data.metaAdId !== undefined
            ? { metaAdId: parsed.data.metaAdId?.trim() || null }
            : {}),
          updatedAt: new Date(),
        })
        .where(and(eq(ctwaCampaigns.id, id), isNull(ctwaCampaigns.deletedAt)))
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
    const runEvents = async (extended: boolean) =>
      this.databaseService.runInTenantTransaction(req.tenantId!, async (tx) =>
        extended
          ? tx
              .select({
                id: ctwaEvents.id,
                eventType: ctwaEvents.eventType,
                ctwaClid: ctwaEvents.ctwaClid,
                sourceId: ctwaEvents.sourceId,
                mediaType: ctwaEvents.mediaType,
                valueAmount: ctwaEvents.valueAmount,
                currency: ctwaEvents.currency,
                referralData: ctwaEvents.referralData,
                createdAt: ctwaEvents.createdAt,
                contactId: ctwaEvents.contactId,
                contactName: contacts.name,
                contactPhone: contacts.phone,
              })
              .from(ctwaEvents)
              .leftJoin(contacts, eq(ctwaEvents.contactId, contacts.id))
              .where(eq(ctwaEvents.ctwaCampaignId, id))
              .orderBy(desc(ctwaEvents.createdAt))
              .limit(100)
          : tx
              .select({
                id: ctwaEvents.id,
                eventType: ctwaEvents.eventType,
                referralData: ctwaEvents.referralData,
                createdAt: ctwaEvents.createdAt,
                contactId: ctwaEvents.contactId,
                contactName: contacts.name,
                contactPhone: contacts.phone,
              })
              .from(ctwaEvents)
              .leftJoin(contacts, eq(ctwaEvents.contactId, contacts.id))
              .where(eq(ctwaEvents.ctwaCampaignId, id))
              .orderBy(desc(ctwaEvents.createdAt))
              .limit(100),
      );

    try {
      return await runEvents(true);
    } catch (err) {
      if (isCtwaMissingSchemaError(err)) {
        return runEvents(false);
      }
      throw err;
    }
  }
}
