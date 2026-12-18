import { Controller, Get, NotFoundException, Param, Res } from '@nestjs/common';
import { eq, sql } from 'drizzle-orm';
import type { Response } from 'express';
import { DatabaseService } from '../../database/database.service';
import { ctwaCampaigns, ctwaEvents, waChannels } from '../../database/schema';

@Controller('ad')
export class CtwaPublicController {
  constructor(private readonly databaseService: DatabaseService) {}

  @Get(':adCode')
  async trackClickAndRedirect(
    @Param('adCode') adCode: string,
    @Res() res: Response,
  ): Promise<void> {
    const lookup = await this.databaseService.db.execute<{
      tenant_id: string;
      campaign_id: string;
      channel_phone: string | null;
      trigger_keyword: string | null;
      is_active: boolean;
    }>(
      sql`SELECT tenant_id, campaign_id, channel_phone, trigger_keyword, is_active FROM resolve_ctwa_by_code(${adCode})`,
    );

    const row = lookup.rows[0];
    if (!row || !row.is_active) {
      throw new NotFoundException('Tautan iklan WhatsApp tidak ditemukan atau sudah nonaktif.');
    }

    const redirectUrl = await this.databaseService.runInTenantTransaction(
      row.tenant_id,
      async (tx) => {
        await tx
          .update(ctwaCampaigns)
          .set({
            clicksCount: sql`${ctwaCampaigns.clicksCount} + 1`,
            updatedAt: new Date(),
          })
          .where(eq(ctwaCampaigns.id, row.campaign_id));

        await tx.insert(ctwaEvents).values({
          tenantId: row.tenant_id,
          ctwaCampaignId: row.campaign_id,
          eventType: 'click',
          referralData: { adCode },
        });

        let phone = row.channel_phone;
        if (!phone) {
          const [firstChannel] = await tx
            .select({ phoneNumber: waChannels.phoneNumber })
            .from(waChannels)
            .limit(1);
          phone = firstChannel?.phoneNumber ?? null;
        }

        const cleanPhone = (phone ?? '').replace(/[^0-9]/g, '');
        if (!cleanPhone) {
          return null;
        }

        const textParam = row.trigger_keyword
          ? `?text=${encodeURIComponent(row.trigger_keyword)}`
          : '';
        return `https://wa.me/${cleanPhone}${textParam}`;
      },
    );

    if (!redirectUrl) {
      throw new NotFoundException('Nomor WhatsApp tujuan belum dikonfigurasi pada kampanye ini.');
    }

    res.redirect(302, redirectUrl);
  }
}
