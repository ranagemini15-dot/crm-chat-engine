import { createHash, timingSafeEqual } from 'node:crypto';
import {
  BadRequestException,
  Body,
  Controller,
  Headers,
  HttpCode,
  NotFoundException,
  Param,
  Post,
  Query,
  UnauthorizedException,
} from '@nestjs/common';
import { and, eq, isNull, sql } from 'drizzle-orm';
import { PinoLogger } from 'nestjs-pino';
import { z } from 'zod';
import { normalizePhoneE164 } from '@crm/shared';
import { DatabaseService } from '../../database/database.service';
import { contacts } from '../../database/schema';
import { RedisService } from '../redis/redis.service';
import { WorkflowEngineService } from './workflow-engine.service';

const hookPayloadSchema = z.object({
  phone: z.string().min(6).max(32),
  name: z.string().max(150).optional(),
  email: z.string().email().max(255).optional(),
  data: z.record(z.unknown()).optional(),
});

function sha256Hex(input: string): string {
  return createHash('sha256').update(input).digest('hex');
}

function safeEqualHex(a: string, b: string): boolean {
  if (!a || !b || a.length !== b.length) return false;
  try {
    return timingSafeEqual(Buffer.from(a, 'utf8'), Buffer.from(b, 'utf8'));
  } catch {
    return false;
  }
}

@Controller('workflows/hooks')
export class WorkflowHooksPublicController {
  constructor(
    private readonly databaseService: DatabaseService,
    private readonly redisService: RedisService,
    private readonly workflowEngine: WorkflowEngineService,
    private readonly logger: PinoLogger,
  ) {
    this.logger.setContext(WorkflowHooksPublicController.name);
  }

  @Post(':workflowId')
  @HttpCode(202)
  async triggerByWebhook(
    @Param('workflowId') workflowId: string,
    @Headers('x-webhook-token') headerToken: string | undefined,
    @Headers('authorization') authHeader: string | undefined,
    @Query('token') queryToken: string | undefined,
    @Body() body: unknown,
  ) {
    if (!/^[0-9a-f-]{36}$/i.test(workflowId)) {
      throw new NotFoundException('Webhook workflow tidak ditemukan.');
    }

    // Rate-limit per workflow (maks 60 req/menit)
    try {
      const rlKey = `wf_hook_rl:${workflowId}`;
      const count = await this.redisService.client.incr(rlKey);
      if (count === 1) await this.redisService.client.expire(rlKey, 60);
      if (count > 60) {
        throw new BadRequestException('Terlalu banyak permintaan webhook (maks. 60/menit).');
      }
    } catch (err) {
      if (err instanceof BadRequestException) throw err;
    }

    const res = await this.databaseService.db.execute(
      sql`SELECT tenant_id, workflow_id, webhook_token_hash, is_active FROM resolve_workflow_webhook_trigger(${workflowId}::uuid)`,
    );
    const row = res.rows[0] as
      | {
          tenant_id: string;
          workflow_id: string;
          webhook_token_hash: string | null;
          is_active: boolean;
        }
      | undefined;

    if (!row || !row.is_active || !row.webhook_token_hash) {
      throw new NotFoundException('Webhook workflow tidak aktif atau tidak ditemukan.');
    }

    const bearer = authHeader?.toLowerCase().startsWith('bearer ')
      ? authHeader.slice(7).trim()
      : '';
    const headerCandidate = (headerToken || bearer || '').trim();
    const allowQueryToken = process.env.ALLOW_WEBHOOK_QUERY_TOKEN !== 'false';
    const queryCandidate = allowQueryToken ? (queryToken || '').trim() : '';

    if (!headerCandidate && queryCandidate) {
      this.logger.warn(
        { workflowId, tenantId: row.tenant_id },
        'Deprecated query-string webhook token used; migrate caller to X-Webhook-Token header',
      );
    }

    const candidateToken = headerCandidate || queryCandidate;
    if (!candidateToken || !safeEqualHex(sha256Hex(candidateToken), row.webhook_token_hash)) {
      throw new UnauthorizedException('Token webhook tidak valid. Gunakan header X-Webhook-Token.');
    }

    const parsed = hookPayloadSchema.safeParse(body);
    if (!parsed.success) {
      throw new BadRequestException('Payload tidak valid. Minimal sertakan field "phone".');
    }

    const phoneRes = normalizePhoneE164(parsed.data.phone);
    if (!phoneRes.valid || !phoneRes.normalized) {
      throw new BadRequestException(phoneRes.reason || 'Format nomor telepon tidak valid.');
    }
    const normalizedPhone = phoneRes.normalized;

    const contact = await this.databaseService.runInTenantTransaction(
      row.tenant_id,
      async (tx) => {
        const [existing] = await tx
          .select({ id: contacts.id, name: contacts.name, phone: contacts.phone })
          .from(contacts)
          .where(and(eq(contacts.phone, normalizedPhone), isNull(contacts.deletedAt)))
          .limit(1);
        if (existing) return existing;

        const [created] = await tx
          .insert(contacts)
          .values({
            tenantId: row.tenant_id,
            phone: normalizedPhone,
            name: parsed.data.name?.trim() || null,
            email: parsed.data.email?.trim() || null,
            tags: ['Webhook-Trigger'],
            metadata: { source: 'workflow_webhook_trigger' },
          })
          .returning({ id: contacts.id, name: contacts.name, phone: contacts.phone });
        return created;
      },
    );

    void this.workflowEngine.emitEvent({
      tenantId: row.tenant_id,
      triggerType: 'webhook_trigger',
      workflowIdFilter: row.workflow_id,
      contactId: contact.id,
      phone: contact.phone,
      contactName: contact.name,
      triggerPayload: parsed.data.data ?? {},
    });

    return { accepted: true, workflowId: row.workflow_id, contactId: contact.id };
  }
}
