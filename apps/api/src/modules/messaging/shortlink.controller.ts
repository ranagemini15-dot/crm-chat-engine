import {
  BadRequestException,
  Controller,
  Get,
  NotFoundException,
  Param,
  Query,
  Res,
} from '@nestjs/common';
import { eq, sql } from 'drizzle-orm';
import type { Response } from 'express';
import { z } from 'zod';
import { BroadcastLogStatus, type CtaAction } from '@crm/shared';
import { DatabaseService } from '../../database/database.service';
import { broadcastCampaigns, broadcastLogs } from '../../database/schema';

const uuidSchema = z.string().uuid();

@Controller('c')
export class ShortlinkController {
  constructor(private readonly databaseService: DatabaseService) {}

  @Get(':logId')
  async trackAndRedirect(
    @Param('logId') logId: string,
    @Query('a') actionId: string | undefined,
    @Res() res: Response,
  ): Promise<void> {
    if (!uuidSchema.safeParse(logId).success) {
      throw new BadRequestException('Format tautan tidak valid.');
    }

    const lookup = await this.databaseService.db.execute<{
      tenant_id: string;
      campaign_id: string;
    }>(sql`SELECT tenant_id, campaign_id FROM resolve_broadcast_log_tenant(${logId}::uuid)`);

    const row = lookup.rows[0];
    if (!row) {
      throw new NotFoundException('Tautan pelacakan tidak ditemukan.');
    }

    const targetUrl = await this.databaseService.runInTenantTransaction(
      row.tenant_id,
      async (tx) => {
        await tx
          .update(broadcastLogs)
          .set({
            status: BroadcastLogStatus.CTA_CLICKED,
            ctaActionId: actionId ?? null,
            ctaClickedAt: new Date(),
          })
          .where(eq(broadcastLogs.id, logId));

        const [campaign] = await tx
          .select({ ctaPayload: broadcastCampaigns.ctaPayload })
          .from(broadcastCampaigns)
          .where(eq(broadcastCampaigns.id, row.campaign_id))
          .limit(1);

        const ctas = (campaign?.ctaPayload?.ctas as CtaAction[] | undefined) ?? [];
        const matched = actionId
          ? ctas.find((c) => c.id === actionId && c.type === 'cta_url')
          : ctas.find((c) => c.type === 'cta_url');

        return matched?.url;
      },
    );

    if (!targetUrl) {
      throw new NotFoundException('URL tujuan tidak ditemukan untuk tautan ini.');
    }

    res.redirect(302, targetUrl);
  }
}
