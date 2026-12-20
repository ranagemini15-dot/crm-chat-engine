import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  NotFoundException,
  Param,
  Patch,
  Post,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import { and, desc, eq, ilike, isNull, or, sql, type SQL } from 'drizzle-orm';
import { z } from 'zod';
import {
  generateMetaFlowJsonFromSteps,
  META_FLOW_CATEGORIES,
  validateMetaFlowJson,
} from '@crm/shared';
import { CryptoService } from '../../common/crypto.service';
import { assertSafeOutboundUrl } from '../../common/ssrf-guard.util';
import { AuditLogService } from '../../database/audit-log.service';
import { DatabaseService } from '../../database/database.service';
import { contacts, waFlows, waFlowSubmissions } from '../../database/schema';
import { type AuthenticatedRequest, JwtAuthGuard } from '../auth/jwt-auth.guard';
import { Roles, RolesGuard } from '../auth/roles.guard';
import { MetaFlowsGraphService } from './meta-flows-graph.service';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const flowStepSchema = z.object({
  key: z
    .string()
    .min(1)
    .max(50)
    .regex(/^[a-zA-Z0-9_]+$/, 'Key field hanya boleh huruf, angka, dan _'),
  label: z.string().min(1).max(100),
  prompt: z.string().max(1000).default(''),
  fieldType: z
    .enum([
      'text',
      'number',
      'phone',
      'select',
      'email',
      'date',
      'buttons',
      'list',
      'update_contact',
      'call_webhook',
      'assign_agent',
    ])
    .default('text'),
  options: z.array(z.string().min(1)).optional(),
  required: z.boolean().default(true),
  validationHint: z.string().max(200).optional(),
  maxRetries: z.number().int().min(1).max(6).optional(),
  headerText: z.string().max(100).optional(),
  buttonText: z.string().max(40).optional(),
  contactField: z.enum(['name', 'email', 'companyName', 'tag']).optional(),
  webhookUrl: z.string().url().max(500).optional(),
  webhookMethod: z.enum(['GET', 'POST']).optional(),
  assignAgentId: z.string().uuid().optional(),
  assignTeam: z.string().max(100).optional(),
});

const webhookSecretsSchema = z.object({
  authHeaderName: z.string().max(100).optional(),
  authHeaderValue: z.string().max(500).optional(),
  headers: z.record(z.string().max(500)).optional(),
});

const waFlowSchema = z.object({
  name: z.string().min(2).max(150),
  description: z.string().max(500).nullable().optional(),
  triggerKeywords: z.array(z.string().min(1)).default([]),
  botId: z.string().uuid().nullable().optional(),
  mode: z.enum(['conversational', 'native_cloud_flow']).default('conversational'),
  metaFlowId: z.string().max(120).nullable().optional(),
  flowJson: z.record(z.unknown()).nullable().optional(),
  metaCategories: z.array(z.enum(META_FLOW_CATEGORIES)).min(1).max(4).optional(),
  dataApiVersion: z.string().max(16).optional(),
  steps: z.array(flowStepSchema).min(1),
  completionMessage: z
    .string()
    .min(2)
    .max(2000)
    .default('Terima kasih! Data Anda sudah kami terima dan sedang diproses tim kami.'),
  createDeal: z.boolean().default(true),
  dealTitleTemplate: z.string().max(200).default('Order dari {{name}}'),
  autoTag: z.string().max(80).nullable().optional(),
  isActive: z.boolean().default(true),
  webhookSecrets: webhookSecretsSchema.optional(),
  clearWebhookSecrets: z.boolean().optional(),
});

const metaConfigUpdateSchema = z.object({
  wabaId: z.string().max(100).nullable().optional(),
  phoneNumberId: z.string().max(100).nullable().optional(),
  graphApiVersion: z.string().max(16).optional(),
  accessToken: z.string().max(1000).optional(),
  appSecret: z.string().max(500).optional(),
  privateKeyPem: z.string().max(8000).optional(),
  privateKeyPassphrase: z.string().max(500).optional(),
  publicKeyPem: z.string().max(4000).nullable().optional(),
  clearCredentials: z.boolean().optional(),
  isEnabled: z.boolean().optional(),
});

const validateJsonSchema = z.object({
  flowJson: z.unknown().optional(),
  generateFromSteps: z.boolean().optional(),
  flowName: z.string().optional(),
  steps: z.array(flowStepSchema).optional(),
});

