import { timingSafeEqual } from 'crypto';
import {
  BadRequestException,
  Body,
  Controller,
  Headers,
  HttpCode,
  HttpStatus,
  OnModuleDestroy,
  Post,
  Req,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Queue } from 'bullmq';
import { eq } from 'drizzle-orm';
import { PinoLogger } from 'nestjs-pino';
import { z } from 'zod';
import {
  QUEUE_INBOUND_REALTIME,
  type EvolutionWebhookPayload,
  type InboundQueueJob,
} from '@crm/shared';
import { DatabaseService } from '../../database/database.service';
import { tenants } from '../../database/schema';
import { RedisService } from '../redis/redis.service';
import type { RequestWithTenant } from '../../common/tenant-context.middleware';

const INSTANCE_NAME_REGEX = /^t_([a-zA-Z0-9]+)_([a-zA-Z0-9-]+)$/;

const evolutionWebhookSchema = z.object({
  event: z.string().min(1),
  instance: z.string().min(1),
  data: z.record(z.unknown()).default({}),
  destination: z.string().optional(),
  date_time: z.string().optional(),
  sender: z.string().optional(),
  server_url: z.string().optional(),
  apikey: z.string().optional(),
});

@Controller('webhooks/evolution')
export class EvolutionWebhookController implements OnModuleDestroy {
  private readonly inboundQueue: Queue<InboundQueueJob>;
  private readonly expectedApiKey: string;

  constructor(
    private readonly configService: ConfigService,
    private readonly databaseService: DatabaseService,
    private readonly redisService: RedisService,
    private readonly logger: PinoLogger,
  ) {
    this.logger.setContext(EvolutionWebhookController.name);
    this.expectedApiKey = this.configService.get<string>('EVOLUTION_API_KEY', '');
    this.inboundQueue = new Queue<InboundQueueJob>(QUEUE_INBOUND_REALTIME, {
      connection: {
        host: this.configService.get<string>('REDIS_HOST', 'localhost'),
        port: Number(this.configService.get<string>('REDIS_PORT', '6379')),
        db: Number(this.configService.get<string>('REDIS_BULLMQ_DB', '0')),
      },
    });
  }

  @Post()
  @HttpCode(HttpStatus.OK)
  async handleWebhook(
    @Headers('apikey') headerApiKey: string | undefined,
    @Body() rawBody: unknown,
    @Req() req: RequestWithTenant,
  ): Promise<{ ok: boolean; traceId: string }> {
    const traceId = req.traceId || 'unknown';
    const parsed = evolutionWebhookSchema.safeParse(rawBody);

    if (!parsed.success) {
      throw new BadRequestException('Payload webhook Evolution tidak valid.');
    }

    const payload: EvolutionWebhookPayload = parsed.data;
    const providedApiKey = headerApiKey || payload.apikey || '';
    this.verifyApiKey(providedApiKey);

    const match = INSTANCE_NAME_REGEX.exec(payload.instance);
    if (!match) {
      throw new BadRequestException(
        'Format nama instance harus mengikuti pola t_{tenant_short_id}_{channel_id}.',
      );
    }

    const [, tenantShortId, channelId] = match;
    const tenantId = await this.resolveTenantId(tenantShortId);

    const job: InboundQueueJob = {
      traceId,
      tenantId,
      channelId,
      instanceName: payload.instance,
      event: payload.event,
      receivedAt: new Date().toISOString(),
      payload,
    };

    await this.inboundQueue.add(payload.event, job, {
      removeOnComplete: 500,
      removeOnFail: 1000,
      attempts: 3,
      backoff: { type: 'exponential', delay: 1000 },
    });

    this.logger.info(
      { traceId, tenantId, channelId, event: payload.event },
      'Enqueued Evolution webhook event to inbound-realtime',
    );

    return { ok: true, traceId };
  }

  private verifyApiKey(provided: string): void {
    if (!this.expectedApiKey || !provided) {
      throw new UnauthorizedException('API key webhook tidak valid.');
    }

    const expectedBuf = Buffer.from(this.expectedApiKey, 'utf8');
    const providedBuf = Buffer.from(provided, 'utf8');

    if (expectedBuf.length !== providedBuf.length || !timingSafeEqual(expectedBuf, providedBuf)) {
      throw new UnauthorizedException('API key webhook tidak valid.');
    }
  }

  private async resolveTenantId(shortId: string): Promise<string> {
    const cacheKey = `tenant:short:${shortId}`;
    const cached = await this.redisService.client.get(cacheKey);
    if (cached) {
      return cached;
    }

    const [tenant] = await this.databaseService.db
      .select({ id: tenants.id, isActive: tenants.isActive })
      .from(tenants)
      .where(eq(tenants.shortId, shortId))
      .limit(1);

    if (!tenant || !tenant.isActive) {
      throw new BadRequestException(`Tenant untuk short_id "${shortId}" tidak ditemukan atau nonaktif.`);
    }

    await this.redisService.client.set(cacheKey, tenant.id, 'EX', 300);
    return tenant.id;
  }

  async onModuleDestroy(): Promise<void> {
    await this.inboundQueue.close();
  }
}
