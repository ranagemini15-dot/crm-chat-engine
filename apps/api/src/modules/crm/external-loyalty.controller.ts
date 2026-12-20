import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Headers,
  HttpCode,
  HttpStatus,
  Post,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import { z } from 'zod';
import { QuotaGuard, RequireQuota } from '../../common/quota.guard';
import { DatabaseService } from '../../database/database.service';
import { loyaltySyncLogs } from '../../database/schema';
import {
  type ExternalAuthRequest,
  NumberKeyAuthGuard,
} from '../external-api/number-key-auth.guard';
import { LoyaltyService } from './loyalty.service';

const earnSchema = z.object({
  phone: z.string().min(6).max(32).optional(),
  name: z.string().max(150).optional(),
  erpPartnerCode: z.string().max(64).optional(),
  externalMemberId: z.string().max(120).optional(),
  orderAmount: z.number().min(0).optional(),
  points: z.number().int().min(1).optional(),
  skipMultiplier: z.boolean().optional(),
  source: z.enum(['pos', 'syspro']).default('pos'),
  referenceCode: z.string().max(120).optional(),
  note: z.string().max(500).optional(),
  idempotency_key: z.string().max(160).optional(),
  idempotencyKey: z.string().max(160).optional(),
});

const redeemSchema = z.object({
  phone: z.string().min(6).max(32).optional(),
  erpPartnerCode: z.string().max(64).optional(),
  externalMemberId: z.string().max(120).optional(),
  rewardId: z.string().uuid(),
  source: z.enum(['pos', 'syspro']).default('pos'),
  referenceCode: z.string().max(120).optional(),
  note: z.string().max(500).optional(),
  idempotency_key: z.string().max(160).optional(),
  idempotencyKey: z.string().max(160).optional(),
});

const reverseSchema = z.object({
  phone: z.string().min(6).max(32).optional(),
  erpPartnerCode: z.string().max(64).optional(),
  externalMemberId: z.string().max(120).optional(),
  points: z.number().int().min(1),
  orderAmount: z.number().min(0).optional(),
  source: z.enum(['pos', 'syspro']).default('pos'),
  referenceCode: z.string().max(120).optional(),
  note: z.string().max(500).optional(),
  idempotency_key: z.string().max(160).optional(),
  idempotencyKey: z.string().max(160).optional(),
});

const batchSyncSchema = z.object({
  systemType: z.enum(['pos', 'syspro']).default('pos'),
  members: z
    .array(
      z.object({
        phone: z.string().max(32).optional(),
        name: z.string().max(150).optional(),
        erpPartnerCode: z.string().max(64).optional(),
        externalMemberId: z.string().max(120).optional(),
        birthDate: z.string().max(16).optional(),
        pointsDelta: z.number().int().optional(),
        targetBalance: z.number().int().min(0).optional(),
        orderAmount: z.number().min(0).optional(),
        referenceCode: z.string().max(120).optional(),
        idempotencyKey: z.string().max(160).optional(),
        note: z.string().max(500).optional(),
      }),
    )
    .min(1)
    .max(500),
});

@Controller('external/loyalty')
@UseGuards(NumberKeyAuthGuard, QuotaGuard)
@RequireQuota('monthlyExternalApiCalls')
export class ExternalLoyaltyController {
  constructor(
    private readonly loyaltyService: LoyaltyService,
    private readonly databaseService: DatabaseService,
  ) {}

  private requireIdempotencyKey(headerKey?: string, bodyA?: string, bodyB?: string): string {
    const key = headerKey?.trim() || bodyA?.trim() || bodyB?.trim() || '';
    if (!key) {
      throw new BadRequestException(
        'Header Idempotency-Key (atau field idempotency_key) wajib disertakan untuk mencegah transaksi ganda.',
      );
    }
    if (key.length > 160) {
      throw new BadRequestException('Idempotency-Key maksimal 160 karakter.');
    }
    return key;
  }

  @Get('members/lookup')
  async lookupMember(
    @Req() req: ExternalAuthRequest,
    @Query('phone') phone?: string,
    @Query('erpPartnerCode') erpPartnerCode?: string,
    @Query('externalMemberId') externalMemberId?: string,
  ) {
    return this.loyaltyService.lookupExternalMember(req.tenantId!, {
      phone,
      erpPartnerCode,
      externalMemberId,
    });
  }

