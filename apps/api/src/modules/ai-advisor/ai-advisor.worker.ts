import { Injectable, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Cron } from '@nestjs/schedule';
import { Worker } from 'bullmq';
import { eq } from 'drizzle-orm';
import { PinoLogger } from 'nestjs-pino';
import { QUEUE_AI_ADVISOR } from '@crm/shared';
import { DatabaseService } from '../../database/database.service';
import { tenantAiProfiles, tenants } from '../../database/schema';
import { type AiAdvisorJobData, AiAdvisorService } from './ai-advisor.service';

@Injectable()
export class AiAdvisorWorker implements OnModuleInit, OnModuleDestroy {
  private worker?: Worker<AiAdvisorJobData>;

  constructor(
    private readonly configService: ConfigService,
    private readonly databaseService: DatabaseService,
    private readonly advisorService: AiAdvisorService,
    private readonly logger: PinoLogger,
  ) {
    this.logger.setContext(AiAdvisorWorker.name);
  }

  onModuleInit(): void {
    this.worker = new Worker<AiAdvisorJobData>(
      QUEUE_AI_ADVISOR,
      async (job) => {
        try {
          await this.advisorService.runHybridAnalysis(job.data.tenantId);
        } catch (err) {
          this.logger.warn(
            {
              tenantId: job.data.tenantId,
              error: err instanceof Error ? err.message : 'Unknown error',
            },
            'AI Advisor scheduled job failed',
          );
        }
      },
      {
        connection: {
          host: this.configService.get<string>('REDIS_HOST', 'localhost'),
          port: Number(this.configService.get<string>('REDIS_PORT', '6379')),
          db: Number(this.configService.get<string>('REDIS_BULLMQ_DB', '0')),
        },
        concurrency: 1,
      },
    );
  }

  // Jalankan pengecekan jadwal pagi hari (08:00 WIB / 01:00 UTC)
  @Cron('0 1 * * *')
  async scheduleMorningAdvisorJobs(): Promise<void> {
    const activeTenants = await this.databaseService.db
      .select({ id: tenants.id })
      .from(tenants)
      .where(eq(tenants.isActive, true));

    const isMonday = new Date().getUTCDay() === 1;

    for (const t of activeTenants) {
      const profile = await this.databaseService.runInTenantTransaction(t.id, (tx) =>
        tx
          .select({
            advisorEnabled: tenantAiProfiles.advisorEnabled,
            analysisSchedule: tenantAiProfiles.analysisSchedule,
          })
          .from(tenantAiProfiles)
          .limit(1)
          .then((r) => r[0]),
      );

      if (!profile?.advisorEnabled) continue;
      if (profile.analysisSchedule === 'manual_only') continue;
      if (profile.analysisSchedule === 'weekly_monday' && !isMonday) continue;

      await this.advisorService.enqueueScheduledAnalysis(t.id);
    }
  }

  async onModuleDestroy(): Promise<void> {
    await this.worker?.close();
  }
}
