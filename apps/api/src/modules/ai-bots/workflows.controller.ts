import { createHash, randomBytes } from 'node:crypto';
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
import { and, desc, eq, isNull } from 'drizzle-orm';
import { z } from 'zod';
import { CryptoService } from '../../common/crypto.service';
import { assertSafeOutboundUrl } from '../../common/ssrf-guard.util';
import { AuditLogService } from '../../database/audit-log.service';
import { DatabaseService } from '../../database/database.service';
import {
  automationWorkflowLogs,
  automationWorkflows,
  contacts,
  type WorkflowActionStep,
} from '../../database/schema';
import { type AuthenticatedRequest, JwtAuthGuard } from '../auth/jwt-auth.guard';
import { Roles, RolesGuard } from '../auth/roles.guard';
import { WorkflowEngineService } from './workflow-engine.service';
import { validateWorkflowDefinition } from './workflow-validator.util';

const actionTypeEnum = z.enum([
  'add_tag',
  'remove_tag',
  'update_contact_field',
  'set_ticket_priority',
  'assign_agent',
  'create_deal',
  'send_whatsapp',
  'call_webhook',
  'delay',
  'condition',
  'add_loyalty_points',
  'redeem_loyalty_points',
]);

const actionSchema: z.ZodType<WorkflowActionStep, z.ZodTypeDef, unknown> = z.lazy(() =>
  z.object({
    id: z.string().max(80).optional(),
    label: z.string().max(160).optional(),
    type: actionTypeEnum,
    config: z.record(z.unknown()).default({}),
    thenActions: z.array(actionSchema).max(15).optional(),
    elseActions: z.array(actionSchema).max(15).optional(),
  }),
);

const exitConditionSchema = z.object({
  type: z.enum(['on_contact_reply', 'on_order_paid', 'on_tag_added', 'on_handover', 'on_opt_out']),
  tag: z.string().max(80).optional(),
});

const quietHoursSchema = z.object({
  enabled: z.boolean().optional(),
  useTenantHours: z.boolean().optional(),
  startHour: z.number().int().min(0).max(23).optional(),
  endHour: z.number().int().min(0).max(23).optional(),
  workDays: z.array(z.number().int().min(0).max(6)).max(7).optional(),
});

const settingsSchema = z.object({
  allowReEntry: z.boolean().optional(),
  reEntryCooldownMinutes: z.number().int().min(0).max(43200).optional(),
  maxExecutionsPerContact: z.number().int().min(1).max(1000).optional(),
  quietHours: quietHoursSchema.optional(),
});

const webhookSecretsSchema = z.object({
  authHeaderName: z.string().max(100).optional(),
  authHeaderValue: z.string().max(500).optional(),
  headers: z.record(z.string().max(500)).optional(),
});

const workflowSchema = z.object({
  name: z.string().min(2).max(150),
  description: z.string().max(500).nullable().optional(),
  triggerType: z.enum([
    'message_received',
    'keyword_match',
    'ctwa_lead',
    'flow_completed',
    'ticket_escalated',
    'first_greeting',
    'out_of_office',
    'contact_created',
    'tag_added',
    'tag_removed',
    'order_created',
    'order_paid',
    'abandoned_cart',
    'no_reply_timeout',
    'loyalty_tier_upgraded',
    'scheduled',
    'webhook_trigger',
  ]),
  triggerConfig: z.record(z.unknown()).default({}),
  actions: z.array(actionSchema).min(1).max(25),
  exitConditions: z.array(exitConditionSchema).max(10).default([]),
  settings: settingsSchema.default({}),
  isActive: z.boolean().default(true),
  webhookSecrets: webhookSecretsSchema.optional(),
  clearWebhookSecrets: z.boolean().optional(),
});

function sha256Hex(input: string): string {
  return createHash('sha256').update(input).digest('hex');
}

function generateWebhookToken(): string {
  return `wfh_${randomBytes(24).toString('hex')}`;
}

@Controller('workflows')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('owner', 'admin', 'supervisor')
export class WorkflowsController {
  constructor(
    private readonly databaseService: DatabaseService,
    private readonly auditLogService: AuditLogService,
    private readonly cryptoService: CryptoService,
    private readonly workflowEngine: WorkflowEngineService,
  ) {}

