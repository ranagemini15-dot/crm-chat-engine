import { createHash, createHmac, timingSafeEqual } from 'node:crypto';
import {
  BadRequestException,
  ConflictException,
  forwardRef,
  Inject,
  Injectable,
  NotFoundException,
  OnModuleDestroy,
  Optional,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Queue } from 'bullmq';
import { and, asc, eq, inArray, isNull, sql } from 'drizzle-orm';
import { PinoLogger } from 'nestjs-pino';
import {
  computeOrderTotals,
  formatOrderInvoiceWhatsAppText,
  formatOrderStatusWhatsAppText,
  formatProductCardWhatsAppText,
  normalizePhoneE164,
  QUEUE_COMMERCE_JOBS,
  resolveEffectiveUnitPrice,
  RoutingPurpose,
  type CommerceVariantItem,
  type ErpPricelistTier,
} from '@crm/shared';
import { CryptoService } from '../../common/crypto.service';
import { AuditLogService } from '../../database/audit-log.service';
import { DatabaseService } from '../../database/database.service';
import {
  commerceOrders,
  commercePaymentConfigs,
  commercePaymentEvents,
  commerceProducts,
  commerceVouchers,
  contacts,
  ctwaCampaigns,
  ctwaEvents,
  tenants,
} from '../../database/schema';
import { SysproErpClientService } from '../ai-advisor/syspro-erp-client.service';
import { ChannelRouterService } from '../messaging/channel-router.service';
import { CtwaCapiService } from './ctwa-capi.service';
import { LoyaltyService, type PostCommitEvent } from './loyalty.service';
import { WorkflowEngineService } from '../ai-bots/workflow-engine.service';

export interface CommerceJobQueuePayload {
  tenantId: string;
  jobType: 'sync-syspro';
  requestedBy?: string;
}

export interface OrderItemInput {
  productId?: string;
  variantSku?: string | null;
  name?: string;
  qty: number;
  price?: number; // ignored on server when productId exists
}

export interface CreateOrderInput {
  customerName?: string;
  customerPhone: string;
  items: OrderItemInput[];
  voucherCode?: string | null;
  shippingAmount?: number;
  taxRateBps?: number;
  paymentStatus?: 'unpaid' | 'paid' | 'cancelled';
  orderStatus?: 'pending' | 'processing' | 'shipped' | 'completed' | 'cancelled';
  paymentUrl?: string | null;
  channelId?: string | null;
  notes?: string | null;
  notifyWa?: boolean;
  idempotencyKey?: string | null;
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function encodeCommerceCursor(
  ts: Date | string | null | undefined,
  id: string,
): string | null {
  if (!ts || !UUID_RE.test(id)) return null;
  const d = ts instanceof Date ? ts : new Date(ts);
  if (Number.isNaN(d.getTime())) return null;
  return Buffer.from(JSON.stringify({ ts: d.toISOString(), id }), 'utf8').toString('base64url');
}

export function decodeCommerceCursor(raw?: string | null): { ts: string; id: string } | null {
  if (!raw || typeof raw !== 'string') return null;
  try {
    const parsed = JSON.parse(Buffer.from(raw, 'base64url').toString('utf8')) as {
      ts?: string;
      id?: string;
    };
    if (!parsed.ts || !parsed.id) return null;
    if (Number.isNaN(Date.parse(parsed.ts)) || !UUID_RE.test(parsed.id)) return null;
    return { ts: new Date(parsed.ts).toISOString(), id: parsed.id };
  } catch {
    return null;
  }
}

export function isCommerceMissingSchemaError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const obj = err as { code?: unknown; cause?: { code?: unknown } };
  const code = String(obj.code ?? obj.cause?.code ?? '');
  return code === '42703' || code === '42P01';
}

function safeEqualHexOrStr(a: string, b: string): boolean {
  if (!a || !b) return false;
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) return false;
  return timingSafeEqual(bufA, bufB);
}

export function verifyMidtransSignature(params: {
  orderId: string;
  statusCode: string;
  grossAmount: string;
  serverKey: string;
  providedSignature: string;
}): boolean {
  if (!params.serverKey || !params.providedSignature) return false;
  const raw = `${params.orderId}${params.statusCode}${params.grossAmount}${params.serverKey}`;
  const expected = createHash('sha512').update(raw).digest('hex');
  return safeEqualHexOrStr(expected.toLowerCase(), params.providedSignature.trim().toLowerCase());
}

export function verifyXenditCallbackToken(params: {
  expectedToken: string;
  providedToken: string;
}): boolean {
  if (!params.expectedToken || !params.providedToken) return false;
  return safeEqualHexOrStr(params.expectedToken.trim(), params.providedToken.trim());
}

export function verifyTripaySignature(params: {
  rawPayload: string;
  privateKey: string;
  providedSignature: string;
}): boolean {
  if (!params.privateKey || !params.providedSignature) return false;
  const expected = createHmac('sha256', params.privateKey).update(params.rawPayload).digest('hex');
  return safeEqualHexOrStr(expected.toLowerCase(), params.providedSignature.trim().toLowerCase());
}

export function verifyStripeSignature(params: {
  rawPayload: string;
  secret: string;
  stripeSignatureHeader: string;
}): boolean {
  if (!params.secret || !params.stripeSignatureHeader) return false;
  const parts = params.stripeSignatureHeader.split(',');
  let timestamp = '';
  const signatures: string[] = [];
  for (const part of parts) {
    const [k, v] = part.split('=');
    if (k?.trim() === 't' && v) timestamp = v.trim();
    if (k?.trim() === 'v1' && v) signatures.push(v.trim().toLowerCase());
  }
  if (!timestamp || signatures.length === 0) return false;
  const expected = createHmac('sha256', params.secret)
    .update(`${timestamp}.${params.rawPayload}`)
    .digest('hex')
    .toLowerCase();
  return signatures.some((sig) => safeEqualHexOrStr(expected, sig));
}

function maskSecret(plaintext: string): string {
  if (!plaintext) return '';
  if (plaintext.length <= 8) return '••••••••';
  return `${plaintext.slice(0, 4)}••••${plaintext.slice(-4)}`;
}

@Injectable()
export class CommerceService implements OnModuleDestroy {
  private readonly commerceQueue: Queue<CommerceJobQueuePayload>;

  constructor(
    private readonly databaseService: DatabaseService,
    private readonly configService: ConfigService,
    private readonly cryptoService: CryptoService,
    private readonly auditLogService: AuditLogService,
    private readonly sysproClient: SysproErpClientService,
    private readonly channelRouter: ChannelRouterService,
    private readonly logger: PinoLogger,
    @Optional() private readonly ctwaCapiService?: CtwaCapiService,
    @Optional() private readonly loyaltyService?: LoyaltyService,
    @Optional()
    @Inject(forwardRef(() => WorkflowEngineService))
    private readonly workflowEngine?: WorkflowEngineService,
  ) {
    this.logger.setContext(CommerceService.name);
    this.commerceQueue = new Queue<CommerceJobQueuePayload>(QUEUE_COMMERCE_JOBS, {
      connection: {
        host: this.configService.get<string>('REDIS_HOST', 'localhost'),
        port: Number(this.configService.get<string>('REDIS_PORT', '6379')),
        db: Number(this.configService.get<string>('REDIS_BULLMQ_DB', '0')),
        ...(this.configService.get<string>('REDIS_PASSWORD')
          ? { password: this.configService.get<string>('REDIS_PASSWORD') }
          : {}),
      },
    });
  }

