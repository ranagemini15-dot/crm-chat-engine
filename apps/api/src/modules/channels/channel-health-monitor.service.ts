import { Injectable } from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';
import { eq } from 'drizzle-orm';
import { PinoLogger } from 'nestjs-pino';
import { ChannelStatus } from '@crm/shared';
import { DatabaseService } from '../../database/database.service';
import { tenants, waChannels } from '../../database/schema';
import { EvolutionApiClient } from '../messaging/clients/evolution-api.client';

@Injectable()
export class ChannelHealthMonitorService {
  constructor(
    private readonly databaseService: DatabaseService,
    private readonly evolutionClient: EvolutionApiClient,
    private readonly logger: PinoLogger,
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
        const channels = await tx.select().from(waChannels);

        for (const ch of channels) {
          const remoteState = remoteMap.get(ch.instanceName) ?? ChannelStatus.DISCONNECTED;
          const normalized =
            remoteState === 'open'
              ? ChannelStatus.CONNECTED
              : remoteState === 'connecting'
                ? ChannelStatus.CONNECTING
                : ChannelStatus.DISCONNECTED;

          if (ch.status === ChannelStatus.CONNECTED && normalized === ChannelStatus.DISCONNECTED) {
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

          if (ch.status !== normalized) {
            await tx
              .update(waChannels)
              .set({ status: normalized, updatedAt: new Date() })
              .where(eq(waChannels.id, ch.id));
          }
        }
      });
    }
  }
}