  @Post('earn')
  @HttpCode(HttpStatus.OK)
  async earnPoints(
    @Req() req: ExternalAuthRequest,
    @Headers('idempotency-key') headerIdempotencyKey: string | undefined,
    @Body() body: unknown,
  ) {
    const parsed = earnSchema.safeParse(body);
    if (!parsed.success) throw new BadRequestException(parsed.error.flatten());
    const d = parsed.data;
    const idempotencyKey = this.requireIdempotencyKey(
      headerIdempotencyKey,
      d.idempotency_key,
      d.idempotencyKey,
    );
    if (!d.orderAmount && !d.points) {
      throw new BadRequestException('Sertakan orderAmount atau points.');
    }

    const tenantId = req.tenantId!;
    const contact = await this.databaseService.runInTenantTransaction(tenantId, async (tx) =>
      this.loyaltyService.resolveOrCreateExternalContact(tx, tenantId, d, true),
    );
    if (!contact) throw new BadRequestException('Member tidak dapat dikenali atau dibuat.');

    const res = await this.loyaltyService.earnPoints(tenantId, {
      contactId: contact.id,
      orderAmount: d.orderAmount,
      overridePoints: d.points,
      skipMultiplier: d.skipMultiplier,
      txType: d.source === 'syspro' ? 'earn_syspro' : 'earn_pos',
      source: d.source,
      idempotencyKey,
      externalReference: d.referenceCode ?? null,
      note: d.note,
    });

    await this.databaseService.runInTenantTransaction(tenantId, async (tx) => {
      await tx.insert(loyaltySyncLogs).values({
        tenantId,
        direction: 'inbound',
        systemType: d.source,
        eventType: 'earn',
        contactId: contact.id,
        referenceCode: d.referenceCode ?? null,
        idempotencyKey,
        status: 'success',
        payload: { pointsDelta: res.pointsDelta, balanceAfter: res.balanceAfter, duplicated: res.duplicated },
      });
    });

    return {
      ok: true,
      duplicated: res.duplicated,
      contactId: contact.id,
      phone: contact.phone,
      pointsEarned: res.pointsDelta,
      balanceAfter: res.balanceAfter,
      tier: res.tier,
      tierUpgraded: res.tierUpgraded,
      expiresAt: res.expiresAt,
      transactionId: res.transactionId,
    };
  }

  @Post('redeem')
  @HttpCode(HttpStatus.OK)
  async redeemReward(
    @Req() req: ExternalAuthRequest,
    @Headers('idempotency-key') headerIdempotencyKey: string | undefined,
    @Body() body: unknown,
  ) {
    const parsed = redeemSchema.safeParse(body);
    if (!parsed.success) throw new BadRequestException(parsed.error.flatten());
    const d = parsed.data;
    const idempotencyKey = this.requireIdempotencyKey(
      headerIdempotencyKey,
      d.idempotency_key,
      d.idempotencyKey,
    );

    const tenantId = req.tenantId!;
    const contact = await this.databaseService.runInTenantTransaction(tenantId, async (tx) =>
      this.loyaltyService.resolveOrCreateExternalContact(tx, tenantId, d, false),
    );
    if (!contact) throw new BadRequestException('Member tidak ditemukan.');

    const res = await this.loyaltyService.redeemReward(tenantId, {
      contactId: contact.id,
      rewardId: d.rewardId,
      source: d.source,
      idempotencyKey,
      externalReference: d.referenceCode ?? null,
      note: d.note,
    });

    await this.databaseService.runInTenantTransaction(tenantId, async (tx) => {
      await tx.insert(loyaltySyncLogs).values({
        tenantId,
        direction: 'inbound',
        systemType: d.source,
        eventType: 'redeem',
        contactId: contact.id,
        referenceCode: d.referenceCode ?? res.voucherCode ?? null,
        idempotencyKey,
        status: 'success',
        payload: { pointsSpent: res.pointsSpent, voucherCode: res.voucherCode, duplicated: res.duplicated },
      });
    });

    return res;
  }

  @Post('reverse')
  @HttpCode(HttpStatus.OK)
  async reversePoints(
    @Req() req: ExternalAuthRequest,
    @Headers('idempotency-key') headerIdempotencyKey: string | undefined,
    @Body() body: unknown,
  ) {
    const parsed = reverseSchema.safeParse(body);
    if (!parsed.success) throw new BadRequestException(parsed.error.flatten());
    const d = parsed.data;
    const idempotencyKey = this.requireIdempotencyKey(
      headerIdempotencyKey,
      d.idempotency_key,
      d.idempotencyKey,
    );

    const tenantId = req.tenantId!;
    const contact = await this.databaseService.runInTenantTransaction(tenantId, async (tx) =>
      this.loyaltyService.resolveOrCreateExternalContact(tx, tenantId, d, false),
    );
    if (!contact) throw new BadRequestException('Member tidak ditemukan.');

    const res = await this.loyaltyService.reversePoints(tenantId, {
      contactId: contact.id,
      pointsToReverse: d.points,
      orderAmount: d.orderAmount,
      idempotencyKey,
      externalReference: d.referenceCode ?? null,
      source: d.source,
      note: d.note,
    });

    await this.databaseService.runInTenantTransaction(tenantId, async (tx) => {
      await tx.insert(loyaltySyncLogs).values({
        tenantId,
        direction: 'inbound',
        systemType: d.source,
        eventType: 'reverse',
        contactId: contact.id,
        referenceCode: d.referenceCode ?? null,
        idempotencyKey,
        status: 'success',
        payload: { pointsReversed: res.pointsReversed, balanceAfter: res.balanceAfter, duplicated: res.duplicated },
      });
    });

    return res;
  }

  @Post('members/sync')
  @HttpCode(HttpStatus.OK)
  async syncMembersBatch(@Req() req: ExternalAuthRequest, @Body() body: unknown) {
    const parsed = batchSyncSchema.safeParse(body);
    if (!parsed.success) throw new BadRequestException(parsed.error.flatten());
    return this.loyaltyService.syncExternalMembersBatch(
      req.tenantId!,
      parsed.data.members,
      parsed.data.systemType,
    );
  }
}