  private sanitizeWorkflow<
    T extends {
      encryptedSecrets?: string | null;
      webhookTokenHash?: string | null;
      encryptedWebhookToken?: string | null;
    },
  >(
    row: T,
    extra?: {
      activeWaitingCount?: number;
      stats?: {
        totalEnrolled: number;
        activeWaiting: number;
        goalExitedCount: number;
        failedCount: number;
        conversionRatePct: number;
      };
    },
  ) {
    const {
      encryptedSecrets,
      webhookTokenHash,
      encryptedWebhookToken,
      ...safe
    } = row;
    return {
      ...safe,
      hasWebhookSecrets: Boolean(encryptedSecrets),
      hasWebhookTriggerToken: Boolean(webhookTokenHash || encryptedWebhookToken),
      ...(extra ?? {}),
    };
  }

  private async validateWebhookActionsRecursive(actions: WorkflowActionStep[]) {
    for (const act of actions) {
      if (act.type === 'call_webhook') {
        const rawUrl = String(act.config?.url ?? '').trim();
        if (rawUrl) {
          if (!/^https?:\/\//i.test(rawUrl)) {
            throw new BadRequestException('URL webhook harus diawali http:// atau https://');
          }
          try {
            await assertSafeOutboundUrl(rawUrl);
          } catch (err) {
            throw new BadRequestException(
              `URL webhook diblokir oleh kebijakan keamanan: ${err instanceof Error ? err.message : 'URL tidak aman'}`,
            );
          }
        }
      }
      if (act.thenActions?.length) {
        await this.validateWebhookActionsRecursive(act.thenActions);
      }
      if (act.elseActions?.length) {
        await this.validateWebhookActionsRecursive(act.elseActions);
      }
    }
  }

  @Get()
  async list(@Req() req: AuthenticatedRequest) {
    const batchStats = await this.workflowEngine.getBatchWorkflowStats(req.tenantId!);
    return this.databaseService.runInTenantTransaction(req.tenantId!, async (tx) => {
      const rows = await tx
        .select()
        .from(automationWorkflows)
        .where(isNull(automationWorkflows.deletedAt))
        .orderBy(desc(automationWorkflows.createdAt));

      return rows.map((r) => {
        const s = batchStats.get(r.id) ?? {
          totalEnrolled: 0,
          activeWaiting: 0,
          goalExitedCount: 0,
          failedCount: 0,
          conversionRatePct: 0,
        };
        return this.sanitizeWorkflow(r, {
          activeWaitingCount: s.activeWaiting,
          stats: s,
        });
      });
    });
  }

  @Post('validate')
  async validateWorkflow(@Req() req: AuthenticatedRequest, @Body() body: unknown) {
    const partialSchema = workflowSchema
      .partial()
      .extend({
        id: z.string().uuid().optional(),
        triggerType: workflowSchema.shape.triggerType,
        actions: z.array(actionSchema).max(25).default([]),
      });
    const parsed = partialSchema.safeParse(body);
    if (!parsed.success) {
      throw new BadRequestException(parsed.error.flatten());
    }

    const activeOthers = await this.databaseService.runInTenantTransaction(
      req.tenantId!,
      async (tx) =>
        tx
          .select({
            id: automationWorkflows.id,
            name: automationWorkflows.name,
            triggerType: automationWorkflows.triggerType,
            triggerConfig: automationWorkflows.triggerConfig,
            actions: automationWorkflows.actions,
          })
          .from(automationWorkflows)
          .where(and(eq(automationWorkflows.isActive, true), isNull(automationWorkflows.deletedAt))),
    );

    return validateWorkflowDefinition(
      {
        id: parsed.data.id,
        name: parsed.data.name,
        triggerType: parsed.data.triggerType,
        triggerConfig: parsed.data.triggerConfig ?? {},
        actions: parsed.data.actions ?? [],
        exitConditions: parsed.data.exitConditions ?? [],
        settings: parsed.data.settings ?? {},
      },
      activeOthers,
    );
  }