function encodeSubmissionCursor(createdAt: Date, id: string): string {
  return Buffer.from(JSON.stringify({ ts: createdAt.toISOString(), id }), 'utf8').toString(
    'base64url',
  );
}

function decodeSubmissionCursor(cursor?: string): { ts: string; id: string } | null {
  if (!cursor?.trim()) return null;
  try {
    const parsed = JSON.parse(Buffer.from(cursor, 'base64url').toString('utf8')) as {
      ts?: string;
      id?: string;
    };
    if (
      parsed.ts &&
      parsed.id &&
      UUID_RE.test(parsed.id) &&
      !Number.isNaN(new Date(parsed.ts).getTime())
    ) {
      return { ts: parsed.ts, id: parsed.id };
    }
  } catch {
    // ignore malformed cursor
  }
  return null;
}

@Controller('flows')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('owner', 'admin', 'supervisor')
export class FlowsController {
  constructor(
    private readonly databaseService: DatabaseService,
    private readonly auditLogService: AuditLogService,
    private readonly cryptoService: CryptoService,
    private readonly metaFlowsGraphService: MetaFlowsGraphService,
  ) {}

  private sanitizeFlow<T extends { encryptedSecrets?: string | null }>(row: T) {
    const { encryptedSecrets, ...safe } = row;
    return {
      ...safe,
      hasWebhookSecrets: Boolean(encryptedSecrets),
    };
  }

  private async validateStepWebhooks(steps?: Array<{ webhookUrl?: string }>) {
    if (!steps?.length) return;
    for (const step of steps) {
      const url = step.webhookUrl?.trim();
      if (!url) continue;
      try {
        await assertSafeOutboundUrl(url);
      } catch (err) {
        throw new BadRequestException(
          `URL Webhook pada langkah flow tidak diizinkan: ${err instanceof Error ? err.message : 'URL tidak aman'}`,
        );
      }
    }
  }

  // ===== Static Meta Flow Configuration Routes (MUST be declared before :id) =====

  @Get('meta-config')
  async getMetaConfig(@Req() req: AuthenticatedRequest) {
    return this.metaFlowsGraphService.getConfig(req.tenantId!);
  }

  @Patch('meta-config')
  @Roles('owner', 'admin')
  async updateMetaConfig(@Req() req: AuthenticatedRequest, @Body() body: unknown) {
    const parsed = metaConfigUpdateSchema.safeParse(body);
    if (!parsed.success) {
      throw new BadRequestException(parsed.error.flatten());
    }
    return this.metaFlowsGraphService.updateConfig(req.tenantId!, req.user, parsed.data);
  }

  @Post('meta-config/generate-keys')
  @Roles('owner', 'admin')
  async generateMetaKeys(@Req() req: AuthenticatedRequest) {
    return this.metaFlowsGraphService.generateAndStoreKeyPair(req.tenantId!, req.user);
  }

  @Post('meta-config/upload-public-key')
  @Roles('owner', 'admin')
  async uploadMetaPublicKey(@Req() req: AuthenticatedRequest) {
    return this.metaFlowsGraphService.uploadPublicKeyToMeta(req.tenantId!, req.user);
  }

  @Post('meta-config/test-ping')
  async testMetaPing(@Req() req: AuthenticatedRequest) {
    return this.metaFlowsGraphService.runSelfHealthPing(req.tenantId!);
  }

  @Post('validate-json')
  async validateFlowJsonDirect(@Body() body: unknown) {
    const parsed = validateJsonSchema.safeParse(body);
    if (!parsed.success) {
      throw new BadRequestException(parsed.error.flatten());
    }
    let flowJson: unknown = parsed.data.flowJson;
    if (parsed.data.generateFromSteps && parsed.data.steps?.length) {
      flowJson = generateMetaFlowJsonFromSteps({
        flowName: parsed.data.flowName || 'Formulir Pelanggan',
        steps: parsed.data.steps,
      });
    }
    const validation = validateMetaFlowJson(flowJson);
    return {
      flowJson,
      validation,
    };
  }

  // ===== CRUD WhatsApp Flows (100% Backward Compatible) =====

  @Get()
  async list(@Req() req: AuthenticatedRequest) {
    return this.databaseService.runInTenantTransaction(req.tenantId!, async (tx) => {
      const rows = await tx
        .select()
        .from(waFlows)
        .where(isNull(waFlows.deletedAt))
        .orderBy(desc(waFlows.createdAt));
      return rows.map((r) => this.sanitizeFlow(r));
    });
  }

