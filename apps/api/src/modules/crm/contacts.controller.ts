import {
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
import { IsArray, IsBoolean, IsEmail, IsOptional, IsString } from 'class-validator';
import { desc, eq, ilike, or, sql } from 'drizzle-orm';
import { DatabaseService } from '../../database/database.service';
import { contacts, waChannels } from '../../database/schema';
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
}

class UpdateContactDto {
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
}

class ImportCsvDto {
  @IsString()
  csvContent!: string;
}

@Controller('contacts')
@UseGuards(JwtAuthGuard)
export class ContactsController {
  constructor(
    private readonly databaseService: DatabaseService,
    private readonly evolutionClient: EvolutionApiClient,
  ) {}

  @Get()
  async list(
    @Req() req: AuthenticatedRequest,
    @Query('search') search?: string,
    @Query('tag') tag?: string,
  ) {
    const tenantId = req.tenantId!;

    return this.databaseService.runInTenantTransaction(tenantId, async (tx) => {
      let rows = await tx.select().from(contacts).orderBy(desc(contacts.updatedAt));

      if (search && search.trim().length > 0) {
        const q = search.trim().toLowerCase();
        rows = rows.filter(
          (r) =>
            r.phone.toLowerCase().includes(q) ||
            (r.name ?? '').toLowerCase().includes(q) ||
            (r.email ?? '').toLowerCase().includes(q),
        );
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
    const cleanPhone = dto.phone.replace(/[^0-9]/g, '');

    return this.databaseService.runInTenantTransaction(tenantId, async (tx) => {
      const [row] = await tx
        .insert(contacts)
        .values({
          tenantId,
          phone: cleanPhone,
          name: dto.name ?? null,
          email: dto.email ?? null,
          tags: dto.tags ?? [],
          optInBroadcast: dto.optInBroadcast ?? true,
        })
        .onConflictDoUpdate({
          target: [contacts.tenantId, contacts.phone],
          set: {
            name: dto.name ?? undefined,
            email: dto.email ?? undefined,
            tags: dto.tags ?? undefined,
            updatedAt: new Date(),
          },
        })
        .returning();
      return row;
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
      const [existing] = await tx.select().from(contacts).where(eq(contacts.id, id)).limit(1);
      if (!existing) {
        throw new NotFoundException('Kontak tidak ditemukan.');
      }

      const [updated] = await tx
        .update(contacts)
        .set({
          name: dto.name !== undefined ? dto.name : existing.name,
          email: dto.email !== undefined ? dto.email : existing.email,
          tags: dto.tags !== undefined ? dto.tags : existing.tags,
          optInBroadcast:
            dto.optInBroadcast !== undefined ? dto.optInBroadcast : existing.optInBroadcast,
          updatedAt: new Date(),
        })
        .where(eq(contacts.id, id))
        .returning();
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
    const lines = dto.csvContent
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);

    const parsedRows: Array<{ phone: string; name?: string; email?: string; tags: string[] }> = [];
    for (let i = 0; i < lines.length; i++) {
      const cols = lines[i].split(',').map((c) => c.trim());
      if (i === 0 && cols[0].toLowerCase() === 'phone') continue;
      const phone = cols[0].replace(/[^0-9]/g, '');
      if (!phone) continue;
      parsedRows.push({
        phone,
        name: cols[1] || undefined,
        email: cols[2] || undefined,
        tags: cols[3] ? cols[3].split(';').map((t) => t.trim()).filter(Boolean) : [],
      });
    }

    let imported = 0;
    await this.databaseService.runInTenantTransaction(tenantId, async (tx) => {
      for (const item of parsedRows) {
        await tx
          .insert(contacts)
          .values({
            tenantId,
            phone: item.phone,
            name: item.name ?? null,
            email: item.email ?? null,
            tags: item.tags,
            optInBroadcast: true,
          })
          .onConflictDoUpdate({
            target: [contacts.tenantId, contacts.phone],
            set: {
              name: item.name ?? sql`contacts.name`,
              email: item.email ?? sql`contacts.email`,
              updatedAt: new Date(),
            },
          });
        imported++;
      }
    });

    // Keep unused imports clean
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

  @Delete('groups/:name')
  async deleteGroup(@Req() req: AuthenticatedRequest, @Param('name') name: string) {
    const target = decodeURIComponent(name).trim();
    return this.databaseService.runInTenantTransaction(req.tenantId!, async (tx) => {
      const rows = await tx.select().from(contacts);
      let updated = 0;
      for (const c of rows) {
        if (c.tags.includes(target)) {
          const nextTags = c.tags.filter((t) => t !== target);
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

  @Delete(':id')
  async remove(@Req() req: AuthenticatedRequest, @Param('id') id: string) {
    return this.databaseService.runInTenantTransaction(req.tenantId!, async (tx) => {
      const deleted = await tx
        .delete(contacts)
        .where(eq(contacts.id, id))
        .returning({ id: contacts.id });
      if (deleted.length === 0) {
        throw new NotFoundException('Kontak tidak ditemukan.');
      }
      return { deleted: true, id };
    });
  }
}