  @Get(':id')
  async getOne(@Req() req: AuthenticatedRequest, @Param('id') id: string) {
    return this.databaseService.runInTenantTransaction(req.tenantId!, async (tx) => {
      const [row] = await tx
        .select()
        .from(automationWorkflows)
        .where(and(eq(automationWorkflows.id, id), isNull(automationWorkflows.deletedAt)))
        .limit(1);
      if (!row) {
        throw new NotFoundException('Workflow tidak ditemukan.');
      }
      return this.sanitizeWorkflow(row);
    });
  }

  @Post()
  async create(@Req() req: AuthenticatedRequest, @Body() body: unknown) {
    const parsed = workflowSchema.safeParse(body);
    if (!parsed.success) {
      throw new BadRequestException(parsed.error.flatten());
    }

    const d = parsed.data;
    await this.validateWebhookActionsRecursive(d.actions);

    if (d.isActive) {
      const activeOthers = await this.databaseService.runInTenantTransaction(
        req.tenantId!,
        async (tx) =>
          tx
            .select({
              id: automationWorkflows.id,
              name: automationWorkflows.name,
              triggerType: automationWorkflows.triggerType,
              triggerConfig: automationWorkflows.triggerConfig,
              actions: automationWorkflows.actions,
            })
            .from(automationWorkflows)
            .where(and(eq(automationWorkflows.isActive, true), isNull(automationWorkflows.deletedAt))),
      );
      const graphCheck = validateWorkflowDefinition(
        {
          name: d.name,
          triggerType: d.triggerType,
          triggerConfig: d.triggerConfig,
          actions: d.actions,
          exitConditions: d.exitConditions,
          settings: d.settings,
        },
        activeOthers,
      );
      if (!graphCheck.valid) {
        throw new BadRequestException(graphCheck.errors.map((e) => e.message).join(' '));
      }
    }
    const encryptedSecrets =
      d.webhookSecrets &&
      (d.webhookSecrets.authHeaderValue?.trim() ||
        Object.keys(d.webhookSecrets.headers ?? {}).length > 0)
        ? this.cryptoService.encrypt(JSON.stringify(d.webhookSecrets))
        : null;

    let generatedWebhookToken: string | null = null;
    let webhookTokenHash: string | null = null;
    let encryptedWebhookToken: string | null = null;
    if (d.triggerType === 'webhook_trigger') {
      generatedWebhookToken = generateWebhookToken();
      webhookTokenHash = sha256Hex(generatedWebhookToken);
      encryptedWebhookToken = this.cryptoService.encrypt(generatedWebhookToken);
    }

    return this.databaseService.runInTenantTransaction(req.tenantId!, async (tx) => {
      const [created] = await tx
        .insert(automationWorkflows)
        .values({
          tenantId: req.tenantId!,
          name: d.name.trim(),
          description: d.description?.trim() || null,
          triggerType: d.triggerType,
          triggerConfig: d.triggerConfig,
          actions: d.actions,
          exitConditions: d.exitConditions,
          settings: d.settings,
          encryptedSecrets,
          webhookTokenHash,
          encryptedWebhookToken,
          isActive: d.isActive,
        })
        .returning();
      return {
        ...this.sanitizeWorkflow(created, { activeWaitingCount: 0 }),
        ...(generatedWebhookToken ? { webhookTriggerToken: generatedWebhookToken } : {}),
      };
    });
  }