  @Get(':id')
  async getOne(@Req() req: AuthenticatedRequest, @Param('id') id: string) {
    return this.databaseService.runInTenantTransaction(req.tenantId!, async (tx) => {
      const [row] = await tx
        .select()
        .from(waFlows)
        .where(and(eq(waFlows.id, id), isNull(waFlows.deletedAt)))
        .limit(1);
      if (!row) {
        throw new NotFoundException('WhatsApp Flow tidak ditemukan.');
      }
      return this.sanitizeFlow(row);
    });
  }

  @Post()
  async create(@Req() req: AuthenticatedRequest, @Body() body: unknown) {
    const parsed = waFlowSchema.safeParse(body);
    if (!parsed.success) {
      throw new BadRequestException(parsed.error.flatten());
    }

    const d = parsed.data;
    await this.validateStepWebhooks(d.steps);

    if (d.flowJson) {
      const validation = validateMetaFlowJson(d.flowJson);
      if (!validation.valid) {
        throw new BadRequestException({
          message: validation.errors[0]?.message || 'Skema Flow JSON tidak valid.',
          validation,
        });
      }
    }

    const encryptedSecrets =
      d.webhookSecrets &&
      (d.webhookSecrets.authHeaderValue?.trim() ||
        Object.keys(d.webhookSecrets.headers ?? {}).length > 0)
        ? this.cryptoService.encrypt(JSON.stringify(d.webhookSecrets))
        : null;

    return this.databaseService.runInTenantTransaction(req.tenantId!, async (tx) => {
      const [created] = await tx
        .insert(waFlows)
        .values({
          tenantId: req.tenantId!,
          name: d.name.trim(),
          description: d.description?.trim() || null,
          triggerKeywords: d.triggerKeywords.map((k) => k.trim()).filter(Boolean),
          botId: d.botId || null,
          mode: d.mode,
          metaFlowId: d.metaFlowId?.trim() || null,
          flowJson: d.flowJson ?? null,
          metaCategories: d.metaCategories ?? ['OTHER'],
          dataApiVersion: d.dataApiVersion ?? '3.0',
          steps: d.steps,
          completionMessage: d.completionMessage.trim(),
          createDeal: d.createDeal,
          dealTitleTemplate: d.dealTitleTemplate,
          autoTag: d.autoTag?.trim() || null,
          encryptedSecrets,
          isActive: d.isActive,
        })
        .returning();
      return this.sanitizeFlow(created);
    });
  }

  @Patch(':id')
  async update(
    @Req() req: AuthenticatedRequest,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    const parsed = waFlowSchema.partial().safeParse(body);
    if (!parsed.success) {
      throw new BadRequestException(parsed.error.flatten());
    }

    const { webhookSecrets, clearWebhookSecrets, ...rest } = parsed.data;
    await this.validateStepWebhooks(rest.steps);

    if (rest.flowJson) {
      const validation = validateMetaFlowJson(rest.flowJson);
      if (!validation.valid) {
        throw new BadRequestException({
          message: validation.errors[0]?.message || 'Skema Flow JSON tidak valid.',
          validation,
        });
      }
    }

    const encryptedSecretsUpdate = clearWebhookSecrets
      ? null
      : webhookSecrets !== undefined
        ? webhookSecrets.authHeaderValue?.trim() ||
          Object.keys(webhookSecrets.headers ?? {}).length > 0
          ? this.cryptoService.encrypt(JSON.stringify(webhookSecrets))
          : null
        : undefined;

    return this.databaseService.runInTenantTransaction(req.tenantId!, async (tx) => {
      const [updated] = await tx
        .update(waFlows)
        .set({
          ...rest,
          ...(rest.name !== undefined ? { name: rest.name.trim() } : {}),
          ...(rest.description !== undefined
            ? { description: rest.description?.trim() || null }
            : {}),
          ...(rest.triggerKeywords !== undefined
            ? { triggerKeywords: rest.triggerKeywords.map((k) => k.trim()).filter(Boolean) }
            : {}),
          ...(rest.metaFlowId !== undefined
            ? { metaFlowId: rest.metaFlowId?.trim() || null }
            : {}),
          ...(rest.completionMessage !== undefined
            ? { completionMessage: rest.completionMessage.trim() }
            : {}),
          ...(rest.autoTag !== undefined ? { autoTag: rest.autoTag?.trim() || null } : {}),
          ...(encryptedSecretsUpdate !== undefined
            ? { encryptedSecrets: encryptedSecretsUpdate }
            : {}),
          updatedAt: new Date(),
        })
        .where(and(eq(waFlows.id, id), isNull(waFlows.deletedAt)))
        .returning();

      if (!updated) {
        throw new NotFoundException('WhatsApp Flow tidak ditemukan.');
      }
      return this.sanitizeFlow(updated);
    });
  }

