import * as fs from 'node:fs';
import * as path from 'node:path';
import { Injectable, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Cron, CronExpression } from '@nestjs/schedule';
import { Worker } from 'bullmq';
import { eq, sql } from 'drizzle-orm';
import { PinoLogger } from 'nestjs-pino';
import * as XLSX from 'xlsx';
import { calculateBusinessSeconds, QUEUE_REPORTS_ANALYTICS } from '@crm/shared';
import { DatabaseService } from '../../database/database.service';
import { reportExportJobs, tenants, users } from '../../database/schema';
import { RedisService } from '../redis/redis.service';
import {
  buildExecutivePdfBuffer,
  escapeCsvCell,
  REPORT_EXPORTS_DIR,
  ReportsService,
  type ReportQueryInput,
  type ReportsQueueJobPayload,
} from './reports.service';

const EXPORT_EXPIRY_HOURS = 24;

function isMissingReportsSchemaError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err);
  return (
    msg.includes('analytics_daily_summary') ||
    msg.includes('analytics_hourly_summary') ||
    msg.includes('report_export_jobs') ||
    msg.includes('sla_computed_at')
  );
}

@Injectable()
export class ReportsWorker implements OnModuleInit, OnModuleDestroy {
  private worker?: Worker<ReportsQueueJobPayload>;

  constructor(
    private readonly configService: ConfigService,
    private readonly databaseService: DatabaseService,
    private readonly reportsService: ReportsService,
    private readonly redisService: RedisService,
    private readonly logger: PinoLogger,
  ) {
    this.logger.setContext(ReportsWorker.name);
    fs.mkdirSync(REPORT_EXPORTS_DIR, { recursive: true });
  }

  onModuleInit(): void {
    this.worker = new Worker<ReportsQueueJobPayload>(
      QUEUE_REPORTS_ANALYTICS,
      async (job) => {
        const data = job.data;
        if (data.jobType === 'rollup-tenant') {
          await this.reportsService.rollupTenantAnalytics(
            data.tenantId,
            data.dates,
            data.backfillPendingSla ?? true,
          );
          return;
        }
        if (data.jobType === 'recompute-conversation-sla') {
          const slaConfig = await this.reportsService.loadTenantSlaConfig(data.tenantId);
          await this.databaseService.runInTenantTransaction(data.tenantId, async (tx) => {
            await this.reportsService.computeAndPersistConversationSla(
              tx,
              data.tenantId,
              data.conversationId,
              slaConfig,
            );
          });
          return;
        }
        if (data.jobType === 'export-report') {
          await this.processExportJob(data.tenantId, data.jobId);
        }
      },
      {
        connection: {
          host: this.configService.get<string>('REDIS_HOST', 'localhost'),
          port: Number(this.configService.get<string>('REDIS_PORT', '6379')),
          db: Number(this.configService.get<string>('REDIS_BULLMQ_DB', '0')),
          ...(this.configService.get<string>('REDIS_PASSWORD')
            ? { password: this.configService.get<string>('REDIS_PASSWORD') }
            : {}),
        },
        concurrency: 2,
        lockDuration: 300_000,
      },
    );
  }

