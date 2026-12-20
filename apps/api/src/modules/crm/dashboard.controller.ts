import { Controller, Get, Req, UseGuards } from '@nestjs/common';
import { desc, eq, isNull, sql } from 'drizzle-orm';
import { ChannelStatus } from '@crm/shared';
import { DatabaseService } from '../../database/database.service';
import {
  broadcastCampaigns,
  broadcastLogs,
  contacts,
  conversations,
  ctwaCampaigns,
  externalApiLogs,
  messages,
  salesDeals,
  tenants,
  waChannels,
  waFlows,
} from '../../database/schema';
import { type AuthenticatedRequest, JwtAuthGuard } from '../auth/jwt-auth.guard';
import { RedisService } from '../redis/redis.service';

@Controller('dashboard')
@UseGuards(JwtAuthGuard)
export class DashboardController {
  constructor(
    private readonly databaseService: DatabaseService,
    private readonly redisService: RedisService,
  ) {}

  @Get('summary')
  async getSummary(@Req() req: AuthenticatedRequest) {
    const tenantId = req.tenantId!;

    return this.databaseService.runInTenantTransaction(tenantId, async (tx) => {
      const channels = await tx
        .select({
          id: waChannels.id,
          name: waChannels.name,
          phoneNumber: waChannels.phoneNumber,
          engineType: waChannels.engineType,
          status: waChannels.status,
          numberKey: waChannels.numberKey,
        })
        .from(waChannels)
        .where(isNull(waChannels.deletedAt));

      const connectedChannels = channels.filter(
        (c) => c.status === ChannelStatus.CONNECTED,
      ).length;

      const [contactStats] = await tx
        .select({ count: sql<number>`count(*)::int` })
        .from(contacts);

      const [campaignStats] = await tx
        .select({ count: sql<number>`count(*)::int` })
        .from(broadcastCampaigns);

      const [messageStats] = await tx
        .select({ count: sql<number>`count(*)::int` })
        .from(messages);

      const [externalStats] = await tx
        .select({ count: sql<number>`count(*)::int` })
        .from(externalApiLogs);

      const [ctaStats] = await tx
        .select({
          totalSent: sql<number>`count(*) filter (where status in ('sent', 'delivered', 'read', 'replied', 'cta_clicked'))::int`,
          totalClicked: sql<number>`count(*) filter (where status = 'cta_clicked')::int`,
        })
        .from(broadcastLogs);

      const recentBroadcasts = await tx
        .select({
          id: broadcastCampaigns.id,
          name: broadcastCampaigns.name,
          status: broadcastCampaigns.status,
          totalTargets: broadcastCampaigns.totalTargets,
          sentCount: broadcastCampaigns.sentCount,
          failedCount: broadcastCampaigns.failedCount,
          createdAt: broadcastCampaigns.createdAt,
        })
        .from(broadcastCampaigns)
        .orderBy(desc(broadcastCampaigns.createdAt))
        .limit(5);

      const [convStats] = await tx
        .select({
          total: sql<number>`count(*)::int`,
          handover: sql<number>`count(*) filter (where active_handler = 'human')::int`,
          openTickets: sql<number>`count(*) filter (where ticket_status != 'resolved')::int`,
          resolvedTickets: sql<number>`count(*) filter (where ticket_status = 'resolved')::int`,
        })
        .from(conversations);

      const [dealStats] = await tx
        .select({
          totalValue: sql<number>`coalesce(sum(value_amount), 0)::int`,
          wonCount: sql<number>`count(*) filter (where stage = 'won')::int`,
        })
        .from(salesDeals);

      const [ctwaStats] = await tx
        .select({
          totalCampaigns: sql<number>`count(*)::int`,
          totalClicks: sql<number>`coalesce(sum(clicks_count), 0)::int`,
          totalLeads: sql<number>`coalesce(sum(leads_count), 0)::int`,
        })
        .from(ctwaCampaigns);

      const [flowStats] = await tx
        .select({
          totalFlows: sql<number>`count(*)::int`,
          totalSubmissions: sql<number>`coalesce(sum(submissions_count), 0)::int`,
        })
        .from(waFlows);

      const totalConvs = convStats?.total ?? 0;
      const handoverConvs = convStats?.handover ?? 0;
      const aiHandledConvs = Math.max(0, totalConvs - handoverConvs);

      return {
        kpis: {
          totalChannels: channels.length,
          connectedChannels,
          totalContacts: contactStats?.count ?? 0,
          totalCampaigns: campaignStats?.count ?? 0,
          totalMessagesSent: (messageStats?.count ?? 0) + (externalStats?.count ?? 0),
          ctaClickRate:
            (ctaStats?.totalSent ?? 0) > 0
              ? Math.round(((ctaStats?.totalClicked ?? 0) / ctaStats!.totalSent) * 100)
              : 0,
        },
        aiAnalytics: {
          totalConversations: totalConvs,
          aiHandledCount: aiHandledConvs,
          handoverCount: handoverConvs,
          aiResolutionRate:
            totalConvs > 0 ? Math.round((aiHandledConvs / totalConvs) * 100) : 100,
          openTickets: convStats?.openTickets ?? 0,
          resolvedTickets: convStats?.resolvedTickets ?? 0,
          pipelineTotalValue: dealStats?.totalValue ?? 0,
          wonDealsCount: dealStats?.wonCount ?? 0,
        },
        ctwaStats: {
          totalCampaigns: ctwaStats?.totalCampaigns ?? 0,
          totalClicks: ctwaStats?.totalClicks ?? 0,
          totalLeads: ctwaStats?.totalLeads ?? 0,
        },
        flowStats: {
          totalFlows: flowStats?.totalFlows ?? 0,
          totalSubmissions: flowStats?.totalSubmissions ?? 0,
        },
        channels,
        recentBroadcasts,
      };
    });
  }

