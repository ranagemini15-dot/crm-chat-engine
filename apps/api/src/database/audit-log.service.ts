import { Injectable } from '@nestjs/common';
import { auditLogs } from './schema';
import { TenantDb } from './database.service';

export interface AuditLogInput {
  tenantId: string;
  actorUserId?: string | null;
  actorEmail?: string | null;
  action: string;
  targetType: string;
  targetId?: string | null;
  metadata?: Record<string, unknown>;
}

@Injectable()
export class AuditLogService {
  /**
   * Records an immutable audit trail event inside the caller's RLS transaction.
   */
  async log(tx: TenantDb, input: AuditLogInput): Promise<void> {
    await tx.insert(auditLogs).values({
      tenantId: input.tenantId,
      actorUserId: input.actorUserId ?? null,
      actorEmail: input.actorEmail ?? null,
      action: input.action,
      targetType: input.targetType,
      targetId: input.targetId ?? null,
      metadata: input.metadata ?? {},
    });
  }
}
