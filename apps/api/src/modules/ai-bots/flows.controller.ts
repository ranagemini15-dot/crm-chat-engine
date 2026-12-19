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
import { contacts, waFlows, waFlowSubmissions } from '../../database/schema';
import { type AuthenticatedRequest, JwtAuthGuard } from '../auth/jwt-auth.guard';
import { Roles, RolesGuard } from '../auth/roles.guard';

const flowStepSchema = z.object({
  key: z
    .string()
    .min(1)
    .max(50)
    .regex(/^[a-zA-Z0-9_]+$/, 'Key field hanya boleh huruf, angka, dan _'),
  label: z.string().min(1).max(100),
  prompt: z.string().min(2).max(1000),
  fieldType: z.enum(['text', 'number', 'phone', 'select', 'email', 'date']).default('text'),
  options: z.array(z.string().min(1)).optional(),
  required: z.boolean().default(true),
  validationHint: z.string().max(200).optional(),
});

const waFlowSchema = z.object({
  name: z.string().min(2).max(150),
  description: z.string().max(500).nullable().optional(),
  triggerKeywords: z.array(z.string().min(1)).default([]),
  botId: z.string().uuid().nullable().optional(),
  mode: z.enum(['conversational', 'native_cloud_flow']).default('conversational'),
  metaFlowId: z.string().max(120).nullable().optional(),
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
});

@Controller('flows')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('owner', 'admin', 'supervisor')
export class FlowsController {
  constructor(
    private readonly databaseService: DatabaseService,
    private readonly auditLogService: AuditLogService,
  ) {}

  @Get()
  async list(@Req() req: AuthenticatedRequest) {
    return this.databaseService.runInTenantTransaction(req.tenantId!, async (tx) => {
      return tx
        .select()
        .from(waFlows)
        .where(isNull(waFlows.deletedAt))
        .orderBy(desc(waFlows.createdAt));
    });
  }

  @Post()
  async create(@Req() req: AuthenticatedRequest, @Body() body: unknown) {
    const parsed = waFlowSchema.safeParse(body);
    if (!parsed.success) {
      throw new BadRequestException(parsed.error.flatten());
    }

    const d = parsed.data;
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
          steps: d.steps,
          completionMessage: d.completionMessage.trim(),
          createDeal: d.createDeal,
          dealTitleTemplate: d.dealTitleTemplate,
          autoTag: d.autoTag?.trim() || null,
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
    const parsed = waFlowSchema.partial().safeParse(body);
    if (!parsed.success) {
      throw new BadRequestException(parsed.error.flatten());
    }

    return this.databaseService.runInTenantTransaction(req.tenantId!, async (tx) => {
      const [updated] = await tx
        .update(waFlows)
        .set({
          ...parsed.data,
          updatedAt: new Date(),
        })
        .where(eq(waFlows.id, id))
        .returning();

      if (!updated) {
        throw new NotFoundException('WhatsApp Flow tidak ditemukan.');
      }
      return updated;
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

  @Get(':id/submissions')
  async submissions(@Req() req: AuthenticatedRequest, @Param('id') id: string) {
    return this.databaseService.runInTenantTransaction(req.tenantId!, async (tx) => {
      return tx
        .select({
          id: waFlowSubmissions.id,
          answers: waFlowSubmissions.answers,
          dealId: waFlowSubmissions.dealId,
          status: waFlowSubmissions.status,
          createdAt: waFlowSubmissions.createdAt,
          contactName: contacts.name,
          contactPhone: contacts.phone,
        })
        .from(waFlowSubmissions)
        .leftJoin(contacts, eq(waFlowSubmissions.contactId, contacts.id))
        .where(eq(waFlowSubmissions.flowId, id))
        .orderBy(desc(waFlowSubmissions.createdAt))
        .limit(100);
    });
  }
}
