import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  Headers,
  NotFoundException,
  Param,
  Patch,
  Post,
  Put,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import { and, eq, isNull } from 'drizzle-orm';
import { z } from 'zod';
import { AuditLogService } from '../../database/audit-log.service';
import { DatabaseService } from '../../database/database.service';
import { loyaltyRewards } from '../../database/schema';
import { type AuthenticatedRequest, JwtAuthGuard } from '../auth/jwt-auth.guard';
import { LoyaltyService } from './loyalty.service';

const rewardCreateSchema = z.object({
  title: z.string().min(2).max(150),
  description: z.string().max(500).optional(),
  rewardType: z.enum(['voucher_discount', 'free_shipping', 'product', 'custom']).default('voucher_discount'),
  discountType: z.enum(['fixed', 'percent']).optional().nullable(),
  discountValue: z.number().int().min(0).optional().nullable(),
  minOrderAmount: z.number().int().min(0).default(0),
  minTier: z.string().min(2).max(32).default('Silver'),
  maxPerContact: z.number().int().min(1).optional().nullable(),
  validDays: z.number().int().min(1).max(3650).default(30),
  productId: z.string().uuid().optional().nullable(),
  autoGenerateVoucher: z.boolean().default(true),
  pointsRequired: z.number().int().min(1),
  voucherCode: z.string().max(60).optional().nullable(),
  stockQty: z.number().int().min(0).default(100),
  isActive: z.boolean().default(true),
});

const rewardUpdateSchema = rewardCreateSchema.partial();

const tierRuleSchema = z.object({
  code: z.string().min(1).max(32),
  label: z.string().min(1).max(50),
  minThreshold: z.number().int().min(0),
  multiplier: z.number().min(0.1).max(10),
});

const configUpdateSchema = z.object({
  isEnabled: z.boolean().optional(),
  currencyPerPoint: z.number().int().min(100).max(100_000_000).optional(),
  pointsPerUnit: z.number().int().min(1).max(10_000).optional(),
  minOrderAmountForPoints: z.number().int().min(0).optional(),
  signupBonusPoints: z.number().int().min(0).max(1_000_000).optional(),
  birthdayBonusPoints: z.number().int().min(0).max(1_000_000).optional(),
  interactionBonusPoints: z.number().int().min(0).max(1_000_000).optional(),
  pointExpiryDays: z.number().int().min(0).max(3650).nullable().optional(),
  tierEvaluationMode: z.enum(['lifetime_points', 'total_spend']).optional(),
  tiers: z.array(tierRuleSchema).min(1).max(10).optional(),
  notifyOnEarn: z.boolean().optional(),
  notifyOnTierUp: z.boolean().optional(),
  notifyOnRedeem: z.boolean().optional(),
  notifyExpiryWarningDays: z.array(z.number().int().min(1).max(90)).max(5).optional(),
  notifyDailyLimitPerContact: z.number().int().min(1).max(20).optional(),
  erpAutoSyncSalesOrders: z.boolean().optional(),
  erpSyncIntervalMinutes: z.number().int().min(15).max(1440).optional(),
  erpSyncLookbackDays: z.number().int().min(1).max(90).optional(),
  externalWebhookEnabled: z.boolean().optional(),
  externalWebhookUrl: z.string().max(500).nullable().optional(),
  webhookSecret: z.string().max(255).nullable().optional(),
  clearWebhookSecret: z.boolean().optional(),
});

const adjustSchema = z.object({
  contactId: z.string().uuid(),
  pointsDelta: z.number().int().refine((v) => v !== 0, 'pointsDelta tidak boleh 0.'),
  note: z.string().max(500).optional(),
  idempotencyKey: z.string().max(160).optional(),
  countTowardsTier: z.boolean().optional(),
});

const redeemSchema = z.object({
  contactId: z.string().uuid(),
  rewardId: z.string().uuid(),
  note: z.string().max(500).optional(),
  idempotencyKey: z.string().max(160).optional(),
});

const redemptionStatusSchema = z.object({
  status: z.enum(['issued', 'used', 'fulfilled', 'cancelled', 'expired']),
});

@Controller('loyalty')
@UseGuards(JwtAuthGuard)
export class LoyaltyController {
  constructor(
    private readonly databaseService: DatabaseService,
    private readonly auditLogService: AuditLogService,
    private readonly loyaltyService: LoyaltyService,
  ) {}

  @Get('summary')
  async getSummary(@Req() req: AuthenticatedRequest) {
    return this.loyaltyService.getSummary(req.tenantId!);
  }

  @Get('config')
  async getConfig(@Req() req: AuthenticatedRequest) {
    return this.loyaltyService.getProgramConfig(req.tenantId!);
  }

