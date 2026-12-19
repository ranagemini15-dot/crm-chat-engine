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
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import { IsArray, IsBoolean, IsEmail, IsIn, IsOptional, IsString } from 'class-validator';
import { and, asc, desc, eq, ilike, inArray, isNull, or, sql } from 'drizzle-orm';
import { AuditLogService } from '../../database/audit-log.service';
import { DatabaseService } from '../../database/database.service';
import { contactGroups, contacts, tenants, waChannels } from '../../database/schema';
import { SysproErpClientService } from '../ai-advisor/syspro-erp-client.service';
import { type AuthenticatedRequest, JwtAuthGuard } from '../auth/jwt-auth.guard';
import { EvolutionApiClient } from '../messaging/clients/evolution-api.client';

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
  @IsIn(['institution', 'person'])
  customerType?: 'institution' | 'person';

  @IsOptional()
  @IsString()
  address?: string;

  @IsOptional()
  @IsString()
  region?: string;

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
  @IsArray()
  rows?: Array<{
    phone: string;
    name?: string;
    email?: string;
    tags?: string[];
  }>;
}

class BulkGroupDto {
  @IsArray()
  contactIds!: string[];

  @IsString()
  groupName!: string;

  @IsOptional()
  @IsString()
  mode?: 'add' | 'replace';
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

@Controller('contacts')
@UseGuards(JwtAuthGuard)
export class ContactsController {
  constructor(
    private readonly databaseService: DatabaseService,
    private readonly auditLogService: AuditLogService,
    private readonly evolutionClient: EvolutionApiClient,
    private readonly sysproClient: SysproErpClientService,
  ) {}

  private normalizeIndoPhone(raw: string): string {
    const digits = raw.replace(/[^0-9]/g, '');
    if (digits.startsWith('0')) return `62${digits.slice(1)}`;
    return digits;
  }

  private detectCustomerType(name?: string | null): 'institution' | 'person' {
    if (!name) return 'person';
    const instRegex =
      /\b(cv|pt|ud|fa|tb|pd|koperasi|yayasan|toko|agen|reseller|distributor|firma|klinik|sekolah|pondok|pesantren|masjid|lembaga|perkumpulan|grup|group|corp|inc|ltd)\b/i;
    return instRegex.test(name) ? 'institution' : 'person';
  }

  @Get()
  async list(
    @Req() req: AuthenticatedRequest,
    @Query('search') search?: string,
    @Query('tag') tag?: string,
    @Query('active') active?: string,
  ) {
    const tenantId = req.tenantId!;

    return this.databaseService.runInTenantTransaction(tenantId, async (tx) => {
      let rows = await tx
        .select()
        .from(contacts)
        .where(isNull(contacts.deletedAt))
        .orderBy(desc(contacts.updatedAt));

      if (active === 'true') {
        rows = rows.filter((r) => r.isActive);
      } else if (active === 'false') {
        rows = rows.filter((r) => !r.isActive);
      }

      if (search && search.trim().length > 0) {
        const terms = search
          .split(';')
          .map((t) => t.trim().toLowerCase())
          .filter(Boolean);
        if (terms.length > 0) {
          rows = rows.filter((r) => {
            const haystack = [
              r.phone,
              r.name ?? '',
              r.email ?? '',
              r.erpPartnerCode ?? '',
              ...r.tags,
            ]
              .join(' ')
              .toLowerCase();
            return terms.some((term) => haystack.includes(term));
          });
        }
      }

      if (tag && tag.trim().length > 0) {
        rows = rows.filter((r) => r.tags.includes(tag.trim()));
      }

      return rows;
    });
  }

