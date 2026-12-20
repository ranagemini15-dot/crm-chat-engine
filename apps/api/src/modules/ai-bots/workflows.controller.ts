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
  Req,
  UseGuards,
} from '@nestjs/common';
import { and, desc, eq, isNull } from 'drizzle-orm';
import { z } from 'zod';
import { CryptoService } from '../../common/crypto.service';
import { AuditLogService } from '../../database/audit-log.service';
import { DatabaseService } from '../../database/database.service';
import {
  automationWorkflowLogs,
  automationWorkflows,
  contacts,
} from '../../database/schema';
import { type AuthenticatedRequest, JwtAuthGuard } from '../auth/jwt-auth.guard';
import { Roles, RolesGuard } from '../auth/roles.guard';

const actionSchema = z.object({
  type: z.enum([
    'add_tag',
    'update_contact_field',
    'set_ticket_priority',
    'assign_agent',
    'create_deal',
    'send_whatsapp',
    'call_webhook',
  ]),
  config: z.record(z.unknown()).default({}),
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
  ]),
  triggerConfig: z.record(z.unknown()).default({}),
  actions: z.array(actionSchema).min(1).max(10),
  isActive: z.boolean().default(true),
  webhookSecrets: webhookSecretsSchema.optional(),
  clearWebhookSecrets: z.boolean().optional(),
});

@Controller('workflows')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('owner', 'admin', 'supervisor')
export class WorkflowsController {
  constructor(
    private readonly databaseService: DatabaseService,
    private readonly auditLogService: AuditLogService,
    private readonly cryptoService: CryptoService,
  ) {}

  private sanitizeWorkflow<T extends { encryptedSecrets?: string | null }>(row: T) {
    const { encryptedSecrets, ...safe } = row;
    return {
      ...safe,
      hasWebhookSecrets: Boolean(encryptedSecrets),
    };
  }

  private validateWebhookActions(actions: Array<{ type: string; config: Record<string, unknown> }>) {
    for (const act of actions) {
      if (act.type === 'call_webhook') {
        const rawUrl = String(act.config?.url ?? '').trim();
        if (rawUrl && !/^https?:\/\//i.test(rawUrl)) {
          throw new BadRequestException('URL webhook harus diawali http:// atau https://');
        }
      }
    }
  }

  @Get()
  async list(@Req() req: AuthenticatedRequest) {
    return this.databaseService.runInTenantTransaction(req.tenantId!, async (tx) => {
      const rows = await tx
        .select()
        .from(automationWorkflows)
        .where(isNull(automationWorkflows.deletedAt))
        .orderBy(desc(automationWorkflows.createdAt));
      return rows.map((r) => this.sanitizeWorkflow(r));
    });
  }

  @Post()
  async create(@Req() req: AuthenticatedRequest, @Body() body: unknown) {
    const parsed = workflowSchema.safeParse(body);
    if (!parsed.success) {
      throw new BadRequestException(parsed.error.flatten());
    }

    const d = parsed.data;
    this.validateWebhookActions(d.actions);
    const encryptedSecrets =
      d.webhookSecrets &&
      (d.webhookSecrets.authHeaderValue?.trim() ||
        Object.keys(d.webhookSecrets.headers ?? {}).length > 0)
        ? this.cryptoService.encrypt(JSON.stringify(d.webhookSecrets))
        : null;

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
          encryptedSecrets,
          isActive: d.isActive,
        })
        .returning();
      return this.sanitizeWorkflow(created);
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
      this.validateWebhookActions(rest.actions);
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
        .update(automationWorkflows)
        .set({
          ...rest,
          ...(rest.name !== undefined ? { name: rest.name.trim() } : {}),
          ...(encryptedSecretsUpdate !== undefined
            ? { encryptedSecrets: encryptedSecretsUpdate }
            : {}),
          updatedAt: new Date(),
        })
        .where(and(eq(automationWorkflows.id, id), isNull(automationWorkflows.deletedAt)))
        .returning();

      if (!updated) {
        throw new NotFoundException('Workflow tidak ditemukan.');
      }
      return this.sanitizeWorkflow(updated);
    });
  }

  @Delete(':id')
  async remove(@Req() req: AuthenticatedRequest, @Param('id') id: string) {
    return this.databaseService.runInTenantTransaction(req.tenantId!, async (tx) => {
      const deleted = await tx
        .update(automationWorkflows)
        .set({
          deletedAt: new Date(),
          deletedBy: req.user?.sub ?? null,
          isActive: false,
          updatedAt: new Date(),
        })
        .where(and(eq(automationWorkflows.id, id), isNull(automationWorkflows.deletedAt)))
        .returning({ id: automationWorkflows.id, name: automationWorkflows.name });
      if (!deleted.length) {
        throw new NotFoundException('Workflow tidak ditemukan.');
      }

      await this.auditLogService.log(tx, {
        tenantId: req.tenantId!,
        actorUserId: req.user?.sub,
        actorEmail: req.user?.email,
        action: 'automation_workflow.deleted',
        targetType: 'automation_workflow',
        targetId: id,
        metadata: { name: deleted[0].name },
      });

      return { deleted: true };
    });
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
}
