import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  NotFoundException,
  Param,
  Patch,
  Post,
  Req,
  UseGuards,
} from '@nestjs/common';
import { and, desc, eq, isNull, sql } from 'drizzle-orm';
import { z } from 'zod';
import { AuditLogService } from '../../database/audit-log.service';
import { DatabaseService } from '../../database/database.service';
import {
  commerceOrders,
  commerceProducts,
  contacts,
  loyaltyTransactions,
} from '../../database/schema';
import { type AuthenticatedRequest, JwtAuthGuard } from '../auth/jwt-auth.guard';

const productSchema = z.object({
  sku: z.string().max(80).nullable().optional(),
  name: z.string().min(2).max(200),
  description: z.string().max(1000).nullable().optional(),
  category: z.string().max(100).nullable().optional(),
  priceAmount: z.number().int().min(0),
  stockQty: z.number().int().min(0).default(0),
  imageUrl: z.string().max(500).nullable().optional(),
  isActive: z.boolean().default(true),
});

const orderSchema = z.object({
  customerName: z.string().max(150).optional(),
  customerPhone: z.string().min(6).max(32),
  items: z
    .array(
      z.object({
        productId: z.string().uuid().optional(),
        name: z.string().min(1),
        qty: z.number().int().min(1),
        price: z.number().int().min(0),
      }),
    )
    .min(1),
  paymentStatus: z.enum(['unpaid', 'paid', 'cancelled']).default('unpaid'),
  orderStatus: z
    .enum(['pending', 'processing', 'shipped', 'completed', 'cancelled'])
    .default('pending'),
  notes: z.string().max(500).optional(),
});

function computeTier(points: number): string {
  if (points >= 2000) return 'Platinum';
  if (points >= 500) return 'Gold';
  return 'Silver';
}

@Controller('commerce')
@UseGuards(JwtAuthGuard)
export class CommerceController {
  constructor(
    private readonly databaseService: DatabaseService,
    private readonly auditLogService: AuditLogService,
  ) {}

  @Get('products')
  async listProducts(@Req() req: AuthenticatedRequest) {
    return this.databaseService.runInTenantTransaction(req.tenantId!, async (tx) => {
      return tx
        .select()
        .from(commerceProducts)
        .where(isNull(commerceProducts.deletedAt))
        .orderBy(desc(commerceProducts.createdAt));
    });
  }

  @Post('products')
  async createProduct(@Req() req: AuthenticatedRequest, @Body() body: unknown) {
    const parsed = productSchema.safeParse(body);
    if (!parsed.success) throw new BadRequestException(parsed.error.flatten());
    const d = parsed.data;
    return this.databaseService.runInTenantTransaction(req.tenantId!, async (tx) => {
      const [created] = await tx
        .insert(commerceProducts)
        .values({
          tenantId: req.tenantId!,
          sku: d.sku?.trim() || null,
          name: d.name.trim(),
          description: d.description?.trim() || null,
          category: d.category?.trim() || null,
          priceAmount: d.priceAmount,
          stockQty: d.stockQty,
          imageUrl: d.imageUrl?.trim() || null,
          isActive: d.isActive,
        })
        .returning();
      return created;
    });
  }

  @Patch('products/:id')
  async updateProduct(
    @Req() req: AuthenticatedRequest,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    const parsed = productSchema.partial().safeParse(body);
    if (!parsed.success) throw new BadRequestException(parsed.error.flatten());
    return this.databaseService.runInTenantTransaction(req.tenantId!, async (tx) => {
      const [updated] = await tx
        .update(commerceProducts)
        .set({ ...parsed.data, updatedAt: new Date() })
        .where(eq(commerceProducts.id, id))
        .returning();
      if (!updated) throw new NotFoundException('Produk tidak ditemukan.');
      return updated;
    });
  }

  @Delete('products/:id')
  async deleteProduct(@Req() req: AuthenticatedRequest, @Param('id') id: string) {
    return this.databaseService.runInTenantTransaction(req.tenantId!, async (tx) => {
      const deleted = await tx
        .update(commerceProducts)
        .set({
          deletedAt: new Date(),
          deletedBy: req.user?.sub ?? null,
          isActive: false,
          updatedAt: new Date(),
        })
        .where(and(eq(commerceProducts.id, id), isNull(commerceProducts.deletedAt)))
        .returning({ id: commerceProducts.id, name: commerceProducts.name });
      if (!deleted.length) throw new NotFoundException('Produk tidak ditemukan.');

      await this.auditLogService.log(tx, {
        tenantId: req.tenantId!,
        actorUserId: req.user?.sub,
        actorEmail: req.user?.email,
        action: 'commerce_product.deleted',
        targetType: 'commerce_product',
        targetId: id,
        metadata: { name: deleted[0].name },
      });

      return { deleted: true };
    });
  }