  @Put('config')
  async updateConfig(@Req() req: AuthenticatedRequest, @Body() body: unknown) {
    const parsed = configUpdateSchema.safeParse(body);
    if (!parsed.success) throw new BadRequestException(parsed.error.flatten());
    return this.loyaltyService.updateProgramConfig(
      req.tenantId!,
      { userId: req.user?.sub, email: req.user?.email },
      parsed.data,
    );
  }

  @Get('members')
  async listMembers(
    @Req() req: AuthenticatedRequest,
    @Query('search') search?: string,
    @Query('tier') tier?: string,
    @Query('cursor') cursor?: string,
    @Query('limit') limit?: string,
  ) {
    return this.loyaltyService.listMembers(req.tenantId!, {
      search,
      tier,
      cursor,
      limit: limit ? Number(limit) : undefined,
    });
  }

  @Get('transactions')
  async listTransactions(
    @Req() req: AuthenticatedRequest,
    @Query('contactId') contactId?: string,
    @Query('txType') txType?: string,
    @Query('source') source?: string,
    @Query('cursor') cursor?: string,
    @Query('limit') limit?: string,
  ) {
    return this.loyaltyService.listTransactions(req.tenantId!, {
      contactId,
      txType,
      source,
      cursor,
      limit: limit ? Number(limit) : undefined,
    });
  }

  @Get('redemptions')
  async listRedemptions(
    @Req() req: AuthenticatedRequest,
    @Query('contactId') contactId?: string,
    @Query('status') status?: string,
    @Query('cursor') cursor?: string,
    @Query('limit') limit?: string,
  ) {
    return this.loyaltyService.listRedemptions(req.tenantId!, {
      contactId,
      status,
      cursor,
      limit: limit ? Number(limit) : undefined,
    });
  }

  @Patch('redemptions/:id')
  async updateRedemptionStatus(
    @Req() req: AuthenticatedRequest,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    const parsed = redemptionStatusSchema.safeParse(body);
    if (!parsed.success) throw new BadRequestException(parsed.error.flatten());
    return this.loyaltyService.updateRedemptionStatus(req.tenantId!, id, parsed.data.status);
  }

  @Get('contacts/:contactId')
  async getContactLoyaltyProfile(
    @Req() req: AuthenticatedRequest,
    @Param('contactId') contactId: string,
  ) {
    return this.loyaltyService.getContactLoyaltyProfile(req.tenantId!, contactId);
  }

  @Post('contacts/:contactId/reconcile')
  async reconcileContact(
    @Req() req: AuthenticatedRequest,
    @Param('contactId') contactId: string,
  ) {
    return this.loyaltyService.reconcileContactBalance(req.tenantId!, contactId);
  }

  @Post('rewards')
  async createReward(@Req() req: AuthenticatedRequest, @Body() body: unknown) {
    const parsed = rewardCreateSchema.safeParse(body);
    if (!parsed.success) throw new BadRequestException(parsed.error.flatten());
    const d = parsed.data;
    return this.databaseService.runInTenantTransaction(req.tenantId!, async (tx) => {
      const [created] = await tx
        .insert(loyaltyRewards)
        .values({
          tenantId: req.tenantId!,
          title: d.title.trim(),
          description: d.description?.trim() || null,
          rewardType: d.rewardType,
          discountType: d.discountType ?? null,
          discountValue: d.discountValue ?? null,
          minOrderAmount: d.minOrderAmount,
          minTier: d.minTier,
          maxPerContact: d.maxPerContact ?? null,
          validDays: d.validDays,
          productId: d.productId ?? null,
          autoGenerateVoucher: d.autoGenerateVoucher,
          pointsRequired: d.pointsRequired,
          voucherCode: d.voucherCode?.trim() || null,
          stockQty: d.stockQty,
          isActive: d.isActive,
        })
        .returning();

      await this.auditLogService.log(tx, {
        tenantId: req.tenantId!,
        actorUserId: req.user?.sub,
        actorEmail: req.user?.email,
        action: 'loyalty_reward.created',
        targetType: 'loyalty_reward',
        targetId: created.id,
        metadata: { title: created.title, pointsRequired: created.pointsRequired },
      });

      return created;
    });
  }

