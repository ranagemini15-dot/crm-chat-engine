import {
  BadRequestException,
  Injectable,
  NotFoundException,
  OnModuleDestroy,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Queue } from 'bullmq';
import { and, eq } from 'drizzle-orm';
import {
  BroadcastLogStatus,
  CampaignStatus,
  QUEUE_OUTBOUND_BROADCAST,
} from '@crm/shared';
import { DatabaseService } from '../../database/database.service';
import { broadcastCampaigns, broadcastLogs, contacts } from '../../database/schema';
import { CreateCampaignDto, UpdateCampaignDto } from './dto/broadcast.dto';

export interface BroadcastJobData {
  tenantId: string;
  campaignId: string;
  logId: string;
  contactId: string | null;
  phone: string;
  contactName: string | null;
  contactMetadata: Record<string, unknown>;
  indexInBatch: number;
}

@Injectable()
export class BroadcastsService implements OnModuleDestroy {
  private readonly broadcastQueue: Queue<BroadcastJobData>;

  constructor(
    private readonly databaseService: DatabaseService,
    private readonly configService: ConfigService,
  ) {
    this.broadcastQueue = new Queue<BroadcastJobData>(QUEUE_OUTBOUND_BROADCAST, {
      connection: {
        host: this.configService.get<string>('REDIS_HOST', 'localhost'),
        port: Number(this.configService.get<string>('REDIS_PORT', '6379')),
        db: Number(this.configService.get<string>('REDIS_BULLMQ_DB', '0')),
      },
    });
  }

  async list(tenantId: string) {
    return this.databaseService.runInTenantTransaction(tenantId, async (tx) => {
      return tx.select().from(broadcastCampaigns);
    });
  }

  async create(tenantId: string, dto: CreateCampaignDto) {
    const parsedSchedule = dto.scheduledAt ? new Date(dto.scheduledAt) : null;
    const validSchedule =
      parsedSchedule && !Number.isNaN(parsedSchedule.getTime()) ? parsedSchedule : null;

    return this.databaseService.runInTenantTransaction(tenantId, async (tx) => {
      const [row] = await tx
        .insert(broadcastCampaigns)
        .values({
          tenantId,
          channelId: dto.channelId ?? null,
          name: dto.name,
          status: CampaignStatus.DRAFT,
          templateContent: dto.templateContent,
          ctaPayload:
            dto.ctas || dto.media
              ? {
                  ctas: dto.ctas ?? [],
                  mode: dto.ctaFallbackMode ?? 'NUMBERED_TEXT',
                  ...(dto.media ? { media: dto.media } : {}),
                }
              : null,
          scheduledAt: validSchedule,
          throttleConfig: dto.throttleConfig ?? null,
        })
        .returning();
      return row;
    });
  }

  async update(tenantId: string, campaignId: string, dto: UpdateCampaignDto) {
    const parsedSchedule =
      dto.scheduledAt !== undefined ? (dto.scheduledAt ? new Date(dto.scheduledAt) : null) : undefined;
    const validSchedule =
      parsedSchedule === undefined
        ? undefined
        : parsedSchedule && !Number.isNaN(parsedSchedule.getTime())
          ? parsedSchedule
          : null;

    return this.databaseService.runInTenantTransaction(tenantId, async (tx) => {
      const [existing] = await tx
        .select()
        .from(broadcastCampaigns)
        .where(eq(broadcastCampaigns.id, campaignId))
        .limit(1);

      if (!existing) {
        throw new NotFoundException('Kampanye broadcast tidak ditemukan.');
      }

      const [updated] = await tx
        .update(broadcastCampaigns)
        .set({
          name: dto.name ?? existing.name,
          templateContent: dto.templateContent ?? existing.templateContent,
          ctaPayload:
            dto.ctas || dto.media
              ? {
                  ...(existing.ctaPayload ?? {}),
                  ...(dto.ctas ? { ctas: dto.ctas } : {}),
                  ...(dto.media ? { media: dto.media } : {}),
                }
              : existing.ctaPayload,
          ...(validSchedule !== undefined ? { scheduledAt: validSchedule } : {}),
          throttleConfig: dto.throttleConfig ?? existing.throttleConfig,
          updatedAt: new Date(),
        })
        .where(eq(broadcastCampaigns.id, campaignId))
        .returning();

      return updated;
    });
  }