  private decryptSafe(cipher?: string | null): string {
    if (!cipher) return '';
    try {
      return this.cryptoService.decrypt(cipher);
    } catch {
      return '';
    }
  }

  // =========================================================================
  // SERVER-SIDE PRICING QUOTE & VOUCHER VALIDATION
  // =========================================================================

  private async loadValidVoucher(
    tx: Parameters<Parameters<DatabaseService['runInTenantTransaction']>[1]>[0],
    codeRaw?: string | null,
  ) {
    const code = (codeRaw ?? '').trim().toUpperCase();
    if (!code) return null;
    const [voucher] = await tx
      .select()
      .from(commerceVouchers)
      .where(
        and(
          sql`upper(${commerceVouchers.code}) = ${code}`,
          eq(commerceVouchers.isActive, true),
          isNull(commerceVouchers.deletedAt),
        ),
      )
      .limit(1);

    if (!voucher) {
      throw new BadRequestException(`Voucher "${code}" tidak ditemukan atau tidak aktif.`);
    }
    const now = Date.now();
    if (voucher.startsAt && voucher.startsAt.getTime() > now) {
      throw new BadRequestException(`Voucher "${code}" belum mulai berlaku.`);
    }
    if (voucher.endsAt && voucher.endsAt.getTime() < now) {
      throw new BadRequestException(`Voucher "${code}" sudah berakhir.`);
    }
    if (voucher.usageLimit !== null && voucher.usedCount >= voucher.usageLimit) {
      throw new BadRequestException(`Kuota pemakaian voucher "${code}" sudah habis.`);
    }
    return voucher;
  }

  async quoteOrder(
    tenantId: string,
    input: {
      items: OrderItemInput[];
      voucherCode?: string | null;
      shippingAmount?: number;
      taxRateBps?: number;
    },
  ) {
    return this.databaseService.runInTenantTransaction(tenantId, async (tx) => {
      let defaultTaxBps = 0;
      try {
        const [cfg] = await tx
          .select({ defaultTaxRateBps: commercePaymentConfigs.defaultTaxRateBps })
          .from(commercePaymentConfigs)
          .limit(1);
        defaultTaxBps = cfg?.defaultTaxRateBps ?? 0;
      } catch {
        defaultTaxBps = 0;
      }

      const productIds = Array.from(
        new Set(input.items.map((it) => it.productId).filter((id): id is string => Boolean(id))),
      );

      const productMap = new Map<string, typeof commerceProducts.$inferSelect>();
      if (productIds.length > 0) {
        const rows = await tx
          .select()
          .from(commerceProducts)
          .where(and(inArray(commerceProducts.id, productIds), isNull(commerceProducts.deletedAt)));
        for (const r of rows) productMap.set(r.id, r);
      }

      const resolvedLines = input.items.map((item) => {
        if (!item.productId) {
          return {
            name: item.name?.trim() || 'Item Manual',
            qty: item.qty,
            unitPrice: Math.max(0, Math.round(Number(item.price) || 0)),
          };
        }
        const prod = productMap.get(item.productId);
        if (!prod) {
          throw new NotFoundException(`Produk dengan ID ${item.productId} tidak ditemukan.`);
        }
        const variants = (prod.variants ?? []) as CommerceVariantItem[];
        const variant = item.variantSku
          ? variants.find((v) => v.sku === item.variantSku)
          : undefined;

        const unitPrice = resolveEffectiveUnitPrice({
          basePrice: prod.priceAmount,
          variantPrice: variant?.priceAmount ?? null,
          qty: item.qty,
          pricelists: (prod.erpPricelists ?? []) as ErpPricelistTier[],
        });

        return {
          productId: prod.id,
          sku: prod.sku,
          variantSku: variant?.sku ?? null,
          name: variant ? `${prod.name} (${variant.label})` : prod.name,
          qty: item.qty,
          unitPrice,
        };
      });

      const voucherRow = input.voucherCode
        ? await this.loadValidVoucher(tx, input.voucherCode)
        : null;

      return computeOrderTotals({
        items: resolvedLines,
        shippingAmount: input.shippingAmount ?? 0,
        taxRateBps: input.taxRateBps ?? defaultTaxBps,
        voucher: voucherRow
          ? {
              code: voucherRow.code,
              discountType: voucherRow.discountType === 'percent' ? 'percent' : 'fixed',
              discountValue: voucherRow.discountValue,
              maxDiscountAmount: voucherRow.maxDiscountAmount,
              minOrderAmount: voucherRow.minOrderAmount,
            }
          : null,
      });
    });
  }

  // =========================================================================
  // ACID ORDER CHECKOUT WITH ROW LOCKING, GUARDED STOCK DECREMENT & IDEMPOTENCY
  // =========================================================================

