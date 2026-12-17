import { Controller, Get, Req, UseGuards } from '@nestjs/common';
import { desc, sql } from 'drizzle-orm';
import { ChannelStatus } from '@crm/shared';
import { DatabaseService } from '../../database/database.service';
import {
  broadcastCampaigns,
  broadcastLogs,
  contacts,
  externalApiLogs,
  messages,
  waChannels,
} from '../../database/schema';
import { type AuthenticatedRequest, JwtAuthGuard } from '../auth/jwt-auth.guard';

@Controller('dashboard')
@UseGuards(JwtAuthGuard)
export class DashboardController {
  constructor(private readonly databaseService: DatabaseService) {}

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
        .from(waChannels);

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
        channels,
        recentBroadcasts,
      };
    });
  }
}
