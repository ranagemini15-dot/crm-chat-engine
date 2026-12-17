import {
  Body,
  Controller,
  Get,
  NotFoundException,
  Param,
  Patch,
  Post,
  Req,
  UseGuards,
} from '@nestjs/common';
import { IsInt, IsOptional, IsString, IsUUID, Min } from 'class-validator';
import { desc, eq } from 'drizzle-orm';
import { DatabaseService } from '../../database/database.service';
import { contacts, salesDeals } from '../../database/schema';
import { type AuthenticatedRequest, JwtAuthGuard } from '../auth/jwt-auth.guard';

class CreateDealDto {
  @IsUUID()
  contactId!: string;

  @IsString()
  title!: string;

  @IsOptional()
  @IsString()
  stage?: string;

  @IsOptional()
  @IsInt()
  @Min(0)
  valueAmount?: number;

  @IsOptional()
  @IsString()
  notes?: string;
}

class UpdateDealDto {
  @IsOptional()
  @IsString()
  title?: string;

  @IsOptional()
  @IsString()
  stage?: string;

  @IsOptional()
  @IsInt()
  @Min(0)
  valueAmount?: number;

  @IsOptional()
  @IsString()
  notes?: string;
}

@Controller('deals')
@UseGuards(JwtAuthGuard)
export class SalesDealsController {
  constructor(private readonly databaseService: DatabaseService) {}

  @Get()
  async list(@Req() req: AuthenticatedRequest) {
    const tenantId = req.tenantId!;

    return this.databaseService.runInTenantTransaction(tenantId, async (tx) => {
      return tx
        .select({
          id: salesDeals.id,
          contactId: salesDeals.contactId,
          contactName: contacts.name,
          contactPhone: contacts.phone,
          title: salesDeals.title,
          stage: salesDeals.stage,
          valueAmount: salesDeals.valueAmount,
          currency: salesDeals.currency,
          notes: salesDeals.notes,
          createdAt: salesDeals.createdAt,
          updatedAt: salesDeals.updatedAt,
        })
        .from(salesDeals)
        .leftJoin(contacts, eq(salesDeals.contactId, contacts.id))
        .orderBy(desc(salesDeals.updatedAt));
    });
  }

  @Post()
  async create(@Req() req: AuthenticatedRequest, @Body() dto: CreateDealDto) {
    const tenantId = req.tenantId!;

    return this.databaseService.runInTenantTransaction(tenantId, async (tx) => {
      const [row] = await tx
        .insert(salesDeals)
        .values({
          tenantId,
          contactId: dto.contactId,
          title: dto.title,
          stage: dto.stage ?? 'new',
          valueAmount: dto.valueAmount ?? 0,
          notes: dto.notes ?? null,
        })
        .returning();
      return row;
    });
  }

  @Patch(':id')
  async update(
    @Req() req: AuthenticatedRequest,
    @Param('id') id: string,
    @Body() dto: UpdateDealDto,
  ) {
    const tenantId = req.tenantId!;

    return this.databaseService.runInTenantTransaction(tenantId, async (tx) => {
      const [existing] = await tx.select().from(salesDeals).where(eq(salesDeals.id, id)).limit(1);
      if (!existing) {
        throw new NotFoundException('Data prospek/deal tidak ditemukan.');
      }

      const [updated] = await tx
        .update(salesDeals)
        .set({
          title: dto.title ?? existing.title,
          stage: dto.stage ?? existing.stage,
          valueAmount: dto.valueAmount ?? existing.valueAmount,
          notes: dto.notes !== undefined ? dto.notes : existing.notes,
          updatedAt: new Date(),
        })
        .where(eq(salesDeals.id, id))
        .returning();
      return updated;
    });
  }
}