  @Post()
  async create(@Req() req: AuthenticatedRequest, @Body() dto: CreateContactDto) {
    const tenantId = req.tenantId!;
    const cleanPhone = this.normalizeIndoPhone(dto.phone);
    const resolvedType = dto.customerType ?? this.detectCustomerType(dto.name);
    const cleanTags = Array.from(new Set((dto.tags ?? []).map((t) => t.trim()).filter(Boolean)));

    return this.databaseService.runInTenantTransaction(tenantId, async (tx) => {
      const [row] = await tx
        .insert(contacts)
        .values({
          tenantId,
          phone: cleanPhone,
          name: dto.name ?? null,
          email: dto.email ?? null,
          tags: cleanTags,
          optInBroadcast: dto.optInBroadcast ?? true,
          isActive: true,
          metadata: {
            customerType: resolvedType,
            ...(dto.address?.trim() ? { address: dto.address.trim() } : {}),
            ...(dto.region?.trim() ? { region: dto.region.trim() } : {}),
          },
        })
        .onConflictDoUpdate({
          target: [contacts.tenantId, contacts.phone],
          set: {
            name: dto.name ?? undefined,
            email: dto.email ?? undefined,
            tags: cleanTags.length > 0 ? cleanTags : undefined,
            isActive: true,
            inactiveReason: null,
            deletedAt: null,
            deletedBy: null,
            updatedAt: new Date(),
          },
        })
        .returning();

      for (const t of cleanTags) {
        if (!t.startsWith('offer:')) {
          await tx
            .insert(contactGroups)
            .values({ tenantId, name: t })
            .onConflictDoNothing();
        }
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
    });
  }

  @Get('sync-webhook')
  async getSyncWebhook(@Req() req: AuthenticatedRequest) {
    const [tenant] = await this.databaseService.db
      .select({ quotas: tenants.quotas })
      .from(tenants)
      .where(eq(tenants.id, req.tenantId!))
      .limit(1);
    const q = (tenant?.quotas as unknown as Record<string, unknown>) ?? {};
    return {
      webhookUrl: typeof q.contactSyncWebhookUrl === 'string' ? q.contactSyncWebhookUrl : '',
      webhookSecret:
        typeof q.contactSyncWebhookSecret === 'string' ? q.contactSyncWebhookSecret : '',
      autoSync: Boolean(q.contactAutoSync),
    };
  }

  @Patch('sync-webhook')
  async updateSyncWebhook(
    @Req() req: AuthenticatedRequest,
    @Body() dto: UpdateContactWebhookDto,
  ) {
    const [tenant] = await this.databaseService.db
      .select({ quotas: tenants.quotas })
      .from(tenants)
      .where(eq(tenants.id, req.tenantId!))
      .limit(1);
    const existing = (tenant?.quotas as unknown as Record<string, unknown>) ?? {};
    const nextQuotas = {
      ...existing,
      ...(dto.webhookUrl !== undefined
        ? { contactSyncWebhookUrl: dto.webhookUrl.trim() }
        : {}),
      ...(dto.webhookSecret !== undefined
        ? { contactSyncWebhookSecret: dto.webhookSecret.trim() }
        : {}),
      ...(dto.autoSync !== undefined ? { contactAutoSync: dto.autoSync } : {}),
    } as typeof tenants.$inferInsert.quotas;

    await this.databaseService.db
      .update(tenants)
      .set({ quotas: nextQuotas, updatedAt: new Date() })
      .where(eq(tenants.id, req.tenantId!));

    return { ok: true };
  }

  @Get('groups')
  async listGroups(@Req() req: AuthenticatedRequest) {
    const tenantId = req.tenantId!;
    return this.databaseService.runInTenantTransaction(tenantId, async (tx) => {
      const activeContacts = await tx
        .select({ id: contacts.id, tags: contacts.tags })
        .from(contacts)
        .where(isNull(contacts.deletedAt));

      let groups = await tx
        .select()
        .from(contactGroups)
        .where(isNull(contactGroups.deletedAt))
        .orderBy(asc(contactGroups.name));

      const existingNames = new Set(groups.map((g) => g.name.toLowerCase()));
      const tagCounts = new Map<string, number>();

      for (const c of activeContacts) {
        for (const t of c.tags) {
          const clean = t.trim();
          if (!clean || clean.startsWith('offer:')) continue;
          tagCounts.set(clean, (tagCounts.get(clean) ?? 0) + 1);
          if (!existingNames.has(clean.toLowerCase())) {
            existingNames.add(clean.toLowerCase());
            await tx
              .insert(contactGroups)
              .values({ tenantId, name: clean })
              .onConflictDoNothing();
          }
        }
      }

      groups = await tx
        .select()
        .from(contactGroups)
        .where(isNull(contactGroups.deletedAt))
        .orderBy(asc(contactGroups.name));

      return groups.map((g) => ({
        ...g,
        memberCount: tagCounts.get(g.name) ?? 0,
      }));
    });
  }

  @Post('groups')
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
        .where(and(isNull(contactGroups.deletedAt), sql`lower(${contactGroups.name}) = ${name.toLowerCase()}`))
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

  @Patch('groups/:id')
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
        const rows = await tx.select().from(contacts).where(isNull(contacts.deletedAt));
        for (const c of rows) {
          if (c.tags.includes(existing.name)) {
            const nextTags = Array.from(
              new Set(c.tags.map((t) => (t === existing.name ? nextName : t))),
            );
            await tx
              .update(contacts)
              .set({ tags: nextTags, updatedAt: new Date() })
              .where(eq(contacts.id, c.id));
            contactsUpdated++;
          }
        }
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
  async updateGroupMembers(
    @Req() req: AuthenticatedRequest,
    @Param('id') id: string,
    @Body() dto: GroupMembersDto,
  ) {
    const tenantId = req.tenantId!;
    if (!dto.contactIds?.length) return { updated: 0 };

    return this.databaseService.runInTenantTransaction(tenantId, async (tx) => {
      const [group] = await tx
        .select()
        .from(contactGroups)
        .where(and(eq(contactGroups.id, id), isNull(contactGroups.deletedAt)))
        .limit(1);
      if (!group) {
        throw new NotFoundException('Grup kontak tidak ditemukan.');
      }

      const rows = await tx
        .select({ id: contacts.id, tags: contacts.tags })
        .from(contacts)
        .where(and(inArray(contacts.id, dto.contactIds), isNull(contacts.deletedAt)));

      let updated = 0;
      for (const row of rows) {
        let nextTags: string[];
        if (dto.action === 'remove') {
          nextTags = row.tags.filter((t) => t !== group.name);
        } else if (dto.action === 'copy') {
          nextTags = Array.from(new Set([...row.tags, group.name]));
        } else {
          // move: keep system offer:* tags, replace group tags with target group
          const systemTags = row.tags.filter((t) => t.startsWith('offer:'));
          nextTags = Array.from(new Set([...systemTags, group.name]));
        }

        await tx
          .update(contacts)
          .set({ tags: nextTags, updatedAt: new Date() })
          .where(eq(contacts.id, row.id));
        updated++;
      }

      await this.auditLogService.log(tx, {
        tenantId,
        actorUserId: req.user?.sub,
        actorEmail: req.user?.email,
        action: `contact_group.members_${dto.action}`,
        targetType: 'contact_group',
        targetId: id,
        metadata: { groupName: group.name, count: updated },
      });

      return { updated, groupName: group.name };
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
          ? this.normalizeIndoPhone(dto.phone)
          : existing.phone;
      const phoneChanged = nextPhone !== existing.phone;
      const nextName = dto.name !== undefined ? dto.name : existing.name;
      const nextCustomerType =
        dto.customerType ??
        (existingMeta.customerType as 'institution' | 'person' | undefined) ??
        this.detectCustomerType(nextName);

      const nextMeta: Record<string, unknown> = {
        ...existingMeta,
        customerType: nextCustomerType,
        ...(dto.address !== undefined ? { address: dto.address.trim() || null } : {}),
        ...(dto.region !== undefined ? { region: dto.region.trim() || null } : {}),
      };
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

      const [updated] = await tx
        .update(contacts)
        .set({
          phone: nextPhone,
          name: nextName,
          email: dto.email !== undefined ? dto.email : existing.email,
          tags: nextTags,
          optInBroadcast:
            dto.optInBroadcast !== undefined ? dto.optInBroadcast : existing.optInBroadcast,
          isActive: nextActive,
          inactiveReason: nextInactiveReason,
          consecutiveFailCount: nextActive && !existing.isActive ? 0 : existing.consecutiveFailCount,
          metadata: nextMeta,
          updatedAt: new Date(),
        })
        .where(eq(contacts.id, id))
        .returning();

      for (const t of nextTags) {
        if (!t.startsWith('offer:')) {
          await tx.insert(contactGroups).values({ tenantId, name: t }).onConflictDoNothing();
        }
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
            : 'contact.updated',
        targetType: 'contact',
        targetId: id,
        metadata: {
          phoneChanged,
          isActive: nextActive,
          inactiveReason: nextInactiveReason,
        },
      });

      return updated;
    });
  }

