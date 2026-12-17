import {
  Body,
  Controller,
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
import { contacts } from '../../database/schema';
import { type AuthenticatedRequest, JwtAuthGuard } from '../auth/jwt-auth.guard';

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
  constructor(private readonly databaseService: DatabaseService) {}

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
}
