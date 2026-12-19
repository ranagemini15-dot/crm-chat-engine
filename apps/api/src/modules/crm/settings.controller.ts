import { randomUUID } from 'crypto';
import { Body, Controller, Delete, Get, NotFoundException, Param, Patch, Post, Req, UseGuards } from '@nestjs/common';
import { Type } from 'class-transformer';
import { IsBoolean, IsInt, IsOptional, IsString, Max, Min, ValidateNested } from 'class-validator';
import { eq } from 'drizzle-orm';
import { CryptoService } from '../../common/crypto.service';
import { DatabaseService } from '../../database/database.service';
import { type TenantAiApiKeyItem, tenants } from '../../database/schema';
import { type AuthenticatedRequest, JwtAuthGuard } from '../auth/jwt-auth.guard';
import { Roles, RolesGuard } from '../auth/roles.guard';

class BusinessHoursDto {
  @IsInt()
  @Min(0)
  @Max(23)
  startHour!: number;

  @IsInt()
  @Min(1)
  @Max(24)
  endHour!: number;

  @IsInt()
  @Min(1)
  @Max(72)
  followUpDelayHours!: number;
}

class UpdateSettingsDto {
  @IsOptional()
  @IsString()
  timezone?: string;

  @IsOptional()
  @ValidateNested()
  @Type(() => BusinessHoursDto)
  businessHours?: BusinessHoursDto;

  @IsOptional()
  @IsString()
  aiApiKey?: string;

  @IsOptional()
  @IsString()
  companyName?: string;

  @IsOptional()
  @IsString()
  logoUrl?: string;

  @IsOptional()
  @IsString()
  companyPhone?: string;

  @IsOptional()
  @IsString()
  companyAddress?: string;

  @IsOptional()
  @IsString()
  companyWebsite?: string;

  @IsOptional()
  @IsString()
  escalationWaPhone?: string;

  @IsOptional()
  @IsString()
  salesWaPhone?: string;
}

class CreateAiKeyDto {
  @IsString()
  label!: string;

  @IsString()
  apiKey!: string;

  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}

class UpdateAiKeyDto {
  @IsOptional()
  @IsString()
  label?: string;

  @IsOptional()
  @IsString()
  apiKey?: string;

  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}

@Controller('settings')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('owner', 'admin')
export class SettingsController {
  constructor(
    private readonly databaseService: DatabaseService,
    private readonly cryptoService: CryptoService,
  ) {}

  private maskKey(encrypted: string | null | undefined): string | null {
    if (!encrypted) return null;
    try {
      const raw = this.cryptoService.decrypt(encrypted);
      if (raw.length <= 10) return '••••••••';
      return `${raw.slice(0, 6)}••••••${raw.slice(-5)}`;
    } catch {
      return '••••••••';
    }
  }

  private async ensureMigratedAiKeys(tenantId: string): Promise<{
    name: string;
    shortId: string;
    timezone: string;
    businessHours: { startHour: number; endHour: number; followUpDelayHours: number };
    quotas: Record<string, unknown>;
    encryptedAiApiKey: string | null;
    aiApiKeys: TenantAiApiKeyItem[];
  }> {
    const [tenant] = await this.databaseService.db
      .select({
        name: tenants.name,
        shortId: tenants.shortId,
        timezone: tenants.timezone,
        businessHours: tenants.businessHours,
        quotas: tenants.quotas,
        encryptedAiApiKey: tenants.encryptedAiApiKey,
        aiApiKeys: tenants.aiApiKeys,
      })
      .from(tenants)
      .where(eq(tenants.id, tenantId))
      .limit(1);

    let keys = tenant?.aiApiKeys ?? [];
    if (keys.length === 0 && tenant?.encryptedAiApiKey) {
      keys = [
        {
          id: randomUUID(),
          label: 'Gemini Utama',
          encryptedKey: tenant.encryptedAiApiKey,
          isActive: true,
          createdAt: new Date().toISOString(),
        },
      ];
      await this.databaseService.db
        .update(tenants)
        .set({ aiApiKeys: keys, updatedAt: new Date() })
        .where(eq(tenants.id, tenantId));
    }

    return {
      name: tenant?.name ?? '',
      shortId: tenant?.shortId ?? '',
      timezone: tenant?.timezone ?? 'Asia/Jakarta',
      businessHours: tenant?.businessHours ?? { startHour: 8, endHour: 20, followUpDelayHours: 4 },
      quotas: (tenant?.quotas as unknown as Record<string, unknown>) ?? {},
      encryptedAiApiKey: tenant?.encryptedAiApiKey ?? null,
      aiApiKeys: keys,
    };
  }