  @Get('quota-usage')
  async getQuotaUsage(@Req() req: AuthenticatedRequest) {
    const tenantId = req.tenantId!;
    const [tenant] = await this.databaseService.db
      .select({ quotas: tenants.quotas })
      .from(tenants)
      .where(eq(tenants.id, tenantId))
      .limit(1);

    const quotas = tenant?.quotas;
    const startOfDay = new Date();
    startOfDay.setHours(0, 0, 0, 0);
    const startOfMonth = new Date();
    startOfMonth.setDate(1);
    startOfMonth.setHours(0, 0, 0, 0);

    const monthKey = new Date().toISOString().slice(0, 7);
    const aiTokensUsedRaw = await this.redisService.client.get(
      `ai_tokens:${tenantId}:${monthKey}`,
    );

    return this.databaseService.runInTenantTransaction(tenantId, async (tx) => {
      const [chCount] = await tx
        .select({ count: sql<number>`count(*)::int` })
        .from(waChannels)
        .where(isNull(waChannels.deletedAt));
      const [bcToday] = await tx
        .select({ count: sql<number>`count(*) filter (where created_at >= ${startOfDay})::int` })
        .from(broadcastLogs);
      const [extMonth] = await tx
        .select({ count: sql<number>`count(*) filter (where created_at >= ${startOfMonth})::int` })
        .from(externalApiLogs);

      return {
        items: [
          {
            key: 'maxChannels',
            label: 'Nomor WhatsApp & Saluran',
            used: chCount?.count ?? 0,
            limit: quotas?.maxChannels ?? 3,
          },
          {
            key: 'dailyBroadcastLimit',
            label: 'Broadcast Hari Ini',
            used: bcToday?.count ?? 0,
            limit: quotas?.dailyBroadcastLimit ?? 1000,
          },
          {
            key: 'monthlyAiTokens',
            label: 'Token AI Bulan Ini',
            used: Number(aiTokensUsedRaw ?? 0),
            limit: quotas?.monthlyAiTokens ?? 500000,
          },
          {
            key: 'monthlyExternalApiCalls',
            label: 'API Eksternal Bulan Ini',
            used: extMonth?.count ?? 0,
            limit: quotas?.monthlyExternalApiCalls ?? 5000,
          },
        ],
      };
    });
  }
}
