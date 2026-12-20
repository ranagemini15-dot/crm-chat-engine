import {
  Body,
  Controller,
  Get,
  NotFoundException,
  Param,
  Patch,
  Post,
  Req,
  UseGuards,
} from '@nestjs/common';
import { IsInt, IsOptional, IsString, IsUUID, Min } from 'class-validator';
import { desc, eq, sql } from 'drizzle-orm';
import { DatabaseService } from '../../database/database.service';
import { contacts, ctwaCampaigns, ctwaEvents, salesDeals } from '../../database/schema';
import { type AuthenticatedRequest, JwtAuthGuard } from '../auth/jwt-auth.guard';
import { CtwaCapiService } from './ctwa-capi.service';

class CreateDealDto {
  @IsUUID()
  contactId!: string;

  @IsString()
  title!: string;

  @IsOptional()
  @IsString()
  stage?: string;

  @IsOptional()
  @IsInt()
  @Min(0)
  valueAmount?: number;

  @IsOptional()
  @IsString()
  notes?: string;
}

class UpdateDealDto {
  @IsOptional()
  @IsString()
  title?: string;

  @IsOptional()
  @IsString()
  stage?: string;

  @IsOptional()
  @IsInt()
  @Min(0)
  valueAmount?: number;

  @IsOptional()
  @IsString()
  notes?: string;
}

@Controller('deals')
@UseGuards(JwtAuthGuard)
export class SalesDealsController {
  constructor(
    private readonly databaseService: DatabaseService,
    private readonly ctwaCapiService: CtwaCapiService,
  ) {}

  private async recordCtwaDealConversion(params: {
    tenantId: string;
    dealId: string;
    contactId: string;
    valueAmount: number;
    currency: string;
  }): Promise<void> {
    try {
      const attribution = await this.databaseService.runInTenantTransaction(
        params.tenantId,
        async (tx) => {
          const [c] = await tx
            .select({
              lastTouch: contacts.lastTouchAttribution,
              firstTouch: contacts.firstTouchAttribution,
            })
            .from(contacts)
            .where(eq(contacts.id, params.contactId))
            .limit(1);

          const attr =
            (c?.lastTouch as { campaignId?: string | null; ctwaClid?: string | null } | null) ??
            (c?.firstTouch as { campaignId?: string | null; ctwaClid?: string | null } | null);

          if (!attr?.campaignId && !attr?.ctwaClid) return null;

          let eventId: string | null = null;
          let capiAutoPurchase = true;

          if (attr.campaignId) {
            const [camp] = await tx
              .select({
                id: ctwaCampaigns.id,
                capiAutoPurchase: ctwaCampaigns.capiAutoPurchase,
              })
              .from(ctwaCampaigns)
              .where(eq(ctwaCampaigns.id, attr.campaignId))
              .limit(1);

            if (camp) {
              capiAutoPurchase = camp.capiAutoPurchase !== false;
              const [evt] = await tx
                .insert(ctwaEvents)
                .values({
                  tenantId: params.tenantId,
                  ctwaCampaignId: camp.id,
                  contactId: params.contactId,
                  eventType: 'conversion',
                  ctwaClid: attr.ctwaClid ?? null,
                  valueAmount: params.valueAmount,
                  currency: params.currency,
                  referralData: { dealId: params.dealId, source: 'sales_deal_won' },
                })
                .onConflictDoNothing()
                .returning({ id: ctwaEvents.id });
              eventId = evt?.id ?? null;

              await tx
                .update(ctwaCampaigns)
                .set({
                  dealsCount: sql`${ctwaCampaigns.dealsCount} + 1`,
                  revenueAmount: sql`${ctwaCampaigns.revenueAmount} + ${params.valueAmount}`,
                  updatedAt: new Date(),
                })
                .where(eq(ctwaCampaigns.id, camp.id));
            }
          }

          return {
            campaignId: attr.campaignId ?? null,
            ctwaClid: attr.ctwaClid ?? null,
            eventId,
            capiAutoPurchase,
          };
        },
      );

      if (attribution?.ctwaClid && attribution.capiAutoPurchase) {
        void this.ctwaCapiService.enqueueConversionEvent({
          tenantId: params.tenantId,
          ctwaCampaignId: attribution.campaignId,
          ctwaEventId: attribution.eventId,
          contactId: params.contactId,
          dealId: params.dealId,
          ctwaClid: attribution.ctwaClid,
          eventName: 'Purchase',
          valueAmount: params.valueAmount,
          currency: params.currency,
        });
      }
    } catch {
      // Non-fatal: deal creation/update must never fail if migration 0030 hasn't run yet
    }
  }

  @Get()
  async list(@Req() req: AuthenticatedRequest) {
    const tenantId = req.tenantId!;

    return this.databaseService.runInTenantTransaction(tenantId, async (tx) => {
      return tx
        .select({
          id: salesDeals.id,
          contactId: salesDeals.contactId,
          contactName: contacts.name,
          contactPhone: contacts.phone,
          title: salesDeals.title,
          stage: salesDeals.stage,
          valueAmount: salesDeals.valueAmount,
          currency: salesDeals.currency,
          notes: salesDeals.notes,
          createdAt: salesDeals.createdAt,
          updatedAt: salesDeals.updatedAt,
        })
        .from(salesDeals)
        .leftJoin(contacts, eq(salesDeals.contactId, contacts.id))
        .orderBy(desc(salesDeals.updatedAt));
    });
  }

  @Post()
  async create(@Req() req: AuthenticatedRequest, @Body() dto: CreateDealDto) {
    const tenantId = req.tenantId!;

    const row = await this.databaseService.runInTenantTransaction(tenantId, async (tx) => {
      const [inserted] = await tx
        .insert(salesDeals)
        .values({
          tenantId,
          contactId: dto.contactId,
          title: dto.title,
          stage: dto.stage ?? 'new',
          valueAmount: dto.valueAmount ?? 0,
          notes: dto.notes ?? null,
        })
        .returning();
      return inserted;
    });

    if (row.stage === 'won') {
      void this.recordCtwaDealConversion({
        tenantId,
        dealId: row.id,
        contactId: row.contactId,
        valueAmount: row.valueAmount,
        currency: row.currency || 'IDR',
      });
    }
    return row;
  }

  @Patch(':id')
  async update(
    @Req() req: AuthenticatedRequest,
    @Param('id') id: string,
    @Body() dto: UpdateDealDto,
  ) {
    const tenantId = req.tenantId!;

    const { updated, movedToWon } = await this.databaseService.runInTenantTransaction(
      tenantId,
      async (tx) => {
        const [existing] = await tx.select().from(salesDeals).where(eq(salesDeals.id, id)).limit(1);
        if (!existing) {
          throw new NotFoundException('Data prospek/deal tidak ditemukan.');
        }

        const [row] = await tx
          .update(salesDeals)
          .set({
            title: dto.title ?? existing.title,
            stage: dto.stage ?? existing.stage,
            valueAmount: dto.valueAmount ?? existing.valueAmount,
            notes: dto.notes !== undefined ? dto.notes : existing.notes,
            updatedAt: new Date(),
          })
          .where(eq(salesDeals.id, id))
          .returning();

        return {
          updated: row,
          movedToWon: existing.stage !== 'won' && row.stage === 'won',
        };
      },
    );

    if (movedToWon) {
      void this.recordCtwaDealConversion({
        tenantId,
        dealId: updated.id,
        contactId: updated.contactId,
        valueAmount: updated.valueAmount,
        currency: updated.currency || 'IDR',
      });
    }
    return updated;
  }
}