  private formatKeysForResponse(keys: TenantAiApiKeyItem[]) {
    return keys.map((k) => ({
      id: k.id,
      label: k.label,
      maskedKey: this.maskKey(k.encryptedKey) ?? '••••••••',
      isActive: k.isActive,
      createdAt: k.createdAt,
    }));
  }

  @Get()
  async getSettings(@Req() req: AuthenticatedRequest) {
    const data = await this.ensureMigratedAiKeys(req.tenantId!);
    const activeKey = data.aiApiKeys.find((k) => k.isActive);
    return {
      timezone: data.timezone,
      businessHours: data.businessHours,
      companyProfile: {
        name: data.name,
        shortId: data.shortId,
        logoUrl: typeof data.quotas.logoUrl === 'string' ? data.quotas.logoUrl : '',
        phone: typeof data.quotas.companyPhone === 'string' ? data.quotas.companyPhone : '',
        address: typeof data.quotas.companyAddress === 'string' ? data.quotas.companyAddress : '',
        website: typeof data.quotas.companyWebsite === 'string' ? data.quotas.companyWebsite : '',
        escalationWaPhone:
          typeof data.quotas.escalationWaPhone === 'string' ? data.quotas.escalationWaPhone : '',
        salesWaPhone: typeof data.quotas.salesWaPhone === 'string' ? data.quotas.salesWaPhone : '',
      },
      hasAiApiKey: Boolean(activeKey || data.encryptedAiApiKey),
      aiApiKeyMasked: this.maskKey(activeKey?.encryptedKey ?? data.encryptedAiApiKey),
      aiKeys: this.formatKeysForResponse(data.aiApiKeys),
    };
  }

  @Patch()
  async updateSettings(@Req() req: AuthenticatedRequest, @Body() dto: UpdateSettingsDto) {
    const existing = await this.ensureMigratedAiKeys(req.tenantId!);
    let nextEncryptedAiKey = existing.encryptedAiApiKey;
    if (dto.aiApiKey !== undefined) {
      const trimmed = dto.aiApiKey.trim();
      nextEncryptedAiKey = trimmed ? this.cryptoService.encrypt(trimmed) : null;
    }

    const nextQuotas = {
      ...existing.quotas,
      ...(dto.logoUrl !== undefined ? { logoUrl: dto.logoUrl.trim() } : {}),
      ...(dto.companyPhone !== undefined ? { companyPhone: dto.companyPhone.trim() } : {}),
      ...(dto.companyAddress !== undefined ? { companyAddress: dto.companyAddress.trim() } : {}),
      ...(dto.companyWebsite !== undefined ? { companyWebsite: dto.companyWebsite.trim() } : {}),
      ...(dto.escalationWaPhone !== undefined
        ? { escalationWaPhone: dto.escalationWaPhone.trim() }
        : {}),
      ...(dto.salesWaPhone !== undefined ? { salesWaPhone: dto.salesWaPhone.trim() } : {}),
    } as typeof tenants.$inferInsert.quotas;

    const [updated] = await this.databaseService.db
      .update(tenants)
      .set({
        name: dto.companyName?.trim() || existing.name,
        timezone: dto.timezone ?? existing.timezone,
        businessHours: dto.businessHours ?? existing.businessHours,
        quotas: nextQuotas,
        encryptedAiApiKey: nextEncryptedAiKey,
        updatedAt: new Date(),
      })
      .where(eq(tenants.id, req.tenantId!))
      .returning({
        name: tenants.name,
        shortId: tenants.shortId,
        timezone: tenants.timezone,
        businessHours: tenants.businessHours,
        quotas: tenants.quotas,
        encryptedAiApiKey: tenants.encryptedAiApiKey,
        aiApiKeys: tenants.aiApiKeys,
      });

    const updatedQuotas = (updated.quotas as unknown as Record<string, unknown>) ?? {};
    return {
      timezone: updated.timezone,
      businessHours: updated.businessHours,
      companyProfile: {
        name: updated.name,
        shortId: updated.shortId,
        logoUrl: typeof updatedQuotas.logoUrl === 'string' ? updatedQuotas.logoUrl : '',
        phone: typeof updatedQuotas.companyPhone === 'string' ? updatedQuotas.companyPhone : '',
        address: typeof updatedQuotas.companyAddress === 'string' ? updatedQuotas.companyAddress : '',
        website: typeof updatedQuotas.companyWebsite === 'string' ? updatedQuotas.companyWebsite : '',
        escalationWaPhone:
          typeof updatedQuotas.escalationWaPhone === 'string'
            ? updatedQuotas.escalationWaPhone
            : '',
      },
      hasAiApiKey: Boolean(updated.encryptedAiApiKey || (updated.aiApiKeys ?? []).some((k) => k.isActive)),
      aiApiKeyMasked: this.maskKey(updated.encryptedAiApiKey),
      aiKeys: this.formatKeysForResponse(updated.aiApiKeys ?? []),
    };
  }

