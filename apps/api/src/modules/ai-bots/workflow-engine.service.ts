import { Injectable } from '@nestjs/common';
import { and, eq, isNull, sql } from 'drizzle-orm';
import { PinoLogger } from 'nestjs-pino';
import { RoutingPurpose } from '@crm/shared';
import { CryptoService } from '../../common/crypto.service';
import { safeOutboundFetch } from '../../common/ssrf-guard.util';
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
import { HandoverService } from './handover.service';

export type WorkflowTriggerType =
  | 'message_received'
  | 'keyword_match'
  | 'ctwa_lead'
  | 'flow_completed'
  | 'ticket_escalated'
  | 'first_greeting'
  | 'out_of_office';

const MAX_WORKFLOWS_PER_EVENT = 5;
const MAX_ACTIONS_PER_WORKFLOW = 10;
const MAX_REGEX_LENGTH = 120;

@Injectable()
export class WorkflowEngineService {
  constructor(
    private readonly databaseService: DatabaseService,
    private readonly channelRouter: ChannelRouterService,
    private readonly handoverService: HandoverService,
    private readonly cryptoService: CryptoService,
    private readonly logger: PinoLogger,
  ) {
    this.logger.setContext(WorkflowEngineService.name);
  }

  private matchesKeyword(text: string, keyword: string, matchType: string): boolean {
    const cleanText = text.trim();
    const cleanKw = keyword.trim();
    if (!cleanKw) return false;

    const mode = matchType.toLowerCase();
    if (mode === 'exact') {
      return cleanText.toLowerCase() === cleanKw.toLowerCase();
    }
    if (mode === 'regex') {
      if (cleanKw.length > MAX_REGEX_LENGTH) return false;
      // Tolak pola bersarang berisiko ReDoS
      if (/(\([^)]*[+*][^)]*\))[+*]/.test(cleanKw) || /\.\*\.\*/.test(cleanKw)) {
        return false;
      }
      try {
        return new RegExp(cleanKw, 'i').test(cleanText);
      } catch {
        return false;
      }
    }
    return cleanText.toLowerCase().includes(cleanKw.toLowerCase());
  }

  private decryptWorkflowHeaders(encryptedSecrets?: string | null): Record<string, string> {
    if (!encryptedSecrets) return {};
    try {
      const raw = this.cryptoService.decrypt(encryptedSecrets);
      const parsed = JSON.parse(raw) as {
        headers?: Record<string, unknown>;
        authHeaderName?: string;
        authHeaderValue?: string;
      };
      const out: Record<string, string> = {};
      if (parsed.headers && typeof parsed.headers === 'object') {
        for (const [k, v] of Object.entries(parsed.headers)) {
          if (k.trim() && typeof v === 'string' && v.trim()) {
            out[k.trim()] = v.trim();
          }
        }
      }
      if (parsed.authHeaderName?.trim() && parsed.authHeaderValue?.trim()) {
        out[parsed.authHeaderName.trim()] = parsed.authHeaderValue.trim();
      }
      return out;
    } catch {
      this.logger.warn('Failed to decrypt automation workflow secrets');
      return {};
    }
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
  }): Promise<{ matchedCount: number; handedOver: boolean }> {
    const activeWorkflows = await this.databaseService.runInTenantTransaction(
      params.tenantId,
      async (tx) => {
        return tx
          .select()
          .from(automationWorkflows)
          .where(
            and(eq(automationWorkflows.isActive, true), isNull(automationWorkflows.deletedAt)),
          );
      },
    );

    const matching = activeWorkflows
      .filter((wf) => {
        if (wf.triggerType !== params.triggerType) return false;
        if (params.triggerType === 'keyword_match') {
          const keywords = Array.isArray(wf.triggerConfig?.keywords)
            ? (wf.triggerConfig.keywords as string[])
            : String(wf.triggerConfig?.keywords ?? '')
                .split(',')
                .map((k) => k.trim())
                .filter(Boolean);
          const matchType = String(wf.triggerConfig?.matchType ?? 'contains');
          const text = params.text ?? '';
          return keywords.some((kw) => this.matchesKeyword(text, String(kw ?? ''), matchType));
        }
        return true;
      })
      .slice(0, MAX_WORKFLOWS_PER_EVENT);

    let handedOver = false;
    for (const wf of matching) {
      const res = await this.executeWorkflow(wf, params);
      if (res.handedOver) {
        handedOver = true;
        // Stop workflow berikutnya bila percakapan sudah diserahkan ke manusia
        break;
      }
    }

    return { matchedCount: matching.length, handedOver };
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
  ): Promise<{ handedOver: boolean }> {
    const executedNotes: string[] = [];
    let status: 'success' | 'partial' | 'failed' = 'success';
    let handedOver = false;
    const rawActions = (wf.actions ?? []) as WorkflowActionStep[];
    const actionsToRun = rawActions.slice(0, MAX_ACTIONS_PER_WORKFLOW);
    if (rawActions.length > MAX_ACTIONS_PER_WORKFLOW) {
      executedNotes.push(`Dibatasi maks ${MAX_ACTIONS_PER_WORKFLOW} aksi (anti-loop)`);
    }

    try {
      for (const action of actionsToRun) {
        const actionType = String(action.type ?? '');
        const cfg = (action.config ?? {}) as Record<string, unknown>;

        if (actionType === 'add_tag') {
          const tag = String(cfg.tag ?? '').trim();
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
        } else if (actionType === 'update_contact_field') {
          const field = String(cfg.field ?? '').trim();
          const value = String(cfg.value ?? '').trim();
          if (field && value) {
            await this.databaseService.runInTenantTransaction(params.tenantId, async (tx) => {
              if (field === 'name') {
                await tx
                  .update(contacts)
                  .set({ name: value, updatedAt: new Date() })
                  .where(eq(contacts.id, params.contactId));
              } else if (field === 'email') {
                await tx
                  .update(contacts)
                  .set({ email: value, updatedAt: new Date() })
                  .where(eq(contacts.id, params.contactId));
              } else if (field === 'tag') {
                await tx
                  .update(contacts)
                  .set({
                    tags: sql`CASE WHEN NOT (${value} = ANY(tags)) THEN array_append(tags, ${value}) ELSE tags END`,
                    updatedAt: new Date(),
                  })
                  .where(eq(contacts.id, params.contactId));
              } else {
                await tx
                  .update(contacts)
                  .set({
                    metadata: sql`COALESCE(metadata, '{}'::jsonb) || jsonb_build_object(${field}, ${value})`,
                    updatedAt: new Date(),
                  })
                  .where(eq(contacts.id, params.contactId));
              }
            });
            executedNotes.push(`Field kontak "${field}" diperbarui`);
          }
        } else if (actionType === 'set_ticket_priority') {
          const priority = String(cfg.priority ?? 'high');
          await this.databaseService.runInTenantTransaction(params.tenantId, async (tx) => {
            await tx
              .update(conversations)
              .set({ ticketPriority: priority, updatedAt: new Date() })
              .where(eq(conversations.id, params.conversationId));
          });
          executedNotes.push(`Prioritas tiket -> ${priority}`);
        } else if (actionType === 'assign_agent') {
          const agentId = String(cfg.agentId ?? '').trim();
          const team = String(cfg.team ?? '').trim();
          const notifyCustomer = cfg.notifyCustomer === true;
          const assignMode = agentId ? 'agent' : team ? 'team' : 'unassigned';

          await this.handoverService.requestHandover({
            tenantId: params.tenantId,
            conversationId: params.conversationId,
            phone: params.phone,
            channelId: params.channelId,
            contactId: params.contactId,
            reason: `Alih tugas otomatis dari Workflow "${wf.name}"`,
            notifyCustomer,
            assignMode,
            assignedAgentId: agentId || null,
            assignedTeam: team || null,
          });
          handedOver = true;
          executedNotes.push(
            agentId
              ? 'Diserahkan ke agen (bot dihentikan)'
              : team
                ? `Diserahkan ke tim "${team}" (bot dihentikan)`
                : 'Masuk antrean Open/Unassigned (bot dihentikan)',
          );
          break;
        } else if (actionType === 'create_deal') {
          const title = String(cfg.title ?? 'Prospek Otomatis').replace(
            /\{\{\s*name\s*\}\}/gi,
            params.contactName || params.phone,
          );
          await this.databaseService.runInTenantTransaction(params.tenantId, async (tx) => {
            await tx.insert(salesDeals).values({
              tenantId: params.tenantId,
              contactId: params.contactId,
              title,
              stage: String(cfg.stage ?? 'new'),
              notes: `Dibuat otomatis oleh Workflow "${wf.name}"`,
            });
          });
          executedNotes.push(`Deal "${title}" dibuat`);
        } else if (actionType === 'send_whatsapp') {
          const msg = String(cfg.message ?? '').trim();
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
              status = 'partial';
              executedNotes.push('Pesan otomatis gagal terkirim');
            }
          }
        } else if (actionType === 'call_webhook') {
          const url = String(cfg.url ?? '').trim();
          if (url) {
            try {
              const secretHeaders = this.decryptWorkflowHeaders(wf.encryptedSecrets);
              const res = await safeOutboundFetch(url, {
                method: 'POST',
                headers: {
                  'Content-Type': 'application/json',
                  ...secretHeaders,
                },
                body: JSON.stringify({
                  workflowId: wf.id,
                  workflowName: wf.name,
                  tenantId: params.tenantId,
                  conversationId: params.conversationId,
                  contactId: params.contactId,
                  phone: params.phone,
                }),
                timeoutMs: 8000,
                maxRedirects: 2,
              });
              if (res.ok) {
                executedNotes.push(`Webhook dipanggil (HTTP ${res.status})`);
              } else {
                status = 'partial';
                executedNotes.push(`Webhook merespons HTTP ${res.status}`);
              }
            } catch (err) {
              status = 'partial';
              const msg = err instanceof Error ? err.message : 'Error';
              executedNotes.push(`Webhook diblokir/gagal: ${msg.slice(0, 120)}`);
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
        summary: executedNotes.join('  ') || 'Selesai',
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

    return { handedOver };
  }
}