  async launch(tenantId: string, campaignId: string) {
    const { campaign, logsToEnqueue, delayMs, nextStatus } =
      await this.databaseService.runInTenantTransaction(tenantId, async (tx) => {
        const [camp] = await tx
          .select()
          .from(broadcastCampaigns)
          .where(eq(broadcastCampaigns.id, campaignId))
          .limit(1);

        if (!camp) {
          throw new NotFoundException('Kampanye broadcast tidak ditemukan.');
        }

        // Only contacts with opt_in_broadcast = true
        const optedInContacts = await tx
          .select()
          .from(contacts)
          .where(eq(contacts.optInBroadcast, true));

        if (optedInContacts.length === 0) {
          throw new BadRequestException(
            'Tidak ada kontak aktif yang mengizinkan broadcast (opt-in).',
          );
        }

        const insertedLogs = await tx
          .insert(broadcastLogs)
          .values(
            optedInContacts.map((c) => ({
              tenantId,
              campaignId,
              contactId: c.id,
              channelId: camp.channelId ?? null,
              phone: c.phone,
              status: BroadcastLogStatus.PENDING,
            })),
          )
          .returning();

        const computedDelay = camp.scheduledAt
          ? Math.max(0, new Date(camp.scheduledAt).getTime() - Date.now())
          : 0;
        const targetStatus =
          computedDelay > 5000 ? CampaignStatus.SCHEDULED : CampaignStatus.RUNNING;

        await tx
          .update(broadcastCampaigns)
          .set({
            status: targetStatus,
            totalTargets: insertedLogs.length,
            sentCount: 0,
            failedCount: 0,
            updatedAt: new Date(),
          })
          .where(eq(broadcastCampaigns.id, campaignId));

        const contactMap = new Map(optedInContacts.map((c) => [c.id, c]));
        return {
          campaign: camp,
          delayMs: computedDelay,
          nextStatus: targetStatus,
          logsToEnqueue: insertedLogs.map((log, idx) => {
            const c = log.contactId ? contactMap.get(log.contactId) : undefined;
            return {
              tenantId,
              campaignId,
              logId: log.id,
              contactId: log.contactId,
              phone: log.phone,
              contactName: c?.name ?? null,
              contactMetadata: (c?.metadata as Record<string, unknown>) ?? {},
              indexInBatch: idx + 1,
            };
          }),
        };
      });

    await this.broadcastQueue.addBulk(
      logsToEnqueue.map((data) => ({
        name: `broadcast-${campaign.id}`,
        data,
        opts: {
          ...(delayMs > 5000 ? { delay: delayMs } : {}),
          removeOnComplete: 500,
          removeOnFail: 1000,
        },
      })),
    );

    return {
      campaignId,
      status: nextStatus,
      scheduledAt: campaign.scheduledAt,
      queuedTargets: logsToEnqueue.length,
    };
  }

  async retryFailed(tenantId: string, campaignId: string) {
    const failedJobs = await this.databaseService.runInTenantTransaction(tenantId, async (tx) => {
      const [camp] = await tx
        .select()
        .from(broadcastCampaigns)
        .where(eq(broadcastCampaigns.id, campaignId))
        .limit(1);

      if (!camp) {
        throw new NotFoundException('Kampanye broadcast tidak ditemukan.');
      }

      const failedLogs = await tx
        .select()
        .from(broadcastLogs)
        .where(
          and(
            eq(broadcastLogs.campaignId, campaignId),
            eq(broadcastLogs.status, BroadcastLogStatus.FAILED),
          ),
        );

      if (failedLogs.length === 0) {
        return [];
      }

      await tx
        .update(broadcastLogs)
        .set({ status: BroadcastLogStatus.PENDING, errorReason: null })
        .where(
          and(
            eq(broadcastLogs.campaignId, campaignId),
            eq(broadcastLogs.status, BroadcastLogStatus.FAILED),
          ),
        );

      await tx
        .update(broadcastCampaigns)
        .set({ status: CampaignStatus.RUNNING, updatedAt: new Date() })
        .where(eq(broadcastCampaigns.id, campaignId));

      return failedLogs.map((log, idx) => ({
        tenantId,
        campaignId,
        logId: log.id,
        contactId: log.contactId,
        phone: log.phone,
        contactName: null,
        contactMetadata: {},
        indexInBatch: idx + 1,
      }));
    });

    if (failedJobs.length > 0) {
      await this.broadcastQueue.addBulk(
        failedJobs.map((data) => ({
          name: `retry-${campaignId}`,
          data,
          opts: { removeOnComplete: 500, removeOnFail: 1000 },
        })),
      );
    }

    return {
      campaignId,
      requeuedCount: failedJobs.length,
    };
  }

  async onModuleDestroy(): Promise<void> {
    await this.broadcastQueue.close();
  }
}