  @Post('ai-keys')
  async addAiKey(@Req() req: AuthenticatedRequest, @Body() dto: CreateAiKeyDto) {
    const data = await this.ensureMigratedAiKeys(req.tenantId!);
    const shouldActivate = dto.isActive ?? true;
    const baseKeys = shouldActivate
      ? data.aiApiKeys.map((k) => ({ ...k, isActive: false }))
      : [...data.aiApiKeys];

    const newItem: TenantAiApiKeyItem = {
      id: randomUUID(),
      label: dto.label.trim() || 'Gemini Key',
      encryptedKey: this.cryptoService.encrypt(dto.apiKey.trim()),
      isActive: shouldActivate,
      createdAt: new Date().toISOString(),
    };
    const nextKeys = [newItem, ...baseKeys];
    const activeKey = nextKeys.find((k) => k.isActive);

    await this.databaseService.db
      .update(tenants)
      .set({
        aiApiKeys: nextKeys,
        encryptedAiApiKey: activeKey?.encryptedKey ?? data.encryptedAiApiKey,
        updatedAt: new Date(),
      })
      .where(eq(tenants.id, req.tenantId!));

    return { aiKeys: this.formatKeysForResponse(nextKeys) };
  }

  @Patch('ai-keys/:keyId')
  async updateAiKey(
    @Req() req: AuthenticatedRequest,
    @Param('keyId') keyId: string,
    @Body() dto: UpdateAiKeyDto,
  ) {
    const data = await this.ensureMigratedAiKeys(req.tenantId!);
    const exists = data.aiApiKeys.some((k) => k.id === keyId);
    if (!exists) {
      throw new NotFoundException('API Key tidak ditemukan.');
    }

    const nextKeys = data.aiApiKeys.map((k) => {
      if (k.id !== keyId) {
        return dto.isActive === true ? { ...k, isActive: false } : k;
      }
      return {
        ...k,
        label: dto.label !== undefined ? dto.label.trim() || k.label : k.label,
        encryptedKey:
          dto.apiKey !== undefined && dto.apiKey.trim()
            ? this.cryptoService.encrypt(dto.apiKey.trim())
            : k.encryptedKey,
        isActive: dto.isActive !== undefined ? dto.isActive : k.isActive,
      };
    });

    const activeKey = nextKeys.find((k) => k.isActive);
    await this.databaseService.db
      .update(tenants)
      .set({
        aiApiKeys: nextKeys,
        encryptedAiApiKey: activeKey?.encryptedKey ?? null,
        updatedAt: new Date(),
      })
      .where(eq(tenants.id, req.tenantId!));

    return { aiKeys: this.formatKeysForResponse(nextKeys) };
  }

  @Delete('ai-keys/:keyId')
  async deleteAiKey(@Req() req: AuthenticatedRequest, @Param('keyId') keyId: string) {
    const data = await this.ensureMigratedAiKeys(req.tenantId!);
    const nextKeys = data.aiApiKeys.filter((k) => k.id !== keyId);
    const activeKey = nextKeys.find((k) => k.isActive);

    await this.databaseService.db
      .update(tenants)
      .set({
        aiApiKeys: nextKeys,
        encryptedAiApiKey: activeKey?.encryptedKey ?? null,
        updatedAt: new Date(),
      })
      .where(eq(tenants.id, req.tenantId!));

    return { aiKeys: this.formatKeysForResponse(nextKeys) };
  }
}
