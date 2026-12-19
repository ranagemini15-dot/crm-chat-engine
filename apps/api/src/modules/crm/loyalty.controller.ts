import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  NotFoundException,
  Param,
  Post,
  Req,
  UseGuards,
} from '@nestjs/common';
import { and, desc, eq, isNull, sql } from 'drizzle-orm';
import { z } from 'zod';
import { AuditLogService } from '../../database/audit-log.service';
import { DatabaseService } from '../../database/database.service';
import { contacts, loyaltyRewards, loyaltyTransactions } from '../../database/schema';
import { type AuthenticatedRequest, JwtAuthGuard } from '../auth/jwt-auth.guard';

const rewardSchema = z.object({
  title: z.string().min(2).max(150),
  description: z.string().max(500).optional(),
  pointsRequired: z.number().int().min(1),
  voucherCode: z.string().max(60).optional(),
  stockQty: z.number().int().min(0).default(100),
});

function computeTier(points: number): string {
  if (points >= 2000) return 'Platinum';
  if (points >= 500) return 'Gold';
  return 'Silver';
}

@Controller('loyalty')
@UseGuards(JwtAuthGuard)
export class LoyaltyController {
  constructor(
    private readonly databaseService: DatabaseService,
    private readonly auditLogService: AuditLogService,
  ) {}

  @Get('summary')
  async getSummary(@Req() req: AuthenticatedRequest) {
    return this.databaseService.runInTenantTransaction(req.tenantId!, async (tx) => {
      const members = await tx
        .select({
          id: contacts.id,
          name: contacts.name,
          phone: contacts.phone,
          loyaltyPoints: contacts.loyaltyPoints,
          loyaltyTier: contacts.loyaltyTier,
        })
        .from(contacts)
        .orderBy(desc(contacts.loyaltyPoints))
        .limit(50);

      const rewards = await tx
        .select()
        .from(loyaltyRewards)
        .where(isNull(loyaltyRewards.deletedAt))
        .orderBy(loyaltyRewards.pointsRequired);

      const transactions = await tx
        .select({
          id: loyaltyTransactions.id,
          pointsDelta: loyaltyTransactions.pointsDelta,
          txType: loyaltyTransactions.txType,
          note: loyaltyTransactions.note,
          createdAt: loyaltyTransactions.createdAt,
          contactName: contacts.name,
          contactPhone: contacts.phone,
        })
        .from(loyaltyTransactions)
        .leftJoin(contacts, eq(loyaltyTransactions.contactId, contacts.id))
        .orderBy(desc(loyaltyTransactions.createdAt))
        .limit(50);

      const [tierCounts] = await tx
        .select({
          silver: sql<number>`count(*) filter (where loyalty_tier = 'Silver')::int`,
          gold: sql<number>`count(*) filter (where loyalty_tier = 'Gold')::int`,
          platinum: sql<number>`count(*) filter (where loyalty_tier = 'Platinum')::int`,
        })
        .from(contacts);

      return {
        tierCounts: tierCounts ?? { silver: 0, gold: 0, platinum: 0 },
        members,
        rewards,
        transactions,
      };
    });
  }

  @Post('rewards')
  async createReward(@Req() req: AuthenticatedRequest, @Body() body: unknown) {
    const parsed = rewardSchema.safeParse(body);
    if (!parsed.success) throw new BadRequestException(parsed.error.flatten());
    const d = parsed.data;
    return this.databaseService.runInTenantTransaction(req.tenantId!, async (tx) => {
      const [created] = await tx
        .insert(loyaltyRewards)
        .values({
          tenantId: req.tenantId!,
          title: d.title.trim(),
          description: d.description?.trim() || null,
          pointsRequired: d.pointsRequired,
          voucherCode: d.voucherCode?.trim() || null,
          stockQty: d.stockQty,
        })
        .returning();
      return created;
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
    @Body() body: { contactId: string; pointsDelta: number; note?: string },
  ) {
    if (!body?.contactId || !Number.isInteger(body.pointsDelta) || body.pointsDelta === 0) {
      throw new BadRequestException('contactId dan pointsDelta (bilangan bulat) wajib diisi.');
    }
    const tenantId = req.tenantId!;
    return this.databaseService.runInTenantTransaction(tenantId, async (tx) => {
      const [contact] = await tx
        .select({ id: contacts.id, loyaltyPoints: contacts.loyaltyPoints })
        .from(contacts)
        .where(eq(contacts.id, body.contactId))
        .limit(1);
      if (!contact) throw new NotFoundException('Kontak tidak ditemukan.');

      const nextPoints = Math.max(0, (contact.loyaltyPoints ?? 0) + body.pointsDelta);
      const nextTier = computeTier(nextPoints);

      const [updated] = await tx
        .update(contacts)
        .set({
          loyaltyPoints: nextPoints,
          loyaltyTier: nextTier,
          updatedAt: new Date(),
        })
        .where(eq(contacts.id, contact.id))
        .returning();

      await tx.insert(loyaltyTransactions).values({
        tenantId,
        contactId: contact.id,
        pointsDelta: body.pointsDelta,
        txType: 'manual_adjust',
        note: body.note?.trim() || 'Penyesuaian poin manual oleh Admin',
      });

      return updated;
    });
  }

  @Post('redeem')
  async redeemReward(
    @Req() req: AuthenticatedRequest,
    @Body() body: { contactId: string; rewardId: string },
  ) {
    if (!body?.contactId || !body?.rewardId) {
      throw new BadRequestException('contactId dan rewardId wajib diisi.');
    }
    const tenantId = req.tenantId!;
    return this.databaseService.runInTenantTransaction(tenantId, async (tx) => {
      const [contact] = await tx
        .select({ id: contacts.id, loyaltyPoints: contacts.loyaltyPoints })
        .from(contacts)
        .where(eq(contacts.id, body.contactId))
        .limit(1);
      if (!contact) throw new NotFoundException('Kontak tidak ditemukan.');

      const [reward] = await tx
        .select()
        .from(loyaltyRewards)
        .where(eq(loyaltyRewards.id, body.rewardId))
        .limit(1);
      if (!reward || !reward.isActive) throw new NotFoundException('Reward tidak ditemukan.');
      if (reward.stockQty <= 0) throw new BadRequestException('Stok reward sudah habis.');
      if ((contact.loyaltyPoints ?? 0) < reward.pointsRequired) {
        throw new BadRequestException('Poin pelanggan belum mencukupi untuk menukar reward ini.');
      }

      const nextPoints = (contact.loyaltyPoints ?? 0) - reward.pointsRequired;
      const nextTier = computeTier(nextPoints);

      await tx
        .update(contacts)
        .set({
          loyaltyPoints: nextPoints,
          loyaltyTier: nextTier,
          updatedAt: new Date(),
        })
        .where(eq(contacts.id, contact.id));

      await tx
        .update(loyaltyRewards)
        .set({ stockQty: reward.stockQty - 1, updatedAt: new Date() })
        .where(eq(loyaltyRewards.id, reward.id));

      await tx.insert(loyaltyTransactions).values({
        tenantId,
        contactId: contact.id,
        pointsDelta: -reward.pointsRequired,
        txType: 'redeem_reward',
        referenceId: reward.id,
        note: `Tukar reward: ${reward.title}`,
      });

      return {
        ok: true,
        remainingPoints: nextPoints,
        tier: nextTier,
        voucherCode: reward.voucherCode,
      };
    });
  }
}
