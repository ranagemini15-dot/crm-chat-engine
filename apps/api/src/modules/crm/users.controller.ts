import { randomBytes, scryptSync } from 'crypto';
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
import { IsBoolean, IsEmail, IsIn, IsOptional, IsString, MinLength } from 'class-validator';
import { desc, eq } from 'drizzle-orm';
import { DatabaseService } from '../../database/database.service';
import { users } from '../../database/schema';
import { type AuthenticatedRequest, JwtAuthGuard } from '../auth/jwt-auth.guard';

class CreateUserDto {
  @IsString()
  fullName!: string;

  @IsEmail()
  email!: string;

  @IsString()
  @MinLength(6)
  password!: string;

  @IsOptional()
  @IsIn(['owner', 'admin', 'agent'])
  role?: 'owner' | 'admin' | 'agent';

  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}

class UpdateUserDto {
  @IsOptional()
  @IsString()
  fullName?: string;

  @IsOptional()
  @IsEmail()
  email?: string;

  @IsOptional()
  @IsString()
  @MinLength(6)
  password?: string;

  @IsOptional()
  @IsIn(['owner', 'admin', 'agent'])
  role?: 'owner' | 'admin' | 'agent';

  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}

@Controller('users')
@UseGuards(JwtAuthGuard)
export class UsersController {
  constructor(private readonly databaseService: DatabaseService) {}

  private hashPassword(password: string): string {
    const salt = randomBytes(16).toString('hex');
    return `${salt}:${scryptSync(password, salt, 64).toString('hex')}`;
  }

  @Get()
  async list(@Req() req: AuthenticatedRequest) {
    return this.databaseService.runInTenantTransaction(req.tenantId!, async (tx) => {
      return tx
        .select({
          id: users.id,
          fullName: users.fullName,
          email: users.email,
          role: users.role,
          isActive: users.isActive,
          createdAt: users.createdAt,
        })
        .from(users)
        .orderBy(desc(users.createdAt));
    });
  }

  @Post()
  async create(@Req() req: AuthenticatedRequest, @Body() dto: CreateUserDto) {
    const tenantId = req.tenantId!;
    const cleanEmail = dto.email.trim().toLowerCase();

    return this.databaseService.runInTenantTransaction(tenantId, async (tx) => {
      const [existing] = await tx
        .select({ id: users.id })
        .from(users)
        .where(eq(users.email, cleanEmail))
        .limit(1);
      if (existing) {
        throw new BadRequestException('Email tersebut sudah terdaftar.');
      }

      const [created] = await tx
        .insert(users)
        .values({
          tenantId,
          fullName: dto.fullName.trim(),
          email: cleanEmail,
          passwordHash: this.hashPassword(dto.password),
          role: dto.role ?? 'agent',
          isActive: dto.isActive ?? true,
        })
        .returning({
          id: users.id,
          fullName: users.fullName,
          email: users.email,
          role: users.role,
          isActive: users.isActive,
          createdAt: users.createdAt,
        });
      return created;
    });
  }

  @Patch(':id')
  async update(
    @Req() req: AuthenticatedRequest,
    @Param('id') id: string,
    @Body() dto: UpdateUserDto,
  ) {
    return this.databaseService.runInTenantTransaction(req.tenantId!, async (tx) => {
      const [existing] = await tx.select().from(users).where(eq(users.id, id)).limit(1);
      if (!existing) {
        throw new NotFoundException('Pengguna tidak ditemukan.');
      }

      const [updated] = await tx
        .update(users)
        .set({
          fullName: dto.fullName !== undefined ? dto.fullName.trim() : existing.fullName,
          email: dto.email !== undefined ? dto.email.trim().toLowerCase() : existing.email,
          role: dto.role ?? existing.role,
          isActive: dto.isActive ?? existing.isActive,
          passwordHash: dto.password ? this.hashPassword(dto.password) : existing.passwordHash,
          updatedAt: new Date(),
        })
        .where(eq(users.id, id))
        .returning({
          id: users.id,
          fullName: users.fullName,
          email: users.email,
          role: users.role,
          isActive: users.isActive,
          createdAt: users.createdAt,
        });
      return updated;
    });
  }

  @Delete(':id')
  async remove(@Req() req: AuthenticatedRequest, @Param('id') id: string) {
    if (req.user?.sub === id) {
      throw new BadRequestException('Tidak dapat menghapus akun yang sedang Anda gunakan.');
    }
    return this.databaseService.runInTenantTransaction(req.tenantId!, async (tx) => {
      const deleted = await tx
        .delete(users)
        .where(eq(users.id, id))
        .returning({ id: users.id });
      if (deleted.length === 0) {
        throw new NotFoundException('Pengguna tidak ditemukan.');
      }
      return { deleted: true, id };
    });
  }
}