  @Post(':id/toggle-opt-in')
  async toggleOptIn(@Req() req: AuthenticatedRequest, @Param('id') id: string) {
    const tenantId = req.tenantId!;

    return this.databaseService.runInTenantTransaction(tenantId, async (tx) => {
      const [existing] = await tx.select().from(contacts).where(eq(contacts.id, id)).limit(1);
      if (!existing) {
        throw new NotFoundException('Kontak tidak ditemukan.');
      }

      const [updated] = await tx
        .update(contacts)
        .set({ optInBroadcast: !existing.optInBroadcast, updatedAt: new Date() })
        .where(eq(contacts.id, id))
        .returning();
      return updated;
    });
  }

  @Post('import-csv')
  async importCsv(@Req() req: AuthenticatedRequest, @Body() dto: ImportCsvDto) {
    const tenantId = req.tenantId!;
    const targetGroup = dto.targetGroup?.trim() || '';
    const parsedRows: Array<{ phone: string; name?: string; email?: string; tags: string[] }> = [];

    if (Array.isArray(dto.rows) && dto.rows.length > 0) {
      for (const r of dto.rows) {
        const phone = String(r.phone ?? '').replace(/[^0-9]/g, '');
        if (!phone || phone.length < 7) continue;
        const baseTags = Array.isArray(r.tags) ? r.tags.map((t) => String(t).trim()).filter(Boolean) : [];
        const mergedTags = targetGroup
          ? Array.from(new Set([...baseTags, targetGroup]))
          : Array.from(new Set(baseTags));
        parsedRows.push({
          phone,
          name: r.name?.trim() || undefined,
          email: r.email?.trim() || undefined,
          tags: mergedTags,
        });
      }
    } else if (dto.csvContent) {
      const lines = dto.csvContent
        .split(/\r?\n/)
        .map((l) => l.trim())
        .filter(Boolean);

      for (let i = 0; i < lines.length; i++) {
        const cols = lines[i].split(/[,;\t]/).map((c) => c.trim().replace(/^"|"$/g, ''));
        if (i === 0 && /^(phone|telepon|no_hp|nomor|hp|wa)$/i.test(cols[0] ?? '')) continue;
        const phone = (cols[0] ?? '').replace(/[^0-9]/g, '');
        if (!phone || phone.length < 7) continue;
        const baseTags = cols[3]
          ? cols[3].split(/[;|]/).map((t) => t.trim()).filter(Boolean)
          : [];
        const mergedTags = targetGroup
          ? Array.from(new Set([...baseTags, targetGroup]))
          : Array.from(new Set(baseTags));
        parsedRows.push({
          phone,
          name: cols[1] || undefined,
          email: cols[2] || undefined,
          tags: mergedTags,
        });
      }
    }

    let imported = 0;
    const savedContacts: Array<{ phone: string; name: string | null; email: string | null; tags: string[] }> = [];
    await this.databaseService.runInTenantTransaction(tenantId, async (tx) => {
      for (const item of parsedRows) {
        const [existing] = await tx
          .select({ id: contacts.id, tags: contacts.tags })
          .from(contacts)
          .where(eq(contacts.phone, item.phone))
          .limit(1);

        if (existing) {
          const combinedTags = Array.from(new Set([...(existing.tags ?? []), ...item.tags]));
          const [upd] = await tx
            .update(contacts)
            .set({
              name: item.name ?? sql`contacts.name`,
              email: item.email ?? sql`contacts.email`,
              tags: combinedTags,
              updatedAt: new Date(),
            })
            .where(eq(contacts.id, existing.id))
            .returning({
              phone: contacts.phone,
              name: contacts.name,
              email: contacts.email,
              tags: contacts.tags,
            });
          if (upd) savedContacts.push(upd);
        } else {
          const [ins] = await tx
            .insert(contacts)
            .values({
              tenantId,
              phone: item.phone,
              name: item.name ?? null,
              email: item.email ?? null,
              tags: item.tags,
              optInBroadcast: true,
            })
            .returning({
              phone: contacts.phone,
              name: contacts.name,
              email: contacts.email,
              tags: contacts.tags,
            });
          if (ins) savedContacts.push(ins);
        }
        imported++;
      }
    });

    if (savedContacts.length > 0) {
      void this.dispatchContactWebhookAsync(tenantId, 'contacts.imported', savedContacts);
    }

    void ilike;
    void or;

    return { imported };
  }

