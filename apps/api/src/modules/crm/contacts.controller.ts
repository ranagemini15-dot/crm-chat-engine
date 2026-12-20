import * as fs from 'node:fs';
import * as path from 'node:path';
import {
  BadRequestException,
  Body,
  ConflictException,
  Controller,
  Delete,
  forwardRef,
  Get,
  Inject,
  NotFoundException,
  Optional,
  Param,
  Patch,
  Post,
  Query,
  Req,
  Res,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import {
  IsArray,
  IsBoolean,
  IsEmail,
  IsIn,
  IsInt,
  IsObject,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
  Min,
} from 'class-validator';
import { and, asc, desc, eq, inArray, isNull, ne, or, sql } from 'drizzle-orm';
import type { Response } from 'express';
import { diskStorage } from 'multer';
import { evaluateLoyaltyTier, normalizePhoneE164 } from '@crm/shared';
import { CryptoService } from '../../common/crypto.service';
import { AuditLogService } from '../../database/audit-log.service';
import { DatabaseService } from '../../database/database.service';
import {
  auditLogs,
  broadcastCampaigns,
  broadcastLogs,
  contactCustomFields,
  contactGroups,
  contactNotes,
  contacts,
  contactSegments,
  conversations,
  loyaltyRedemptions,
  loyaltyTransactions,
  messages,
  salesDeals,
  tenants,
  waChannels,
  type SegmentRuleDef,
} from '../../database/schema';
import { SysproErpClientService } from '../ai-advisor/syspro-erp-client.service';
import { type AuthenticatedRequest, JwtAuthGuard } from '../auth/jwt-auth.guard';
import { Roles, RolesGuard } from '../auth/roles.guard';
import { EvolutionApiClient } from '../messaging/clients/evolution-api.client';
import { CONTACT_JOBS_DIR, ContactJobsService } from './contact-jobs.service';
import { LoyaltyService } from './loyalty.service';
import { WorkflowEngineService } from '../ai-bots/workflow-engine.service';
import {
  buildBlacklistTagExistsSql,
  buildNoUserGroupSql,
  buildSegmentWhereSql,
  decodeContactCursor,
  detectCsvDelimiter,
  encodeContactCursor,
  parseCsvLine,
  validateSafeWebhookUrl,
} from './contacts-query.helper';

class CreateContactDto {
  @IsString()
  phone!: string;

  @IsOptional()
  @IsString()
  name?: string;

  @IsOptional()
  @IsEmail()
  email?: string;

  @IsOptional()
  @IsArray()
  tags?: string[];

  @IsOptional()
  @IsBoolean()
  optInBroadcast?: boolean;

  @IsOptional()
  @IsIn(['institution', 'person'])
  customerType?: 'institution' | 'person';

  @IsOptional()
  @IsString()
  address?: string;

  @IsOptional()
  @IsString()
  region?: string;

  @IsOptional()
  @IsObject()
  customFields?: Record<string, string | number | boolean | null>;
}

class UpdateContactDto {
  @IsOptional()
  @IsString()
  phone?: string;

  @IsOptional()
  @IsString()
  name?: string;

  @IsOptional()
  @IsEmail()
  email?: string;

  @IsOptional()
  @IsArray()
  tags?: string[];

  @IsOptional()
  @IsBoolean()
  optInBroadcast?: boolean;

  @IsOptional()
  @IsString()
  optOutReason?: string | null;

  @IsOptional()
  @IsIn(['institution', 'person'])
  customerType?: 'institution' | 'person';

  @IsOptional()
  @IsString()
  address?: string;

  @IsOptional()
  @IsString()
  region?: string;

  @IsOptional()
  @IsObject()
  customFields?: Record<string, string | number | boolean | null>;

  @IsOptional()
  @IsBoolean()
  isActive?: boolean;

  @IsOptional()
  @IsString()
  inactiveReason?: string | null;
}

class CreateContactGroupDto {
  @IsString()
  name!: string;

  @IsOptional()
  @IsString()
  parentId?: string | null;

  @IsOptional()
  @IsString()
  description?: string | null;
}

class UpdateContactGroupDto {
  @IsOptional()
  @IsString()
  name?: string;

  @IsOptional()
  @IsString()
  parentId?: string | null;

  @IsOptional()
  @IsString()
  description?: string | null;
}

class GroupMembersDto {
  @IsIn(['move', 'copy', 'remove'])
  action!: 'move' | 'copy' | 'remove';

  @IsArray()
  contactIds!: string[];
}

class ImportCsvDto {
  @IsOptional()
  @IsString()
  csvContent?: string;

  @IsOptional()
  @IsString()
  targetGroup?: string;

  @IsOptional()
  @IsIn(['skip', 'update'])
  duplicateStrategy?: 'skip' | 'update';

  @IsOptional()
  @IsArray()
  rows?: Array<{
    phone: string;
    name?: string;
    email?: string;
    tags?: string[];
    region?: string;
    address?: string;
    customFields?: Record<string, string | number | boolean>;
  }>;
}

class BulkGroupDto {
  @IsArray()
  contactIds!: string[];

  @IsString()
  groupName!: string;

  @IsOptional()
  @IsIn(['add', 'replace'])
  mode?: 'add' | 'replace';
}

class BulkOptOutDto {
  @IsArray()
  contactIds!: string[];

  @IsBoolean()
  optInBroadcast!: boolean;

  @IsOptional()
  @IsString()
  reason?: string;

  @IsOptional()
  @IsBoolean()
  addBlacklistTag?: boolean;
}

class MergeContactsDto {
  @IsString()
  primaryContactId!: string;

  @IsArray()
  duplicateContactIds!: string[];
}

class CreateCustomFieldDto {
  @IsString()
  @Matches(/^[a-z][a-z0-9_]{1,48}$/, {
    message: 'Kode variabel hanya boleh huruf kecil, angka, dan underscore (diawali huruf).',
  })
  fieldKey!: string;

  @IsString()
  @MaxLength(120)
  label!: string;

  @IsIn(['text', 'number', 'date', 'dropdown', 'boolean'])
  fieldType!: 'text' | 'number' | 'date' | 'dropdown' | 'boolean';

  @IsOptional()
  @IsArray()
  options?: string[];

  @IsOptional()
  @IsBoolean()
  isRequired?: boolean;

  @IsOptional()
  @IsString()
  defaultValue?: string;

  @IsOptional()
  @IsInt()
  @Min(0)
  sortOrder?: number;
}

class UpdateCustomFieldDto {
  @IsOptional()
  @IsString()
  @MaxLength(120)
  label?: string;

  @IsOptional()
  @IsIn(['text', 'number', 'date', 'dropdown', 'boolean'])
  fieldType?: 'text' | 'number' | 'date' | 'dropdown' | 'boolean';

  @IsOptional()
  @IsArray()
  options?: string[];

  @IsOptional()
  @IsBoolean()
  isRequired?: boolean;

  @IsOptional()
  @IsString()
  defaultValue?: string | null;

  @IsOptional()
  @IsInt()
  @Min(0)
  sortOrder?: number;
}

class SegmentDto {
  @IsString()
  @MaxLength(120)
  name!: string;

  @IsOptional()
  @IsString()
  description?: string | null;

  @IsOptional()
  @IsIn(['all', 'any'])
  matchMode?: 'all' | 'any';

  @IsArray()
  rules!: SegmentRuleDef[];
}

class PreviewSegmentDto {
  @IsOptional()
  @IsIn(['all', 'any'])
  matchMode?: 'all' | 'any';

  @IsArray()
  rules!: SegmentRuleDef[];
}

class CreateContactNoteDto {
  @IsString()
  @MaxLength(2000)
  content!: string;
}

class EnqueueImportJobDto {
  @IsOptional()
  @IsString()
  uploadedFileId?: string;

  @IsOptional()
  @IsString()
  fileName?: string;

  @IsOptional()
  @IsIn(['skip', 'update'])
  duplicateStrategy?: 'skip' | 'update';

  @IsOptional()
  @IsString()
  targetGroup?: string;

  @IsOptional()
  @IsObject()
  columnMapping?: Record<string, string>;
}

class EnqueueExportJobDto {
  @IsOptional()
  @IsString()
  search?: string;

  @IsOptional()
  @IsString()
  tag?: string;

  @IsOptional()
  @IsString()
  active?: string;

  @IsOptional()
  @IsString()
  optIn?: string;

  @IsOptional()
  @IsString()
  segmentId?: string;
}

class UpdateContactWebhookDto {
  @IsOptional()
  @IsString()
  webhookUrl?: string;

  @IsOptional()
  @IsString()
  webhookSecret?: string;

  @IsOptional()
  @IsBoolean()
  autoSync?: boolean;
}

const IMPORT_STORAGE = diskStorage({
  destination: (_req, _file, cb) => {
    fs.mkdirSync(CONTACT_JOBS_DIR, { recursive: true });
    cb(null, CONTACT_JOBS_DIR);
  },
  filename: (_req, file, cb) => {
    const ext = path.extname(file.originalname || '').toLowerCase() || '.csv';
    const safeExt = ['.csv', '.xlsx', '.xls', '.txt'].includes(ext) ? ext : '.csv';
    cb(null, `upload-${Date.now()}-${Math.random().toString(36).slice(2, 10)}${safeExt}`);
  },
});

const ALLOWED_IMPORT_EXT = new Set(['.csv', '.xlsx', '.xls', '.txt']);

@Controller('contacts')
@UseGuards(JwtAuthGuard, RolesGuard)
export class ContactsController {
  constructor(
    private readonly databaseService: DatabaseService,
    private readonly auditLogService: AuditLogService,
    private readonly evolutionClient: EvolutionApiClient,
    private readonly sysproClient: SysproErpClientService,
    private readonly cryptoService: CryptoService,
    private readonly contactJobsService: ContactJobsService,
    private readonly loyaltyService: LoyaltyService,
    @Optional()
    @Inject(forwardRef(() => WorkflowEngineService))
    private readonly workflowEngine?: WorkflowEngineService,
  ) {}

  private normalizeIndoPhoneOrThrow(raw: string): string {
    const res = normalizePhoneE164(raw);
    if (!res.valid) {
      throw new BadRequestException(
        res.reason || 'Format nomor WhatsApp tidak valid (contoh: 081234567890 atau +6281234567890).',
      );
    }
    return res.normalized;
  }

  private detectCustomerType(name?: string | null): 'institution' | 'person' {
    if (!name) return 'person';
    const instRegex =
      /\b(cv|pt|ud|fa|tb|pd|koperasi|yayasan|toko|agen|reseller|distributor|firma|klinik|sekolah|pondok|pesantren|masjid|lembaga|perkumpulan|grup|group|corp|inc|ltd)\b/i;
    return instRegex.test(name) ? 'institution' : 'person';
  }

  private decryptSecretSafe(stored: unknown): string {
    if (typeof stored !== 'string' || !stored.trim()) return '';
    if (stored.split(':').length === 3) {
      try {
        return this.cryptoService.decrypt(stored);
      } catch {
        return '';
      }
    }
    return stored.trim();
  }

  private maskSecret(plaintext: string): string {
    if (!plaintext) return '';
    if (plaintext.length <= 6) return '••••••';
    return `${plaintext.slice(0, 3)}••••${plaintext.slice(-3)}`;
  }

  private isMissingSchemaError(err: unknown): boolean {
    if (!err || typeof err !== 'object') return false;
    const obj = err as { code?: unknown; cause?: { code?: unknown } };
    const code = String(obj.code ?? obj.cause?.code ?? '');
    return code === '42703' || code === '42P01';
  }

  private getLegacyContactColumns() {
    return {
      id: contacts.id,
      tenantId: contacts.tenantId,
      phone: contacts.phone,
      name: contacts.name,
      email: contacts.email,
      tags: contacts.tags,
      leadScore: contacts.leadScore,
      optInBroadcast: contacts.optInBroadcast,
      adSource: contacts.adSource,
      loyaltyPoints: contacts.loyaltyPoints,
      loyaltyTier: contacts.loyaltyTier,
      erpPartnerId: contacts.erpPartnerId,
      erpPartnerCode: contacts.erpPartnerCode,
      erpSalesPersonCode: contacts.erpSalesPersonCode,
      metadata: contacts.metadata,
      isActive: contacts.isActive,
      inactiveReason: contacts.inactiveReason,
      consecutiveFailCount: contacts.consecutiveFailCount,
      deletedAt: contacts.deletedAt,
      deletedBy: contacts.deletedBy,
      createdAt: contacts.createdAt,
      updatedAt: contacts.updatedAt,
    };
  }

  // =========================================================================
  // LIST CONTACTS (SQL Filter + Cursor Pagination + Legacy Array Compat)
  // =========================================================================

  @Get()
  async list(
    @Req() req: AuthenticatedRequest,
    @Query('search') search?: string,
    @Query('tag') tag?: string,
    @Query('active') active?: string,
    @Query('optIn') optIn?: string,
    @Query('segmentId') segmentId?: string,
    @Query('cursor') cursor?: string,
    @Query('limit') limit?: string,
    @Query('paginated') paginated?: string,
  ) {
    const tenantId = req.tenantId!;
    const usePagination =
      paginated === 'true' || cursor !== undefined || limit !== undefined;

    const executeList = async (legacyOnly: boolean) =>
      this.databaseService.runInTenantTransaction(tenantId, async (tx) => {
        const conditions = await this.contactJobsService.buildFilterConditions(tx, {
          search,
          tag,
          active,
          optIn,
          segmentId: legacyOnly ? undefined : segmentId,
        });

        const selectCols = legacyOnly ? this.getLegacyContactColumns() : undefined;

        if (!usePagination) {
          return (
            selectCols ? tx.select(selectCols) : tx.select()
          )
            .from(contacts)
            .where(and(...conditions))
            .orderBy(desc(contacts.updatedAt), desc(contacts.id))
            .limit(5000);
        }

        const safeLimit = Math.min(Math.max(Number(limit) || 50, 1), 200);
        const decodedCursor = decodeContactCursor(cursor);
        const pageConditions = decodedCursor
          ? [
              ...conditions,
              sql`(${contacts.updatedAt}, ${contacts.id}) < (${decodedCursor.ts}::timestamptz, ${decodedCursor.id}::uuid)`,
            ]
          : conditions;

        // Sequential queries on single pg transaction client (no Promise.all on tx, no subquery inside FILTER)
        const rows = await (selectCols ? tx.select(selectCols) : tx.select())
          .from(contacts)
          .where(and(...pageConditions))
          .orderBy(desc(contacts.updatedAt), desc(contacts.id))
          .limit(safeLimit + 1);

        const [countRow] = await tx
          .select({ total: sql<number>`count(*)::int` })
          .from(contacts)
          .where(and(...conditions));

        const [baseStats] = await tx
          .select({
            totalAll: sql<number>`count(*)::int`,
            totalActive: sql<number>`count(*) filter (where ${contacts.isActive} = true)::int`,
            totalInactive: sql<number>`count(*) filter (where ${contacts.isActive} = false)::int`,
          })
          .from(contacts)
          .where(isNull(contacts.deletedAt));

        const [optOutRow] = await tx
          .select({ total: sql<number>`count(*)::int` })
          .from(contacts)
          .where(
            and(
              isNull(contacts.deletedAt),
              or(eq(contacts.optInBroadcast, false), buildBlacklistTagExistsSql()),
            ),
          );

        const [unassignedRow] = await tx
          .select({ total: sql<number>`count(*)::int` })
          .from(contacts)
          .where(and(isNull(contacts.deletedAt), buildNoUserGroupSql()));

        const hasMore = rows.length > safeLimit;
        const items = hasMore ? rows.slice(0, safeLimit) : rows;
        const last = items[items.length - 1];
        const nextCursor = hasMore && last ? encodeContactCursor(last.updatedAt, last.id) : null;

        return {
          items,
          nextCursor,
          hasMore,
          totalCount: countRow?.total ?? 0,
          stats: {
            totalAll: baseStats?.totalAll ?? 0,
            totalActive: baseStats?.totalActive ?? 0,
            totalInactive: baseStats?.totalInactive ?? 0,
            totalOptOut: optOutRow?.total ?? 0,
            unassignedCount: unassignedRow?.total ?? 0,
          },
        };
      });

    try {
      return await executeList(false);
    } catch (err) {
      if (this.isMissingSchemaError(err)) {
        return executeList(true);
      }
      throw err;
    }
  }

  // =========================================================================
  // CREATE CONTACT
  // =========================================================================

  @Post()
  async create(@Req() req: AuthenticatedRequest, @Body() dto: CreateContactDto) {
    const tenantId = req.tenantId!;
    const cleanPhone = this.normalizeIndoPhoneOrThrow(dto.phone);
    const resolvedType = dto.customerType ?? this.detectCustomerType(dto.name);
    const cleanTags = Array.from(new Set((dto.tags ?? []).map((t) => t.trim()).filter(Boolean)));
    const customFieldsClean: Record<string, string | number | boolean> = {};
    if (dto.customFields && typeof dto.customFields === 'object') {
      for (const [k, v] of Object.entries(dto.customFields)) {
        if (v !== null && v !== undefined && String(v).trim() !== '') {
          customFieldsClean[k] = typeof v === 'boolean' || typeof v === 'number' ? v : String(v).trim();
        }
      }
    }

    return this.databaseService.runInTenantTransaction(tenantId, async (tx) => {
      const [row] = await tx
        .insert(contacts)
        .values({
          tenantId,
          phone: cleanPhone,
          name: dto.name?.trim() || null,
          email: dto.email?.trim() || null,
          tags: cleanTags,
          optInBroadcast: dto.optInBroadcast ?? true,
          isActive: true,
          metadata: {
            customerType: resolvedType,
            ...(dto.address?.trim() ? { address: dto.address.trim() } : {}),
            ...(dto.region?.trim() ? { region: dto.region.trim() } : {}),
            ...(Object.keys(customFieldsClean).length > 0 ? { customFields: customFieldsClean } : {}),
          },
        })
        .onConflictDoUpdate({
          target: [contacts.tenantId, contacts.phone],
          set: {
            name: dto.name?.trim() || sql`${contacts.name}`,
            email: dto.email?.trim() || sql`${contacts.email}`,
            tags:
              cleanTags.length > 0
                ? sql`(
                    SELECT COALESCE(array_agg(DISTINCT t), '{}'::text[])
                    FROM unnest(${contacts.tags} || ${sql`ARRAY[${sql.join(cleanTags.map((t) => sql`${t}`), sql`, `)}]::text[]`}) AS t
                    WHERE trim(t) <> ''
                  )`
                : contacts.tags,
            metadata: sql`
              (${contacts.metadata} || ${JSON.stringify({
                customerType: resolvedType,
                ...(dto.address?.trim() ? { address: dto.address.trim() } : {}),
                ...(dto.region?.trim() ? { region: dto.region.trim() } : {}),
              })}::jsonb) ||
              jsonb_build_object(
                'customFields',
                COALESCE(${contacts.metadata}->'customFields', '{}'::jsonb) ||
                ${JSON.stringify(customFieldsClean)}::jsonb
              )
            `,
            isActive: true,
            inactiveReason: null,
            deletedAt: null,
            deletedBy: null,
            updatedAt: new Date(),
          },
        })
        .returning();

      const groupTags = cleanTags.filter((t) => !t.startsWith('offer:'));
      if (groupTags.length > 0) {
        await tx
          .insert(contactGroups)
          .values(groupTags.map((name) => ({ tenantId, name })))
          .onConflictDoNothing();
      }

      await this.auditLogService.log(tx, {
        tenantId,
        actorUserId: req.user?.sub,
        actorEmail: req.user?.email,
        action: 'contact.created',
        targetType: 'contact',
        targetId: row.id,
        metadata: { phone: row.phone, name: row.name },
      });

      return row;
    }).then((row) => {
      void this.loyaltyService.awardSignupBonusIfEnabled(tenantId, row.id);
      if (this.workflowEngine) {
        void this.workflowEngine.emitEvent({
          tenantId,
          triggerType: 'contact_created',
          contactId: row.id,
          phone: row.phone,
          contactName: row.name,
        });
        for (const t of row.tags ?? []) {
          void this.workflowEngine.emitEvent({
            tenantId,
            triggerType: 'tag_added',
            contactId: row.id,
            phone: row.phone,
            contactName: row.name,
            tag: t,
          });
        }
      }
      return row;
    });
  }

  // =========================================================================
  // SYNC WEBHOOK (Encrypted Secret + SSRF Protection + Admin/Owner RBAC)
  // =========================================================================

  @Get('sync-webhook')
  @Roles('owner', 'admin')
  async getSyncWebhook(@Req() req: AuthenticatedRequest) {
    const [tenant] = await this.databaseService.db
      .select({ quotas: tenants.quotas })
      .from(tenants)
      .where(eq(tenants.id, req.tenantId!))
      .limit(1);
    const q = (tenant?.quotas as unknown as Record<string, unknown>) ?? {};
    const plainSecret = this.decryptSecretSafe(q.contactSyncWebhookSecret);
    return {
      webhookUrl: typeof q.contactSyncWebhookUrl === 'string' ? q.contactSyncWebhookUrl : '',
      webhookSecret: '',
      hasWebhookSecret: Boolean(plainSecret),
      maskedWebhookSecret: this.maskSecret(plainSecret),
      autoSync: Boolean(q.contactAutoSync),
    };
  }

  @Patch('sync-webhook')
  @Roles('owner', 'admin')
  async updateSyncWebhook(
    @Req() req: AuthenticatedRequest,
    @Body() dto: UpdateContactWebhookDto,
  ) {
    if (dto.webhookUrl !== undefined) {
      const check = validateSafeWebhookUrl(dto.webhookUrl);
      if (!check.ok) {
        throw new BadRequestException(check.reason || 'URL webhook tidak aman atau tidak valid.');
      }
    }

    const [tenant] = await this.databaseService.db
      .select({ quotas: tenants.quotas })
      .from(tenants)
      .where(eq(tenants.id, req.tenantId!))
      .limit(1);
    const existing = (tenant?.quotas as unknown as Record<string, unknown>) ?? {};
    const nextQuotas = {
      ...existing,
      ...(dto.webhookUrl !== undefined ? { contactSyncWebhookUrl: dto.webhookUrl.trim() } : {}),
      ...(dto.webhookSecret !== undefined && dto.webhookSecret.trim().length > 0
        ? { contactSyncWebhookSecret: this.cryptoService.encrypt(dto.webhookSecret.trim()) }
        : {}),
      ...(dto.autoSync !== undefined ? { contactAutoSync: dto.autoSync } : {}),
    } as typeof tenants.$inferInsert.quotas;

    await this.databaseService.db
      .update(tenants)
      .set({ quotas: nextQuotas, updatedAt: new Date() })
      .where(eq(tenants.id, req.tenantId!));

    return { ok: true };
  }

  // =========================================================================
  // CONTACT GROUPS (Single SQL Aggregation & Batch Array Updates)
  // =========================================================================

  @Get('groups')
  async listGroups(@Req() req: AuthenticatedRequest) {
    const tenantId = req.tenantId!;
    return this.databaseService.runInTenantTransaction(tenantId, async (tx) => {
      const groups = await tx
        .select()
        .from(contactGroups)
        .where(isNull(contactGroups.deletedAt))
        .orderBy(asc(contactGroups.name));

      const countRows = await tx.execute(sql`
        SELECT trim(_u.tag_val) AS tag_name, COUNT(*)::int AS cnt
        FROM contacts
        CROSS JOIN LATERAL unnest(tags) AS _u(tag_val)
        WHERE deleted_at IS NULL AND trim(_u.tag_val) <> '' AND trim(_u.tag_val) NOT LIKE 'offer:%'
        GROUP BY trim(_u.tag_val)
      `);

      const tagCounts = new Map<string, number>();
      for (const row of countRows.rows ?? []) {
        const r = row as { tag_name?: string; cnt?: number };
        if (r.tag_name) tagCounts.set(r.tag_name, Number(r.cnt ?? 0));
      }

      const result = groups.map((g) => ({
        ...g,
        memberCount: tagCounts.get(g.name) ?? 0,
      }));

      // Include orphaned tags from contacts without doing INSERT inside GET
      const knownNames = new Set(groups.map((g) => g.name.toLowerCase()));
      for (const [tagName, cnt] of tagCounts.entries()) {
        if (!knownNames.has(tagName.toLowerCase())) {
          result.push({
            id: `tag:${tagName}`,
            tenantId,
            name: tagName,
            parentId: null,
            description: null,
            deletedAt: null,
            deletedBy: null,
            createdAt: new Date(),
            updatedAt: new Date(),
            memberCount: cnt,
          });
        }
      }

      return result.sort((a, b) => a.name.localeCompare(b.name));
    });
  }

  @Post('groups')
  @Roles('owner', 'admin', 'supervisor')
  async createGroup(@Req() req: AuthenticatedRequest, @Body() dto: CreateContactGroupDto) {
    const tenantId = req.tenantId!;
    const name = dto.name.trim();
    if (!name) {
      throw new BadRequestException('Nama grup wajib diisi.');
    }

    return this.databaseService.runInTenantTransaction(tenantId, async (tx) => {
      const existing = await tx
        .select()
        .from(contactGroups)
        .where(
          and(
            isNull(contactGroups.deletedAt),
            sql`lower(${contactGroups.name}) = ${name.toLowerCase()}`,
          ),
        )
        .limit(1);
      if (existing.length > 0) {
        throw new BadRequestException(`Grup "${name}" sudah ada.`);
      }

      const [created] = await tx
        .insert(contactGroups)
        .values({
          tenantId,
          name,
          parentId: dto.parentId || null,
          description: dto.description?.trim() || null,
        })
        .returning();

      await this.auditLogService.log(tx, {
        tenantId,
        actorUserId: req.user?.sub,
        actorEmail: req.user?.email,
        action: 'contact_group.created',
        targetType: 'contact_group',
        targetId: created.id,
        metadata: { name: created.name, parentId: created.parentId },
      });

      return created;
    });
  }

  @Post('groups/rename')
  @Roles('owner', 'admin', 'supervisor')
  async renameGroup(
    @Req() req: AuthenticatedRequest,
    @Body() body: { oldName: string; newName: string },
  ) {
    const oldName = body.oldName.trim();
    const newName = body.newName.trim();
    if (!oldName || !newName || oldName === newName) return { updated: 0 };

    return this.databaseService.runInTenantTransaction(req.tenantId!, async (tx) => {
      const res = await tx.execute(sql`
        UPDATE contacts
        SET tags = (
          SELECT COALESCE(array_agg(DISTINCT t), '{}'::text[])
          FROM unnest(array_replace(tags, ${oldName}, ${newName})) AS t
          WHERE trim(t) <> ''
        ),
        updated_at = NOW()
        WHERE deleted_at IS NULL AND ${oldName} = ANY(tags)
      `);

      await tx
        .update(contactGroups)
        .set({ name: newName, updatedAt: new Date() })
        .where(and(isNull(contactGroups.deletedAt), eq(contactGroups.name, oldName)));

      return { updated: Number(res.rowCount ?? 0) };
    });
  }

  @Patch('groups/:id')
  @Roles('owner', 'admin', 'supervisor')
  async updateGroup(
    @Req() req: AuthenticatedRequest,
    @Param('id') id: string,
    @Body() dto: UpdateContactGroupDto,
  ) {
    const tenantId = req.tenantId!;
    return this.databaseService.runInTenantTransaction(tenantId, async (tx) => {
      const [existing] = await tx
        .select()
        .from(contactGroups)
        .where(and(eq(contactGroups.id, id), isNull(contactGroups.deletedAt)))
        .limit(1);
      if (!existing) {
        throw new NotFoundException('Grup kontak tidak ditemukan.');
      }

      if (dto.parentId === id) {
        throw new BadRequestException('Grup tidak dapat menjadi induk bagi dirinya sendiri.');
      }

      const nextName = dto.name !== undefined ? dto.name.trim() : existing.name;
      if (!nextName) {
        throw new BadRequestException('Nama grup tidak boleh kosong.');
      }

      if (dto.parentId) {
        const allGroups = await tx
          .select({ id: contactGroups.id, parentId: contactGroups.parentId })
          .from(contactGroups)
          .where(isNull(contactGroups.deletedAt));
        let cursor: string | null | undefined = dto.parentId;
        const visited = new Set<string>([id]);
        while (cursor) {
          if (visited.has(cursor)) {
            throw new BadRequestException('Struktur parent-child grup tidak boleh melingkar.');
          }
          visited.add(cursor);
          cursor = allGroups.find((g) => g.id === cursor)?.parentId ?? null;
        }
      }

      const [updated] = await tx
        .update(contactGroups)
        .set({
          name: nextName,
          parentId: dto.parentId !== undefined ? dto.parentId || null : existing.parentId,
          description:
            dto.description !== undefined ? dto.description?.trim() || null : existing.description,
          updatedAt: new Date(),
        })
        .where(eq(contactGroups.id, id))
        .returning();

      let contactsUpdated = 0;
      if (nextName !== existing.name) {
        const res = await tx.execute(sql`
          UPDATE contacts
          SET tags = (
            SELECT COALESCE(array_agg(DISTINCT t), '{}'::text[])
            FROM unnest(array_replace(tags, ${existing.name}, ${nextName})) AS t
            WHERE trim(t) <> ''
          ),
          updated_at = NOW()
          WHERE deleted_at IS NULL AND ${existing.name} = ANY(tags)
        `);
        contactsUpdated = Number(res.rowCount ?? 0);
      }

      await this.auditLogService.log(tx, {
        tenantId,
        actorUserId: req.user?.sub,
        actorEmail: req.user?.email,
        action: 'contact_group.updated',
        targetType: 'contact_group',
        targetId: id,
        metadata: {
          oldName: existing.name,
          newName: nextName,
          parentId: updated.parentId,
          contactsUpdated,
        },
      });

      return { ...updated, contactsUpdated };
    });
  }

  @Post('groups/:id/members')
  @Roles('owner', 'admin', 'supervisor')
  async updateGroupMembers(
    @Req() req: AuthenticatedRequest,
    @Param('id') id: string,
    @Body() dto: GroupMembersDto,
  ) {
    const tenantId = req.tenantId!;
    if (!dto.contactIds?.length) return { updated: 0 };

    return this.databaseService.runInTenantTransaction(tenantId, async (tx) => {
      let groupName = '';
      if (id.startsWith('tag:')) {
        groupName = id.slice(4);
      } else {
        const [group] = await tx
          .select()
          .from(contactGroups)
          .where(and(eq(contactGroups.id, id), isNull(contactGroups.deletedAt)))
          .limit(1);
        if (!group) {
          throw new NotFoundException('Grup kontak tidak ditemukan.');
        }
        groupName = group.name;
      }

      let resRowCount = 0;
      if (dto.action === 'remove') {
        const res = await tx
          .update(contacts)
          .set({
            tags: sql`array_remove(${contacts.tags}, ${groupName})`,
            updatedAt: new Date(),
          })
          .where(and(inArray(contacts.id, dto.contactIds), isNull(contacts.deletedAt)));
        resRowCount = Number(res.rowCount ?? 0);
      } else if (dto.action === 'copy') {
        const res = await tx
          .update(contacts)
          .set({
            tags: sql`(
              SELECT COALESCE(array_agg(DISTINCT t), '{}'::text[])
              FROM unnest(array_append(${contacts.tags}, ${groupName})) AS t
              WHERE trim(t) <> ''
            )`,
            updatedAt: new Date(),
          })
          .where(and(inArray(contacts.id, dto.contactIds), isNull(contacts.deletedAt)));
        resRowCount = Number(res.rowCount ?? 0);
      } else {
        const res = await tx
          .update(contacts)
          .set({
            tags: sql`(
              SELECT COALESCE(array_agg(DISTINCT t), '{}'::text[])
              FROM unnest(
                ARRAY(SELECT st FROM unnest(${contacts.tags}) AS st WHERE st LIKE 'offer:%')
                || ARRAY[${groupName}]::text[]
              ) AS t
              WHERE trim(t) <> ''
            )`,
            updatedAt: new Date(),
          })
          .where(and(inArray(contacts.id, dto.contactIds), isNull(contacts.deletedAt)));
        resRowCount = Number(res.rowCount ?? 0);
      }

      await this.auditLogService.log(tx, {
        tenantId,
        actorUserId: req.user?.sub,
        actorEmail: req.user?.email,
        action: `contact_group.members_${dto.action}`,
        targetType: 'contact_group',
        targetId: id,
        metadata: { groupName, count: resRowCount },
      });

      return { updated: resRowCount, groupName };
    });
  }

  @Delete('groups/:identifier')
  @Roles('owner', 'admin', 'supervisor')
  async deleteGroup(
    @Req() req: AuthenticatedRequest,
    @Param('identifier') identifier: string,
  ) {
    const tenantId = req.tenantId!;
    const decoded = decodeURIComponent(identifier).trim();
    const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(decoded);

    return this.databaseService.runInTenantTransaction(tenantId, async (tx) => {
      const [group] = await tx
        .select()
        .from(contactGroups)
        .where(
          and(
            isNull(contactGroups.deletedAt),
            isUuid
              ? eq(contactGroups.id, decoded)
              : sql`lower(${contactGroups.name}) = ${decoded.replace(/^tag:/, '').toLowerCase()}`,
          ),
        )
        .limit(1);

      const targetName = group ? group.name : decoded.replace(/^tag:/, '');

      if (group) {
        await tx
          .update(contactGroups)
          .set({ parentId: group.parentId, updatedAt: new Date() })
          .where(and(eq(contactGroups.parentId, group.id), isNull(contactGroups.deletedAt)));

        await tx
          .update(contactGroups)
          .set({
            deletedAt: new Date(),
            deletedBy: req.user?.sub ?? null,
            updatedAt: new Date(),
          })
          .where(eq(contactGroups.id, group.id));
      }

      const res = await tx.execute(sql`
        UPDATE contacts
        SET tags = array_remove(tags, ${targetName}),
            updated_at = NOW()
        WHERE deleted_at IS NULL AND ${targetName} = ANY(tags)
      `);
      const updated = Number(res.rowCount ?? 0);

      await this.auditLogService.log(tx, {
        tenantId,
        actorUserId: req.user?.sub,
        actorEmail: req.user?.email,
        action: 'contact_group.deleted',
        targetType: 'contact_group',
        targetId: group?.id ?? targetName,
        metadata: { name: targetName, releasedContactsCount: updated },
      });

      return { deleted: true, releasedContacts: updated, updated };
    });
  }

  // =========================================================================
  // CUSTOM FIELDS CRUD
  // =========================================================================

  @Get('custom-fields')
  async listCustomFields(@Req() req: AuthenticatedRequest) {
    try {
      return await this.databaseService.runInTenantTransaction(req.tenantId!, async (tx) =>
        tx
          .select()
          .from(contactCustomFields)
          .where(isNull(contactCustomFields.deletedAt))
          .orderBy(asc(contactCustomFields.sortOrder), asc(contactCustomFields.label)),
      );
    } catch (err) {
      if (this.isMissingSchemaError(err)) return [];
      throw err;
    }
  }

  @Post('custom-fields')
  @Roles('owner', 'admin', 'supervisor')
  async createCustomField(
    @Req() req: AuthenticatedRequest,
    @Body() dto: CreateCustomFieldDto,
  ) {
    const tenantId = req.tenantId!;
    const key = dto.fieldKey.trim().toLowerCase();
    return this.databaseService.runInTenantTransaction(tenantId, async (tx) => {
      const existing = await tx
        .select({ id: contactCustomFields.id })
        .from(contactCustomFields)
        .where(
          and(
            isNull(contactCustomFields.deletedAt),
            sql`lower(${contactCustomFields.fieldKey}) = ${key}`,
          ),
        )
        .limit(1);
      if (existing.length > 0) {
        throw new ConflictException(`Variabel custom field "${key}" sudah ada.`);
      }

      const [created] = await tx
        .insert(contactCustomFields)
        .values({
          tenantId,
          fieldKey: key,
          label: dto.label.trim(),
          fieldType: dto.fieldType,
          options: (dto.options ?? []).map((o) => String(o).trim()).filter(Boolean),
          isRequired: dto.isRequired ?? false,
          defaultValue: dto.defaultValue?.trim() || null,
          sortOrder: dto.sortOrder ?? 0,
        })
        .returning();

      await this.auditLogService.log(tx, {
        tenantId,
        actorUserId: req.user?.sub,
        actorEmail: req.user?.email,
        action: 'contact_custom_field.created',
        targetType: 'contact_custom_field',
        targetId: created.id,
        metadata: { fieldKey: created.fieldKey, fieldType: created.fieldType },
      });

      return created;
    });
  }

  @Patch('custom-fields/:id')
  @Roles('owner', 'admin', 'supervisor')
  async updateCustomField(
    @Req() req: AuthenticatedRequest,
    @Param('id') id: string,
    @Body() dto: UpdateCustomFieldDto,
  ) {
    return this.databaseService.runInTenantTransaction(req.tenantId!, async (tx) => {
      const [existing] = await tx
        .select()
        .from(contactCustomFields)
        .where(and(eq(contactCustomFields.id, id), isNull(contactCustomFields.deletedAt)))
        .limit(1);
      if (!existing) throw new NotFoundException('Custom field tidak ditemukan.');

      const [updated] = await tx
        .update(contactCustomFields)
        .set({
          label: dto.label !== undefined ? dto.label.trim() : existing.label,
          fieldType: dto.fieldType ?? existing.fieldType,
          options:
            dto.options !== undefined
              ? dto.options.map((o) => String(o).trim()).filter(Boolean)
              : existing.options,
          isRequired: dto.isRequired ?? existing.isRequired,
          defaultValue:
            dto.defaultValue !== undefined ? dto.defaultValue?.trim() || null : existing.defaultValue,
          sortOrder: dto.sortOrder ?? existing.sortOrder,
          updatedAt: new Date(),
        })
        .where(eq(contactCustomFields.id, id))
        .returning();

      return updated;
    });
  }

  @Delete('custom-fields/:id')
  @Roles('owner', 'admin', 'supervisor')
  async deleteCustomField(@Req() req: AuthenticatedRequest, @Param('id') id: string) {
    return this.databaseService.runInTenantTransaction(req.tenantId!, async (tx) => {
      const [existing] = await tx
        .select({ id: contactCustomFields.id, fieldKey: contactCustomFields.fieldKey })
        .from(contactCustomFields)
        .where(and(eq(contactCustomFields.id, id), isNull(contactCustomFields.deletedAt)))
        .limit(1);
      if (!existing) throw new NotFoundException('Custom field tidak ditemukan.');

      await tx
        .update(contactCustomFields)
        .set({ deletedAt: new Date(), deletedBy: req.user?.sub ?? null, updatedAt: new Date() })
        .where(eq(contactCustomFields.id, id));

      return { deleted: true, id };
    });
  }

  // =========================================================================
  // DYNAMIC SEGMENTS CRUD & PREVIEW
  // =========================================================================

  @Get('segments')
  async listSegments(@Req() req: AuthenticatedRequest) {
    try {
      return await this.databaseService.runInTenantTransaction(req.tenantId!, async (tx) => {
        const segs = await tx
          .select()
          .from(contactSegments)
          .where(isNull(contactSegments.deletedAt))
          .orderBy(asc(contactSegments.name));

        const results: Array<(typeof segs)[number] & { estimatedCount: number }> = [];
        for (const seg of segs) {
          const segSql = buildSegmentWhereSql(
            seg.rules as SegmentRuleDef[],
            seg.matchMode === 'any' ? 'any' : 'all',
          );
          const cond = segSql ? and(isNull(contacts.deletedAt), segSql) : isNull(contacts.deletedAt);
          const [cntRow] = await tx
            .select({ count: sql<number>`count(*)::int` })
            .from(contacts)
            .where(cond);
          results.push({ ...seg, estimatedCount: cntRow?.count ?? 0 });
        }

        return results;
      });
    } catch (err) {
      if (this.isMissingSchemaError(err)) return [];
      throw err;
    }
  }

  @Post('segments/preview')
  async previewSegment(@Req() req: AuthenticatedRequest, @Body() dto: PreviewSegmentDto) {
    return this.databaseService.runInTenantTransaction(req.tenantId!, async (tx) => {
      const segSql = buildSegmentWhereSql(dto.rules, dto.matchMode === 'any' ? 'any' : 'all');
      const cond = segSql ? and(isNull(contacts.deletedAt), segSql) : isNull(contacts.deletedAt);

      const [cntRow] = await tx
        .select({ count: sql<number>`count(*)::int` })
        .from(contacts)
        .where(cond);
      const sample = await tx
        .select({ id: contacts.id, name: contacts.name, phone: contacts.phone, tags: contacts.tags })
        .from(contacts)
        .where(cond)
        .orderBy(desc(contacts.updatedAt))
        .limit(5);

      return { count: cntRow?.count ?? 0, sample };
    });
  }

  @Post('segments')
  @Roles('owner', 'admin', 'supervisor')
  async createSegment(@Req() req: AuthenticatedRequest, @Body() dto: SegmentDto) {
    const tenantId = req.tenantId!;
    const name = dto.name.trim();
    if (!name) throw new BadRequestException('Nama segmen wajib diisi.');

    return this.databaseService.runInTenantTransaction(tenantId, async (tx) => {
      const existing = await tx
        .select({ id: contactSegments.id })
        .from(contactSegments)
        .where(
          and(isNull(contactSegments.deletedAt), sql`lower(${contactSegments.name}) = ${name.toLowerCase()}`),
        )
        .limit(1);
      if (existing.length > 0) {
        throw new ConflictException(`Segmen "${name}" sudah ada.`);
      }

      const [created] = await tx
        .insert(contactSegments)
        .values({
          tenantId,
          name,
          description: dto.description?.trim() || null,
          matchMode: dto.matchMode === 'any' ? 'any' : 'all',
          rules: dto.rules ?? [],
          createdBy: req.user?.sub ?? null,
        })
        .returning();

      return created;
    });
  }

  @Patch('segments/:id')
  @Roles('owner', 'admin', 'supervisor')
  async updateSegment(
    @Req() req: AuthenticatedRequest,
    @Param('id') id: string,
    @Body() dto: SegmentDto,
  ) {
    return this.databaseService.runInTenantTransaction(req.tenantId!, async (tx) => {
      const [existing] = await tx
        .select()
        .from(contactSegments)
        .where(and(eq(contactSegments.id, id), isNull(contactSegments.deletedAt)))
        .limit(1);
      if (!existing) throw new NotFoundException('Segmen tidak ditemukan.');

      const [updated] = await tx
        .update(contactSegments)
        .set({
          name: dto.name.trim() || existing.name,
          description:
            dto.description !== undefined ? dto.description?.trim() || null : existing.description,
          matchMode: dto.matchMode === 'any' ? 'any' : 'all',
          rules: dto.rules ?? existing.rules,
          updatedAt: new Date(),
        })
        .where(eq(contactSegments.id, id))
        .returning();

      return updated;
    });
  }

  @Delete('segments/:id')
  @Roles('owner', 'admin', 'supervisor')
  async deleteSegment(@Req() req: AuthenticatedRequest, @Param('id') id: string) {
    return this.databaseService.runInTenantTransaction(req.tenantId!, async (tx) => {
      const [existing] = await tx
        .select({ id: contactSegments.id })
        .from(contactSegments)
        .where(and(eq(contactSegments.id, id), isNull(contactSegments.deletedAt)))
        .limit(1);
      if (!existing) throw new NotFoundException('Segmen tidak ditemukan.');

      await tx
        .update(contactSegments)
        .set({ deletedAt: new Date(), deletedBy: req.user?.sub ?? null, updatedAt: new Date() })
        .where(eq(contactSegments.id, id));

      return { deleted: true, id };
    });
  }

  // =========================================================================
  // DUPLICATE DETECTION & SAFE MERGE
  // =========================================================================

  @Get('duplicates')
  @Roles('owner', 'admin', 'supervisor')
  async findDuplicates(@Req() req: AuthenticatedRequest) {
    return this.databaseService.runInTenantTransaction(req.tenantId!, async (tx) => {
      const rows = await tx
        .select({
          id: contacts.id,
          phone: contacts.phone,
          name: contacts.name,
          email: contacts.email,
          tags: contacts.tags,
          leadScore: contacts.leadScore,
          optInBroadcast: contacts.optInBroadcast,
          updatedAt: contacts.updatedAt,
        })
        .from(contacts)
        .where(isNull(contacts.deletedAt))
        .orderBy(desc(contacts.updatedAt))
        .limit(10000);

      const byCanonicalPhone = new Map<string, typeof rows>();
      for (const row of rows) {
        const res = normalizePhoneE164(row.phone);
        const key = res.normalized || row.phone;
        if (!key) continue;
        const arr = byCanonicalPhone.get(key) ?? [];
        arr.push(row);
        byCanonicalPhone.set(key, arr);
      }

      const groups: Array<{
        key: string;
        matchType: 'phone' | 'email';
        contacts: typeof rows;
      }> = [];

      const seenContactIds = new Set<string>();
      for (const [key, list] of byCanonicalPhone.entries()) {
        if (list.length >= 2) {
          groups.push({ key, matchType: 'phone', contacts: list });
          for (const c of list) seenContactIds.add(c.id);
        }
      }

      // Secondary pass: exact same non-empty email
      const byEmail = new Map<string, typeof rows>();
      for (const row of rows) {
        if (seenContactIds.has(row.id)) continue;
        const em = (row.email ?? '').trim().toLowerCase();
        if (!em) continue;
        const arr = byEmail.get(em) ?? [];
        arr.push(row);
        byEmail.set(em, arr);
      }
      for (const [emailKey, list] of byEmail.entries()) {
        if (list.length >= 2) {
          groups.push({ key: emailKey, matchType: 'email', contacts: list });
        }
      }

      return { totalGroups: groups.length, groups: groups.slice(0, 100) };
    });
  }

  @Post('merge')
  @Roles('owner', 'admin', 'supervisor')
  async mergeContacts(@Req() req: AuthenticatedRequest, @Body() dto: MergeContactsDto) {
    const tenantId = req.tenantId!;
    const dupIds = Array.from(
      new Set((dto.duplicateContactIds ?? []).filter((id) => id && id !== dto.primaryContactId)),
    );
    if (!dto.primaryContactId || dupIds.length === 0) {
      throw new BadRequestException('Pilih 1 kontak utama dan minimal 1 kontak duplikat untuk digabungkan.');
    }

    return this.databaseService.runInTenantTransaction(tenantId, async (tx) => {
      const allIds = [dto.primaryContactId, ...dupIds];
      const rows = await tx
        .select()
        .from(contacts)
        .where(and(inArray(contacts.id, allIds), isNull(contacts.deletedAt)));

      const primary = rows.find((r) => r.id === dto.primaryContactId);
      const duplicates = rows.filter((r) => dupIds.includes(r.id));

      if (!primary || duplicates.length === 0) {
        throw new NotFoundException('Kontak utama atau duplikat tidak ditemukan.');
      }

      // Opt-Out ALWAYS wins during merge for compliance
      const mergedOptIn = primary.optInBroadcast && duplicates.every((d) => d.optInBroadcast);
      const optOutSourceRow = !mergedOptIn
        ? [primary, ...duplicates].find((r) => !r.optInBroadcast)
        : undefined;

      const mergedTags = Array.from(
        new Set([
          ...(primary.tags ?? []),
          ...duplicates.flatMap((d) => d.tags ?? []),
        ]),
      );

      const primaryMeta = (primary.metadata ?? {}) as Record<string, unknown>;
      const primaryCustom = (primaryMeta.customFields as Record<string, unknown> | undefined) ?? {};
      const mergedMeta: Record<string, unknown> = { ...primaryMeta };
      const mergedCustom: Record<string, unknown> = { ...primaryCustom };

      let mergedName = primary.name;
      let mergedEmail = primary.email;
      let maxLeadScore = primary.leadScore;
      let totalLoyalty = primary.loyaltyPoints;
      let totalLifetimeLoyalty = Math.max(primary.loyaltyLifetimePoints ?? 0, Math.max(primary.loyaltyPoints ?? 0, 0));
      let totalSpend = Number(primary.loyaltyTotalSpend ?? 0);
      let mergedPartnerId = primary.erpPartnerId;
      let mergedPartnerCode = primary.erpPartnerCode;
      let mergedSalesCode = primary.erpSalesPersonCode;

      for (const dup of duplicates) {
        if (!mergedName && dup.name) mergedName = dup.name;
        if (!mergedEmail && dup.email) mergedEmail = dup.email;
        if (dup.leadScore > maxLeadScore) maxLeadScore = dup.leadScore;
        totalLoyalty += dup.loyaltyPoints ?? 0;
        totalLifetimeLoyalty += Math.max(dup.loyaltyLifetimePoints ?? 0, Math.max(dup.loyaltyPoints ?? 0, 0));
        totalSpend += Number(dup.loyaltyTotalSpend ?? 0);
        if (!mergedPartnerId && dup.erpPartnerId) mergedPartnerId = dup.erpPartnerId;
        if (!mergedPartnerCode && dup.erpPartnerCode) mergedPartnerCode = dup.erpPartnerCode;
        if (!mergedSalesCode && dup.erpSalesPersonCode) mergedSalesCode = dup.erpSalesPersonCode;

        const dMeta = (dup.metadata ?? {}) as Record<string, unknown>;
        for (const [k, v] of Object.entries(dMeta)) {
          if (k === 'customFields') continue;
          if (mergedMeta[k] === undefined || mergedMeta[k] === null || mergedMeta[k] === '') {
            mergedMeta[k] = v;
          }
        }
        const dCustom = (dMeta.customFields as Record<string, unknown> | undefined) ?? {};
        for (const [k, v] of Object.entries(dCustom)) {
          if (mergedCustom[k] === undefined || mergedCustom[k] === null || mergedCustom[k] === '') {
            mergedCustom[k] = v;
          }
        }
      }

      if (Object.keys(mergedCustom).length > 0) {
        mergedMeta.customFields = mergedCustom;
      }

      const canonicalPhone = normalizePhoneE164(primary.phone).normalized || primary.phone;

      // Re-parent conversations (merge messages if primary already has a conversation on the same channel)
      const primaryConvs = await tx
        .select({ id: conversations.id, channelId: conversations.channelId })
        .from(conversations)
        .where(eq(conversations.contactId, primary.id));
      const convByChannel = new Map(primaryConvs.map((c) => [c.channelId, c.id]));

      for (const dup of duplicates) {
        const dupConvs = await tx
          .select({ id: conversations.id, channelId: conversations.channelId })
          .from(conversations)
          .where(eq(conversations.contactId, dup.id));

        for (const dc of dupConvs) {
          const existingPrimaryConvId = convByChannel.get(dc.channelId);
          if (existingPrimaryConvId) {
            await tx
              .update(messages)
              .set({ conversationId: existingPrimaryConvId })
              .where(eq(messages.conversationId, dc.id));
            await tx.delete(conversations).where(eq(conversations.id, dc.id));
          } else {
            await tx
              .update(conversations)
              .set({ contactId: primary.id, updatedAt: new Date() })
              .where(eq(conversations.id, dc.id));
            convByChannel.set(dc.channelId, dc.id);
          }
        }

        await tx
          .update(salesDeals)
          .set({ contactId: primary.id, updatedAt: new Date() })
          .where(eq(salesDeals.contactId, dup.id));

        await tx
          .update(broadcastLogs)
          .set({ contactId: primary.id })
          .where(eq(broadcastLogs.contactId, dup.id));

        await tx
          .update(contactNotes)
          .set({ contactId: primary.id })
          .where(eq(contactNotes.contactId, dup.id));

        if ((dup.loyaltyPoints ?? 0) !== 0) {
          await tx.insert(loyaltyTransactions).values({
            tenantId,
            contactId: dup.id,
            pointsDelta: -(dup.loyaltyPoints ?? 0),
            txType: 'merge_transfer',
            referenceId: primary.id,
            idempotencyKey: `merge:out:${dup.id}:${primary.id}`,
            balanceAfter: 0,
            remainingPoints: 0,
            source: 'crm',
            actorUserId: req.user?.sub ?? null,
            note: `Transfer saldo poin hasil penggabungan ke kontak utama (${canonicalPhone})`,
          });
          await tx.insert(loyaltyTransactions).values({
            tenantId,
            contactId: primary.id,
            pointsDelta: dup.loyaltyPoints ?? 0,
            txType: 'merge_transfer',
            referenceId: dup.id,
            idempotencyKey: `merge:in:${dup.id}:${primary.id}`,
            remainingPoints: Math.max(0, dup.loyaltyPoints ?? 0),
            source: 'crm',
            actorUserId: req.user?.sub ?? null,
            note: `Saldo poin masuk hasil penggabungan dari ${dup.phone}`,
          });
        }

        await tx
          .update(loyaltyRedemptions)
          .set({ contactId: primary.id, updatedAt: new Date() })
          .where(eq(loyaltyRedemptions.contactId, dup.id));

        // Release unique (tenant_id, phone) slot before updating primary phone
        const archivedPhone = `m_${dup.id.slice(0, 8)}_${dup.phone}`.slice(0, 32);
        await tx
          .update(contacts)
          .set({
            phone: archivedPhone,
            deletedAt: new Date(),
            deletedBy: req.user?.sub ?? null,
            isActive: false,
            inactiveReason: `Digabungkan ke kontak utama (${canonicalPhone})`,
            updatedAt: new Date(),
          })
          .where(eq(contacts.id, dup.id));
      }

      const loyaltyCfg = await this.loyaltyService.getOrInitConfigTx(tx, tenantId);
      const mergedMetric =
        loyaltyCfg.tierEvaluationMode === 'total_spend' ? totalSpend : totalLifetimeLoyalty;
      const mergedTier = evaluateLoyaltyTier(mergedMetric, loyaltyCfg.tiers).tier;

      const [updatedPrimary] = await tx
        .update(contacts)
        .set({
          phone: canonicalPhone,
          name: mergedName,
          email: mergedEmail,
          tags: mergedTags,
          leadScore: maxLeadScore,
          loyaltyPoints: totalLoyalty,
          loyaltyLifetimePoints: totalLifetimeLoyalty,
          loyaltyTotalSpend: totalSpend,
          loyaltyTier: mergedTier,
          optInBroadcast: mergedOptIn,
          optOutAt: optOutSourceRow?.optOutAt ?? (!mergedOptIn ? new Date() : null),
          optOutReason: optOutSourceRow?.optOutReason ?? (!mergedOptIn ? 'Digabungkan dari kontak Opt-Out' : null),
          optOutSource: optOutSourceRow?.optOutSource ?? (!mergedOptIn ? 'merge' : null),
          erpPartnerId: mergedPartnerId,
          erpPartnerCode: mergedPartnerCode,
          erpSalesPersonCode: mergedSalesCode,
          metadata: mergedMeta,
          updatedAt: new Date(),
        })
        .where(eq(contacts.id, primary.id))
        .returning();

      await this.auditLogService.log(tx, {
        tenantId,
        actorUserId: req.user?.sub,
        actorEmail: req.user?.email,
        action: 'contact.merged',
        targetType: 'contact',
        targetId: primary.id,
        metadata: {
          primaryPhone: canonicalPhone,
          mergedDuplicateIds: duplicates.map((d) => d.id),
          mergedDuplicatePhones: duplicates.map((d) => d.phone),
        },
      });

      return { mergedCount: duplicates.length, contact: updatedPrimary };
    });
  }

  // =========================================================================
  // BULK GROUP & BULK OPT-OUT / BLACKLIST
  // =========================================================================

  @Post('bulk-group')
  @Roles('owner', 'admin', 'supervisor')
  async bulkGroup(@Req() req: AuthenticatedRequest, @Body() dto: BulkGroupDto) {
    const groupName = dto.groupName.trim();
    if (!groupName || !dto.contactIds?.length) return { updated: 0 };

    return this.databaseService.runInTenantTransaction(req.tenantId!, async (tx) => {
      const res =
        dto.mode === 'replace'
          ? await tx
              .update(contacts)
              .set({
                tags: sql`ARRAY[${groupName}]::text[]`,
                updatedAt: new Date(),
              })
              .where(and(inArray(contacts.id, dto.contactIds), isNull(contacts.deletedAt)))
          : await tx
              .update(contacts)
              .set({
                tags: sql`(
                  SELECT COALESCE(array_agg(DISTINCT t), '{}'::text[])
                  FROM unnest(array_append(${contacts.tags}, ${groupName})) AS t
                  WHERE trim(t) <> ''
                )`,
                updatedAt: new Date(),
              })
              .where(and(inArray(contacts.id, dto.contactIds), isNull(contacts.deletedAt)));

      if (!groupName.startsWith('offer:')) {
        await tx
          .insert(contactGroups)
          .values({ tenantId: req.tenantId!, name: groupName })
          .onConflictDoNothing();
      }

      return { updated: Number(res.rowCount ?? 0), groupName };
    });
  }

  @Post('bulk-opt-out')
  @Roles('owner', 'admin', 'supervisor')
  async bulkOptOut(@Req() req: AuthenticatedRequest, @Body() dto: BulkOptOutDto) {
    const tenantId = req.tenantId!;
    if (!dto.contactIds?.length) return { updated: 0 };

    return this.databaseService.runInTenantTransaction(tenantId, async (tx) => {
      const now = new Date();
      const res = dto.optInBroadcast
        ? await tx
            .update(contacts)
            .set({
              optInBroadcast: true,
              optOutAt: null,
              optOutReason: null,
              optOutSource: null,
              tags: sql`array_remove(array_remove(array_remove(${contacts.tags}, 'blacklist'), 'unsubscribed'), 'opt-out')`,
              updatedAt: now,
            })
            .where(and(inArray(contacts.id, dto.contactIds), isNull(contacts.deletedAt)))
        : await tx
            .update(contacts)
            .set({
              optInBroadcast: false,
              optOutAt: now,
              optOutReason: dto.reason?.trim() || 'Dihentikan massal oleh admin',
              optOutSource: 'manual_bulk',
              ...(dto.addBlacklistTag
                ? {
                    tags: sql`(
                      SELECT COALESCE(array_agg(DISTINCT t), '{}'::text[])
                      FROM unnest(array_append(${contacts.tags}, 'blacklist')) AS t
                      WHERE trim(t) <> ''
                    )`,
                  }
                : {}),
              updatedAt: now,
            })
            .where(and(inArray(contacts.id, dto.contactIds), isNull(contacts.deletedAt)));

      const updated = Number(res.rowCount ?? 0);
      await this.auditLogService.log(tx, {
        tenantId,
        actorUserId: req.user?.sub,
        actorEmail: req.user?.email,
        action: dto.optInBroadcast ? 'contacts.bulk_opt_in' : 'contacts.bulk_opt_out',
        targetType: 'contact',
        targetId: 'bulk',
        metadata: { count: updated, reason: dto.reason ?? null },
      });

      return { updated };
    }).then((res) => {
      if (this.workflowEngine && !dto.optInBroadcast && res.updated > 0) {
        for (const cid of dto.contactIds) {
          void this.workflowEngine
            .handleExitEvent({
              tenantId,
              contactId: cid,
              eventType: 'opt_out',
            })
            .catch(() => undefined);
        }
      }
      return res;
    });
  }

  // =========================================================================
  // ASYNC BULK IMPORT / EXPORT JOBS (BullMQ Worker + Streaming CSV)
  // =========================================================================

  @Post('import-jobs/preview')
  @Roles('owner', 'admin', 'supervisor')
  @UseInterceptors(
    FileInterceptor('file', {
      storage: IMPORT_STORAGE,
      limits: { fileSize: 25 * 1024 * 1024 },
      fileFilter: (_req, file, cb) => {
        const ext = path.extname(file.originalname || '').toLowerCase();
        if (!ALLOWED_IMPORT_EXT.has(ext)) {
          cb(new BadRequestException('Format file harus .csv, .xlsx, atau .xls.'), false);
          return;
        }
        cb(null, true);
      },
    }),
  )
  async previewImportJob(
    @Req() req: AuthenticatedRequest,
    @UploadedFile() file: Express.Multer.File | undefined,
  ) {
    if (!file) {
      throw new BadRequestException('File CSV atau Excel wajib diunggah.');
    }
    try {
      return await this.contactJobsService.previewImportFile(
        req.tenantId!,
        file.path,
        file.originalname,
      );
    } catch (err) {
      try {
        if (fs.existsSync(file.path)) fs.unlinkSync(file.path);
      } catch {
        // ignore
      }
      throw new BadRequestException(
        err instanceof Error ? err.message : 'Gagal membaca pratinjau file import.',
      );
    }
  }

  @Post('import-jobs')
  @Roles('owner', 'admin', 'supervisor')
  @UseInterceptors(
    FileInterceptor('file', {
      storage: IMPORT_STORAGE,
      limits: { fileSize: 25 * 1024 * 1024 },
      fileFilter: (_req, file, cb) => {
        const ext = path.extname(file.originalname || '').toLowerCase();
        if (!ALLOWED_IMPORT_EXT.has(ext)) {
          cb(new BadRequestException('Format file harus .csv, .xlsx, atau .xls.'), false);
          return;
        }
        cb(null, true);
      },
    }),
  )
  async createImportJob(
    @Req() req: AuthenticatedRequest,
    @UploadedFile() file: Express.Multer.File | undefined,
    @Body() dto: EnqueueImportJobDto,
  ) {
    const tenantId = req.tenantId!;
    let filePath = '';
    let fileName = dto.fileName?.trim() || 'import-kontak.csv';

    if (file) {
      filePath = file.path;
      fileName = file.originalname || fileName;
    } else if (dto.uploadedFileId) {
      filePath = this.contactJobsService.resolveSafeFilePath(dto.uploadedFileId);
      if (!fs.existsSync(filePath)) {
        throw new BadRequestException('File pratinjau sudah kedaluwarsa. Silakan unggah ulang file.');
      }
    } else {
      throw new BadRequestException('Unggah file atau kirim uploadedFileId dari tahap pratinjau.');
    }

    let columnMapping = dto.columnMapping ?? {};
    if (typeof (columnMapping as unknown) === 'string') {
      try {
        columnMapping = JSON.parse(columnMapping as unknown as string) as Record<string, string>;
      } catch {
        columnMapping = {};
      }
    }

    return this.contactJobsService.enqueueImportJob({
      tenantId,
      userId: req.user?.sub,
      fileName,
      filePath,
      duplicateStrategy: dto.duplicateStrategy === 'skip' ? 'skip' : 'update',
      targetGroup: dto.targetGroup,
      columnMapping,
    });
  }

  @Get('import-jobs')
  async listImportJobs(@Req() req: AuthenticatedRequest) {
    try {
      return await this.contactJobsService.listJobs(req.tenantId!, 20);
    } catch (err) {
      if (this.isMissingSchemaError(err)) return [];
      throw err;
    }
  }

  @Get('import-jobs/:jobId')
  async getImportJob(@Req() req: AuthenticatedRequest, @Param('jobId') jobId: string) {
    return this.contactJobsService.getJob(req.tenantId!, jobId);
  }

  @Get('import-jobs/:jobId/download')
  @Roles('owner', 'admin', 'supervisor')
  async downloadImportJobResult(
    @Req() req: AuthenticatedRequest,
    @Param('jobId') jobId: string,
    @Res() res: Response,
  ) {
    const job = await this.contactJobsService.getJob(req.tenantId!, jobId);
    if (!job.resultFilePath || !fs.existsSync(job.resultFilePath)) {
      throw new NotFoundException('File hasil tidak tersedia atau sudah kedaluwarsa.');
    }
    const ext = path.extname(job.resultFilePath).toLowerCase();
    const downloadName =
      job.jobType === 'export'
        ? job.fileName || `export-kontak-${job.id.slice(0, 8)}${ext}`
        : `laporan-gagal-import-${job.id.slice(0, 8)}.csv`;

    res.setHeader(
      'Content-Type',
      ext === '.xlsx'
        ? 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
        : 'text/csv; charset=utf-8',
    );
    res.setHeader('Content-Disposition', `attachment; filename="${downloadName}"`);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    fs.createReadStream(job.resultFilePath).pipe(res);
  }

  @Get('export')
  @Roles('owner', 'admin', 'supervisor')
  async exportCsvStream(
    @Req() req: AuthenticatedRequest,
    @Res() res: Response,
    @Query('search') search?: string,
    @Query('tag') tag?: string,
    @Query('active') active?: string,
    @Query('optIn') optIn?: string,
    @Query('segmentId') segmentId?: string,
  ) {
    await this.contactJobsService.streamCsvExport(
      req.tenantId!,
      { search, tag, active, optIn, segmentId },
      res,
    );
  }

  @Post('export-jobs')
  @Roles('owner', 'admin', 'supervisor')
  async createExportJob(@Req() req: AuthenticatedRequest, @Body() dto: EnqueueExportJobDto) {
    return this.contactJobsService.enqueueExportJob({
      tenantId: req.tenantId!,
      userId: req.user?.sub,
      filters: {
        search: dto.search,
        tag: dto.tag,
        active: dto.active,
        optIn: dto.optIn,
        segmentId: dto.segmentId,
      },
    });
  }

  // =========================================================================
  // LEGACY SYNC CSV IMPORT (Backward-compatible + E.164 + Batch Upsert + Summary)
  // =========================================================================

  @Post('import-csv')
  @Roles('owner', 'admin', 'supervisor')
  async importCsv(@Req() req: AuthenticatedRequest, @Body() dto: ImportCsvDto) {
    const tenantId = req.tenantId!;
    const targetGroup = dto.targetGroup?.trim() || '';
    const strategy: 'skip' | 'update' = dto.duplicateStrategy === 'skip' ? 'skip' : 'update';
    const errors: Array<{ rowNumber: number; rawPhone: string; reason: string }> = [];

    const parsedRows: Array<{
      phone: string;
      name?: string;
      email?: string;
      tags: string[];
      region?: string;
      address?: string;
      customFields?: Record<string, string | number | boolean>;
    }> = [];

    if (Array.isArray(dto.rows) && dto.rows.length > 0) {
      dto.rows.forEach((r, idx) => {
        const rawPhone = String(r.phone ?? '');
        const norm = normalizePhoneE164(rawPhone);
        if (!norm.valid) {
          errors.push({ rowNumber: idx + 2, rawPhone, reason: norm.reason || 'Nomor tidak valid.' });
          return;
        }
        const baseTags = Array.isArray(r.tags)
          ? r.tags.map((t) => String(t).trim()).filter(Boolean)
          : [];
        const mergedTags = Array.from(
          new Set([...baseTags, ...(targetGroup ? [targetGroup] : [])]),
        );
        parsedRows.push({
          phone: norm.normalized,
          name: r.name?.trim() || undefined,
          email: r.email?.trim() || undefined,
          tags: mergedTags,
          region: r.region?.trim() || undefined,
          address: r.address?.trim() || undefined,
          customFields: r.customFields,
        });
      });
    } else if (dto.csvContent) {
      const lines = dto.csvContent
        .split(/\r?\n/)
        .map((l) => l.trim())
        .filter(Boolean);
      const delimiter = lines.length > 0 ? detectCsvDelimiter(lines[0]) : ',';

      for (let i = 0; i < lines.length; i++) {
        const cols = parseCsvLine(lines[i], delimiter);
        if (i === 0 && /^(phone|telepon|no_hp|nomor|hp|wa|whatsapp)$/i.test(cols[0] ?? '')) continue;
        const rawPhone = cols[0] ?? '';
        const norm = normalizePhoneE164(rawPhone);
        if (!norm.valid) {
          errors.push({ rowNumber: i + 1, rawPhone, reason: norm.reason || 'Nomor tidak valid.' });
          continue;
        }
        const baseTags = cols[3]
          ? cols[3].split(/[;|]/).map((t) => t.trim()).filter(Boolean)
          : [];
        const mergedTags = Array.from(
          new Set([...baseTags, ...(targetGroup ? [targetGroup] : [])]),
        );
        parsedRows.push({
          phone: norm.normalized,
          name: cols[1] || undefined,
          email: cols[2] || undefined,
          tags: mergedTags,
        });
      }
    }

    let created = 0;
    let updated = 0;
    let skipped = 0;

    // Deduplicate inside request
    const deduped = new Map<string, (typeof parsedRows)[number]>();
    for (const item of parsedRows) {
      const existing = deduped.get(item.phone);
      if (!existing) {
        deduped.set(item.phone, { ...item });
      } else if (strategy === 'skip') {
        skipped++;
      } else {
        deduped.set(item.phone, {
          ...existing,
          name: item.name || existing.name,
          email: item.email || existing.email,
          tags: Array.from(new Set([...existing.tags, ...item.tags])),
          region: item.region || existing.region,
          address: item.address || existing.address,
          customFields: { ...(existing.customFields ?? {}), ...(item.customFields ?? {}) },
        });
      }
    }

    const items = Array.from(deduped.values());
    const CHUNK = 500;
    for (let i = 0; i < items.length; i += CHUNK) {
      const batch = items.slice(i, i + CHUNK);
      const phones = batch.map((b) => b.phone);

      await this.databaseService.runInTenantTransaction(tenantId, async (tx) => {
        const existingRows = await tx
          .select({ phone: contacts.phone, deletedAt: contacts.deletedAt })
          .from(contacts)
          .where(inArray(contacts.phone, phones));
        const activeSet = new Set(
          existingRows.filter((r) => r.deletedAt === null).map((r) => r.phone),
        );
        const anySet = new Set(existingRows.map((r) => r.phone));

        if (strategy === 'skip') {
          const toInsert = batch.filter((b) => {
            if (anySet.has(b.phone)) {
              skipped++;
              return false;
            }
            return true;
          });
          if (toInsert.length > 0) {
            await tx
              .insert(contacts)
              .values(
                toInsert.map((item) => ({
                  tenantId,
                  phone: item.phone,
                  name: item.name ?? null,
                  email: item.email ?? null,
                  tags: item.tags,
                  optInBroadcast: true,
                  isActive: true,
                  metadata: {
                    customerType: this.detectCustomerType(item.name),
                    ...(item.region ? { region: item.region } : {}),
                    ...(item.address ? { address: item.address } : {}),
                    ...(item.customFields && Object.keys(item.customFields).length > 0
                      ? { customFields: item.customFields }
                      : {}),
                  },
                })),
              )
              .onConflictDoNothing({ target: [contacts.tenantId, contacts.phone] });
            created += toInsert.length;
          }
        } else {
          for (const b of batch) {
            if (activeSet.has(b.phone)) updated++;
            else created++;
          }
          await tx
            .insert(contacts)
            .values(
              batch.map((item) => ({
                tenantId,
                phone: item.phone,
                name: item.name ?? null,
                email: item.email ?? null,
                tags: item.tags,
                optInBroadcast: true,
                isActive: true,
                metadata: {
                  customerType: this.detectCustomerType(item.name),
                  ...(item.region ? { region: item.region } : {}),
                  ...(item.address ? { address: item.address } : {}),
                  ...(item.customFields && Object.keys(item.customFields).length > 0
                    ? { customFields: item.customFields }
                    : {}),
                },
              })),
            )
            .onConflictDoUpdate({
              target: [contacts.tenantId, contacts.phone],
              set: {
                name: sql`COALESCE(NULLIF(EXCLUDED.name, ''), ${contacts.name})`,
                email: sql`COALESCE(NULLIF(EXCLUDED.email, ''), ${contacts.email})`,
                tags: sql`(
                  SELECT COALESCE(array_agg(DISTINCT t), '{}'::text[])
                  FROM unnest(${contacts.tags} || EXCLUDED.tags) AS t
                  WHERE trim(t) <> ''
                )`,
                metadata: sql`
                  (${contacts.metadata} || EXCLUDED.metadata) ||
                  jsonb_build_object(
                    'customFields',
                    COALESCE(${contacts.metadata}->'customFields', '{}'::jsonb) ||
                    COALESCE(EXCLUDED.metadata->'customFields', '{}'::jsonb)
                  )
                `,
                optInBroadcast: sql`CASE WHEN ${contacts.optInBroadcast} = FALSE THEN FALSE ELSE EXCLUDED.opt_in_broadcast END`,
                deletedAt: null,
                deletedBy: null,
                isActive: true,
                updatedAt: new Date(),
              },
            });
        }

        const groupTags = Array.from(
          new Set(batch.flatMap((b) => b.tags).filter((t) => t && !t.startsWith('offer:'))),
        );
        if (groupTags.length > 0) {
          await tx
            .insert(contactGroups)
            .values(groupTags.map((name) => ({ tenantId, name })))
            .onConflictDoNothing();
        }
      });
    }

    const imported = created + updated;
    if (imported > 0 && items.length <= 500) {
      void this.dispatchContactWebhookAsync(
        tenantId,
        'contacts.imported',
        items.map((i) => ({
          phone: i.phone,
          name: i.name ?? null,
          email: i.email ?? null,
          tags: i.tags,
        })),
      );
    }

    return {
      imported,
      created,
      updated,
      skipped,
      failed: errors.length,
      errors: errors.slice(0, 100),
    };
  }

  // =========================================================================
  // SYNC WA, VERIFY WA, SYNC SYSPRO & PUSH WEBHOOK
  // =========================================================================

  @Post('sync-wa')
  @Roles('owner', 'admin', 'supervisor')
  async syncFromWhatsApp(@Req() req: AuthenticatedRequest) {
    const tenantId = req.tenantId!;
    const channels = await this.databaseService.runInTenantTransaction(tenantId, async (tx) =>
      tx
        .select({
          id: waChannels.id,
          instanceName: waChannels.instanceName,
          engineType: waChannels.engineType,
          status: waChannels.status,
        })
        .from(waChannels),
    );

    const baileysChannels = channels.filter((c) => c.engineType === 'WHATSAPP_BAILEYS');
    let totalChecked = 0;
    let syncedCount = 0;

    for (const ch of baileysChannels) {
      const waList = await this.evolutionClient.fetchContacts(ch.instanceName);
      totalChecked += waList.length;

      const batchMap = new Map<string, { phone: string; name: string | null }>();
      for (const item of waList) {
        const jid = item.remoteJid || item.id || '';
        if (!jid.endsWith('@s.whatsapp.net')) continue;
        const norm = normalizePhoneE164(jid.replace(/@s\.whatsapp\.net$/, ''));
        if (!norm.valid) continue;
        const existing = batchMap.get(norm.normalized);
        batchMap.set(norm.normalized, {
          phone: norm.normalized,
          name: item.pushName?.trim() || existing?.name || null,
        });
      }

      const validItems = Array.from(batchMap.values());
      for (let i = 0; i < validItems.length; i += 500) {
        const chunk = validItems.slice(i, i + 500);
        await this.databaseService.runInTenantTransaction(tenantId, async (tx) => {
          await tx
            .insert(contacts)
            .values(
              chunk.map((c) => ({
                tenantId,
                phone: c.phone,
                name: c.name,
                tags: [],
                optInBroadcast: true,
              })),
            )
            .onConflictDoUpdate({
              target: [contacts.tenantId, contacts.phone],
              set: {
                name: sql`COALESCE(NULLIF(EXCLUDED.name, ''), ${contacts.name})`,
                updatedAt: new Date(),
              },
            });
        });
        syncedCount += chunk.length;
      }
    }

    return { syncedCount, totalChecked, instancesChecked: baileysChannels.length };
  }

  @Post('sync-webhook/push')
  @Roles('owner', 'admin')
  async pushContactsToWebhook(
    @Req() req: AuthenticatedRequest,
    @Body() body: { group?: string; contactIds?: string[] },
  ) {
    const tenantId = req.tenantId!;
    const [tenant] = await this.databaseService.db
      .select({ quotas: tenants.quotas })
      .from(tenants)
      .where(eq(tenants.id, tenantId))
      .limit(1);
    const q = (tenant?.quotas as unknown as Record<string, unknown>) ?? {};
    const webhookUrl =
      typeof q.contactSyncWebhookUrl === 'string' ? q.contactSyncWebhookUrl.trim() : '';
    const webhookSecret = this.decryptSecretSafe(q.contactSyncWebhookSecret);

    if (!webhookUrl) {
      return {
        ok: false,
        pushedCount: 0,
        message: 'URL Webhook aplikasi utama (Syspro/ERP) belum diisi.',
      };
    }

    const urlCheck = validateSafeWebhookUrl(webhookUrl);
    if (!urlCheck.ok) {
      return { ok: false, pushedCount: 0, message: urlCheck.reason || 'URL Webhook tidak aman.' };
    }

    const list = await this.databaseService.runInTenantTransaction(tenantId, async (tx) => {
      if (body.contactIds && body.contactIds.length > 0) {
        return tx
          .select({
            id: contacts.id,
            phone: contacts.phone,
            name: contacts.name,
            email: contacts.email,
            tags: contacts.tags,
            leadScore: contacts.leadScore,
            optInBroadcast: contacts.optInBroadcast,
          })
          .from(contacts)
          .where(and(inArray(contacts.id, body.contactIds), isNull(contacts.deletedAt)));
      }
      const conditions = [isNull(contacts.deletedAt)];
      if (body.group && body.group !== 'ALL' && body.group !== '__NONE__') {
        conditions.push(sql`${body.group} = ANY(${contacts.tags})`);
      }
      return tx
        .select({
          id: contacts.id,
          phone: contacts.phone,
          name: contacts.name,
          email: contacts.email,
          tags: contacts.tags,
          leadScore: contacts.leadScore,
          optInBroadcast: contacts.optInBroadcast,
        })
        .from(contacts)
        .where(and(...conditions))
        .limit(500);
    });

    try {
      const res = await fetch(webhookUrl, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(webhookSecret
            ? {
                'X-Webhook-Secret': webhookSecret,
                Authorization: `Bearer ${webhookSecret}`,
              }
            : {}),
        },
        body: JSON.stringify({
          event: 'contacts.sync',
          tenantId,
          syncedAt: new Date().toISOString(),
          total: list.length,
          contacts: list,
        }),
        signal: AbortSignal.timeout(10000),
      });

      return {
        ok: res.ok,
        statusCode: res.status,
        pushedCount: list.length,
        message: res.ok
          ? `${list.length} kontak berhasil disinkronkan ke aplikasi utama.`
          : `Aplikasi utama merespons HTTP ${res.status}.`,
      };
    } catch (err) {
      return {
        ok: false,
        pushedCount: 0,
        message:
          err instanceof Error
            ? `Gagal menghubungi webhook: ${err.message}`
            : 'Gagal menghubungi webhook aplikasi utama.',
      };
    }
  }

  private async dispatchContactWebhookAsync(
    tenantId: string,
    event: string,
    contactList: Array<{ phone: string; name: string | null; email: string | null; tags: string[] }>,
  ) {
    try {
      const [tenant] = await this.databaseService.db
        .select({ quotas: tenants.quotas })
        .from(tenants)
        .where(eq(tenants.id, tenantId))
        .limit(1);
      const q = (tenant?.quotas as unknown as Record<string, unknown>) ?? {};
      if (!q.contactAutoSync || typeof q.contactSyncWebhookUrl !== 'string' || !q.contactSyncWebhookUrl.trim()) {
        return;
      }
      const urlCheck = validateSafeWebhookUrl(q.contactSyncWebhookUrl);
      if (!urlCheck.ok) return;
      const secret = this.decryptSecretSafe(q.contactSyncWebhookSecret);
      await fetch(q.contactSyncWebhookUrl.trim(), {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(secret ? { 'X-Webhook-Secret': secret, Authorization: `Bearer ${secret}` } : {}),
        },
        body: JSON.stringify({
          event,
          tenantId,
          syncedAt: new Date().toISOString(),
          total: contactList.length,
          contacts: contactList,
        }),
        signal: AbortSignal.timeout(8000),
      });
    } catch {
      // Non-blocking background sync
    }
  }

  @Post('verify-whatsapp')
  @Roles('owner', 'admin', 'supervisor')
  async verifyWhatsAppNumbers(
    @Req() req: AuthenticatedRequest,
    @Body() body: { contactIds?: string[] },
  ) {
    const tenantId = req.tenantId!;
    const channels = await this.databaseService.runInTenantTransaction(tenantId, (tx) =>
      tx.select().from(waChannels).where(eq(waChannels.status, 'open')),
    );

    if (channels.length === 0) {
      return {
        ok: false,
        checkedCount: 0,
        activeCount: 0,
        invalidCount: 0,
        message: 'Tidak ada nomor WhatsApp yang terhubung (Online) untuk verifikasi.',
      };
    }

    const activeChannel = channels[0];
    const targetContacts = await this.databaseService.runInTenantTransaction(tenantId, (tx) =>
      body.contactIds && body.contactIds.length > 0
        ? tx
            .select()
            .from(contacts)
            .where(and(inArray(contacts.id, body.contactIds), isNull(contacts.deletedAt)))
        : tx
            .select()
            .from(contacts)
            .where(isNull(contacts.deletedAt))
            .orderBy(desc(contacts.updatedAt))
            .limit(100),
    );

    const validNumbers = Array.from(
      new Set(
        targetContacts
          .map((c) => normalizePhoneE164(c.phone))
          .filter((res) => res.valid)
          .map((res) => res.normalized),
      ),
    );

    const waResultByNumber = new Map<string, { exists: boolean; jid?: string }>();
    for (let i = 0; i < validNumbers.length; i += 50) {
      const batch = validNumbers.slice(i, i + 50);
      const checked = await this.evolutionClient.checkWhatsAppNumbers(
        activeChannel.instanceName,
        batch,
      );
      for (const item of checked) {
        const clean = normalizePhoneE164(item.number).normalized;
        if (clean) {
          waResultByNumber.set(clean, { exists: item.exists, jid: item.jid });
        }
      }
    }

    let activeCount = 0;
    let invalidCount = 0;
    const nowIso = new Date().toISOString();

    await this.databaseService.runInTenantTransaction(tenantId, async (tx) => {
      for (const c of targetContacts) {
        const norm = normalizePhoneE164(c.phone);
        const validFormat = norm.valid;
        const waInfo = waResultByNumber.get(norm.normalized);
        const exists = validFormat ? (waInfo ? waInfo.exists : null) : false;

        if (exists === true) activeCount += 1;
        else if (exists === false) invalidCount += 1;

        await tx
          .update(contacts)
          .set({
            metadata: {
              ...(c.metadata ?? {}),
              waCheck: {
                validFormat,
                exists,
                jid: waInfo?.jid ?? null,
                checkedAt: nowIso,
              },
            },
            updatedAt: new Date(),
          })
          .where(eq(contacts.id, c.id));
      }
    });

    return {
      ok: true,
      checkedCount: targetContacts.length,
      activeCount,
      invalidCount,
    };
  }

  @Post('sync-syspro')
  @Roles('owner', 'admin', 'supervisor')
  async syncFromSyspro(@Req() req: AuthenticatedRequest) {
    const tenantId = req.tenantId!;
    const fetched = await this.sysproClient.fetchAllPartners(tenantId, 10);
    if (!fetched.ok) {
      return {
        ok: false,
        syncedCount: 0,
        createdCount: 0,
        updatedCount: 0,
        skippedNoPhone: 0,
        message: fetched.message || 'Gagal menarik data partner dari SYSPRO ERP.',
      };
    }

    let createdCount = 0;
    let updatedCount = 0;
    let skippedNoPhone = 0;

    await this.databaseService.runInTenantTransaction(tenantId, async (tx) => {
      for (const p of fetched.partners) {
        const mobileNorm = normalizePhoneE164(p.mobile_phone);
        const phoneNorm = normalizePhoneE164(p.phone);
        const phone = mobileNorm.valid ? mobileNorm.normalized : phoneNorm.valid ? phoneNorm.normalized : '';
        if (!phone) {
          skippedNoPhone += 1;
          continue;
        }

        const existingRows = await tx
          .select()
          .from(contacts)
          .where(or(eq(contacts.phone, phone), eq(contacts.erpPartnerCode, p.partner_code)))
          .limit(1);

        const groupTag = p.customer_group?.trim();
        const sysproMeta = {
          city: p.city || null,
          region: p.region || null,
          customerGroup: groupTag || null,
          salesPersonName: p.sales_person_name || null,
          creditLimit: p.credit_limit ?? null,
          termOfPaymentDays: p.term_of_payment_days ?? null,
          syncedAt: new Date().toISOString(),
        };

        if (existingRows.length > 0) {
          const existing = existingRows[0];
          const nextTags = Array.from(
            new Set([...(existing.tags ?? []), ...(groupTag ? [groupTag] : [])]),
          );
          await tx
            .update(contacts)
            .set({
              name: existing.name || p.name,
              email: existing.email || p.email || null,
              erpPartnerId: p.partner_id,
              erpPartnerCode: p.partner_code,
              erpSalesPersonCode: p.sales_person_code || null,
              tags: nextTags,
              metadata: {
                ...(existing.metadata ?? {}),
                syspro: sysproMeta,
                ...(p.region && !(existing.metadata as Record<string, unknown>)?.region
                  ? { region: p.region }
                  : {}),
              },
              deletedAt: null,
              deletedBy: null,
              isActive: true,
              updatedAt: new Date(),
            })
            .where(eq(contacts.id, existing.id));
          updatedCount += 1;
        } else {
          await tx
            .insert(contacts)
            .values({
              tenantId,
              phone,
              name: p.name,
              email: p.email || null,
              tags: groupTag ? [groupTag] : [],
              optInBroadcast: true,
              erpPartnerId: p.partner_id,
              erpPartnerCode: p.partner_code,
              erpSalesPersonCode: p.sales_person_code || null,
              metadata: {
                syspro: sysproMeta,
                ...(p.region ? { region: p.region } : {}),
              },
            })
            .onConflictDoNothing({ target: [contacts.tenantId, contacts.phone] });
          createdCount += 1;
        }

        if (groupTag && !groupTag.startsWith('offer:')) {
          await tx.insert(contactGroups).values({ tenantId, name: groupTag }).onConflictDoNothing();
        }
      }
    });

    return {
      ok: true,
      syncedCount: createdCount + updatedCount,
      createdCount,
      updatedCount,
      skippedNoPhone,
      totalFetched: fetched.partners.length,
    };
  }

  // =========================================================================
  // SINGLE CONTACT ROUTES (:id) — MUST BE BELOW ALL STATIC ROUTES
  // =========================================================================

  @Get(':id/timeline')
  async getTimeline(
    @Req() req: AuthenticatedRequest,
    @Param('id') id: string,
    @Query('limit') limit?: string,
  ) {
    const tenantId = req.tenantId!;
    const safeLimit = Math.min(Math.max(Number(limit) || 40, 1), 100);

    const baseData = await this.databaseService.runInTenantTransaction(tenantId, async (tx) => {
      const [contactRow] = await tx
        .select({ id: contacts.id })
        .from(contacts)
        .where(and(eq(contacts.id, id), isNull(contacts.deletedAt)))
        .limit(1);
      if (!contactRow) throw new NotFoundException('Kontak tidak ditemukan.');

      const convRows = await tx
        .select({ id: conversations.id })
        .from(conversations)
        .where(eq(conversations.contactId, id));
      const convIds = convRows.map((c) => c.id);

      const chatMsgs =
        convIds.length > 0
          ? await tx
              .select({
                id: messages.id,
                direction: messages.direction,
                senderType: messages.senderType,
                content: messages.content,
                createdAt: messages.createdAt,
              })
              .from(messages)
              .where(inArray(messages.conversationId, convIds))
              .orderBy(desc(messages.createdAt))
              .limit(safeLimit)
          : [];

      const bcLogs = await tx
        .select({
          id: broadcastLogs.id,
          campaignName: broadcastCampaigns.name,
          status: broadcastLogs.status,
          errorReason: broadcastLogs.errorReason,
          sentAt: broadcastLogs.sentAt,
          createdAt: broadcastLogs.createdAt,
        })
        .from(broadcastLogs)
        .leftJoin(broadcastCampaigns, eq(broadcastLogs.campaignId, broadcastCampaigns.id))
        .where(eq(broadcastLogs.contactId, id))
        .orderBy(desc(broadcastLogs.createdAt))
        .limit(safeLimit);

      const audits = await tx
        .select({
          id: auditLogs.id,
          action: auditLogs.action,
          actorEmail: auditLogs.actorEmail,
          metadata: auditLogs.metadata,
          createdAt: auditLogs.createdAt,
        })
        .from(auditLogs)
        .where(and(eq(auditLogs.targetType, 'contact'), eq(auditLogs.targetId, id)))
        .orderBy(desc(auditLogs.createdAt))
        .limit(safeLimit);

      return { chatMsgs, bcLogs, audits };
    });

    let notes: Array<typeof contactNotes.$inferSelect> = [];
    try {
      notes = await this.databaseService.runInTenantTransaction(tenantId, async (tx) =>
        tx
          .select()
          .from(contactNotes)
          .where(eq(contactNotes.contactId, id))
          .orderBy(desc(contactNotes.createdAt))
          .limit(safeLimit),
      );
    } catch (err) {
      if (!this.isMissingSchemaError(err)) throw err;
      notes = [];
    }

    const { chatMsgs, bcLogs, audits } = baseData;
    const items = [
        ...chatMsgs.map((m) => ({
          id: `msg:${m.id}`,
          type: 'chat' as const,
          timestamp: m.createdAt.toISOString(),
          title:
            m.direction === 'inbound'
              ? 'Pesan Masuk dari Pelanggan'
              : m.senderType === 'bot'
                ? 'Balasan Otomatis AI Bot'
                : 'Balasan Agen CS',
          description: (m.content || '(Media)').slice(0, 220),
          meta: { direction: m.direction, senderType: m.senderType },
        })),
        ...bcLogs.map((b) => ({
          id: `bc:${b.id}`,
          type: 'broadcast' as const,
          timestamp: (b.sentAt ?? b.createdAt).toISOString(),
          title: `Broadcast: ${b.campaignName || 'Kampanye'}`,
          description:
            b.status === 'failed'
              ? b.errorReason || 'Gagal terkirim'
              : `Status pengiriman: ${b.status}`,
          meta: { status: b.status },
        })),
        ...notes.map((n) => ({
          id: `note:${n.id}`,
          noteId: n.id,
          type: 'note' as const,
          timestamp: n.createdAt.toISOString(),
          title: `Catatan oleh ${n.authorName}`,
          description: n.content,
          meta: { authorName: n.authorName },
        })),
        ...audits.map((a) => ({
          id: `audit:${a.id}`,
          type: 'audit' as const,
          timestamp: a.createdAt.toISOString(),
          title: a.action.replace(/^contact\./, 'Aktivitas: ').replace(/_/g, ' '),
          description: a.actorEmail ? `Oleh ${a.actorEmail}` : 'Sistem otomatis',
          meta: (a.metadata ?? {}) as Record<string, unknown>,
        })),
      ]
        .sort((a, b) => Date.parse(b.timestamp) - Date.parse(a.timestamp))
        .slice(0, safeLimit);

      return { items };
  }

  @Post(':id/notes')
  async addNote(
    @Req() req: AuthenticatedRequest,
    @Param('id') id: string,
    @Body() dto: CreateContactNoteDto,
  ) {
    const content = dto.content.trim();
    if (!content) throw new BadRequestException('Isi catatan tidak boleh kosong.');

    const tenantId = req.tenantId!;
    return this.databaseService.runInTenantTransaction(tenantId, async (tx) => {
      const [existing] = await tx
        .select({ id: contacts.id })
        .from(contacts)
        .where(and(eq(contacts.id, id), isNull(contacts.deletedAt)))
        .limit(1);
      if (!existing) throw new NotFoundException('Kontak tidak ditemukan.');

      const authorName =
        (req.user as unknown as { fullName?: string })?.fullName ||
        req.user?.email ||
        'Agen';

      const [note] = await tx
        .insert(contactNotes)
        .values({
          tenantId,
          contactId: id,
          authorUserId: req.user?.sub ?? null,
          authorName,
          content,
        })
        .returning();

      await tx
        .update(contacts)
        .set({ lastActivityAt: new Date() })
        .where(eq(contacts.id, id));

      return note;
    });
  }

  @Delete(':id/notes/:noteId')
  async deleteNote(
    @Req() req: AuthenticatedRequest,
    @Param('id') id: string,
    @Param('noteId') noteId: string,
  ) {
    return this.databaseService.runInTenantTransaction(req.tenantId!, async (tx) => {
      await tx
        .delete(contactNotes)
        .where(and(eq(contactNotes.id, noteId), eq(contactNotes.contactId, id)));
      return { deleted: true, noteId };
    });
  }

  @Patch(':id')
  async update(
    @Req() req: AuthenticatedRequest,
    @Param('id') id: string,
    @Body() dto: UpdateContactDto,
  ) {
    const tenantId = req.tenantId!;

    return this.databaseService.runInTenantTransaction(tenantId, async (tx) => {
      const [existing] = await tx
        .select()
        .from(contacts)
        .where(and(eq(contacts.id, id), isNull(contacts.deletedAt)))
        .limit(1);
      if (!existing) {
        throw new NotFoundException('Kontak tidak ditemukan.');
      }

      const existingMeta = (existing.metadata ?? {}) as Record<string, unknown>;
      const nextPhone =
        dto.phone !== undefined && dto.phone.trim()
          ? this.normalizeIndoPhoneOrThrow(dto.phone)
          : existing.phone;
      const phoneChanged = nextPhone !== existing.phone;

      if (phoneChanged) {
        const [conflict] = await tx
          .select({ id: contacts.id, name: contacts.name, phone: contacts.phone })
          .from(contacts)
          .where(and(eq(contacts.phone, nextPhone), ne(contacts.id, id), isNull(contacts.deletedAt)))
          .limit(1);
        if (conflict) {
          throw new ConflictException(
            `Nomor +${nextPhone} sudah digunakan oleh kontak "${conflict.name || conflict.phone}". Gunakan fitur Gabungkan Duplikat jika ini orang yang sama.`,
          );
        }
      }

      const nextName = dto.name !== undefined ? dto.name : existing.name;
      const nextCustomerType =
        dto.customerType ??
        (existingMeta.customerType as 'institution' | 'person' | undefined) ??
        this.detectCustomerType(nextName);

      const existingCustom = (existingMeta.customFields as Record<string, unknown> | undefined) ?? {};
      const nextCustom: Record<string, unknown> = { ...existingCustom };
      if (dto.customFields && typeof dto.customFields === 'object') {
        for (const [k, v] of Object.entries(dto.customFields)) {
          if (v === null || v === undefined || String(v).trim() === '') {
            delete nextCustom[k];
          } else {
            nextCustom[k] = typeof v === 'boolean' || typeof v === 'number' ? v : String(v).trim();
          }
        }
      }

      const nextMeta: Record<string, unknown> = {
        ...existingMeta,
        customerType: nextCustomerType,
        ...(dto.address !== undefined ? { address: dto.address.trim() || null } : {}),
        ...(dto.region !== undefined ? { region: dto.region.trim() || null } : {}),
        ...(Object.keys(nextCustom).length > 0 ? { customFields: nextCustom } : {}),
      };
      if (Object.keys(nextCustom).length === 0) {
        delete nextMeta.customFields;
      }
      if (phoneChanged) {
        delete nextMeta.waCheck;
      }

      const nextActive = dto.isActive !== undefined ? dto.isActive : existing.isActive;
      const nextInactiveReason =
        nextActive === true
          ? null
          : dto.inactiveReason !== undefined
            ? dto.inactiveReason
            : existing.inactiveReason ?? 'Dinonaktifkan manual oleh admin';

      const nextTags =
        dto.tags !== undefined
          ? Array.from(new Set(dto.tags.map((t) => t.trim()).filter(Boolean)))
          : existing.tags;

      const optInChanged =
        dto.optInBroadcast !== undefined && dto.optInBroadcast !== existing.optInBroadcast;

      const [updated] = await tx
        .update(contacts)
        .set({
          phone: nextPhone,
          name: nextName,
          email: dto.email !== undefined ? dto.email : existing.email,
          tags: nextTags,
          optInBroadcast:
            dto.optInBroadcast !== undefined ? dto.optInBroadcast : existing.optInBroadcast,
          ...(optInChanged
            ? dto.optInBroadcast
              ? { optOutAt: null, optOutReason: null, optOutSource: null }
              : {
                  optOutAt: new Date(),
                  optOutReason: dto.optOutReason?.trim() || 'Dihentikan manual oleh admin',
                  optOutSource: 'manual',
                }
            : {}),
          isActive: nextActive,
          inactiveReason: nextInactiveReason,
          consecutiveFailCount:
            nextActive && !existing.isActive ? 0 : existing.consecutiveFailCount,
          metadata: nextMeta,
          updatedAt: new Date(),
        })
        .where(eq(contacts.id, id))
        .returning();

      const groupTags = nextTags.filter((t) => !t.startsWith('offer:'));
      if (groupTags.length > 0) {
        await tx
          .insert(contactGroups)
          .values(groupTags.map((name) => ({ tenantId, name })))
          .onConflictDoNothing();
      }

      await this.auditLogService.log(tx, {
        tenantId,
        actorUserId: req.user?.sub,
        actorEmail: req.user?.email,
        action:
          dto.isActive !== undefined && dto.isActive !== existing.isActive
            ? nextActive
              ? 'contact.activated'
              : 'contact.deactivated'
            : optInChanged
              ? dto.optInBroadcast
                ? 'contact.opt_in'
                : 'contact.opt_out'
              : 'contact.updated',
        targetType: 'contact',
        targetId: id,
        metadata: {
          phoneChanged,
          isActive: nextActive,
          inactiveReason: nextInactiveReason,
        },
      });

      return { updated, prevTags: existing.tags ?? [], nextTags, optInChanged, nextOptIn: updated.optInBroadcast };
    }).then(({ updated, prevTags, nextTags, optInChanged, nextOptIn }) => {
      if (this.workflowEngine && optInChanged && nextOptIn === false) {
        void this.workflowEngine
          .handleExitEvent({
            tenantId,
            contactId: updated.id,
            eventType: 'opt_out',
          })
          .catch(() => undefined);
      }
      if (this.workflowEngine && dto.tags !== undefined) {
        const addedTags = nextTags.filter((t) => !prevTags.includes(t));
        const removedTags = prevTags.filter((t) => !nextTags.includes(t));
        for (const t of addedTags) {
          void this.workflowEngine
            .handleExitEvent({
              tenantId,
              contactId: updated.id,
              eventType: 'tag_added',
              tag: t,
            })
            .catch(() => undefined);
          void this.workflowEngine.emitEvent({
            tenantId,
            triggerType: 'tag_added',
            contactId: updated.id,
            phone: updated.phone,
            contactName: updated.name,
            tag: t,
          });
        }
        for (const t of removedTags) {
          void this.workflowEngine.emitEvent({
            tenantId,
            triggerType: 'tag_removed',
            contactId: updated.id,
            phone: updated.phone,
            contactName: updated.name,
            tag: t,
          });
        }
      }
      return updated;
    });
  }

  @Post(':id/toggle-opt-in')
  async toggleOptIn(@Req() req: AuthenticatedRequest, @Param('id') id: string) {
    const tenantId = req.tenantId!;

    const runToggle = async (legacyOnly: boolean) =>
      this.databaseService.runInTenantTransaction(tenantId, async (tx) => {
        const [existing] = await (
          legacyOnly ? tx.select(this.getLegacyContactColumns()) : tx.select()
        )
          .from(contacts)
          .where(and(eq(contacts.id, id), isNull(contacts.deletedAt)))
          .limit(1);
        if (!existing) {
          throw new NotFoundException('Kontak tidak ditemukan.');
        }

        const nextOptIn = !existing.optInBroadcast;
        const updateQuery = tx
          .update(contacts)
          .set(
            legacyOnly
              ? { optInBroadcast: nextOptIn, updatedAt: new Date() }
              : {
                  optInBroadcast: nextOptIn,
                  optOutAt: nextOptIn ? null : new Date(),
                  optOutReason: nextOptIn ? null : 'Dihentikan manual oleh admin',
                  optOutSource: nextOptIn ? null : 'manual',
                  updatedAt: new Date(),
                },
          )
          .where(eq(contacts.id, id));

        const [updated] = legacyOnly
          ? await updateQuery.returning(this.getLegacyContactColumns())
          : await updateQuery.returning();

        await this.auditLogService.log(tx, {
          tenantId,
          actorUserId: req.user?.sub,
          actorEmail: req.user?.email,
          action: nextOptIn ? 'contact.opt_in' : 'contact.opt_out',
          targetType: 'contact',
          targetId: id,
          metadata: { phone: existing.phone, source: 'manual' },
        });

        return updated;
      });

    let updated: Awaited<ReturnType<typeof runToggle>>;
    try {
      updated = await runToggle(false);
    } catch (err) {
      if (this.isMissingSchemaError(err)) {
        updated = await runToggle(true);
      } else {
        throw err;
      }
    }
    if (this.workflowEngine && updated && updated.optInBroadcast === false) {
      void this.workflowEngine
        .handleExitEvent({
          tenantId,
          contactId: updated.id,
          eventType: 'opt_out',
        })
        .catch(() => undefined);
    }
    return updated;
  }

  @Delete(':id')
  @Roles('owner', 'admin', 'supervisor')
  async remove(@Req() req: AuthenticatedRequest, @Param('id') id: string) {
    const tenantId = req.tenantId!;
    return this.databaseService.runInTenantTransaction(tenantId, async (tx) => {
      const [existing] = await tx
        .select({ id: contacts.id, phone: contacts.phone, name: contacts.name })
        .from(contacts)
        .where(and(eq(contacts.id, id), isNull(contacts.deletedAt)))
        .limit(1);
      if (!existing) {
        throw new NotFoundException('Kontak tidak ditemukan.');
      }

      await tx
        .update(contacts)
        .set({
          deletedAt: new Date(),
          deletedBy: req.user?.sub ?? null,
          isActive: false,
          updatedAt: new Date(),
        })
        .where(eq(contacts.id, id));

      await this.auditLogService.log(tx, {
        tenantId,
        actorUserId: req.user?.sub,
        actorEmail: req.user?.email,
        action: 'contact.deleted',
        targetType: 'contact',
        targetId: id,
        metadata: { phone: existing.phone, name: existing.name },
      });

      return { deleted: true, id };
    });
  }
}
