import { Injectable, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Cron } from '@nestjs/schedule';
import { Worker } from 'bullmq';
import { eq } from 'drizzle-orm';
import { PinoLogger } from 'nestjs-pino';
import {
  QUEUE_AI_ADVISOR,
  QUEUE_AI_ADVISOR_NIGHTLY,
  QUEUE_AI_BRIEFING_DISPATCHER,
} from '@crm/shared';
import { DatabaseService } from '../../database/database.service';
import { tenantAiProfiles, tenants } from '../../database/schema';
import { RedisService } from '../redis/redis.service';
import { type AiAdvisorJobData, AiAdvisorService } from './ai-advisor.service';

@Injectable()
export class AiAdvisorWorker implements OnModuleInit, OnModuleDestroy {
  private worker?: Worker<AiAdvisorJobData>;
  private nightlyWorker?: Worker<AiAdvisorJobData>;
  private briefingWorker?: Worker<{ tenantId: string; dateYmd: string }>;

  constructor(
    private readonly configService: ConfigService,
    private readonly databaseService: DatabaseService,
    private readonly advisorService: AiAdvisorService,
    private readonly redisService: RedisService,
    private readonly logger: PinoLogger,
  ) {
    this.logger.setContext(AiAdvisorWorker.name);
  }

  onModuleInit(): void {
    const connection = {
      host: this.configService.get<string>('REDIS_HOST', 'localhost'),
      port: Number(this.configService.get<string>('REDIS_PORT', '6379')),
      db: Number(this.configService.get<string>('REDIS_BULLMQ_DB', '0')),
      ...(this.configService.get<string>('REDIS_PASSWORD') ? { password: this.configService.get<string>('REDIS_PASSWORD') } : {}),
    };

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
      { connection, concurrency: 1 },
    );

    this.nightlyWorker = new Worker<AiAdvisorJobData>(
      QUEUE_AI_ADVISOR_NIGHTLY,
      async (job) => {
        try {
          await this.advisorService.runHybridAnalysis(job.data.tenantId, {
            generateBriefings: true,
          });
        } catch (err) {
          this.logger.warn(
            {
              tenantId: job.data.tenantId,
              error: err instanceof Error ? err.message : 'Unknown error',
            },
            'AI Advisor nightly job failed',
          );
        }
      },
      { connection, concurrency: 1 },
    );

    this.briefingWorker = new Worker<{ tenantId: string; dateYmd: string }>(
      QUEUE_AI_BRIEFING_DISPATCHER,
      async (job) => {
        try {
          await this.advisorService.dispatchMorningBriefings(
            job.data.tenantId,
            job.data.dateYmd,
          );
        } catch (err) {
          this.logger.warn(
            {
              tenantId: job.data.tenantId,
              error: err instanceof Error ? err.message : 'Unknown error',
            },
            'AI Briefing morning dispatcher job failed',
          );
        }
      },
      { connection, concurrency: 1 },
    );
  }

  private getLocalDateAndMinutes(timezone: string): {
    localDate: string;
    minutesOfDay: number;
    dayOfWeek: number;
  } {
    const now = new Date();
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone: timezone || 'Asia/Jakarta',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
      weekday: 'short',
    }).formatToParts(now);

    const get = (type: string) => parts.find((p) => p.type === type)?.value ?? '';
    const localDate = `${get('year')}-${get('month')}-${get('day')}`;
    const hour = Number(get('hour') || '0') % 24;
    const minute = Number(get('minute') || '0');
    const dayMap: Record<string, number> = {
      Sun: 0,
      Mon: 1,
      Tue: 2,
      Wed: 3,
      Thu: 4,
      Fri: 5,
      Sat: 6,
    };
    return {
      localDate,
      minutesOfDay: hour * 60 + minute,
      dayOfWeek: dayMap[get('weekday')] ?? now.getUTCDay(),
    };
  }

  private parseTimeMinutes(hhmm: string | null | undefined, fallback: number): number {
    if (!hhmm || !/^\d{2}:\d{2}$/.test(hhmm)) return fallback;
    const [h, m] = hhmm.split(':').map(Number);
    return h * 60 + m;
  }

  // Pengecekan 2-fase (Analisa Malam -> Morning WA Briefing) setiap 15 menit sesuai timezone tenant
  @Cron('*/15 * * * *')
  async scheduleDualPhaseAdvisorJobs(): Promise<void> {
    const activeTenants = await this.databaseService.db
      .select({ id: tenants.id })
      .from(tenants)
      .where(eq(tenants.isActive, true));

    for (const t of activeTenants) {
      const profile = await this.databaseService.runInTenantTransaction(t.id, (tx) =>
        tx.select().from(tenantAiProfiles).limit(1).then((r) => r[0]),
      );

      if (!profile?.advisorEnabled) continue;
      if (profile.analysisSchedule === 'manual_only') continue;

      const { localDate, minutesOfDay, dayOfWeek } = this.getLocalDateAndMinutes(
        profile.timezone || 'Asia/Jakarta',
      );
      if (profile.analysisSchedule === 'weekly_monday' && dayOfWeek !== 1) continue;

      const nightlyTarget = this.parseTimeMinutes(profile.nightlyAnalysisTime, 30);
      if (minutesOfDay >= nightlyTarget && minutesOfDay < nightlyTarget + 20) {
        const ranKey = `advisor_nightly_ran:${t.id}:${localDate}`;
        const alreadyRan = await this.redisService.client.set(ranKey, '1', 'EX', 86400, 'NX');
        if (alreadyRan) {
          await this.advisorService.enqueueNightlyAnalysis(t.id);
        }
      }

      const morningTarget = this.parseTimeMinutes(profile.morningBriefingTime, 7 * 60 + 30);
      if (minutesOfDay >= morningTarget && minutesOfDay < morningTarget + 20) {
        const ranKey = `advisor_morning_ran:${t.id}:${localDate}`;
        const alreadyRan = await this.redisService.client.set(ranKey, '1', 'EX', 86400, 'NX');
        if (alreadyRan) {
          await this.advisorService.enqueueBriefingDispatch(t.id, localDate);
        }
      }
    }
  }

  async onModuleDestroy(): Promise<void> {
    await Promise.all([
      this.worker?.close(),
      this.nightlyWorker?.close(),
      this.briefingWorker?.close(),
    ]);
  }
}
