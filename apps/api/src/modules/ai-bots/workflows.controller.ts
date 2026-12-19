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
    'set_ticket_priority',
    'assign_agent',
    'create_deal',
    'send_whatsapp',
    'call_webhook',
  ]),
  config: z.record(z.unknown()).default({}),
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
  ]),
  triggerConfig: z.record(z.unknown()).default({}),
  actions: z.array(actionSchema).min(1),
  isActive: z.boolean().default(true),
});

@Controller('workflows')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('owner', 'admin', 'supervisor')
export class WorkflowsController {
  constructor(
    private readonly databaseService: DatabaseService,
    private readonly auditLogService: AuditLogService,
  ) {}

  @Get()
  async list(@Req() req: AuthenticatedRequest) {
    return this.databaseService.runInTenantTransaction(req.tenantId!, async (tx) => {
      return tx
        .select()
        .from(automationWorkflows)
        .where(isNull(automationWorkflows.deletedAt))
        .orderBy(desc(automationWorkflows.createdAt));
    });
  }

  @Post()
  async create(@Req() req: AuthenticatedRequest, @Body() body: unknown) {
    const parsed = workflowSchema.safeParse(body);
    if (!parsed.success) {
      throw new BadRequestException(parsed.error.flatten());
    }

    const d = parsed.data;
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
          isActive: d.isActive,
        })
        .returning();
      return created;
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

    return this.databaseService.runInTenantTransaction(req.tenantId!, async (tx) => {
      const [updated] = await tx
        .update(automationWorkflows)
        .set({
          ...parsed.data,
          updatedAt: new Date(),
        })
        .where(eq(automationWorkflows.id, id))
        .returning();

      if (!updated) {
        throw new NotFoundException('Workflow tidak ditemukan.');
      }
      return updated;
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