  async createOrder(
    tenantId: string,
    actor: { userId?: string; email?: string },
    input: CreateOrderInput,
  ) {
    const phoneRes = normalizePhoneE164(input.customerPhone);
    const cleanPhone = phoneRes.valid
      ? phoneRes.normalized
      : input.customerPhone.replace(/[^0-9]/g, '');
    if (cleanPhone.length < 8) {
      throw new BadRequestException('Nomor WhatsApp pelanggan tidak valid.');
    }

    const idempotencyKey = input.idempotencyKey?.trim() || null;

    if (idempotencyKey) {
      const [existingByKey] = await this.databaseService.runInTenantTransaction(
        tenantId,
        async (tx) =>
          tx
            .select()
            .from(commerceOrders)
            .where(eq(commerceOrders.idempotencyKey, idempotencyKey))
            .limit(1),
      );
      if (existingByKey) {
        return { ...existingByKey, idempotentReplay: true };
      }
    }

    const result = await this.databaseService.runInTenantTransaction(tenantId, async (tx) => {
      let defaultExpiryMinutes = 1440;
      let defaultTaxRateBps = 0;
      let autoNotifyWa = true;

      const [payCfg] = await tx.select().from(commercePaymentConfigs).limit(1);
      if (payCfg) {
        defaultExpiryMinutes = Math.max(15, payCfg.defaultExpiryMinutes ?? 1440);
        defaultTaxRateBps = payCfg.defaultTaxRateBps ?? 0;
        autoNotifyWa = payCfg.autoNotifyWa !== false;
      }

      // Lock product rows in deterministic UUID order to prevent deadlocks
      const productIds = Array.from(
        new Set(input.items.map((it) => it.productId).filter((id): id is string => Boolean(id))),
      ).sort();

      const lockedProducts = new Map<string, typeof commerceProducts.$inferSelect>();
      if (productIds.length > 0) {
        const lockedRows = await tx
          .select()
          .from(commerceProducts)
          .where(and(inArray(commerceProducts.id, productIds), isNull(commerceProducts.deletedAt)))
          .orderBy(asc(commerceProducts.id))
          .for('update');
        for (const r of lockedRows) lockedProducts.set(r.id, r);
      }

      const resolvedLines: Array<{
        productId?: string;
        sku?: string | null;
        variantSku?: string | null;
        name: string;
        qty: number;
        unitPrice: number;
      }> = [];

      for (const item of input.items) {
        const safeQty = Math.max(1, Math.floor(Number(item.qty) || 1));
        if (!item.productId) {
          resolvedLines.push({
            name: item.name?.trim() || 'Item Manual',
            qty: safeQty,
            unitPrice: Math.max(0, Math.round(Number(item.price) || 0)),
          });
          continue;
        }

        const prod = lockedProducts.get(item.productId);
        if (!prod || !prod.isActive) {
          throw new NotFoundException(`Produk tidak ditemukan atau sedang nonaktif.`);
        }

        const variants = [...((prod.variants ?? []) as CommerceVariantItem[])];
        const variantIdx = item.variantSku
          ? variants.findIndex((v) => v.sku === item.variantSku)
          : -1;
        const variant = variantIdx >= 0 ? variants[variantIdx] : undefined;

        if (item.variantSku && !variant) {
          throw new BadRequestException(
            `Varian "${item.variantSku}" tidak ditemukan pada produk ${prod.name}.`,
          );
        }

        // Atomic stock check & decrement
        if (variant) {
          if (variant.stockQty < safeQty) {
            throw new ConflictException(
              `Stok varian "${prod.name} (${variant.label})" tidak mencukupi (tersisa ${variant.stockQty}, diminta ${safeQty}).`,
            );
          }
          variants[variantIdx] = { ...variant, stockQty: variant.stockQty - safeQty };
          await tx
            .update(commerceProducts)
            .set({
              variants,
              stockQty: sql`GREATEST(0, ${commerceProducts.stockQty} - ${safeQty})`,
              updatedAt: new Date(),
            })
            .where(eq(commerceProducts.id, prod.id));
          prod.variants = variants;
          prod.stockQty = Math.max(0, prod.stockQty - safeQty);
        } else {
          const updatedStockRows = await tx
            .update(commerceProducts)
            .set({
              stockQty: sql`${commerceProducts.stockQty} - ${safeQty}`,
              updatedAt: new Date(),
            })
            .where(and(eq(commerceProducts.id, prod.id), sql`${commerceProducts.stockQty} >= ${safeQty}`))
            .returning({ stockQty: commerceProducts.stockQty });

          if (updatedStockRows.length === 0) {
            throw new ConflictException(
              `Stok produk "${prod.name}" tidak mencukupi (tersisa ${prod.stockQty}, diminta ${safeQty}).`,
            );
          }
          prod.stockQty = updatedStockRows[0].stockQty;
        }

        const unitPrice = resolveEffectiveUnitPrice({
          basePrice: prod.priceAmount,
          variantPrice: variant?.priceAmount ?? null,
          qty: safeQty,
          pricelists: (prod.erpPricelists ?? []) as ErpPricelistTier[],
        });

        resolvedLines.push({
          productId: prod.id,
          sku: prod.sku,
          variantSku: variant?.sku ?? null,
          name: variant ? `${prod.name} (${variant.label})` : prod.name,
          qty: safeQty,
          unitPrice,
        });
      }

      const voucherRow = input.voucherCode
        ? await this.loadValidVoucher(tx, input.voucherCode)
        : null;

      const quote = computeOrderTotals({
        items: resolvedLines,
        shippingAmount: input.shippingAmount ?? 0,
        taxRateBps: input.taxRateBps ?? defaultTaxRateBps,
        voucher: voucherRow
          ? {
              code: voucherRow.code,
              discountType: voucherRow.discountType === 'percent' ? 'percent' : 'fixed',
              discountValue: voucherRow.discountValue,
              maxDiscountAmount: voucherRow.maxDiscountAmount,
              minOrderAmount: voucherRow.minOrderAmount,
            }
          : null,
      });

      if (voucherRow && quote.voucherApplied) {
        const incRows = await tx
          .update(commerceVouchers)
          .set({
            usedCount: sql`${commerceVouchers.usedCount} + 1`,
            updatedAt: new Date(),
          })
          .where(
            and(
              eq(commerceVouchers.id, voucherRow.id),
              sql`(${commerceVouchers.usageLimit} IS NULL OR ${commerceVouchers.usedCount} < ${commerceVouchers.usageLimit})`,
            ),
          )
          .returning({ id: commerceVouchers.id });

        if (incRows.length === 0) {
          throw new ConflictException(`Kuota pemakaian voucher "${voucherRow.code}" baru saja habis.`);
        }
      }

      const [contact] = await tx
        .insert(contacts)
        .values({
          tenantId,
          phone: cleanPhone,
          name: input.customerName?.trim() || null,
          tags: ['Pembeli'],
        })
        .onConflictDoUpdate({
          target: [contacts.tenantId, contacts.phone],
          set: {
            name: sql`COALESCE(NULLIF(${input.customerName?.trim() || ''}, ''), ${contacts.name})`,
            tags: sql`CASE WHEN NOT ('Pembeli' = ANY(${contacts.tags})) THEN array_append(${contacts.tags}, 'Pembeli') ELSE ${contacts.tags} END`,
            updatedAt: new Date(),
          },
        })
        .returning();

      const isPaid = input.paymentStatus === 'paid';
      const orderCode = `ORD-${Date.now().toString(36).toUpperCase()}-${Math.random().toString(36).slice(2, 5).toUpperCase()}`;
      const expiresAt = isPaid
        ? null
        : new Date(Date.now() + defaultExpiryMinutes * 60 * 1000);

      const [order] = await tx
        .insert(commerceOrders)
        .values({
          tenantId,
          orderCode,
          idempotencyKey,
          contactId: contact.id,
          channelId: input.channelId || null,
          customerName: input.customerName?.trim() || contact.name || cleanPhone,
          customerPhone: cleanPhone,
          items: quote.items.map((l) => ({
            ...(l.productId ? { productId: l.productId } : {}),
            ...(l.sku ? { sku: l.sku } : {}),
            ...(l.variantSku ? { variantSku: l.variantSku } : {}),
            name: l.name,
            qty: l.qty,
            price: l.price,
          })),
          subtotalAmount: quote.subtotalAmount,
          discountAmount: quote.discountAmount,
          shippingAmount: quote.shippingAmount,
          taxRateBps: quote.taxRateBps,
          taxAmount: quote.taxAmount,
          totalAmount: quote.totalAmount,
          voucherCode: quote.voucherApplied ? quote.voucherCode : null,
          currency: 'IDR',
          pointsEarned: 0,
          paymentStatus: input.paymentStatus ?? 'unpaid',
          paymentUrl: input.paymentUrl?.trim() || null,
          paidAt: isPaid ? new Date() : null,
          orderStatus: input.orderStatus ?? (isPaid ? 'processing' : 'pending'),
          expiresAt,
          notes: input.notes?.trim() || null,
        })
        .returning();

      let finalOrder = order;
      let loyaltyEvents: PostCommitEvent[] = [];

      if (isPaid && this.loyaltyService) {
        const earned = await this.loyaltyService.earnPointsInTx(tx, tenantId, {
          contactId: contact.id,
          orderAmount: Number(order.totalAmount),
          txType: 'earn_order',
          source: 'commerce',
          idempotencyKey: `order:earn:${order.id}`,
          referenceId: order.id,
          externalReference: order.orderCode,
          actorUserId: actor.userId ?? null,
          note: `Poin dari pesanan ${orderCode}`,
        });
        loyaltyEvents = earned.events;
        if (earned.pointsDelta > 0) {
          const [updatedOrder] = await tx
            .update(commerceOrders)
            .set({ pointsEarned: earned.pointsDelta, updatedAt: new Date() })
            .where(eq(commerceOrders.id, order.id))
            .returning();
          if (updatedOrder) finalOrder = updatedOrder;
        }
      }

      await this.auditLogService.log(tx, {
        tenantId,
        actorUserId: actor.userId,
        actorEmail: actor.email,
        action: 'commerce_order.created',
        targetType: 'commerce_order',
        targetId: finalOrder.id,
        metadata: {
          orderCode,
          totalAmount: finalOrder.totalAmount,
          paymentStatus: finalOrder.paymentStatus,
          voucherCode: finalOrder.voucherCode,
          pointsEarned: finalOrder.pointsEarned,
        },
      });

      return { order: finalOrder, autoNotifyWa, loyaltyEvents };
    });

    if (result.loyaltyEvents.length > 0 && this.loyaltyService) {
      void this.loyaltyService.dispatchPostCommitEvents(tenantId, result.loyaltyEvents);
    }

    if (result.order.paymentStatus === 'paid') {
      void this.triggerCtwaPurchaseFromOrder(tenantId, result.order);
    }

    if (this.workflowEngine && result.order.contactId) {
      void this.workflowEngine.emitEvent({
        tenantId,
        triggerType: 'order_created',
        contactId: result.order.contactId,
        channelId: result.order.channelId ?? undefined,
        phone: result.order.customerPhone,
        contactName: result.order.customerName,
        triggerPayload: {
          orderId: result.order.id,
          orderCode: result.order.orderCode,
          totalAmount: result.order.totalAmount,
          paymentStatus: result.order.paymentStatus,
        },
      });
      if (result.order.paymentStatus === 'paid') {
        void this.workflowEngine
          .handleExitEvent({
            tenantId,
            contactId: result.order.contactId,
            eventType: 'order_paid',
            orderId: result.order.id,
          })
          .catch(() => undefined);
        void this.workflowEngine.emitEvent({
          tenantId,
          triggerType: 'order_paid',
          contactId: result.order.contactId,
          channelId: result.order.channelId ?? undefined,
          phone: result.order.customerPhone,
          contactName: result.order.customerName,
          triggerPayload: {
            orderId: result.order.id,
            orderCode: result.order.orderCode,
            totalAmount: result.order.totalAmount,
          },
        });
      }
    }

    if ((input.notifyWa ?? result.autoNotifyWa) && result.order.customerPhone) {
      void this.sendOrderInvoiceToWhatsApp(tenantId, result.order.id, {
        channelId: result.order.channelId ?? undefined,
      }).catch(() => undefined);
    }

    return result.order;
  }