  @Post(':id/duplicate')
  async duplicate(@Req() req: AuthenticatedRequest, @Param('id') id: string) {
    return this.databaseService.runInTenantTransaction(req.tenantId!, async (tx) => {
      const [source] = await tx
        .select()
        .from(waFlows)
        .where(and(eq(waFlows.id, id), isNull(waFlows.deletedAt)))
        .limit(1);
      if (!source) {
        throw new NotFoundException('WhatsApp Flow tidak ditemukan.');
      }

      const [created] = await tx
        .insert(waFlows)
        .values({
          tenantId: req.tenantId!,
          name: `Salinan - ${source.name}`.slice(0, 150),
          description: source.description,
          triggerKeywords: source.triggerKeywords,
          botId: source.botId,
          mode: source.mode,
          metaFlowId: null,
          flowJson: source.flowJson,
          metaStatus: 'DRAFT',
          metaCategories: source.metaCategories,
          dataApiVersion: source.dataApiVersion,
          steps: source.steps,
          completionMessage: source.completionMessage,
          createDeal: source.createDeal,
          dealTitleTemplate: source.dealTitleTemplate,
          autoTag: source.autoTag,
          encryptedSecrets: source.encryptedSecrets,
          isActive: false,
        })
        .returning();

      return this.sanitizeFlow(created);
    });
  }

  @Delete(':id')
  async remove(@Req() req: AuthenticatedRequest, @Param('id') id: string) {
    return this.databaseService.runInTenantTransaction(req.tenantId!, async (tx) => {
      const deleted = await tx
        .update(waFlows)
        .set({
          deletedAt: new Date(),
          deletedBy: req.user?.sub ?? null,
          isActive: false,
          updatedAt: new Date(),
        })
        .where(and(eq(waFlows.id, id), isNull(waFlows.deletedAt)))
        .returning({ id: waFlows.id, name: waFlows.name });
      if (!deleted.length) {
        throw new NotFoundException('WhatsApp Flow tidak ditemukan.');
      }

      await this.auditLogService.log(tx, {
        tenantId: req.tenantId!,
        actorUserId: req.user?.sub,
        actorEmail: req.user?.email,
        action: 'wa_flow.deleted',
        targetType: 'wa_flow',
        targetId: id,
        metadata: { name: deleted[0].name },
      });

      return { deleted: true };
    });
  }

  // ===== Meta Graph API Lifecycle Endpoints =====

  @Post(':id/validate-json')
  async validateFlowById(
    @Req() req: AuthenticatedRequest,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    const parsed = validateJsonSchema.safeParse(body ?? {});
    if (!parsed.success) throw new BadRequestException(parsed.error.flatten());

    return this.databaseService.runInTenantTransaction(req.tenantId!, async (tx) => {
      const [flow] = await tx
        .select()
        .from(waFlows)
        .where(and(eq(waFlows.id, id), isNull(waFlows.deletedAt)))
        .limit(1);
      if (!flow) throw new NotFoundException('WhatsApp Flow tidak ditemukan.');

      const flowJson =
        parsed.data.flowJson ??
        (parsed.data.generateFromSteps
          ? generateMetaFlowJsonFromSteps({ flowName: flow.name, steps: flow.steps ?? [] })
          : flow.flowJson ??
            generateMetaFlowJsonFromSteps({ flowName: flow.name, steps: flow.steps ?? [] }));

      return {
        flowJson,
        validation: validateMetaFlowJson(flowJson),
      };
    });
  }

  @Post(':id/meta/sync')
  @Roles('owner', 'admin')
  async syncToMeta(
    @Req() req: AuthenticatedRequest,
    @Param('id') id: string,
    @Body() body: { publicEndpointBaseUrl?: string },
  ) {
    return this.metaFlowsGraphService.syncFlowToMeta(
      req.tenantId!,
      req.user,
      id,
      body?.publicEndpointBaseUrl,
    );
  }

  @Post(':id/meta/publish')
  @Roles('owner', 'admin')
  async publishToMeta(@Req() req: AuthenticatedRequest, @Param('id') id: string) {
    return this.metaFlowsGraphService.publishFlowOnMeta(req.tenantId!, req.user, id);
  }

