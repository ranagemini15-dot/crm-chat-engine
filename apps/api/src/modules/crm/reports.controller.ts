import { Controller, Get, Query, Req, UseGuards } from '@nestjs/common';
import { sql } from 'drizzle-orm';
import { DatabaseService } from '../../database/database.service';
import {
  broadcastCampaigns,
  broadcastLogs,
  conversations,
  ctwaCampaigns,
  messages,
  salesDeals,
  users,
  waChannels,
  waFlows,
} from '../../database/schema';
import { type AuthenticatedRequest, JwtAuthGuard } from '../auth/jwt-auth.guard';

@Controller('reports')
@UseGuards(JwtAuthGuard)
export class ReportsController {
  constructor(private readonly databaseService: DatabaseService) {}

  @Get('overview')
  async getOverview(
    @Req() req: AuthenticatedRequest,
    @Query('days') daysParam?: string,
  ) {
    const tenantId = req.tenantId!;
    const days = Math.min(90, Math.max(7, Number(daysParam) || 30));
    const since = new Date(Date.now() - days * 24 * 60 * 60 * 1000);

    return this.databaseService.runInTenantTransaction(tenantId, async (tx) => {
      const [msgSummary] = await tx
        .select({
          inboundCount: sql<number>`count(*) filter (where direction = 'inbound' and created_at >= ${since})::int`,
          outboundCount: sql<number>`count(*) filter (where direction = 'outbound' and created_at >= ${since})::int`,
          aiReplyCount: sql<number>`count(*) filter (where direction = 'outbound' and sender_type like 'bot_%' and created_at >= ${since})::int`,
          humanReplyCount: sql<number>`count(*) filter (where direction = 'outbound' and sender_type = 'human' and created_at >= ${since})::int`,
        })
        .from(messages);

      const dailyRes = await tx.execute<{
        day: string;
        inbound: number;
        outbound: number;
      }>(sql`
        SELECT
          to_char(created_at AT TIME ZONE 'Asia/Jakarta', 'YYYY-MM-DD') AS day,
          count(*) filter (where direction = 'inbound')::int AS inbound,
          count(*) filter (where direction = 'outbound')::int AS outbound
        FROM messages
        WHERE created_at >= ${since}
        GROUP BY 1
        ORDER BY 1 ASC
      `);

      // First response time SLA (first inbound -> first outbound per conversation)
      const slaRes = await tx.execute<{
        avg_first_response_minutes: number | null;
        within_15m_count: number;
        total_measured: number;
      }>(sql`
        WITH conv_times AS (
          SELECT
            conversation_id,
            min(created_at) filter (where direction = 'inbound') AS first_in,
            min(created_at) filter (where direction = 'outbound') AS first_out
          FROM messages
          WHERE created_at >= ${since}
          GROUP BY conversation_id
        ),
        diffs AS (
          SELECT
            EXTRACT(EPOCH FROM (first_out - first_in)) / 60.0 AS mins
          FROM conv_times
          WHERE first_in IS NOT NULL AND first_out IS NOT NULL AND first_out >= first_in
        )
        SELECT
          round(avg(mins)::numeric, 1)::float AS avg_first_response_minutes,
          count(*) filter (where mins <= 15)::int AS within_15m_count,
          count(*)::int AS total_measured
        FROM diffs
      `);

      const [ticketStats] = await tx
        .select({
          totalConversations: sql<number>`count(*)::int`,
          openTickets: sql<number>`count(*) filter (where ticket_status = 'open')::int`,
          resolvedTickets: sql<number>`count(*) filter (where ticket_status = 'resolved')::int`,
          escalatedHandover: sql<number>`count(*) filter (where active_handler = 'human')::int`,
        })
        .from(conversations);

      const agentRows = await tx.execute<{
        id: string;
        full_name: string;
        role: string;
        assigned_count: number;
        resolved_count: number;
      }>(sql`
        SELECT
          u.id,
          u.full_name,
          u.role,
          count(c.id)::int AS assigned_count,
          count(c.id) filter (where c.ticket_status = 'resolved')::int AS resolved_count
        FROM users u
        LEFT JOIN conversations c ON c.assigned_agent_id = u.id
        GROUP BY u.id, u.full_name, u.role
        ORDER BY resolved_count DESC, assigned_count DESC
      `);

      const channelBreakdown = await tx.execute<{
        engine_type: string;
        channels_count: number;
        messages_count: number;
      }>(sql`
        SELECT
          wc.engine_type,
          count(DISTINCT wc.id)::int AS channels_count,
          count(m.id)::int AS messages_count
        FROM wa_channels wc
        LEFT JOIN messages m ON m.channel_id = wc.id AND m.created_at >= ${since}
        GROUP BY wc.engine_type
      `);

      const [broadcastStats] = await tx
        .select({
          campaigns: sql<number>`count(*)::int`,
          totalSent: sql<number>`coalesce(sum(sent_count), 0)::int`,
          totalFailed: sql<number>`coalesce(sum(failed_count), 0)::int`,
        })
        .from(broadcastCampaigns);

      const [ctaStats] = await tx
        .select({
          clicks: sql<number>`count(*) filter (where status = 'cta_clicked')::int`,
        })
        .from(broadcastLogs);

      const [ctwaStats] = await tx
        .select({
          clicks: sql<number>`coalesce(sum(clicks_count), 0)::int`,
          leads: sql<number>`coalesce(sum(leads_count), 0)::int`,
        })
        .from(ctwaCampaigns);

      const [flowStats] = await tx
        .select({
          submissions: sql<number>`coalesce(sum(submissions_count), 0)::int`,
        })
        .from(waFlows);

      const [dealStats] = await tx
        .select({
          totalDeals: sql<number>`count(*)::int`,
          wonDeals: sql<number>`count(*) filter (where stage = 'won')::int`,
          wonValue: sql<number>`coalesce(sum(value_amount) filter (where stage = 'won'), 0)::int`,
        })
        .from(salesDeals);

      const slaRow = slaRes.rows[0];
      const totalMeasured = slaRow?.total_measured ?? 0;
      const slaCompliancePct =
        totalMeasured > 0
          ? Math.round(((slaRow?.within_15m_count ?? 0) / totalMeasured) * 100)
          : 100;

      // Unused table imports prevention check
      void users;
      void waChannels;

      return {
        periodDays: days,
        messages: {
          inbound: msgSummary?.inboundCount ?? 0,
          outbound: msgSummary?.outboundCount ?? 0,
          aiReplies: msgSummary?.aiReplyCount ?? 0,
          humanReplies: msgSummary?.humanReplyCount ?? 0,
        },
        sla: {
          avgFirstResponseMinutes: slaRow?.avg_first_response_minutes ?? 0,
          slaTargetMinutes: 15,
          slaCompliancePct,
          totalMeasured,
          openTickets: ticketStats?.openTickets ?? 0,
          resolvedTickets: ticketStats?.resolvedTickets ?? 0,
          escalatedHandover: ticketStats?.escalatedHandover ?? 0,
        },
        dailySeries: dailyRes.rows,
        agentScorecard: agentRows.rows.map((r) => ({
          id: r.id,
          fullName: r.full_name,
          role: r.role,
          assignedCount: r.assigned_count,
          resolvedCount: r.resolved_count,
          resolutionRate:
            r.assigned_count > 0 ? Math.round((r.resolved_count / r.assigned_count) * 100) : 0,
        })),
        channelBreakdown: channelBreakdown.rows,
        funnel: {
          broadcastCampaigns: broadcastStats?.campaigns ?? 0,
          broadcastSent: broadcastStats?.totalSent ?? 0,
          broadcastFailed: broadcastStats?.totalFailed ?? 0,
          ctaClicks: ctaStats?.clicks ?? 0,
          ctwaClicks: ctwaStats?.clicks ?? 0,
          ctwaLeads: ctwaStats?.leads ?? 0,
          flowSubmissions: flowStats?.submissions ?? 0,
          totalDeals: dealStats?.totalDeals ?? 0,
          wonDeals: dealStats?.wonDeals ?? 0,
          wonValue: dealStats?.wonValue ?? 0,
        },
      };
    });
  }
}