  // =========================================================================
  // ORDER PAYMENT CONFIRMATION, SHIPPING & ATOMIC STOCK RELEASE
  // =========================================================================

  async markOrderPaid(
    tenantId: string,
    orderId: string,
    opts?: {
      paymentProvider?: string;
      paymentExternalId?: string;
      orderStatus?: string;
      notifyWa?: boolean;
    },
  ) {
    const outcome = await this.databaseService.runInTenantTransaction(tenantId, async (tx) => {
      const [existing] = await tx
        .select()
        .from(commerceOrders)
        .where(eq(commerceOrders.id, orderId))
        .for('update')
        .limit(1);

      if (!existing) throw new NotFoundException('Pesanan tidak ditemukan.');
      if (existing.paymentStatus === 'paid') {
        return { updated: existing, newlyPaid: false, loyaltyEvents: [] as PostCommitEvent[] };
      }

      let loyaltyEvents: PostCommitEvent[] = [];
      let awardedPoints = 0;

      if (existing.pointsEarned === 0 && existing.contactId && this.loyaltyService) {
        const earned = await this.loyaltyService.earnPointsInTx(tx, tenantId, {
          contactId: existing.contactId,
          orderAmount: Number(existing.totalAmount),
          txType: 'earn_order',
          source: 'commerce',
          idempotencyKey: `order:earn:${existing.id}`,
          referenceId: existing.id,
          externalReference: existing.orderCode,
          note: `Pelunasan pesanan ${existing.orderCode}`,
        });
        awardedPoints = earned.pointsDelta;
        loyaltyEvents = earned.events;
      }

      const [updated] = await tx
        .update(commerceOrders)
        .set({
          paymentStatus: 'paid',
          orderStatus:
            opts?.orderStatus ??
            (existing.orderStatus === 'pending' ? 'processing' : existing.orderStatus),
          paymentProvider: opts?.paymentProvider ?? existing.paymentProvider,
          paymentExternalId: opts?.paymentExternalId ?? existing.paymentExternalId,
          paidAt: new Date(),
          pointsEarned: existing.pointsEarned + awardedPoints,
          updatedAt: new Date(),
        })
        .where(eq(commerceOrders.id, orderId))
        .returning();

      return { updated, newlyPaid: true, loyaltyEvents };
    });

    if (outcome.loyaltyEvents.length > 0 && this.loyaltyService) {
      void this.loyaltyService.dispatchPostCommitEvents(tenantId, outcome.loyaltyEvents);
    }

    if (outcome.newlyPaid) {
      void this.triggerCtwaPurchaseFromOrder(tenantId, outcome.updated);
      if (this.workflowEngine && outcome.updated.contactId) {
        void this.workflowEngine
          .handleExitEvent({
            tenantId,
            contactId: outcome.updated.contactId,
            eventType: 'order_paid',
            orderId: outcome.updated.id,
          })
          .catch(() => undefined);
        void this.workflowEngine.emitEvent({
          tenantId,
          triggerType: 'order_paid',
          contactId: outcome.updated.contactId,
          channelId: outcome.updated.channelId ?? undefined,
          phone: outcome.updated.customerPhone,
          contactName: outcome.updated.customerName,
          triggerPayload: {
            orderId: outcome.updated.id,
            orderCode: outcome.updated.orderCode,
            totalAmount: outcome.updated.totalAmount,
          },
        });
      }
      if (opts?.notifyWa !== false) {
        const msg = formatOrderStatusWhatsAppText({
          orderCode: outcome.updated.orderCode,
          customerName: outcome.updated.customerName,
          type: 'paid',
          totalAmount: outcome.updated.totalAmount,
        });
        void this.channelRouter
          .sendMessage({
            tenantId,
            recipientPhone: outcome.updated.customerPhone,
            purpose: RoutingPurpose.SALES_CONVERSATION,
            preferredChannelId: outcome.updated.channelId ?? undefined,
            text: msg,
          })
          .catch(() => undefined);
      }
    }

    return outcome.updated;
  }