  @Post('sync-wa')
  async syncFromWhatsApp(@Req() req: AuthenticatedRequest) {
    const tenantId = req.tenantId!;
    const channels = await this.databaseService.runInTenantTransaction(tenantId, async (tx) => {
      return tx
        .select({
          id: waChannels.id,
          instanceName: waChannels.instanceName,
          engineType: waChannels.engineType,
          status: waChannels.status,
        })
        .from(waChannels);
    });

    const baileysChannels = channels.filter((c) => c.engineType === 'WHATSAPP_BAILEYS');
    let totalChecked = 0;
    let syncedCount = 0;

    for (const ch of baileysChannels) {
      const waList = await this.evolutionClient.fetchContacts(ch.instanceName);
      totalChecked += waList.length;

      await this.databaseService.runInTenantTransaction(tenantId, async (tx) => {
        for (const item of waList) {
          const jid = item.remoteJid || item.id || '';
          if (!jid.endsWith('@s.whatsapp.net')) continue;
          const phone = jid.replace(/@s\.whatsapp\.net$/, '').replace(/[^0-9]/g, '');
          if (!phone || phone.length < 8) continue;

          await tx
            .insert(contacts)
            .values({
              tenantId,
              phone,
              name: item.pushName?.trim() || null,
              tags: [],
              optInBroadcast: true,
            })
            .onConflictDoUpdate({
              target: [contacts.tenantId, contacts.phone],
              set: {
                name: item.pushName?.trim() || sql`contacts.name`,
                updatedAt: new Date(),
              },
            });
          syncedCount++;
        }
      });
    }

    return { syncedCount, totalChecked, instancesChecked: baileysChannels.length };
  }