  private async processExportJob(tenantId: string, jobId: string): Promise<void> {
    const jobRow = await this.databaseService.runInTenantTransaction(tenantId, async (tx) => {
      const [row] = await tx
        .select()
        .from(reportExportJobs)
        .where(eq(reportExportJobs.id, jobId))
        .limit(1);
      if (row) {
        await tx
          .update(reportExportJobs)
          .set({ status: 'processing', startedAt: new Date(), updatedAt: new Date() })
          .where(eq(reportExportJobs.id, jobId));
      }
      return row;
    });

    if (!jobRow) return;

    try {
      // Reconstruct minimal user context for strict RBAC scoping inside background export
      let userRole = jobRow.roleScope === 'self' ? 'agent' : jobRow.roleScope === 'team' ? 'supervisor' : 'admin';
      let userEmail = 'export@system';
      if (jobRow.requestedBy) {
        const [u] = await this.databaseService.runInTenantTransaction(tenantId, async (tx) =>
          tx
            .select({ role: users.role, email: users.email })
            .from(users)
            .where(eq(users.id, jobRow.requestedBy!))
            .limit(1),
        );
        if (u) {
          userRole = u.role;
          userEmail = u.email;
        }
      }

      const syntheticUser = {
        sub: jobRow.requestedBy ?? '',
        tenantId,
        email: userEmail,
        role: userRole,
      };

      const filters = (jobRow.filters ?? {}) as ReportQueryInput;
      const overview = await this.reportsService.getOverview(tenantId, syntheticUser, filters);
      const slaConfig = await this.reportsService.loadTenantSlaConfig(tenantId);
      const range = this.reportsService.resolveDateRange(filters, slaConfig.timezone);

      fs.mkdirSync(REPORT_EXPORTS_DIR, { recursive: true });
      const safeFile = `${jobId}.${jobRow.format}`;
      const fullPath = path.resolve(REPORT_EXPORTS_DIR, safeFile);
      let rowCount = 0;

      if (jobRow.format === 'csv') {
        const stream = fs.createWriteStream(fullPath, { encoding: 'utf8' });
        stream.write('\uFEFF');
        const writeLine = (cols: unknown[]) => {
          stream.write(`${cols.map(escapeCsvCell).join(',')}\r\n`);
          rowCount++;
        };

        if (jobRow.reportType === 'sla_tickets') {
          writeLine([
            'ID Percakapan',
            'Tanggal Masuk',
            'Channel WA',
            'Pelanggan',
            'Nomor WA',
            'Agen',
            'Status Tiket',
            'Bot FRT (Detik)',
            'Human FRT (Menit Kerja)',
            'ART (Menit Kerja)',
            'Resolution Time (Menit Kerja)',
            'Status SLA',
            'CSAT',
          ]);

          const access = await this.reportsService.resolveAccessScope(tenantId, syntheticUser);
          let cursorTs: string | null = null;
          let cursorId: string | null = null;
          const batchSize = 500;
          while (true) {
            const batch = await this.databaseService.runInTenantTransaction(tenantId, async (tx) => {
              const agentFilter =
                access.allowedAgentIds !== null
                  ? sql`AND c.assigned_agent_id = ANY(ARRAY[${sql.join(
                      access.allowedAgentIds.length > 0
                        ? access.allowedAgentIds.map((id) => sql`${id}::uuid`)
                        : [sql`'00000000-0000-0000-0000-000000000000'::uuid`],
                      sql`, `,
                    )}]::uuid[])`
                  : sql``;

              return tx.execute<{
                id: string;
                created_at: Date;
                first_inbound_at: Date | null;
                first_human_reply_at: Date | null;
                handover_at: Date | null;
                frt_business_seconds: number | null;
                bot_frt_seconds: number | null;
                art_business_seconds: number | null;
                resolution_business_seconds: number | null;
                sla_breached: boolean | null;
                ticket_status: string;
                csat_score: number | null;
                contact_name: string | null;
                contact_phone: string | null;
                channel_name: string | null;
                agent_name: string | null;
              }>(sql`
                SELECT
                  c.id, c.created_at, c.first_inbound_at, c.first_human_reply_at, c.handover_at,
                  c.frt_business_seconds, c.bot_frt_seconds, c.art_business_seconds,
                  c.resolution_business_seconds, c.sla_breached, c.ticket_status, c.csat_score,
                  ct.name AS contact_name, ct.phone AS contact_phone,
                  wc.name AS channel_name, u.full_name AS agent_name
                FROM conversations c
                LEFT JOIN contacts ct ON ct.id = c.contact_id
                LEFT JOIN wa_channels wc ON wc.id = c.channel_id
                LEFT JOIN users u ON u.id = c.assigned_agent_id
                WHERE c.created_at >= ${range.fromUtc} AND c.created_at < ${range.toUtcExclusive}
                  ${agentFilter}
                  ${cursorTs && cursorId ? sql`AND (c.created_at, c.id) < (${cursorTs}::timestamptz, ${cursorId}::uuid)` : sql``}
                ORDER BY c.created_at DESC, c.id DESC
                LIMIT ${batchSize}
              `).then((r) => r.rows);
            });
            if (batch.length === 0) break;
            for (const r of batch) {
              let frtSec = r.frt_business_seconds;
              if (frtSec === null && r.first_human_reply_at) {
                const origin = r.handover_at ?? r.first_inbound_at ?? r.created_at;
                frtSec = calculateBusinessSeconds(new Date(origin), new Date(r.first_human_reply_at), slaConfig);
              }
              const breached =
                r.sla_breached !== null
                  ? r.sla_breached
                  : frtSec !== null
                    ? frtSec > slaConfig.frtTargetMinutes * 60
                    : null;
              writeLine([
                r.id,
                new Date(r.created_at).toISOString(),
                r.channel_name ?? '-',
                r.contact_name ?? '-',
                r.contact_phone ?? '-',
                r.agent_name ?? 'Belum Ditugaskan',
                r.ticket_status,
                r.bot_frt_seconds ?? '',
                frtSec !== null ? Math.round((frtSec / 60) * 10) / 10 : '',
                r.art_business_seconds !== null ? Math.round((r.art_business_seconds / 60) * 10) / 10 : '',
                r.resolution_business_seconds !== null ? Math.round((r.resolution_business_seconds / 60) * 10) / 10 : '',
                breached === null ? 'Belum Terukur' : breached ? 'Melanggar SLA' : 'Patuh SLA',
                r.csat_score ?? '',
              ]);
            }
            if (batch.length < batchSize) break;
            const last = batch[batch.length - 1];
            cursorTs = new Date(last.created_at).toISOString();
            cursorId = last.id;
          }
        } else {
          writeLine(['Metrik', 'Nilai']);
          writeLine(['Periode', `${overview.dateRange.from} s/d ${overview.dateRange.to}`]);
          writeLine(['Mode SLA', overview.businessHoursMeta.mode]);
          writeLine(['Human FRT Rata-rata (Menit)', overview.slaDetailed.avgHumanFrtMinutes]);
          writeLine(['ART Rata-rata (Menit)', overview.slaDetailed.avgArtMinutes]);
          writeLine(['Resolution Rata-rata (Menit)', overview.slaDetailed.avgResolutionMinutes]);
          writeLine(['Kepatuhan SLA (%)', overview.slaDetailed.slaCompliancePct]);
          writeLine(['Breach Rate (%)', overview.slaDetailed.slaBreachRatePct]);
          writeLine(['AI Deflection Rate (%)', overview.slaDetailed.aiDeflectionRatePct]);
          writeLine(['Pesan Masuk', overview.messages.inbound]);
          writeLine(['Pesan Keluar', overview.messages.outbound]);
        }

        await new Promise<void>((resolve, reject) => {
          stream.end(() => resolve());
          stream.on('error', reject);
        });
      } else if (jobRow.format === 'xlsx') {
        const wb = XLSX.utils.book_new();

        const summaryRows = [
          { Metrik: 'Periode Laporan', Nilai: `${overview.dateRange.from} s/d ${overview.dateRange.to} (${overview.dateRange.days} hari)` },
          { Metrik: 'Zona Waktu', Nilai: overview.dateRange.timezone },
          { Metrik: 'Mode Jam Kerja SLA', Nilai: overview.businessHoursMeta.mode === 'business_hours' ? 'Jam Operasional' : '24/7 Non-Stop' },
          { Metrik: 'Jadwal Kerja', Nilai: overview.businessHoursMeta.scheduleSummary },
          { Metrik: 'Target FRT (Menit)', Nilai: overview.businessHoursMeta.frtTargetMinutes },
          { Metrik: 'Human FRT Rata-Rata (Menit Kerja)', Nilai: overview.slaDetailed.avgHumanFrtMinutes },
          { Metrik: 'Bot FRT Rata-Rata (Detik)', Nilai: overview.slaDetailed.avgBotFrtSeconds },
          { Metrik: 'ART Rata-Rata (Menit Kerja)', Nilai: overview.slaDetailed.avgArtMinutes },
          { Metrik: 'Resolution Time Rata-Rata (Menit Kerja)', Nilai: overview.slaDetailed.avgResolutionMinutes },
          { Metrik: 'Kepatuhan SLA (%)', Nilai: overview.slaDetailed.slaCompliancePct },
          { Metrik: 'Jumlah Pelanggaran SLA', Nilai: overview.slaDetailed.slaBreachCount },
          { Metrik: 'SLA Breach Rate (%)', Nilai: overview.slaDetailed.slaBreachRatePct },
          { Metrik: 'AI Deflection Rate (%)', Nilai: overview.slaDetailed.aiDeflectionRatePct },
          { Metrik: 'CSAT Rata-Rata (1-5)', Nilai: overview.slaDetailed.csatAvg },
          { Metrik: 'Pesan Masuk', Nilai: overview.messages.inbound },
          { Metrik: 'Pesan Keluar', Nilai: overview.messages.outbound },
          { Metrik: 'Balasan AI Bot', Nilai: overview.messages.aiReplies },
          { Metrik: 'Balasan Agen Manusia', Nilai: overview.messages.humanReplies },
          { Metrik: 'Tiket Terbuka', Nilai: overview.sla.openTickets },
          { Metrik: 'Tiket Selesai', Nilai: overview.sla.resolvedTickets },
        ];
        XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(summaryRows), 'Ringkasan & SLA');
        rowCount += summaryRows.length;

        const agentRows = overview.agentScorecard.map((a) => ({
          'Nama Agen': a.fullName,
          Peran: a.role,
          Supervisor: a.supervisorName ?? '-',
          Status: a.onlineStatus === 'online' ? 'Online' : 'Offline',
          Ditangani: a.assignedCount,
          Selesai: a.resolvedCount,
          Aktif: a.openCount,
          'Rasio Resolusi (%)': a.resolutionRate,
          'FRT (Menit)': a.avgHumanFrtMinutes,
          'ART (Menit)': a.avgArtMinutes,
          'Resolution (Menit)': a.avgResolutionMinutes,
          'SLA Compliance (%)': a.slaCompliancePct,
          'Breach Count': a.slaBreachCount,
          'Breach Rate (%)': a.slaBreachRatePct,
          'CSAT Avg': a.csatAvg,
          'Jumlah Ulasan': a.csatCount,
          'Total Balasan': a.messagesSentCount,
        }));
        XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(agentRows), 'Agent Scorecard');
        rowCount += agentRows.length;

        const dailyRows = overview.dailySeries.map((d) => ({
          Tanggal: d.day,
          'Pesan Masuk': d.inbound,
          'Pesan Keluar': d.outbound,
          Total: d.inbound + d.outbound,
        }));
        XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(dailyRows), 'Tren Harian');
        rowCount += dailyRows.length;