  async shipOrder(
    tenantId: string,
    orderId: string,
    input: { shippingCourier: string; trackingNumber: string; notifyWa?: boolean },
  ) {
    const updated = await this.databaseService.runInTenantTransaction(tenantId, async (tx) => {
      const [row] = await tx
        .update(commerceOrders)
        .set({
          orderStatus: 'shipped',
          shippingCourier: input.shippingCourier.trim(),
          trackingNumber: input.trackingNumber.trim(),
          shippedAt: new Date(),
          updatedAt: new Date(),
        })
        .where(eq(commerceOrders.id, orderId))
        .returning();
      if (!row) throw new NotFoundException('Pesanan tidak ditemukan.');
      return row;
    });

    if (input.notifyWa !== false) {
      const msg = formatOrderStatusWhatsAppText({
        orderCode: updated.orderCode,
        customerName: updated.customerName,
        type: 'shipped',
        shippingCourier: updated.shippingCourier,
        trackingNumber: updated.trackingNumber,
      });
      void this.channelRouter
        .sendMessage({
          tenantId,
          recipientPhone: updated.customerPhone,
          purpose: RoutingPurpose.SALES_CONVERSATION,
          preferredChannelId: updated.channelId ?? undefined,
          text: msg,
        })
        .catch(() => undefined);
    }

    return updated;
  }

  async cancelOrExpireOrder(
    tenantId: string,
    orderId: string,
    options?: { reason?: string; isAutoExpire?: boolean; notifyWa?: boolean },
  ) {
    const result = await this.databaseService.runInTenantTransaction(tenantId, async (tx) => {
      const [existing] = await tx
        .select()
        .from(commerceOrders)
        .where(eq(commerceOrders.id, orderId))
        .for('update')
        .limit(1);

      if (!existing) throw new NotFoundException('Pesanan tidak ditemukan.');
      if (existing.paymentStatus === 'paid') {
        throw new ConflictException('Pesanan yang sudah dibayar tidak dapat dibatalkan otomatis.');
      }

      const alreadyReleased = existing.stockReleasedAt !== null;
      if (!alreadyReleased) {
        for (const item of existing.items ?? []) {
          if (!item.productId) continue;
          const safeQty = Math.max(0, Math.floor(Number(item.qty) || 0));
          if (safeQty === 0) continue;

          if (item.variantSku) {
            const [prod] = await tx
              .select({ id: commerceProducts.id, variants: commerceProducts.variants })
              .from(commerceProducts)
              .where(eq(commerceProducts.id, item.productId))
              .for('update')
              .limit(1);
            if (prod) {
              const variants = [...((prod.variants ?? []) as CommerceVariantItem[])];
              const idx = variants.findIndex((v) => v.sku === item.variantSku);
              if (idx >= 0) {
                variants[idx] = { ...variants[idx], stockQty: variants[idx].stockQty + safeQty };
              }
              await tx
                .update(commerceProducts)
                .set({
                  variants,
                  stockQty: sql`${commerceProducts.stockQty} + ${safeQty}`,
                  updatedAt: new Date(),
                })
                .where(eq(commerceProducts.id, prod.id));
            }
          } else {
            await tx
              .update(commerceProducts)
              .set({
                stockQty: sql`${commerceProducts.stockQty} + ${safeQty}`,
                updatedAt: new Date(),
              })
              .where(eq(commerceProducts.id, item.productId));
          }
        }
      }

      const [updated] = await tx
        .update(commerceOrders)
        .set({
          paymentStatus: 'cancelled',
          orderStatus: 'cancelled',
          stockReleasedAt: existing.stockReleasedAt ?? new Date(),
          notes: options?.reason
            ? [existing.notes, options.reason].filter(Boolean).join(' | ')
            : existing.notes,
          updatedAt: new Date(),
        })
        .where(eq(commerceOrders.id, orderId))
        .returning();

      return { updated, released: !alreadyReleased };
    });

    if (result.released && options?.notifyWa !== false) {
      const msg = formatOrderStatusWhatsAppText({
        orderCode: result.updated.orderCode,
        customerName: result.updated.customerName,
        type: options?.isAutoExpire ? 'expired' : 'cancelled',
      });
      void this.channelRouter
        .sendMessage({
          tenantId,
          recipientPhone: result.updated.customerPhone,
          purpose: RoutingPurpose.SALES_CONVERSATION,
          preferredChannelId: result.updated.channelId ?? undefined,
          text: msg,
        })
        .catch(() => undefined);
    }

    return result.updated;
  }

  private async triggerCtwaPurchaseFromOrder(
    tenantId: string,
    order: typeof commerceOrders.$inferSelect,
  ) {
    if (!order.contactId || !this.ctwaCapiService) return;
    try {
      const attr = await this.databaseService.runInTenantTransaction(tenantId, async (tx) => {
        const [c] = await tx
          .select({
            lastTouch: contacts.lastTouchAttribution,
            firstTouch: contacts.firstTouchAttribution,
          })
          .from(contacts)
          .where(eq(contacts.id, order.contactId!))
          .limit(1);
        const found =
          (c?.lastTouch as { campaignId?: string | null; ctwaClid?: string | null } | null) ??
          (c?.firstTouch as { campaignId?: string | null; ctwaClid?: string | null } | null);
        if (!found?.campaignId && !found?.ctwaClid) return null;

        let eventId: string | null = null;
        if (found.campaignId) {
          const [evt] = await tx
            .insert(ctwaEvents)
            .values({
              tenantId,
              ctwaCampaignId: found.campaignId,
              contactId: order.contactId,
              eventType: 'conversion',
              ctwaClid: found.ctwaClid ?? null,
              valueAmount: order.totalAmount,
              currency: order.currency || 'IDR',
              referralData: { orderCode: order.orderCode, source: 'commerce_order_paid' },
            })
            .onConflictDoNothing()
            .returning({ id: ctwaEvents.id });
          eventId = evt?.id ?? null;

          if (eventId) {
            await tx
              .update(ctwaCampaigns)
              .set({
                dealsCount: sql`${ctwaCampaigns.dealsCount} + 1`,
                revenueAmount: sql`${ctwaCampaigns.revenueAmount} + ${order.totalAmount}`,
                updatedAt: new Date(),
              })
              .where(eq(ctwaCampaigns.id, found.campaignId));
          }
        }
        return { campaignId: found.campaignId ?? null, ctwaClid: found.ctwaClid ?? null, eventId };
      });

      if (attr?.ctwaClid) {
        await this.ctwaCapiService.enqueueConversionEvent({
          tenantId,
          ctwaCampaignId: attr.campaignId,
          ctwaEventId: attr.eventId,
          contactId: order.contactId,
          ctwaClid: attr.ctwaClid,
          eventName: 'Purchase',
          valueAmount: order.totalAmount,
          currency: order.currency || 'IDR',
        });
      }
    } catch {
      // Non-fatal
    }
  }