  @Patch('rewards/:id')
  async updateReward(
    @Req() req: AuthenticatedRequest,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    const parsed = rewardUpdateSchema.safeParse(body);
    if (!parsed.success) throw new BadRequestException(parsed.error.flatten());
    const d = parsed.data;
    return this.databaseService.runInTenantTransaction(req.tenantId!, async (tx) => {
      const [updated] = await tx
        .update(loyaltyRewards)
        .set({
          ...(d.title !== undefined ? { title: d.title.trim() } : {}),
          ...(d.description !== undefined ? { description: d.description?.trim() || null } : {}),
          ...(d.rewardType !== undefined ? { rewardType: d.rewardType } : {}),
          ...(d.discountType !== undefined ? { discountType: d.discountType ?? null } : {}),
          ...(d.discountValue !== undefined ? { discountValue: d.discountValue ?? null } : {}),
          ...(d.minOrderAmount !== undefined ? { minOrderAmount: d.minOrderAmount } : {}),
          ...(d.minTier !== undefined ? { minTier: d.minTier } : {}),
          ...(d.maxPerContact !== undefined ? { maxPerContact: d.maxPerContact ?? null } : {}),
          ...(d.validDays !== undefined ? { validDays: d.validDays } : {}),
          ...(d.productId !== undefined ? { productId: d.productId ?? null } : {}),
          ...(d.autoGenerateVoucher !== undefined ? { autoGenerateVoucher: d.autoGenerateVoucher } : {}),
          ...(d.pointsRequired !== undefined ? { pointsRequired: d.pointsRequired } : {}),
          ...(d.voucherCode !== undefined ? { voucherCode: d.voucherCode?.trim() || null } : {}),
          ...(d.stockQty !== undefined ? { stockQty: d.stockQty } : {}),
          ...(d.isActive !== undefined ? { isActive: d.isActive } : {}),
          updatedAt: new Date(),
        })
        .where(and(eq(loyaltyRewards.id, id), isNull(loyaltyRewards.deletedAt)))
        .returning();

      if (!updated) throw new NotFoundException('Reward tidak ditemukan.');
      return updated;
    });
  }

  @Delete('rewards/:id')
  async deleteReward(@Req() req: AuthenticatedRequest, @Param('id') id: string) {
    return this.databaseService.runInTenantTransaction(req.tenantId!, async (tx) => {
      const deleted = await tx
        .update(loyaltyRewards)
        .set({
          deletedAt: new Date(),
          deletedBy: req.user?.sub ?? null,
          isActive: false,
          updatedAt: new Date(),
        })
        .where(and(eq(loyaltyRewards.id, id), isNull(loyaltyRewards.deletedAt)))
        .returning({ id: loyaltyRewards.id, title: loyaltyRewards.title });
      if (!deleted.length) throw new NotFoundException('Reward tidak ditemukan.');

      await this.auditLogService.log(tx, {
        tenantId: req.tenantId!,
        actorUserId: req.user?.sub,
        actorEmail: req.user?.email,
        action: 'loyalty_reward.deleted',
        targetType: 'loyalty_reward',
        targetId: id,
        metadata: { title: deleted[0].title },
      });

      return { deleted: true };
    });
  }

  @Post('adjust')
  async adjustPoints(
    @Req() req: AuthenticatedRequest,
    @Headers('idempotency-key') headerIdempotencyKey: string | undefined,
    @Body() body: unknown,
  ) {
    const parsed = adjustSchema.safeParse(body);
    if (!parsed.success) {
      throw new BadRequestException('contactId (UUID) dan pointsDelta (bilangan bulat selain 0) wajib diisi.');
    }
    const idempotencyKey = headerIdempotencyKey?.trim() || parsed.data.idempotencyKey?.trim() || null;
    return this.loyaltyService.adjustPoints(
      req.tenantId!,
      { userId: req.user?.sub, email: req.user?.email },
      {
        contactId: parsed.data.contactId,
        pointsDelta: parsed.data.pointsDelta,
        note: parsed.data.note,
        idempotencyKey,
        countTowardsTier: parsed.data.countTowardsTier,
        source: 'crm',
      },
    );
  }

  @Post('redeem')
  async redeemReward(
    @Req() req: AuthenticatedRequest,
    @Headers('idempotency-key') headerIdempotencyKey: string | undefined,
    @Body() body: unknown,
  ) {
    const parsed = redeemSchema.safeParse(body);
    if (!parsed.success) {
      throw new BadRequestException('contactId dan rewardId (UUID) wajib diisi.');
    }
    const idempotencyKey = headerIdempotencyKey?.trim() || parsed.data.idempotencyKey?.trim() || null;
    return this.loyaltyService.redeemReward(req.tenantId!, {
      contactId: parsed.data.contactId,
      rewardId: parsed.data.rewardId,
      note: parsed.data.note,
      idempotencyKey,
      source: 'crm',
      actorUserId: req.user?.sub ?? null,
    });
  }

  @Post('sync/syspro')
  async triggerSysproSync(@Req() req: AuthenticatedRequest) {
    return this.loyaltyService.enqueueSysproSalesOrderSync(req.tenantId!, req.user?.sub);
  }

  @Post('sync/test-webhook')
  async testWebhook(@Req() req: AuthenticatedRequest) {
    return this.loyaltyService.testOutboundWebhook(req.tenantId!);
  }

  @Get('sync/logs')
  async listSyncLogs(@Req() req: AuthenticatedRequest, @Query('limit') limit?: string) {
    return this.loyaltyService.listSyncLogs(req.tenantId!, limit ? Number(limit) : 30);
  }
}