  @Post(':id/meta/deprecate')
  @Roles('owner', 'admin')
  async deprecateOnMeta(@Req() req: AuthenticatedRequest, @Param('id') id: string) {
    return this.metaFlowsGraphService.deprecateFlowOnMeta(req.tenantId!, req.user, id);
  }

  @Post(':id/meta/refresh-status')
  async refreshMetaStatus(@Req() req: AuthenticatedRequest, @Param('id') id: string) {
    return this.metaFlowsGraphService.refreshFlowMetaStatus(req.tenantId!, id);
  }

  // ===== Submissions (Backward-Compatible Array + Cursor-Based Pagination) =====

  @Get(':id/submissions')
  async submissions(
    @Req() req: AuthenticatedRequest,
    @Param('id') id: string,
    @Query('paginated') paginated?: string,
    @Query('cursor') cursor?: string,
    @Query('limit') limitParam?: string,
    @Query('q') searchQuery?: string,
    @Query('contactId') contactId?: string,
    @Query('source') source?: string,
  ) {
    const wantsPaginated = paginated === '1' || paginated === 'true' || Boolean(cursor);
    const limit = Math.min(100, Math.max(1, Number(limitParam) || (wantsPaginated ? 25 : 100)));
    const decoded = decodeSubmissionCursor(cursor);

    return this.databaseService.runInTenantTransaction(req.tenantId!, async (tx) => {
      const conditions: SQL[] = [eq(waFlowSubmissions.flowId, id)];

      if (contactId && UUID_RE.test(contactId)) {
        conditions.push(eq(waFlowSubmissions.contactId, contactId));
      }
      if (source === 'conversational' || source === 'native_nfm') {
        conditions.push(eq(waFlowSubmissions.source, source));
      }
      if (searchQuery?.trim()) {
        const pattern = `%${searchQuery.trim()}%`;
        conditions.push(
          or(
            ilike(contacts.name, pattern),
            ilike(contacts.phone, pattern),
            sql`${waFlowSubmissions.answers}::text ILIKE ${pattern}`,
          )!,
        );
      }

      if (!wantsPaginated) {
        return tx
          .select({
            id: waFlowSubmissions.id,
            answers: waFlowSubmissions.answers,
            dealId: waFlowSubmissions.dealId,
            status: waFlowSubmissions.status,
            source: waFlowSubmissions.source,
            waMessageId: waFlowSubmissions.waMessageId,
            createdAt: waFlowSubmissions.createdAt,
            contactId: waFlowSubmissions.contactId,
            contactName: contacts.name,
            contactPhone: contacts.phone,
          })
          .from(waFlowSubmissions)
          .leftJoin(contacts, eq(waFlowSubmissions.contactId, contacts.id))
          .where(and(...conditions))
          .orderBy(desc(waFlowSubmissions.createdAt), desc(waFlowSubmissions.id))
          .limit(limit);
      }

      const [totalRow] = await tx
        .select({ total: sql<number>`count(*)::int` })
        .from(waFlowSubmissions)
        .leftJoin(contacts, eq(waFlowSubmissions.contactId, contacts.id))
        .where(and(...conditions));

      if (decoded) {
        conditions.push(
          sql`(${waFlowSubmissions.createdAt}, ${waFlowSubmissions.id}) < (${decoded.ts}::timestamptz, ${decoded.id}::uuid)`,
        );
      }

      const rows = await tx
        .select({
          id: waFlowSubmissions.id,
          answers: waFlowSubmissions.answers,
          dealId: waFlowSubmissions.dealId,
          status: waFlowSubmissions.status,
          source: waFlowSubmissions.source,
          waMessageId: waFlowSubmissions.waMessageId,
          createdAt: waFlowSubmissions.createdAt,
          contactId: waFlowSubmissions.contactId,
          contactName: contacts.name,
          contactPhone: contacts.phone,
        })
        .from(waFlowSubmissions)
        .leftJoin(contacts, eq(waFlowSubmissions.contactId, contacts.id))
        .where(and(...conditions))
        .orderBy(desc(waFlowSubmissions.createdAt), desc(waFlowSubmissions.id))
        .limit(limit + 1);

      const hasMore = rows.length > limit;
      const items = hasMore ? rows.slice(0, limit) : rows;
      const last = items[items.length - 1];
      const nextCursor =
        hasMore && last ? encodeSubmissionCursor(new Date(last.createdAt), last.id) : null;

      return {
        items,
        nextCursor,
        hasMore,
        total: totalRow?.total ?? items.length,
      };
    });
  }
}
