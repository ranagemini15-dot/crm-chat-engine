import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Cron } from '@nestjs/schedule';
import { Worker } from 'bullmq';
import { eq } from 'drizzle-orm';
import { QUEUE_PARTNER_OFFER_SYNC } from '@crm/shared';
import { DatabaseService } from '../../database/database.service';
import { tenants } from '../../database/schema';
import { PartnerOfferEngineService } from './partner-offer-engine.service';

@Injectable()
export class PartnerOffersWorker implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(PartnerOffersWorker.name);
  private worker?: Worker<{ tenantId: string }>;

  constructor(
    private readonly configService: ConfigService,
    private readonly databaseService: DatabaseService,
    private readonly engineService: PartnerOfferEngineService,
  ) {}

  onModuleInit(): void {
    this.worker = new Worker<{ tenantId: string }>(
      QUEUE_PARTNER_OFFER_SYNC,
      async (job) => {
        try {
          await this.engineService.recalculateForTenant(job.data.tenantId, {
            bypassCooldown: true,
          });
        } catch (err) {
          this.logger.warn(
            `PartnerOfferSync failed for tenant ${job.data.tenantId}: ${
              err instanceof Error ? err.message : 'Unknown error'
            }`,
          );
        }
      },
      {
        connection: {
          host: this.configService.get<string>('REDIS_HOST', 'localhost'),
          port: Number(this.configService.get<string>('REDIS_PORT', '6379')),
          db: Number(this.configService.get<string>('REDIS_BULLMQ_DB', '0')),
          ...(this.configService.get<string>('REDIS_PASSWORD') ? { password: this.configService.get<string>('REDIS_PASSWORD') } : {}),
        },
        concurrency: 1,
      },
    );
  }

  // Jalankan sinkronisasi penawaran partner tiap malam pukul 02:00 UTC (09:00 WIB / malam sesuai jadwal)
  @Cron('0 2 * * *')
  async scheduleAllTenants(): Promise<void> {
    const activeTenants = await this.databaseService.db
      .select({ id: tenants.id })
      .from(tenants)
      .where(eq(tenants.isActive, true));

    for (const t of activeTenants) {
      await this.engineService.enqueueSync(t.id);
    }
  }

  async onModuleDestroy(): Promise<void> {
    await this.worker?.close();
  }
}