  @Get('orders')
  async listOrders(@Req() req: AuthenticatedRequest) {
    return this.databaseService.runInTenantTransaction(req.tenantId!, async (tx) => {
      return tx.select().from(commerceOrders).orderBy(desc(commerceOrders.createdAt));
    });
  }

  @Post('orders')
  async createOrder(@Req() req: AuthenticatedRequest, @Body() body: unknown) {
    const parsed = orderSchema.safeParse(body);
    if (!parsed.success) throw new BadRequestException(parsed.error.flatten());
    const d = parsed.data;
    const tenantId = req.tenantId!;
    const cleanPhone = d.customerPhone.replace(/[^0-9]/g, '');
    const totalAmount = d.items.reduce((sum, it) => sum + it.qty * it.price, 0);
    const pointsEarned = d.paymentStatus === 'paid' ? Math.floor(totalAmount / 10000) : 0;
    const orderCode = `ORD-${Date.now().toString(36).toUpperCase()}`;

    return this.databaseService.runInTenantTransaction(tenantId, async (tx) => {
      const [contact] = await tx
        .insert(contacts)
        .values({
          tenantId,
          phone: cleanPhone,
          name: d.customerName?.trim() || null,
          tags: ['Pembeli'],
        })
        .onConflictDoUpdate({
          target: [contacts.tenantId, contacts.phone],
          set: {
            name: d.customerName?.trim() || undefined,
            updatedAt: new Date(),
          },
        })
        .returning();

      for (const item of d.items) {
        if (item.productId) {
          await tx
            .update(commerceProducts)
            .set({
              stockQty: sql`GREATEST(0, ${commerceProducts.stockQty} - ${item.qty})`,
              updatedAt: new Date(),
            })
            .where(eq(commerceProducts.id, item.productId));
        }
      }

      const [order] = await tx
        .insert(commerceOrders)
        .values({
          tenantId,
          orderCode,
          contactId: contact.id,
          customerName: d.customerName?.trim() || contact.name || cleanPhone,
          customerPhone: cleanPhone,
          items: d.items,
          totalAmount,
          pointsEarned,
          paymentStatus: d.paymentStatus,
          orderStatus: d.orderStatus,
          notes: d.notes?.trim() || null,
        })
        .returning();

      if (pointsEarned > 0) {
        const nextPoints = (contact.loyaltyPoints ?? 0) + pointsEarned;
        await tx
          .update(contacts)
          .set({
            loyaltyPoints: nextPoints,
            loyaltyTier: computeTier(nextPoints),
            updatedAt: new Date(),
          })
          .where(eq(contacts.id, contact.id));

        await tx.insert(loyaltyTransactions).values({
          tenantId,
          contactId: contact.id,
          pointsDelta: pointsEarned,
          txType: 'earn_order',
          referenceId: order.id,
          note: `Poin dari pesanan ${orderCode}`,
        });
      }

      return order;
    });
  }

  @Patch('orders/:id')
  async updateOrder(
    @Req() req: AuthenticatedRequest,
    @Param('id') id: string,
    @Body() body: { paymentStatus?: string; orderStatus?: string },
  ) {
    const tenantId = req.tenantId!;
    return this.databaseService.runInTenantTransaction(tenantId, async (tx) => {
      const [existing] = await tx
        .select()
        .from(commerceOrders)
        .where(eq(commerceOrders.id, id))
        .limit(1);

      if (!existing) throw new NotFoundException('Pesanan tidak ditemukan.');

      let pointsToAward = 0;
      if (existing.paymentStatus !== 'paid' && body.paymentStatus === 'paid' && existing.pointsEarned === 0) {
        pointsToAward = Math.floor(existing.totalAmount / 10000);
      }

      const [updated] = await tx
        .update(commerceOrders)
        .set({
          paymentStatus: body.paymentStatus ?? existing.paymentStatus,
          orderStatus: body.orderStatus ?? existing.orderStatus,
          pointsEarned: existing.pointsEarned + pointsToAward,
          updatedAt: new Date(),
        })
        .where(eq(commerceOrders.id, id))
        .returning();

      if (pointsToAward > 0 && existing.contactId) {
        const [contact] = await tx
          .select({ loyaltyPoints: contacts.loyaltyPoints })
          .from(contacts)
          .where(eq(contacts.id, existing.contactId))
          .limit(1);
        const nextPoints = (contact?.loyaltyPoints ?? 0) + pointsToAward;
        await tx
          .update(contacts)
          .set({
            loyaltyPoints: nextPoints,
            loyaltyTier: computeTier(nextPoints),
            updatedAt: new Date(),
          })
          .where(eq(contacts.id, existing.contactId));

        await tx.insert(loyaltyTransactions).values({
          tenantId,
          contactId: existing.contactId,
          pointsDelta: pointsToAward,
          txType: 'earn_order',
          referenceId: existing.id,
          note: `Pelunasan pesanan ${existing.orderCode}`,
        });
      }

      return updated;
    });
  }
}