        if (overview.accessScope.canViewBusiness) {
          const funnelRows = [
            { Metrik: 'Klik Iklan CTWA', Nilai: overview.commerceFunnel.ctwaClicks },
            { Metrik: 'Lead CTWA', Nilai: overview.commerceFunnel.ctwaLeads },
            { Metrik: 'Percakapan CTWA', Nilai: overview.commerceFunnel.ctwaConversations },
            { Metrik: 'Total Order Commerce', Nilai: overview.commerceFunnel.commerceOrdersCount },
            { Metrik: 'Order Terbayar', Nilai: overview.commerceFunnel.commercePaidOrdersCount },
            { Metrik: 'Omzet Commerce (Rp)', Nilai: overview.commerceFunnel.commerceRevenue },
            { Metrik: 'AOV (Rp)', Nilai: overview.commerceFunnel.averageOrderValue },
            { Metrik: 'Order Tersinkron SYSPRO', Nilai: overview.commerceFunnel.sysproSyncedOrdersCount },
            { Metrik: 'Omzet SYSPRO (Rp)', Nilai: overview.commerceFunnel.sysproSyncedRevenue },
            { Metrik: 'Deal Menang', Nilai: overview.funnel.wonDeals },
            { Metrik: 'Nilai Deal Menang (Rp)', Nilai: overview.funnel.wonValue },
            { Metrik: 'Broadcast Terkirim', Nilai: overview.broadcastPerformance.totalSent },
            { Metrik: 'Broadcast Gagal', Nilai: overview.broadcastPerformance.totalFailed },
            { Metrik: 'Delivery Rate (%)', Nilai: overview.broadcastPerformance.deliveryRatePct },
            { Metrik: 'CTA CTR (%)', Nilai: overview.broadcastPerformance.ctaCtrPct },
            { Metrik: 'Reply Rate (%)', Nilai: overview.broadcastPerformance.replyRatePct },
          ];
          XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(funnelRows), 'Funnel & Broadcast');
          rowCount += funnelRows.length;
        }

        const chRows = overview.channelDetails.map((c) => ({
          Channel: c.name,
          Nomor: c.phoneNumber ?? '-',
          Tipe: c.engineType,
          Status: c.status,
          'Pesan Masuk': c.inboundCount,
          'Pesan Keluar': c.outboundCount,
          'FRT (Menit)': c.avgFrtMinutes,
          'SLA Compliance (%)': c.slaCompliancePct,
        }));
        XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(chRows), 'Performa Channel');
        rowCount += chRows.length;

        XLSX.writeFile(wb, fullPath);
      } else {
        // Lightweight Executive PDF (pure PDF 1.4, zero browser memory overhead)
        const sections: Array<{ heading: string; lines: string[] }> = [
          {
            heading: '1. Ringkasan Periode & Konfigurasi Jam Kerja',
            lines: [
              `Periode: ${overview.dateRange.from} s/d ${overview.dateRange.to} (${overview.dateRange.days} hari)`,
              `Mode SLA: ${overview.businessHoursMeta.mode === 'business_hours' ? 'Jam Operasional' : '24/7'} | Jadwal: ${overview.businessHoursMeta.scheduleSummary}`,
              `Volume Pesan: Masuk ${overview.messages.inbound} | Keluar ${overview.messages.outbound} (AI: ${overview.messages.aiReplies}, Admin: ${overview.messages.humanReplies})`,
            ],
          },
          {
            heading: '2. Kinerja SLA (Business Hours Aware)',
            lines: [
              `Human FRT Rata-rata: ${overview.slaDetailed.avgHumanFrtMinutes} mnt (Target <= ${overview.businessHoursMeta.frtTargetMinutes} mnt)`,
              `Bot FRT Rata-rata: ${overview.slaDetailed.avgBotFrtSeconds} dtk | AI Deflection Rate: ${overview.slaDetailed.aiDeflectionRatePct}%`,
              `ART Rata-rata: ${overview.slaDetailed.avgArtMinutes} mnt | Resolution Time: ${overview.slaDetailed.avgResolutionMinutes} mnt`,
              `Kepatuhan SLA: ${overview.slaDetailed.slaCompliancePct}% | Breach: ${overview.slaDetailed.slaBreachCount} (${overview.slaDetailed.slaBreachRatePct}%)`,
              `CSAT Rata-rata: ${overview.slaDetailed.csatAvg} / 5 (${overview.slaDetailed.csatCount} ulasan)`,
            ],
          },
        ];

        if (overview.accessScope.canViewBusiness) {
          sections.push({
            heading: '3. Analisa Bisnis, Funnel & Broadcast',
            lines: [
              `CTWA Ads: ${overview.commerceFunnel.ctwaClicks} klik -> ${overview.commerceFunnel.ctwaLeads} lead -> ${overview.commerceFunnel.ctwaConversations} chat`,
              `Commerce: ${overview.commerceFunnel.commercePaidOrdersCount} order lunas | Omzet Rp ${overview.commerceFunnel.commerceRevenue.toLocaleString('en-US')}`,
              `SYSPRO ERP: ${overview.commerceFunnel.sysproSyncedOrdersCount} order tersinkron | Rp ${overview.commerceFunnel.sysproSyncedRevenue.toLocaleString('en-US')}`,
              `Sales Deal Menang: ${overview.funnel.wonDeals} deal | Rp ${overview.funnel.wonValue.toLocaleString('en-US')}`,
              `Broadcast: ${overview.broadcastPerformance.totalSent} terkirim / ${overview.broadcastPerformance.totalFailed} gagal (${overview.broadcastPerformance.deliveryRatePct}%)`,
            ],
          });
        }

        sections.push({
          heading: '4. Agent Scorecard',
          lines: overview.agentScorecard.slice(0, 30).map((a) =>
            `${a.fullName} (${a.onlineStatus}) | Assign ${a.assignedCount} / Selesai ${a.resolvedCount} (${a.resolutionRate}%) | FRT ${a.avgHumanFrtMinutes}m | SLA ${a.slaCompliancePct}% | CSAT ${a.csatAvg}`,
          ),
        });

        const pdfBuf = buildExecutivePdfBuffer('Laporan Analisa Bisnis, SLA & Agent Scorecard', sections);
        fs.writeFileSync(fullPath, pdfBuf);
        rowCount = sections.reduce((sum, s) => sum + s.lines.length, 0);
      }

      const expiresAt = new Date(Date.now() + EXPORT_EXPIRY_HOURS * 3600 * 1000);
      await this.databaseService.runInTenantTransaction(tenantId, async (tx) =>
        tx
          .update(reportExportJobs)
          .set({
            status: 'completed',
            resultFilePath: fullPath,
            rowCount,
            completedAt: new Date(),
            expiresAt,
            updatedAt: new Date(),
          })
          .where(eq(reportExportJobs.id, jobId)),
      );
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Gagal membuat file export laporan.';
      this.logger.warn({ tenantId, jobId, err: message }, 'Report export job failed');
      await this.databaseService.runInTenantTransaction(tenantId, async (tx) =>
        tx
          .update(reportExportJobs)
          .set({
            status: 'failed',
            errorMessage: message.slice(0, 500),
            completedAt: new Date(),
            updatedAt: new Date(),
          })
          .where(eq(reportExportJobs.id, jobId)),
      );
    }
  }

  /**
   * Hourly Docker background roll-up for all active tenants (safe across replicas via Redis lock).
   */
  @Cron(CronExpression.EVERY_HOUR)
  async handleHourlyRollup(): Promise<void> {
    const acquired = await this.redisService.client
      .set('reports:cron:hourly:lock', '1', 'EX', 3000, 'NX')
      .catch(() => null);
    if (!acquired) return;

    try {
      const activeTenants = await this.databaseService.db
        .select({ id: tenants.id })
        .from(tenants)
        .where(eq(tenants.isActive, true));

      for (const t of activeTenants) {
        await this.reportsService
          .rollupTenantAnalytics(t.id, undefined, true)
          .catch((err) => {
            if (!isMissingReportsSchemaError(err)) {
              this.logger.warn(
                { tenantId: t.id, err: err instanceof Error ? err.message : 'rollup_err' },
                'Hourly reports rollup failed',
              );
            }
          });
      }
    } catch (err) {
      if (!isMissingReportsSchemaError(err)) {
        this.logger.warn(
          { err: err instanceof Error ? err.message : 'reports_cron_err' },
          'Hourly reports cron error',
        );
      }
    }
  }

  /**
   * Nightly reconciliation & expired export file cleanup (01:15 daily).
   */
  @Cron('15 1 * * *')
  async handleNightlyMaintenance(): Promise<void> {
    const acquired = await this.redisService.client
      .set('reports:cron:nightly:lock', '1', 'EX', 3600, 'NX')
      .catch(() => null);
    if (!acquired) return;

    try {
      const activeTenants = await this.databaseService.db
        .select({ id: tenants.id })
        .from(tenants)
        .where(eq(tenants.isActive, true));

      for (const t of activeTenants) {
        try {
          await this.reportsService.rollupTenantAnalytics(t.id, undefined, true);
          await this.cleanupExpiredExports(t.id);
        } catch (err) {
          if (!isMissingReportsSchemaError(err)) {
            this.logger.warn(
              { tenantId: t.id, err: err instanceof Error ? err.message : 'nightly_err' },
              'Nightly reports maintenance error',
            );
          }
        }
      }
    } catch (err) {
      if (!isMissingReportsSchemaError(err)) {
        this.logger.warn(
          { err: err instanceof Error ? err.message : 'reports_nightly_err' },
          'Nightly reports cron error',
        );
      }
    }
  }

  private async cleanupExpiredExports(tenantId: string): Promise<void> {
    const expired = await this.databaseService.runInTenantTransaction(tenantId, async (tx) =>
      tx.execute<{ id: string; result_file_path: string | null }>(sql`
        SELECT id, result_file_path
        FROM report_export_jobs
        WHERE expires_at IS NOT NULL
          AND expires_at <= NOW()
          AND result_file_path IS NOT NULL
        LIMIT 100
      `).then((r) => r.rows),
    );

    for (const row of expired) {
      if (row.result_file_path) {
        const resolved = path.resolve(row.result_file_path);
        if (resolved.startsWith(REPORT_EXPORTS_DIR) && fs.existsSync(resolved)) {
          fs.unlinkSync(resolved);
        }
      }
      await this.databaseService.runInTenantTransaction(tenantId, async (tx) =>
        tx
          .update(reportExportJobs)
          .set({ resultFilePath: null, updatedAt: new Date() })
          .where(eq(reportExportJobs.id, row.id)),
      );
    }
  }

  async onModuleDestroy(): Promise<void> {
    if (this.worker) {
      await this.worker.close();
    }
  }
}
