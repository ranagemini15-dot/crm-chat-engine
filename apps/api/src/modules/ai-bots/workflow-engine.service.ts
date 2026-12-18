import { Injectable } from '@nestjs/common';
import { eq, sql } from 'drizzle-orm';
import { PinoLogger } from 'nestjs-pino';
import { RoutingPurpose } from '@crm/shared';
import { DatabaseService } from '../../database/database.service';
import {
  automationWorkflowLogs,
  automationWorkflows,
  contacts,
  conversations,
  salesDeals,
  type WorkflowActionStep,
} from '../../database/schema';
import { ChannelRouterService } from '../messaging/channel-router.service';

export type WorkflowTriggerType =
  | 'message_received'
  | 'keyword_match'
  | 'ctwa_lead'
  | 'flow_completed'
  | 'ticket_escalated';

@Injectable()
export class WorkflowEngineService {
  constructor(
    private readonly databaseService: DatabaseService,
    private readonly channelRouter: ChannelRouterService,
    private readonly logger: PinoLogger,
  ) {
    this.logger.setContext(WorkflowEngineService.name);
  }

  async evaluateAndRun(params: {
    tenantId: string;
    triggerType: WorkflowTriggerType;
    contactId: string;
    conversationId: string;
    channelId: string;
    phone: string;
    text?: string;
    contactName?: string | null;
  }): Promise<void> {
    const activeWorkflows = await this.databaseService.runInTenantTransaction(
      params.tenantId,
      async (tx) => {
        return tx
          .select()
          .from(automationWorkflows)
          .where(eq(automationWorkflows.isActive, true));
      },
    );

    const matching = activeWorkflows.filter((wf) => {
      if (wf.triggerType !== params.triggerType) return false;
      if (params.triggerType === 'keyword_match') {
        const keywords = Array.isArray(wf.triggerConfig?.keywords)
          ? (wf.triggerConfig.keywords as string[])
          : String(wf.triggerConfig?.keywords ?? '')
              .split(',')
              .map((k) => k.trim())
              .filter(Boolean);
        const lower = (params.text ?? '').toLowerCase();
        return keywords.some((kw) => kw && lower.includes(kw.toLowerCase()));
      }
      return true;
    });

    for (const wf of matching) {
      await this.executeWorkflow(wf, params);
    }
  }

  private async executeWorkflow(
    wf: typeof automationWorkflows.$inferSelect,
    params: {
      tenantId: string;
      contactId: string;
      conversationId: string;
      channelId: string;
      phone: string;
      contactName?: string | null;
    },
  ): Promise<void> {
    const executedNotes: string[] = [];
    let status = 'success';

    try {
      for (const action of (wf.actions ?? []) as WorkflowActionStep[]) {
        if (action.type === 'add_tag') {
          const tag = String(action.config?.tag ?? '').trim();
          if (tag) {
            await this.databaseService.runInTenantTransaction(params.tenantId, async (tx) => {
              await tx
                .update(contacts)
                .set({
                  tags: sql`CASE WHEN NOT (${tag} = ANY(tags)) THEN array_append(tags, ${tag}) ELSE tags END`,
                  updatedAt: new Date(),
                })
                .where(eq(contacts.id, params.contactId));
            });
            executedNotes.push(`Tag "${tag}" ditambahkan`);
          }
        } else if (action.type === 'set_ticket_priority') {
          const priority = String(action.config?.priority ?? 'high');
          await this.databaseService.runInTenantTransaction(params.tenantId, async (tx) => {
            await tx
              .update(conversations)
              .set({ ticketPriority: priority, updatedAt: new Date() })
              .where(eq(conversations.id, params.conversationId));
          });
          executedNotes.push(`Prioritas tiket -> ${priority}`);
        } else if (action.type === 'assign_agent') {
          const agentId = String(action.config?.agentId ?? '').trim();
          if (agentId) {
            await this.databaseService.runInTenantTransaction(params.tenantId, async (tx) => {
              await tx
                .update(conversations)
                .set({ assignedAgentId: agentId, updatedAt: new Date() })
                .where(eq(conversations.id, params.conversationId));
            });
            executedNotes.push(`Ditugaskan ke agen`);
          }
        } else if (action.type === 'create_deal') {
          const title = String(action.config?.title ?? 'Prospek Otomatis').replace(
            /\{\{\s*name\s*\}\}/gi,
            params.contactName || params.phone,
          );
          await this.databaseService.runInTenantTransaction(params.tenantId, async (tx) => {
            await tx.insert(salesDeals).values({
              tenantId: params.tenantId,
              contactId: params.contactId,
              title,
              stage: String(action.config?.stage ?? 'new'),
              notes: `Dibuat otomatis oleh Workflow "${wf.name}"`,
            });
          });
          executedNotes.push(`Deal "${title}" dibuat`);
        } else if (action.type === 'send_whatsapp') {
          const msg = String(action.config?.message ?? '').trim();
          if (msg) {
            try {
              await this.channelRouter.sendMessage({
                tenantId: params.tenantId,
                purpose: RoutingPurpose.CS_SUPPORT,
                recipientPhone: params.phone,
                preferredChannelId: params.channelId,
                text: msg.replace(/\{\{\s*name\s*\}\}/gi, params.contactName || 'Kak'),
              });
              executedNotes.push('Pesan otomatis terkirim');
            } catch {
              executedNotes.push('Pesan otomatis gagal terkirim');
            }
          }
        } else if (action.type === 'call_webhook') {
          const url = String(action.config?.url ?? '').trim();
          if (url) {
            try {
              await fetch(url, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                  workflowId: wf.id,
                  workflowName: wf.name,
                  tenantId: params.tenantId,
                  contactId: params.contactId,
                  phone: params.phone,
                }),
              });
              executedNotes.push(`Webhook dipanggil`);
            } catch {
              executedNotes.push(`Webhook gagal`);
            }
          }
        }
      }
    } catch (err) {
      status = 'failed';
      executedNotes.push(err instanceof Error ? err.message : 'Error');
    }

    await this.databaseService.runInTenantTransaction(params.tenantId, async (tx) => {
      await tx.insert(automationWorkflowLogs).values({
        tenantId: params.tenantId,
        workflowId: wf.id,
        contactId: params.contactId,
        status,
        summary: executedNotes.join(' • ') || 'Selesai',
      });

      await tx
        .update(automationWorkflows)
        .set({
          runsCount: sql`${automationWorkflows.runsCount} + 1`,
          lastRunAt: new Date(),
          updatedAt: new Date(),
        })
        .where(eq(automationWorkflows.id, wf.id));
    });
  }
}