  // =========================================================================
  // WHATSAPP CONVERSATIONAL COMMERCE (Product Card & Invoice)
  // =========================================================================

  async sendProductCardToWhatsApp(
    tenantId: string,
    productId: string,
    input: { phone: string; channelId?: string },
  ) {
    const phoneRes = normalizePhoneE164(input.phone);
    if (!phoneRes.valid) {
      throw new BadRequestException(phoneRes.reason || 'Nomor WhatsApp tidak valid.');
    }

    const [product] = await this.databaseService.runInTenantTransaction(tenantId, async (tx) =>
      tx
        .select()
        .from(commerceProducts)
        .where(and(eq(commerceProducts.id, productId), isNull(commerceProducts.deletedAt)))
        .limit(1),
    );
    if (!product) throw new NotFoundException('Produk tidak ditemukan.');

    const text = formatProductCardWhatsAppText({
      name: product.name,
      sku: product.sku,
      priceAmount: product.priceAmount,
      compareAtPrice: product.compareAtPrice,
      stockQty: product.stockQty,
      description: product.description,
      variants: (product.variants ?? []) as CommerceVariantItem[],
    });

    await this.channelRouter.sendMessage({
      tenantId,
      recipientPhone: phoneRes.normalized,
      purpose: RoutingPurpose.SALES_CONVERSATION,
      preferredChannelId: input.channelId || undefined,
      text,
    });

    return { ok: true, sentTo: phoneRes.normalized };
  }

  async sendOrderInvoiceToWhatsApp(
    tenantId: string,
    orderId: string,
    input?: { channelId?: string },
  ) {
    const [order] = await this.databaseService.runInTenantTransaction(tenantId, async (tx) =>
      tx.select().from(commerceOrders).where(eq(commerceOrders.id, orderId)).limit(1),
    );
    if (!order) throw new NotFoundException('Pesanan tidak ditemukan.');

    const text = formatOrderInvoiceWhatsAppText({
      orderCode: order.orderCode,
      customerName: order.customerName,
      items: order.items ?? [],
      subtotalAmount: order.subtotalAmount || order.totalAmount,
      discountAmount: order.discountAmount || 0,
      shippingAmount: order.shippingAmount || 0,
      taxAmount: order.taxAmount || 0,
      totalAmount: order.totalAmount,
      voucherCode: order.voucherCode,
      paymentStatus: order.paymentStatus,
      paymentUrl: order.paymentUrl,
      expiresAt: order.expiresAt,
    });

    await this.channelRouter.sendMessage({
      tenantId,
      recipientPhone: order.customerPhone,
      purpose: RoutingPurpose.SALES_CONVERSATION,
      preferredChannelId: input?.channelId || order.channelId || undefined,
      text,
    });

    return { ok: true, sentTo: order.customerPhone };
  }

  // =========================================================================
  // SYSPRO ERP CATALOG, PRICE, PRICELIST & QTY SYNC
  // =========================================================================

  async enqueueSysproCatalogSync(tenantId: string, userId?: string) {
    await this.commerceQueue.add(
      'sync-syspro',
      { tenantId, jobType: 'sync-syspro', requestedBy: userId },
      {
        jobId: `commerce-syspro-${tenantId}-${Math.floor(Date.now() / 15000)}`,
        removeOnComplete: 100,
        removeOnFail: 100,
        attempts: 2,
      },
    );
    return { ok: true, queued: true, message: 'Sinkronisasi katalog SYSPRO sedang berjalan di latar belakang.' };
  }

  async runSysproCatalogSync(tenantId: string) {
    const fetched = await this.sysproClient.fetchProducts(tenantId, 20);
    if (!fetched.ok) {
      return {
        ok: false,
        created: 0,
        updated: 0,
        totalFetched: 0,
        message: fetched.message || 'Gagal mengambil katalog produk dari SYSPRO ERP.',
      };
    }

    let created = 0;
    let updated = 0;
    const now = new Date();

    await this.databaseService.runInTenantTransaction(tenantId, async (tx) => {
      for (const p of fetched.items) {
        const erpCode = String(p.product_code || '').trim();
        if (!erpCode) continue;

        const pricelists: ErpPricelistTier[] = Array.isArray(p.pricelists)
          ? p.pricelists.map((t) => ({
              minQty: Math.max(1, Math.floor(Number(t.min_qty) || 1)),
              price: Math.max(0, Math.round(Number(t.price) || 0)),
              ...(typeof t.discount_pct === 'number' ? { discountPct: t.discount_pct } : {}),
              isActive: t.is_active !== false,
            }))
          : [];

        const [existing] = await tx
          .select({ id: commerceProducts.id })
          .from(commerceProducts)
          .where(
            and(
              isNull(commerceProducts.deletedAt),
              sql`(${commerceProducts.erpProductCode} = ${erpCode} OR lower(${commerceProducts.sku}) = ${erpCode.toLowerCase()})`,
            ),
          )
          .limit(1);

        const values = {
          sku: erpCode,
          name: p.name?.trim() || erpCode,
          category: p.category?.trim() || null,
          priceAmount: Math.max(0, Math.round(Number(p.base_price) || 0)),
          stockQty: Math.max(0, Math.floor(Number(p.qty_available) || 0)),
          source: 'syspro',
          erpProductId: p.product_id ?? null,
          erpProductCode: erpCode,
          erpMinStock: typeof p.min_stock === 'number' ? Math.max(0, Math.floor(p.min_stock)) : null,
          erpPricelists: pricelists,
          erpSyncedAt: now,
          isActive: p.is_active !== false,
          updatedAt: now,
        };

        if (existing) {
          await tx
            .update(commerceProducts)
            .set(values)
            .where(eq(commerceProducts.id, existing.id));
          updated++;
        } else {
          await tx
            .insert(commerceProducts)
            .values({ tenantId, ...values })
            .onConflictDoNothing();
          created++;
        }
      }

      const summary = {
        created,
        updated,
        totalFetched: fetched.items.length,
        syncedAt: now.toISOString(),
      };

      const [cfg] = await tx
        .select({ id: commercePaymentConfigs.id })
        .from(commercePaymentConfigs)
        .limit(1);
      if (cfg) {
        await tx
          .update(commercePaymentConfigs)
          .set({ erpLastSyncAt: now, erpLastSyncSummary: summary, updatedAt: now })
          .where(eq(commercePaymentConfigs.id, cfg.id));
      } else {
        await tx.insert(commercePaymentConfigs).values({
          tenantId,
          erpLastSyncAt: now,
          erpLastSyncSummary: summary,
        });
      }
    });

    this.logger.info(
      { tenantId, created, updated, totalFetched: fetched.items.length },
      'SYSPRO catalog sync completed',
    );

    return {
      ok: true,
      created,
      updated,
      totalFetched: fetched.items.length,
      message: `Sinkronisasi SYSPRO selesai: ${created} produk baru, ${updated} diperbarui.`,
    };
  }

