import { Injectable, Optional } from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';
import { and, eq, inArray, isNull } from 'drizzle-orm';
import { PinoLogger } from 'nestjs-pino';
import { ChannelStatus, EngineType } from '@crm/shared';
import { DatabaseService } from '../../database/database.service';
import { tenants, waChannels } from '../../database/schema';
import { InboxGateway } from '../inbox/inbox.gateway';
import { EvolutionApiClient } from '../messaging/clients/evolution-api.client';

@Injectable()
export class ChannelHealthMonitorService {
  constructor(
    private readonly databaseService: DatabaseService,
    private readonly evolutionClient: EvolutionApiClient,
    private readonly logger: PinoLogger,
    @Optional() private readonly inboxGateway?: InboxGateway,
  ) {
    this.logger.setContext(ChannelHealthMonitorService.name);
  }

  @Cron(CronExpression.EVERY_5_MINUTES)
  async checkAllChannels(): Promise<void> {
    let instances;
    try {
      instances = await this.evolutionClient.fetchInstances();
    } catch (err) {
      this.logger.warn(
        { error: err instanceof Error ? err.message : 'Unknown error' },
        'ChannelHealthMonitor skipped: Evolution API unreachable',
      );
      return;
    }

    const remoteMap = new Map(instances.map((i) => [i.instanceName, i.connectionStatus]));
    const activeTenants = await this.databaseService.db
      .select({ id: tenants.id })
      .from(tenants)
      .where(eq(tenants.isActive, true));

    for (const tenant of activeTenants) {
      await this.databaseService.runInTenantTransaction(tenant.id, async (tx) => {
        const channels = await tx
          .select()
          .from(waChannels)
          .where(
            and(
              isNull(waChannels.deletedAt),
              inArray(waChannels.engineType, [
                EngineType.WHATSAPP_CLOUD,
                EngineType.WHATSAPP_BAILEYS,
              ]),
            ),
          );

        const now = new Date();
        for (const ch of channels) {
          const remoteState = remoteMap.get(ch.instanceName) ?? ChannelStatus.DISCONNECTED;
          const normalized =
            remoteState === 'open'
              ? ChannelStatus.CONNECTED
              : remoteState === 'connecting'
                ? ChannelStatus.CONNECTING
                : ChannelStatus.DISCONNECTED;

          const droppedFromOpen =
            ch.status === ChannelStatus.CONNECTED && normalized === ChannelStatus.DISCONNECTED;
          const recoveredToOpen =
            ch.status !== ChannelStatus.CONNECTED && normalized === ChannelStatus.CONNECTED;

          if (droppedFromOpen) {
            this.logger.error(
              {
                event: 'channel_disconnected_alert',
                tenantId: tenant.id,
                channelId: ch.id,
                channelName: ch.name,
                instanceName: ch.instanceName,
              },
              'ALERT: WhatsApp channel dropped from open to close',
            );
          }

          const patch: Partial<typeof waChannels.$inferInsert> = {
            lastHealthCheckAt: now,
          };

          if (normalized !== ch.status) {
            patch.status = normalized;
            patch.updatedAt = now;
          }
          if (droppedFromOpen) {
            patch.lastErrorCode = 'SESSION_DISCONNECTED';
            patch.lastErrorMessage =
              'Koneksi WhatsApp terputus dari perangkat. Silakan Restart Sesi atau Scan QR ulang.';
          } else if (recoveredToOpen) {
            patch.lastErrorCode = null;
            patch.lastErrorMessage = null;
            patch.connectedAt = now;
          }

          await tx.update(waChannels).set(patch).where(eq(waChannels.id, ch.id));

          if (normalized !== ch.status) {
            this.inboxGateway?.emitToTenant(tenant.id, 'channel:status_updated', {
              channelId: ch.id,
              instanceName: ch.instanceName,
              status: normalized,
              action: 'health_check',
              updatedAt: now.toISOString(),
            });
          }
        }
      });
    }
  }
}