  @Patch(':id')
  async update(
    @Req() req: AuthenticatedRequest,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    const parsed = workflowSchema.partial().safeParse(body);
    if (!parsed.success) {
      throw new BadRequestException(parsed.error.flatten());
    }

    const { webhookSecrets, clearWebhookSecrets, ...rest } = parsed.data;
    if (rest.actions) {
      await this.validateWebhookActionsRecursive(rest.actions);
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
      const [existing] = await tx
        .select()
        .from(automationWorkflows)
        .where(and(eq(automationWorkflows.id, id), isNull(automationWorkflows.deletedAt)))
        .limit(1);
      if (!existing) {
        throw new NotFoundException('Workflow tidak ditemukan.');
      }

      const nextIsActive = rest.isActive ?? existing.isActive;
      if (nextIsActive) {
        const activeOthers = await tx
          .select({
            id: automationWorkflows.id,
            name: automationWorkflows.name,
            triggerType: automationWorkflows.triggerType,
            triggerConfig: automationWorkflows.triggerConfig,
            actions: automationWorkflows.actions,
          })
          .from(automationWorkflows)
          .where(and(eq(automationWorkflows.isActive, true), isNull(automationWorkflows.deletedAt)));
        const graphCheck = validateWorkflowDefinition(
          {
            id: existing.id,
            name: rest.name ?? existing.name,
            triggerType: rest.triggerType ?? existing.triggerType,
            triggerConfig: rest.triggerConfig ?? existing.triggerConfig,
            actions: rest.actions ?? existing.actions,
            exitConditions: rest.exitConditions ?? existing.exitConditions,
            settings: rest.settings ?? existing.settings,
          },
          activeOthers,
        );
        if (!graphCheck.valid) {
          throw new BadRequestException(graphCheck.errors.map((e) => e.message).join(' '));
        }
      }

      let generatedWebhookToken: string | null = null;
      let tokenPatch: { webhookTokenHash?: string; encryptedWebhookToken?: string } = {};
      if (rest.triggerType === 'webhook_trigger' && !existing.webhookTokenHash) {
        generatedWebhookToken = generateWebhookToken();
        tokenPatch = {
          webhookTokenHash: sha256Hex(generatedWebhookToken),
          encryptedWebhookToken: this.cryptoService.encrypt(generatedWebhookToken),
        };
      }

      const [updated] = await tx
        .update(automationWorkflows)
        .set({
          ...rest,
          ...(rest.name !== undefined ? { name: rest.name.trim() } : {}),
          ...(encryptedSecretsUpdate !== undefined
            ? { encryptedSecrets: encryptedSecretsUpdate }
            : {}),
          ...tokenPatch,
          updatedAt: new Date(),
        })
        .where(and(eq(automationWorkflows.id, id), isNull(automationWorkflows.deletedAt)))
        .returning();

      return {
        ...this.sanitizeWorkflow(updated),
        ...(generatedWebhookToken ? { webhookTriggerToken: generatedWebhookToken } : {}),
      };
    });
  }

  @Post(':id/duplicate')
  async duplicate(@Req() req: AuthenticatedRequest, @Param('id') id: string) {
    return this.databaseService.runInTenantTransaction(req.tenantId!, async (tx) => {
      const [source] = await tx
        .select()
        .from(automationWorkflows)
        .where(and(eq(automationWorkflows.id, id), isNull(automationWorkflows.deletedAt)))
        .limit(1);
      if (!source) {
        throw new NotFoundException('Workflow tidak ditemukan.');
      }

      let webhookTokenHash: string | null = null;
      let encryptedWebhookToken: string | null = null;
      let generatedWebhookToken: string | null = null;
      if (source.triggerType === 'webhook_trigger') {
        generatedWebhookToken = generateWebhookToken();
        webhookTokenHash = sha256Hex(generatedWebhookToken);
        encryptedWebhookToken = this.cryptoService.encrypt(generatedWebhookToken);
      }

      const [created] = await tx
        .insert(automationWorkflows)
        .values({
          tenantId: req.tenantId!,
          name: `Salinan - ${source.name}`.slice(0, 150),
          description: source.description,
          triggerType: source.triggerType,
          triggerConfig: source.triggerConfig,
          actions: source.actions,
          exitConditions: source.exitConditions,
          settings: source.settings,
          encryptedSecrets: source.encryptedSecrets,
          webhookTokenHash,
          encryptedWebhookToken,
          isActive: false,
        })
        .returning();

      return {
        ...this.sanitizeWorkflow(created, { activeWaitingCount: 0 }),
        ...(generatedWebhookToken ? { webhookTriggerToken: generatedWebhookToken } : {}),
      };
    });
  }

  @Post(':id/rotate-webhook-token')
  async rotateWebhookToken(@Req() req: AuthenticatedRequest, @Param('id') id: string) {
    const token = generateWebhookToken();
    const webhookTokenHash = sha256Hex(token);
    const encryptedWebhookToken = this.cryptoService.encrypt(token);

    return this.databaseService.runInTenantTransaction(req.tenantId!, async (tx) => {
      const [updated] = await tx
        .update(automationWorkflows)
        .set({
          webhookTokenHash,
          encryptedWebhookToken,
          updatedAt: new Date(),
        })
        .where(and(eq(automationWorkflows.id, id), isNull(automationWorkflows.deletedAt)))
        .returning({ id: automationWorkflows.id, name: automationWorkflows.name });

      if (!updated) {
        throw new NotFoundException('Workflow tidak ditemukan.');
      }

      await this.auditLogService.log(tx, {
        tenantId: req.tenantId!,
        actorUserId: req.user?.sub,
        actorEmail: req.user?.email,
        action: 'automation_workflow.webhook_token_rotated',
        targetType: 'automation_workflow',
        targetId: id,
        metadata: { name: updated.name },
      });

      return { workflowId: id, webhookTriggerToken: token };
    });
  }

  @Delete(':id')
  async remove(@Req() req: AuthenticatedRequest, @Param('id') id: string) {
    const deleted = await this.databaseService.runInTenantTransaction(req.tenantId!, async (tx) => {
      const rows = await tx
        .update(automationWorkflows)
        .set({
          deletedAt: new Date(),
          deletedBy: req.user?.sub ?? null,
          isActive: false,
          updatedAt: new Date(),
        })
        .where(and(eq(automationWorkflows.id, id), isNull(automationWorkflows.deletedAt)))
        .returning({ id: automationWorkflows.id, name: automationWorkflows.name });
      if (!rows.length) {
        throw new NotFoundException('Workflow tidak ditemukan.');
      }

      await this.auditLogService.log(tx, {
        tenantId: req.tenantId!,
        actorUserId: req.user?.sub,
        actorEmail: req.user?.email,
        action: 'automation_workflow.deleted',
        targetType: 'automation_workflow',
        targetId: id,
        metadata: { name: rows[0].name },
      });

      return rows[0];
    });

    await this.workflowEngine
      .cancelWorkflowWaitingExecutions(req.tenantId!, deleted.id, 'Workflow dihapus oleh admin.')
      .catch(() => 0);

    return { deleted: true };
  }

  @Get(':id/logs')
  async logs(@Req() req: AuthenticatedRequest, @Param('id') id: string) {
    return this.databaseService.runInTenantTransaction(req.tenantId!, async (tx) => {
      return tx
        .select({
          id: automationWorkflowLogs.id,
          status: automationWorkflowLogs.status,
          summary: automationWorkflowLogs.summary,
          createdAt: automationWorkflowLogs.createdAt,
          contactName: contacts.name,
          contactPhone: contacts.phone,
        })
        .from(automationWorkflowLogs)
        .leftJoin(contacts, eq(automationWorkflowLogs.contactId, contacts.id))
        .where(eq(automationWorkflowLogs.workflowId, id))
        .orderBy(desc(automationWorkflowLogs.createdAt))
        .limit(50);
    });
  }

  @Get(':id/analytics')
  async analytics(@Req() req: AuthenticatedRequest, @Param('id') id: string) {
    return this.workflowEngine.getWorkflowAnalytics(req.tenantId!, id);
  }

  @Get(':id/executions')
  async listExecutions(
    @Req() req: AuthenticatedRequest,
    @Param('id') id: string,
    @Query('status') status?: string,
    @Query('search') search?: string,
  ) {
    return this.workflowEngine.getRecentExecutions(req.tenantId!, id, { status, search });
  }

  @Get(':id/executions/:executionId/steps')
  async getExecutionSteps(
    @Req() req: AuthenticatedRequest,
    @Param('id') id: string,
    @Param('executionId') executionId: string,
  ) {
    return this.workflowEngine.getExecutionSteps(req.tenantId!, id, executionId);
  }

  @Post(':id/executions/:executionId/cancel')
  async cancelExecution(
    @Req() req: AuthenticatedRequest,
    @Param('id') id: string,
    @Param('executionId') executionId: string,
  ) {
    const cancelled = await this.workflowEngine.cancelExecution(req.tenantId!, id, executionId);
    if (!cancelled) {
      throw new NotFoundException('Eksekusi aktif tidak ditemukan atau sudah selesai.');
    }
    return { cancelled: true };
  }
}
