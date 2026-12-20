import {
  BadRequestException,
  Body,
  ConflictException,
  Controller,
  Delete,
  Get,
  Headers,
  NotFoundException,
  Param,
  Patch,
  Post,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import { and, desc, eq, ilike, isNull, or, sql, type SQL } from 'drizzle-orm';
import { z } from 'zod';
import { AuditLogService } from '../../database/audit-log.service';
import { DatabaseService } from '../../database/database.service';
import {
  commerceOrders,
  commerceProducts,
  commerceVouchers,
} from '../../database/schema';
import { type AuthenticatedRequest, JwtAuthGuard } from '../auth/jwt-auth.guard';
import { Roles, RolesGuard } from '../auth/roles.guard';
import {
  CommerceService,
  decodeCommerceCursor,
  encodeCommerceCursor,
  isCommerceMissingSchemaError,
} from './commerce.service';

const variantSchema = z.object({
  sku: z.string().min(1).max(80),
  label: z.string().min(1).max(100),
  priceAmount: z.number().int().min(0),
  stockQty: z.number().int().min(0),
});

const productSchema = z.object({
  sku: z.string().max(80).nullable().optional(),
  name: z.string().min(2).max(200),
  description: z.string().max(1500).nullable().optional(),
  category: z.string().max(100).nullable().optional(),
  priceAmount: z.number().int().min(0),
  compareAtPrice: z.number().int().min(0).nullable().optional(),
  stockQty: z.number().int().min(0).default(0),
  variants: z.array(variantSchema).optional().default([]),
  waCatalogRetailerId: z.string().max(120).nullable().optional(),
  imageUrl: z.string().max(500).nullable().optional(),
  isActive: z.boolean().default(true),
});

const orderItemSchema = z.object({
  productId: z.string().uuid().optional(),
  variantSku: z.string().max(80).nullable().optional(),
  name: z.string().min(1).optional(),
  qty: z.number().int().min(1),
  price: z.number().int().min(0).optional(),
});

const orderQuoteSchema = z.object({
  items: z.array(orderItemSchema).min(1),
  voucherCode: z.string().max(60).nullable().optional(),
  shippingAmount: z.number().int().min(0).optional().default(0),
  taxRateBps: z.number().int().min(0).max(10000).optional(),
});

const orderSchema = orderQuoteSchema.extend({
  customerName: z.string().max(150).optional(),
  customerPhone: z.string().min(6).max(32),
  paymentStatus: z.enum(['unpaid', 'paid', 'cancelled']).default('unpaid'),
  orderStatus: z
    .enum(['pending', 'processing', 'shipped', 'completed', 'cancelled'])
    .default('pending'),
  paymentUrl: z.string().max(1000).nullable().optional(),
  channelId: z.string().uuid().nullable().optional(),
  notes: z.string().max(500).optional(),
  notifyWa: z.boolean().optional(),
  idempotencyKey: z.string().max(120).nullable().optional(),
});

const shipOrderSchema = z.object({
  shippingCourier: z.string().min(1).max(80),
  trackingNumber: z.string().min(1).max(120),
  notifyWa: z.boolean().optional().default(true),
});

const voucherSchema = z.object({
  code: z
    .string()
    .min(2)
    .max(60)
    .regex(/^[a-zA-Z0-9_-]+$/, 'Kode voucher hanya boleh huruf, angka, _ dan -'),
  name: z.string().min(2).max(150),
  discountType: z.enum(['fixed', 'percent']).default('fixed'),
  discountValue: z.number().int().min(1),
  maxDiscountAmount: z.number().int().min(0).nullable().optional(),
  minOrderAmount: z.number().int().min(0).optional().default(0),
  usageLimit: z.number().int().min(1).nullable().optional(),
  startsAt: z.string().datetime().nullable().optional(),
  endsAt: z.string().datetime().nullable().optional(),
  isActive: z.boolean().optional().default(true),
});

const paymentConfigSchema = z.object({
  provider: z.enum(['manual', 'midtrans', 'xendit', 'tripay', 'stripe']).optional(),
  isSandbox: z.boolean().optional(),
  isEnabled: z.boolean().optional(),
  merchantId: z.string().max(120).nullable().optional(),
  serverKey: z.string().max(500).optional(),
  clientKey: z.string().max(500).optional(),
  webhookSecret: z.string().max(500).optional(),
  defaultExpiryMinutes: z.number().int().min(15).max(43200).optional(),
  abandonedReminderMinutes: z.number().int().min(0).max(10080).optional(),
  defaultTaxRateBps: z.number().int().min(0).max(5000).optional(),
  autoNotifyWa: z.boolean().optional(),
  erpAutoSync: z.boolean().optional(),
  erpSyncIntervalMinutes: z.number().int().min(15).max(1440).optional(),
});

@Controller('commerce')
@UseGuards(JwtAuthGuard, RolesGuard)
export class CommerceController {
  constructor(
    private readonly databaseService: DatabaseService,
    private readonly auditLogService: AuditLogService,
    private readonly commerceService: CommerceService,
  ) {}

  // =========================================================================
  // PRODUCTS (Cursor Pagination + Legacy Array Compat + SYSPRO ERP Sync)
  // =========================================================================

  @Get('products')
  async listProducts(
    @Req() req: AuthenticatedRequest,
    @Query('search') search?: string,
    @Query('category') category?: string,
    @Query('source') source?: string,
    @Query('lowStock') lowStock?: string,
    @Query('cursor') cursor?: string,
    @Query('limit') limit?: string,
    @Query('paginated') paginated?: string,
  ) {
    const tenantId = req.tenantId!;
    const usePagination =
      paginated === 'true' || cursor !== undefined || limit !== undefined;

    const runQuery = async (extended: boolean) =>
      this.databaseService.runInTenantTransaction(tenantId, async (tx) => {
        const conditions: SQL[] = [isNull(commerceProducts.deletedAt)];
        if (search?.trim()) {
          const pat = `%${search.trim()}%`;
          conditions.push(or(ilike(commerceProducts.name, pat), ilike(commerceProducts.sku, pat))!);
        }
        if (category?.trim() && category !== 'ALL') {
          conditions.push(eq(commerceProducts.category, category.trim()));
        }
        if (extended && source?.trim() && source !== 'all') {
          conditions.push(eq(commerceProducts.source, source.trim()));
        }
        if (lowStock === 'true') {
          conditions.push(sql`${commerceProducts.stockQty} <= 5`);
        }

        const selectCols = extended
          ? undefined
          : {
              id: commerceProducts.id,
              tenantId: commerceProducts.tenantId,
              sku: commerceProducts.sku,
              name: commerceProducts.name,
              description: commerceProducts.description,
              category: commerceProducts.category,
              priceAmount: commerceProducts.priceAmount,
              stockQty: commerceProducts.stockQty,
              imageUrl: commerceProducts.imageUrl,
              isActive: commerceProducts.isActive,
              createdAt: commerceProducts.createdAt,
              updatedAt: commerceProducts.updatedAt,
            };

        if (!usePagination) {
          return (selectCols ? tx.select(selectCols) : tx.select())
            .from(commerceProducts)
            .where(and(...conditions))
            .orderBy(desc(commerceProducts.updatedAt), desc(commerceProducts.id))
            .limit(1000);
        }

        const safeLimit = Math.min(Math.max(Number(limit) || 50, 1), 200);
        const decoded = decodeCommerceCursor(cursor);
        const pageConds = decoded
          ? [
              ...conditions,
              sql`(${commerceProducts.updatedAt}, ${commerceProducts.id}) < (${decoded.ts}::timestamptz, ${decoded.id}::uuid)`,
            ]
          : conditions;

        const rows = await (selectCols ? tx.select(selectCols) : tx.select())
          .from(commerceProducts)
          .where(and(...pageConds))
          .orderBy(desc(commerceProducts.updatedAt), desc(commerceProducts.id))
          .limit(safeLimit + 1);

        const [cntRow] = await tx
          .select({ total: sql<number>`count(*)::int` })
          .from(commerceProducts)
          .where(and(...conditions));

        const [statsRow] = await tx
          .select({
            totalProducts: sql<number>`count(*)::int`,
            lowStockCount: sql<number>`count(*) filter (where ${commerceProducts.stockQty} <= 5)::int`,
            outOfStockCount: sql<number>`count(*) filter (where ${commerceProducts.stockQty} = 0)::int`,
          })
          .from(commerceProducts)
          .where(isNull(commerceProducts.deletedAt));

        const hasMore = rows.length > safeLimit;
        const items = hasMore ? rows.slice(0, safeLimit) : rows;
        const tail = items[items.length - 1];
        const nextCursor = hasMore && tail ? encodeCommerceCursor(tail.updatedAt, tail.id) : null;

        return {
          items,
          nextCursor,
          hasMore,
          totalCount: cntRow?.total ?? 0,
          stats: statsRow ?? { totalProducts: 0, lowStockCount: 0, outOfStockCount: 0 },
        };
      });

    try {
      return await runQuery(true);
    } catch (err) {
      if (isCommerceMissingSchemaError(err)) return runQuery(false);
      throw err;
    }
  }

  @Post('products')
  @Roles('owner', 'admin', 'supervisor')
  async createProduct(@Req() req: AuthenticatedRequest, @Body() body: unknown) {
    const parsed = productSchema.safeParse(body);
    if (!parsed.success) throw new BadRequestException(parsed.error.flatten());
    const d = parsed.data;
    const totalStock =
      d.variants && d.variants.length > 0
        ? d.variants.reduce((sum, v) => sum + v.stockQty, 0)
        : d.stockQty;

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
          compareAtPrice: d.compareAtPrice ?? null,
          stockQty: totalStock,
          variants: d.variants ?? [],
          waCatalogRetailerId: d.waCatalogRetailerId?.trim() || null,
          imageUrl: d.imageUrl?.trim() || null,
          source: 'manual',
          isActive: d.isActive,
        })
        .returning();
      return created;
    });
  }

  @Patch('products/:id')
  @Roles('owner', 'admin', 'supervisor')
  async updateProduct(
    @Req() req: AuthenticatedRequest,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    const parsed = productSchema.partial().safeParse(body);
    if (!parsed.success) throw new BadRequestException(parsed.error.flatten());
    const d = parsed.data;
    const stockOverride =
      d.variants && d.variants.length > 0
        ? { stockQty: d.variants.reduce((sum, v) => sum + v.stockQty, 0) }
        : {};

    return this.databaseService.runInTenantTransaction(req.tenantId!, async (tx) => {
      const [updated] = await tx
        .update(commerceProducts)
        .set({ ...d, ...stockOverride, updatedAt: new Date() })
        .where(and(eq(commerceProducts.id, id), isNull(commerceProducts.deletedAt)))
        .returning();
      if (!updated) throw new NotFoundException('Produk tidak ditemukan.');
      return updated;
    });
  }

  @Delete('products/:id')
  @Roles('owner', 'admin', 'supervisor')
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

  @Post('products/:id/send-card')
  async sendProductCard(
    @Req() req: AuthenticatedRequest,
    @Param('id') id: string,
    @Body() body: { phone: string; channelId?: string },
  ) {
    if (!body?.phone) throw new BadRequestException('Nomor WhatsApp tujuan wajib diisi.');
    return this.commerceService.sendProductCardToWhatsApp(req.tenantId!, id, body);
  }

  @Post('sync-syspro')
  @Roles('owner', 'admin', 'supervisor')
  async syncSysproCatalog(
    @Req() req: AuthenticatedRequest,
    @Query('async') asyncMode?: string,
  ) {
    if (asyncMode === 'true') {
      return this.commerceService.enqueueSysproCatalogSync(req.tenantId!, req.user?.sub);
    }
    return this.commerceService.runSysproCatalogSync(req.tenantId!);
  }

  // =========================================================================
  // VOUCHERS CRUD (Static route before :id)
  // =========================================================================

  @Get('vouchers')
  async listVouchers(@Req() req: AuthenticatedRequest) {
    try {
      return await this.databaseService.runInTenantTransaction(req.tenantId!, async (tx) =>
        tx
          .select()
          .from(commerceVouchers)
          .where(isNull(commerceVouchers.deletedAt))
          .orderBy(desc(commerceVouchers.createdAt)),
      );
    } catch (err) {
      if (isCommerceMissingSchemaError(err)) return [];
      throw err;
    }
  }

  @Post('vouchers')
  @Roles('owner', 'admin', 'supervisor')
  async createVoucher(@Req() req: AuthenticatedRequest, @Body() body: unknown) {
    const parsed = voucherSchema.safeParse(body);
    if (!parsed.success) throw new BadRequestException(parsed.error.flatten());
    const d = parsed.data;
    const code = d.code.trim().toUpperCase();

    return this.databaseService.runInTenantTransaction(req.tenantId!, async (tx) => {
      const [existing] = await tx
        .select({ id: commerceVouchers.id })
        .from(commerceVouchers)
        .where(and(sql`upper(${commerceVouchers.code}) = ${code}`, isNull(commerceVouchers.deletedAt)))
        .limit(1);
      if (existing) throw new ConflictException(`Kode voucher "${code}" sudah digunakan.`);

      const [created] = await tx
        .insert(commerceVouchers)
        .values({
          tenantId: req.tenantId!,
          code,
          name: d.name.trim(),
          discountType: d.discountType,
          discountValue: d.discountValue,
          maxDiscountAmount: d.maxDiscountAmount ?? null,
          minOrderAmount: d.minOrderAmount ?? 0,
          usageLimit: d.usageLimit ?? null,
          startsAt: d.startsAt ? new Date(d.startsAt) : null,
          endsAt: d.endsAt ? new Date(d.endsAt) : null,
          isActive: d.isActive ?? true,
        })
        .returning();
      return created;
    });
  }

  @Patch('vouchers/:id')
  @Roles('owner', 'admin', 'supervisor')
  async updateVoucher(
    @Req() req: AuthenticatedRequest,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    const parsed = voucherSchema.partial().safeParse(body);
    if (!parsed.success) throw new BadRequestException(parsed.error.flatten());
    const d = parsed.data;
    return this.databaseService.runInTenantTransaction(req.tenantId!, async (tx) => {
      const [updated] = await tx
        .update(commerceVouchers)
        .set({
          ...(d.code !== undefined ? { code: d.code.trim().toUpperCase() } : {}),
          ...(d.name !== undefined ? { name: d.name.trim() } : {}),
          ...(d.discountType !== undefined ? { discountType: d.discountType } : {}),
          ...(d.discountValue !== undefined ? { discountValue: d.discountValue } : {}),
          ...(d.maxDiscountAmount !== undefined ? { maxDiscountAmount: d.maxDiscountAmount } : {}),
          ...(d.minOrderAmount !== undefined ? { minOrderAmount: d.minOrderAmount } : {}),
          ...(d.usageLimit !== undefined ? { usageLimit: d.usageLimit } : {}),
          ...(d.startsAt !== undefined ? { startsAt: d.startsAt ? new Date(d.startsAt) : null } : {}),
          ...(d.endsAt !== undefined ? { endsAt: d.endsAt ? new Date(d.endsAt) : null } : {}),
          ...(d.isActive !== undefined ? { isActive: d.isActive } : {}),
          updatedAt: new Date(),
        })
        .where(and(eq(commerceVouchers.id, id), isNull(commerceVouchers.deletedAt)))
        .returning();
      if (!updated) throw new NotFoundException('Voucher tidak ditemukan.');
      return updated;
    });
  }

  @Delete('vouchers/:id')
  @Roles('owner', 'admin', 'supervisor')
  async deleteVoucher(@Req() req: AuthenticatedRequest, @Param('id') id: string) {
    return this.databaseService.runInTenantTransaction(req.tenantId!, async (tx) => {
      await tx
        .update(commerceVouchers)
        .set({
          deletedAt: new Date(),
          deletedBy: req.user?.sub ?? null,
          isActive: false,
          updatedAt: new Date(),
        })
        .where(eq(commerceVouchers.id, id));
      return { deleted: true };
    });
  }

  // =========================================================================
  // PAYMENT GATEWAY & AUTOMATION CONFIG (Owner/Admin only)
  // =========================================================================

  @Get('payment-config')
  @Roles('owner', 'admin')
  async getPaymentConfig(@Req() req: AuthenticatedRequest) {
    return this.commerceService.getPaymentConfigMasked(req.tenantId!);
  }

  @Patch('payment-config')
  @Roles('owner', 'admin')
  async updatePaymentConfig(@Req() req: AuthenticatedRequest, @Body() body: unknown) {
    const parsed = paymentConfigSchema.safeParse(body);
    if (!parsed.success) throw new BadRequestException(parsed.error.flatten());
    return this.commerceService.upsertPaymentConfig(req.tenantId!, parsed.data);
  }

  // =========================================================================
  // ORDERS (Cursor Pagination + Quote + ACID Checkout + Ship + Cancel + Invoice)
  // =========================================================================

  @Get('orders')
  async listOrders(
    @Req() req: AuthenticatedRequest,
    @Query('search') search?: string,
    @Query('paymentStatus') paymentStatus?: string,
    @Query('orderStatus') orderStatus?: string,
    @Query('cursor') cursor?: string,
    @Query('limit') limit?: string,
    @Query('paginated') paginated?: string,
  ) {
    const tenantId = req.tenantId!;
    const usePagination =
      paginated === 'true' || cursor !== undefined || limit !== undefined;

    const runQuery = async (extended: boolean) =>
      this.databaseService.runInTenantTransaction(tenantId, async (tx) => {
        const conditions: SQL[] = [];
        if (search?.trim()) {
          const pat = `%${search.trim()}%`;
          conditions.push(
            or(
              ilike(commerceOrders.orderCode, pat),
              ilike(commerceOrders.customerPhone, pat),
              ilike(commerceOrders.customerName, pat),
            )!,
          );
        }
        if (paymentStatus && paymentStatus !== 'all') {
          conditions.push(eq(commerceOrders.paymentStatus, paymentStatus));
        }
        if (orderStatus && orderStatus !== 'all') {
          conditions.push(eq(commerceOrders.orderStatus, orderStatus));
        }

        const whereClause = conditions.length > 0 ? and(...conditions) : undefined;
        const selectCols = extended
          ? undefined
          : {
              id: commerceOrders.id,
              tenantId: commerceOrders.tenantId,
              orderCode: commerceOrders.orderCode,
              contactId: commerceOrders.contactId,
              customerName: commerceOrders.customerName,
              customerPhone: commerceOrders.customerPhone,
              items: commerceOrders.items,
              totalAmount: commerceOrders.totalAmount,
              pointsEarned: commerceOrders.pointsEarned,
              paymentStatus: commerceOrders.paymentStatus,
              orderStatus: commerceOrders.orderStatus,
              notes: commerceOrders.notes,
              createdAt: commerceOrders.createdAt,
              updatedAt: commerceOrders.updatedAt,
            };

        if (!usePagination) {
          return (selectCols ? tx.select(selectCols) : tx.select())
            .from(commerceOrders)
            .where(whereClause)
            .orderBy(desc(commerceOrders.createdAt), desc(commerceOrders.id))
            .limit(1000);
        }

        const safeLimit = Math.min(Math.max(Number(limit) || 50, 1), 200);
        const decoded = decodeCommerceCursor(cursor);
        const pageConds = decoded
          ? [
              ...conditions,
              sql`(${commerceOrders.createdAt}, ${commerceOrders.id}) < (${decoded.ts}::timestamptz, ${decoded.id}::uuid)`,
            ]
          : conditions;

        const rows = await (selectCols ? tx.select(selectCols) : tx.select())
          .from(commerceOrders)
          .where(pageConds.length > 0 ? and(...pageConds) : undefined)
          .orderBy(desc(commerceOrders.createdAt), desc(commerceOrders.id))
          .limit(safeLimit + 1);

        const [cntRow] = await tx
          .select({ total: sql<number>`count(*)::int` })
          .from(commerceOrders)
          .where(whereClause);

        const [statsRow] = await tx
          .select({
            unpaidCount: sql<number>`count(*) filter (where ${commerceOrders.paymentStatus} = 'unpaid')::int`,
            paidCount: sql<number>`count(*) filter (where ${commerceOrders.paymentStatus} = 'paid')::int`,
            paidRevenue: sql<number>`COALESCE(sum(${commerceOrders.totalAmount}) filter (where ${commerceOrders.paymentStatus} = 'paid'), 0)::bigint`,
          })
          .from(commerceOrders);

        const hasMore = rows.length > safeLimit;
        const items = hasMore ? rows.slice(0, safeLimit) : rows;
        const tail = items[items.length - 1];
        const nextCursor = hasMore && tail ? encodeCommerceCursor(tail.createdAt, tail.id) : null;

        return {
          items,
          nextCursor,
          hasMore,
          totalCount: cntRow?.total ?? 0,
          stats: {
            unpaidCount: statsRow?.unpaidCount ?? 0,
            paidCount: statsRow?.paidCount ?? 0,
            paidRevenue: Number(statsRow?.paidRevenue ?? 0),
          },
        };
      });

    try {
      return await runQuery(true);
    } catch (err) {
      if (isCommerceMissingSchemaError(err)) return runQuery(false);
      throw err;
    }
  }

  @Post('orders/quote')
  async quoteOrder(@Req() req: AuthenticatedRequest, @Body() body: unknown) {
    const parsed = orderQuoteSchema.safeParse(body);
    if (!parsed.success) throw new BadRequestException(parsed.error.flatten());
    return this.commerceService.quoteOrder(req.tenantId!, parsed.data);
  }

  @Post('orders')
  async createOrder(
    @Req() req: AuthenticatedRequest,
    @Headers('idempotency-key') headerIdemKey: string | undefined,
    @Body() body: unknown,
  ) {
    const parsed = orderSchema.safeParse(body);
    if (!parsed.success) throw new BadRequestException(parsed.error.flatten());
    const d = parsed.data;
    return this.commerceService.createOrder(
      req.tenantId!,
      { userId: req.user?.sub, email: req.user?.email },
      {
        ...d,
        idempotencyKey: headerIdemKey?.trim() || d.idempotencyKey || null,
      },
    );
  }

  @Patch('orders/:id')
  @Roles('owner', 'admin', 'supervisor')
  async updateOrder(
    @Req() req: AuthenticatedRequest,
    @Param('id') id: string,
    @Body() body: { paymentStatus?: string; orderStatus?: string },
  ) {
    const tenantId = req.tenantId!;
    if (body.paymentStatus === 'paid') {
      return this.commerceService.markOrderPaid(tenantId, id, {
        orderStatus: body.orderStatus,
        notifyWa: true,
      });
    }
    if (body.paymentStatus === 'cancelled' || body.orderStatus === 'cancelled') {
      return this.commerceService.cancelOrExpireOrder(tenantId, id, {
        reason: 'Dibatalkan manual oleh admin',
        notifyWa: true,
      });
    }
    return this.databaseService.runInTenantTransaction(tenantId, async (tx) => {
      const [updated] = await tx
        .update(commerceOrders)
        .set({
          ...(body.paymentStatus ? { paymentStatus: body.paymentStatus } : {}),
          ...(body.orderStatus ? { orderStatus: body.orderStatus } : {}),
          updatedAt: new Date(),
        })
        .where(eq(commerceOrders.id, id))
        .returning();
      if (!updated) throw new NotFoundException('Pesanan tidak ditemukan.');
      return updated;
    });
  }

  @Post('orders/:id/send-invoice')
  async sendOrderInvoice(
    @Req() req: AuthenticatedRequest,
    @Param('id') id: string,
    @Body() body: { channelId?: string },
  ) {
    return this.commerceService.sendOrderInvoiceToWhatsApp(req.tenantId!, id, body);
  }

  @Post('orders/:id/ship')
  @Roles('owner', 'admin', 'supervisor')
  async shipOrder(
    @Req() req: AuthenticatedRequest,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    const parsed = shipOrderSchema.safeParse(body);
    if (!parsed.success) throw new BadRequestException(parsed.error.flatten());
    return this.commerceService.shipOrder(req.tenantId!, id, parsed.data);
  }

  @Post('orders/:id/cancel')
  @Roles('owner', 'admin', 'supervisor')
  async cancelOrder(
    @Req() req: AuthenticatedRequest,
    @Param('id') id: string,
    @Body() body: { reason?: string; notifyWa?: boolean },
  ) {
    return this.commerceService.cancelOrExpireOrder(req.tenantId!, id, {
      reason: body?.reason || 'Dibatalkan manual oleh admin',
      notifyWa: body?.notifyWa !== false,
    });
  }
}