  // =========================================================================
  // PAYMENT CONFIG (AES-256-GCM ENCRYPTED) & WEBHOOK PROCESSOR
  // =========================================================================

  async getPaymentConfigMasked(tenantId: string) {
    try {
      const [tenantRow] = await this.databaseService.db
        .select({ shortId: tenants.shortId })
        .from(tenants)
        .where(eq(tenants.id, tenantId))
        .limit(1);

      const [cfg] = await this.databaseService.runInTenantTransaction(tenantId, async (tx) =>
        tx.select().from(commercePaymentConfigs).limit(1),
      );

      if (!cfg) {
        return {
          tenantShortId: tenantRow?.shortId ?? '',
          provider: 'manual',
          isSandbox: true,
          isEnabled: false,
          merchantId: '',
          hasServerKey: false,
          maskedServerKey: '',
          hasClientKey: false,
          maskedClientKey: '',
          hasWebhookSecret: false,
          maskedWebhookSecret: '',
          defaultExpiryMinutes: 1440,
          abandonedReminderMinutes: 60,
          defaultTaxRateBps: 0,
          autoNotifyWa: true,
          erpAutoSync: false,
          erpSyncIntervalMinutes: 60,
          erpLastSyncAt: null as string | null,
          erpLastSyncSummary: null as Record<string, unknown> | null,
        };
      }

      const serverKey = this.decryptSafe(cfg.encryptedServerKey);
      const clientKey = this.decryptSafe(cfg.encryptedClientKey);
      const webhookSecret = this.decryptSafe(cfg.encryptedWebhookSecret);

      return {
        tenantShortId: tenantRow?.shortId ?? '',
        provider: cfg.provider,
        isSandbox: cfg.isSandbox,
        isEnabled: cfg.isEnabled,
        merchantId: cfg.merchantId ?? '',
        hasServerKey: Boolean(serverKey),
        maskedServerKey: maskSecret(serverKey),
        hasClientKey: Boolean(clientKey),
        maskedClientKey: maskSecret(clientKey),
        hasWebhookSecret: Boolean(webhookSecret),
        maskedWebhookSecret: maskSecret(webhookSecret),
        defaultExpiryMinutes: cfg.defaultExpiryMinutes,
        abandonedReminderMinutes: cfg.abandonedReminderMinutes,
        defaultTaxRateBps: cfg.defaultTaxRateBps,
        autoNotifyWa: cfg.autoNotifyWa,
        erpAutoSync: cfg.erpAutoSync,
        erpSyncIntervalMinutes: cfg.erpSyncIntervalMinutes,
        erpLastSyncAt: cfg.erpLastSyncAt ? cfg.erpLastSyncAt.toISOString() : null,
        erpLastSyncSummary: cfg.erpLastSyncSummary ?? null,
      };
    } catch (err) {
      if (isCommerceMissingSchemaError(err)) {
        return {
          tenantShortId: '',
          provider: 'manual',
          isSandbox: true,
          isEnabled: false,
          merchantId: '',
          hasServerKey: false,
          maskedServerKey: '',
          hasClientKey: false,
          maskedClientKey: '',
          hasWebhookSecret: false,
          maskedWebhookSecret: '',
          defaultExpiryMinutes: 1440,
          abandonedReminderMinutes: 60,
          defaultTaxRateBps: 0,
          autoNotifyWa: true,
          erpAutoSync: false,
          erpSyncIntervalMinutes: 60,
          erpLastSyncAt: null,
          erpLastSyncSummary: null,
        };
      }
      throw err;
    }
  }

  async upsertPaymentConfig(
    tenantId: string,
    input: {
      provider?: string;
      isSandbox?: boolean;
      isEnabled?: boolean;
      merchantId?: string | null;
      serverKey?: string;
      clientKey?: string;
      webhookSecret?: string;
      defaultExpiryMinutes?: number;
      abandonedReminderMinutes?: number;
      defaultTaxRateBps?: number;
      autoNotifyWa?: boolean;
      erpAutoSync?: boolean;
      erpSyncIntervalMinutes?: number;
    },
  ) {
    await this.databaseService.runInTenantTransaction(tenantId, async (tx) => {
      const [existing] = await tx.select().from(commercePaymentConfigs).limit(1);

      const encServer = input.serverKey?.trim()
        ? this.cryptoService.encrypt(input.serverKey.trim())
        : existing?.encryptedServerKey ?? null;
      const encClient = input.clientKey?.trim()
        ? this.cryptoService.encrypt(input.clientKey.trim())
        : existing?.encryptedClientKey ?? null;
      const encWebhook = input.webhookSecret?.trim()
        ? this.cryptoService.encrypt(input.webhookSecret.trim())
        : existing?.encryptedWebhookSecret ?? null;

      if (existing) {
        await tx
          .update(commercePaymentConfigs)
          .set({
            provider: input.provider ?? existing.provider,
            isSandbox: input.isSandbox ?? existing.isSandbox,
            isEnabled: input.isEnabled ?? existing.isEnabled,
            merchantId:
              input.merchantId !== undefined ? input.merchantId?.trim() || null : existing.merchantId,
            encryptedServerKey: encServer,
            encryptedClientKey: encClient,
            encryptedWebhookSecret: encWebhook,
            defaultExpiryMinutes: input.defaultExpiryMinutes ?? existing.defaultExpiryMinutes,
            abandonedReminderMinutes:
              input.abandonedReminderMinutes ?? existing.abandonedReminderMinutes,
            defaultTaxRateBps: input.defaultTaxRateBps ?? existing.defaultTaxRateBps,
            autoNotifyWa: input.autoNotifyWa ?? existing.autoNotifyWa,
            erpAutoSync: input.erpAutoSync ?? existing.erpAutoSync,
            erpSyncIntervalMinutes: input.erpSyncIntervalMinutes ?? existing.erpSyncIntervalMinutes,
            updatedAt: new Date(),
          })
          .where(eq(commercePaymentConfigs.id, existing.id));
      } else {
        await tx.insert(commercePaymentConfigs).values({
          tenantId,
          provider: input.provider ?? 'manual',
          isSandbox: input.isSandbox ?? true,
          isEnabled: input.isEnabled ?? false,
          merchantId: input.merchantId?.trim() || null,
          encryptedServerKey: encServer,
          encryptedClientKey: encClient,
          encryptedWebhookSecret: encWebhook,
          defaultExpiryMinutes: input.defaultExpiryMinutes ?? 1440,
          abandonedReminderMinutes: input.abandonedReminderMinutes ?? 60,
          defaultTaxRateBps: input.defaultTaxRateBps ?? 0,
          autoNotifyWa: input.autoNotifyWa ?? true,
          erpAutoSync: input.erpAutoSync ?? false,
          erpSyncIntervalMinutes: input.erpSyncIntervalMinutes ?? 60,
        });
      }
    });

    return this.getPaymentConfigMasked(tenantId);
  }