  @Post('groups/rename')
  async renameGroup(
    @Req() req: AuthenticatedRequest,
    @Body() body: { oldName: string; newName: string },
  ) {
    const oldName = body.oldName.trim();
    const newName = body.newName.trim();
    if (!oldName || !newName) return { updated: 0 };

    return this.databaseService.runInTenantTransaction(req.tenantId!, async (tx) => {
      const rows = await tx.select().from(contacts);
      let updated = 0;
      for (const c of rows) {
        if (c.tags.includes(oldName)) {
          const nextTags = Array.from(
            new Set(c.tags.map((t) => (t === oldName ? newName : t))),
          );
          await tx
            .update(contacts)
            .set({ tags: nextTags, updatedAt: new Date() })
            .where(eq(contacts.id, c.id));
          updated++;
        }
      }
      return { updated };
    });
  }

  @Delete('groups/:identifier')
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
            isUuid ? eq(contactGroups.id, decoded) : sql`lower(${contactGroups.name}) = ${decoded.toLowerCase()}`,
          ),
        )
        .limit(1);

      const targetName = group ? group.name : decoded;

      if (group) {
        // Re-parent child groups to the deleted group's parent so hierarchy stays intact
        await tx
          .update(contactGroups)
          .set({ parentId: group.parentId, updatedAt: new Date() })
          .where(and(eq(contactGroups.parentId, group.id), isNull(contactGroups.deletedAt)));

        // Soft delete the group
        await tx
          .update(contactGroups)
          .set({
            deletedAt: new Date(),
            deletedBy: req.user?.sub ?? null,
            updatedAt: new Date(),
          })
          .where(eq(contactGroups.id, group.id));
      }

      // Release contacts from this group (do NOT delete the contacts!)
      const rows = await tx.select().from(contacts).where(isNull(contacts.deletedAt));
      let updated = 0;
      for (const c of rows) {
        if (c.tags.includes(targetName)) {
          const nextTags = c.tags.filter((t) => t !== targetName);
          await tx
            .update(contacts)
            .set({ tags: nextTags, updatedAt: new Date() })
            .where(eq(contacts.id, c.id));
          updated++;
        }
      }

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

  @Post('bulk-group')
  async bulkGroup(@Req() req: AuthenticatedRequest, @Body() dto: BulkGroupDto) {
    const groupName = dto.groupName.trim();
    if (!groupName || !dto.contactIds?.length) return { updated: 0 };

    return this.databaseService.runInTenantTransaction(req.tenantId!, async (tx) => {
      const rows = await tx
        .select({ id: contacts.id, tags: contacts.tags })
        .from(contacts)
        .where(inArray(contacts.id, dto.contactIds));

      let updated = 0;
      for (const row of rows) {
        const nextTags =
          dto.mode === 'replace'
            ? [groupName]
            : Array.from(new Set([...(row.tags ?? []), groupName]));
        await tx
          .update(contacts)
          .set({ tags: nextTags, updatedAt: new Date() })
          .where(eq(contacts.id, row.id));
        updated++;
      }
      return { updated, groupName };
    });
  }

  @Post('sync-webhook/push')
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
    const webhookSecret =
      typeof q.contactSyncWebhookSecret === 'string' ? q.contactSyncWebhookSecret.trim() : '';

    if (!webhookUrl) {
      return {
        ok: false,
        pushedCount: 0,
        message: 'URL Webhook aplikasi utama (Syspro/ERP) belum diisi.',
      };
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
          .where(inArray(contacts.id, body.contactIds));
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
        .limit(500);
    });

    const filtered =
      body.group && body.group !== 'ALL'
        ? list.filter((c) => c.tags.includes(body.group!))
        : list;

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
          total: filtered.length,
          contacts: filtered,
        }),
        signal: AbortSignal.timeout(10000),
      });

      return {
        ok: res.ok,
        statusCode: res.status,
        pushedCount: filtered.length,
        message: res.ok
          ? `${filtered.length} kontak berhasil disinkronkan ke aplikasi utama.`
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
      const secret =
        typeof q.contactSyncWebhookSecret === 'string' ? q.contactSyncWebhookSecret.trim() : '';
      await fetch(q.contactSyncWebhookUrl.trim(), {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(secret
            ? { 'X-Webhook-Secret': secret, Authorization: `Bearer ${secret}` }
            : {}),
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
        ? tx.select().from(contacts).where(inArray(contacts.id, body.contactIds))
        : tx.select().from(contacts).orderBy(desc(contacts.updatedAt)).limit(100),
    );

    const isFormatValid = (phone: string) => /^[1-9]\d{8,14}$/.test(phone.replace(/[^0-9]/g, ''));
    const validNumbers = Array.from(
      new Set(
        targetContacts
          .map((c) => c.phone.replace(/[^0-9]/g, ''))
          .filter((p) => isFormatValid(p)),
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
        const clean = item.number.replace(/[^0-9]/g, '');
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
        const clean = c.phone.replace(/[^0-9]/g, '');
        const validFormat = isFormatValid(clean);
        const waInfo = waResultByNumber.get(clean);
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

    const normalizePhone = (raw?: string): string => {
      const digits = (raw ?? '').replace(/[^0-9]/g, '');
      if (digits.length < 8) return '';
      if (digits.startsWith('0')) return `62${digits.slice(1)}`;
      return digits;
    };

    let createdCount = 0;
    let updatedCount = 0;
    let skippedNoPhone = 0;

    await this.databaseService.runInTenantTransaction(tenantId, async (tx) => {
      for (const p of fetched.partners) {
        const phone = normalizePhone(p.mobile_phone) || normalizePhone(p.phone);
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
              },
              updatedAt: new Date(),
            })
            .where(eq(contacts.id, existing.id));
          updatedCount += 1;
        } else {
          await tx.insert(contacts).values({
            tenantId,
            phone,
            name: p.name,
            email: p.email || null,
            tags: groupTag ? [groupTag] : [],
            optInBroadcast: true,
            erpPartnerId: p.partner_id,
            erpPartnerCode: p.partner_code,
            erpSalesPersonCode: p.sales_person_code || null,
            metadata: { syspro: sysproMeta },
          });
          createdCount += 1;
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

  @Delete(':id')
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