  async processPaymentWebhook(params: {
    provider: string;
    tenantShortId: string;
    headers: Record<string, string | string[] | undefined>;
    rawBody: string;
    body: Record<string, unknown>;
  }) {
    const provider = params.provider.trim().toLowerCase();
    const lookup = await this.databaseService.db.execute<{
      tenant_id: string;
      provider: string;
      is_enabled: boolean;
      encrypted_server_key: string | null;
      encrypted_webhook_secret: string | null;
    }>(
      sql`SELECT tenant_id, provider, is_enabled, encrypted_server_key, encrypted_webhook_secret
          FROM resolve_commerce_payment_webhook(${params.tenantShortId}, ${provider})`,
    );

    const cfg = lookup.rows[0];
    if (!cfg || !cfg.is_enabled) {
      throw new NotFoundException('Integrasi payment gateway tidak aktif untuk tenant ini.');
    }

    const serverKey = this.decryptSafe(cfg.encrypted_server_key);
    const webhookSecret = this.decryptSafe(cfg.encrypted_webhook_secret);
    const getHeader = (name: string): string => {
      const val = params.headers[name.toLowerCase()];
      return Array.isArray(val) ? String(val[0] ?? '') : String(val ?? '');
    };

    let signatureValid = false;
    let orderCode = '';
    let externalEventId = '';
    let normalizedStatus: 'paid' | 'expired' | 'cancelled' | 'pending' = 'pending';
    let amount: number | null = null;

    if (provider === 'midtrans') {
      orderCode = String(params.body.order_id ?? '');
      const statusCode = String(params.body.status_code ?? '');
      const grossAmount = String(params.body.gross_amount ?? '');
      const sig = String(params.body.signature_key ?? '');
      const txStatus = String(params.body.transaction_status ?? '').toLowerCase();
      externalEventId = String(params.body.transaction_id ?? `${orderCode}:${txStatus}:${statusCode}`);
      amount = Number.isFinite(Number(grossAmount)) ? Math.round(Number(grossAmount)) : null;
      signatureValid = verifyMidtransSignature({
        orderId: orderCode,
        statusCode,
        grossAmount,
        serverKey,
        providedSignature: sig,
      });
      if (txStatus === 'settlement' || txStatus === 'capture') normalizedStatus = 'paid';
      else if (txStatus === 'expire') normalizedStatus = 'expired';
      else if (txStatus === 'cancel' || txStatus === 'deny') normalizedStatus = 'cancelled';
    } else if (provider === 'xendit') {
      const provided = getHeader('x-callback-token');
      signatureValid = verifyXenditCallbackToken({
        expectedToken: webhookSecret || serverKey,
        providedToken: provided,
      });
      orderCode = String(params.body.external_id ?? '');
      const status = String(params.body.status ?? '').toUpperCase();
      externalEventId = String(params.body.id ?? `${orderCode}:${status}`);
      amount = Number.isFinite(Number(params.body.amount)) ? Math.round(Number(params.body.amount)) : null;
      if (status === 'PAID' || status === 'SETTLED') normalizedStatus = 'paid';
      else if (status === 'EXPIRED') normalizedStatus = 'expired';
    } else if (provider === 'tripay') {
      const sig = getHeader('x-callback-signature');
      signatureValid = verifyTripaySignature({
        rawPayload: params.rawBody,
        privateKey: webhookSecret || serverKey,
        providedSignature: sig,
      });
      orderCode = String(params.body.merchant_ref ?? '');
      const status = String(params.body.status ?? '').toUpperCase();
      externalEventId = String(params.body.reference ?? `${orderCode}:${status}`);
      amount = Number.isFinite(Number(params.body.total_amount))
        ? Math.round(Number(params.body.total_amount))
        : null;
      if (status === 'PAID') normalizedStatus = 'paid';
      else if (status === 'EXPIRED') normalizedStatus = 'expired';
      else if (status === 'FAILED') normalizedStatus = 'cancelled';
    } else if (provider === 'stripe') {
      const sigHeader = getHeader('stripe-signature');
      signatureValid = verifyStripeSignature({
        rawPayload: params.rawBody,
        secret: webhookSecret,
        stripeSignatureHeader: sigHeader,
      });
      const dataObj = ((params.body.data as Record<string, unknown> | undefined)?.object ?? {}) as Record<string, unknown>;
      const meta = (dataObj.metadata ?? {}) as Record<string, unknown>;
      orderCode = String(meta.order_code ?? dataObj.client_reference_id ?? '');
      externalEventId = String(params.body.id ?? `${orderCode}:${params.body.type ?? ''}`);
      const evtType = String(params.body.type ?? '').toLowerCase();
      if (evtType === 'checkout.session.completed' || evtType === 'payment_intent.succeeded') {
        normalizedStatus = 'paid';
      } else if (evtType === 'checkout.session.expired') {
        normalizedStatus = 'expired';
      }
      if (Number.isFinite(Number(dataObj.amount_total))) {
        amount = Math.round(Number(dataObj.amount_total) / 100);
      }
    } else {
      throw new BadRequestException(`Provider payment "${provider}" tidak didukung.`);
    }

    if (!signatureValid) {
      throw new UnauthorizedException('Signature webhook pembayaran tidak valid.');
    }

    const tenantId = cfg.tenant_id;
    const dedup = await this.databaseService.runInTenantTransaction(tenantId, async (tx) => {
      const [order] = orderCode
        ? await tx
            .select({ id: commerceOrders.id })
            .from(commerceOrders)
            .where(eq(commerceOrders.orderCode, orderCode))
            .limit(1)
        : [];

      const inserted = await tx
        .insert(commercePaymentEvents)
        .values({
          tenantId,
          provider,
          externalEventId: externalEventId || `${orderCode}:${Date.now()}`,
          orderId: order?.id ?? null,
          orderCode: orderCode || null,
          eventStatus: normalizedStatus,
          signatureValid: true,
          amount,
          rawPayload: params.body,
        })
        .onConflictDoNothing()
        .returning({ id: commercePaymentEvents.id });

      return { inserted: inserted.length > 0, orderId: order?.id ?? null };
    });

    if (!dedup.inserted) {
      return { ok: true, duplicate: true };
    }

    if (dedup.orderId) {
      if (normalizedStatus === 'paid') {
        await this.markOrderPaid(tenantId, dedup.orderId, {
          paymentProvider: provider,
          paymentExternalId: externalEventId,
          notifyWa: true,
        });
      } else if (normalizedStatus === 'expired' || normalizedStatus === 'cancelled') {
        await this.cancelOrExpireOrder(tenantId, dedup.orderId, {
          reason: `Webhook ${provider}: ${normalizedStatus}`,
          isAutoExpire: normalizedStatus === 'expired',
          notifyWa: true,
        }).catch(() => undefined);
      }
    }

    return { ok: true, status: normalizedStatus, orderCode };
  }

  async onModuleDestroy(): Promise<void> {
    await this.commerceQueue.close();
  }
}
