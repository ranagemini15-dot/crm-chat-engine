import { createHash, randomBytes, randomUUID } from 'crypto';
import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  NotFoundException,
  Optional,
  Param,
  Patch,
  Post,
  Req,
  UnauthorizedException,
  UseGuards,
} from '@nestjs/common';
import { Type } from 'class-transformer';
import {
  IsBoolean,
  IsInt,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';
import { eq, sql } from 'drizzle-orm';
import {
  resolveEffectiveFavicon,
  validateBrandingImageUrl,
} from '../../common/branding-image.util';
import { CryptoService } from '../../common/crypto.service';
import { AuditLogService } from '../../database/audit-log.service';
import { DatabaseService, type TenantDb } from '../../database/database.service';
import { type TenantAiApiKeyItem, tenants } from '../../database/schema';
import { type AuthenticatedRequest, JwtAuthGuard } from '../auth/jwt-auth.guard';
import { Roles, RolesGuard } from '../auth/roles.guard';
import { RedisService } from '../redis/redis.service';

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
  @MaxLength(64)
  timezone?: string;

  @IsOptional()
  @ValidateNested()
  @Type(() => BusinessHoursDto)
  businessHours?: BusinessHoursDto;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  aiApiKey?: string;

  @IsOptional()
  @IsString()
  @MaxLength(150)
  companyName?: string;

  @IsOptional()
  @IsString()
  @MaxLength(650_000)
  logoUrl?: string;

  @IsOptional()
  @IsString()
  @MaxLength(300_000)
  faviconUrl?: string;

  @IsOptional()
  @IsBoolean()
  useLogoAsFavicon?: boolean;

  @IsOptional()
  @IsString()
  @MaxLength(40)
  companyPhone?: string;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  companyAddress?: string;

  @IsOptional()
  @IsString()
  @MaxLength(255)
  companyWebsite?: string;

  @IsOptional()
  @IsString()
  @MaxLength(32)
  escalationWaPhone?: string;

  @IsOptional()
  @IsString()
  @MaxLength(32)
  salesWaPhone?: string;
}

class CreateAiKeyDto {
  @IsString()
  @MaxLength(80)
  label!: string;

  @IsString()
  @MaxLength(500)
  apiKey!: string;

  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}

class UpdateAiKeyDto {
  @IsOptional()
  @IsString()
  @MaxLength(80)
  label?: string;

  @IsOptional()
  @IsString()
  @MaxLength(500)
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
    private readonly auditLogService: AuditLogService,
    private readonly cryptoService: CryptoService,
    @Optional() private readonly redisService?: RedisService,
  ) {}

  private requireTenantId(req: AuthenticatedRequest): string {
    if (!req.tenantId) {
      throw new UnauthorizedException('Konteks tenant tidak valid.');
    }
    return req.tenantId;
  }

  @Get('tenant-api-key')
  async getTenantApiKeyStatus(@Req() req: AuthenticatedRequest) {
    const tenantId = this.requireTenantId(req);
    return this.databaseService.runInTenantTransaction(tenantId, async (tx) => {
      const [tenant] = await tx
        .select({
          apiKeyPrefix: tenants.apiKeyPrefix,
          updatedAt: tenants.updatedAt,
        })
        .from(tenants)
        .where(eq(tenants.id, tenantId))
        .limit(1);

      if (!tenant) {
        throw new NotFoundException('Workspace perusahaan tidak ditemukan.');
      }

      return {
        apiKeyPrefix: tenant.apiKeyPrefix,
        configured: Boolean(tenant.apiKeyPrefix),
        workspaceUpdatedAt: tenant.updatedAt,
      };
    });
  }

  @Post('tenant-api-key/rotate')
  async rotateTenantApiKey(@Req() req: AuthenticatedRequest) {
    const tenantId = this.requireTenantId(req);
    const rotated = await this.databaseService.runInTenantTransaction(tenantId, async (tx) => {
      const [existing] = await tx
        .select({
          id: tenants.id,
          apiKeyPrefix: tenants.apiKeyPrefix,
          apiKeyHash: tenants.apiKeyHash,
          isActive: tenants.isActive,
        })
        .from(tenants)
        .where(eq(tenants.id, tenantId))
        .for('update')
        .limit(1);

      if (!existing) {
        throw new NotFoundException('Workspace perusahaan tidak ditemukan.');
      }

      if (!existing.isActive) {
        throw new BadRequestException('Workspace perusahaan sedang nonaktif.');
      }

      const rawApiKey = `wb_${randomBytes(24).toString('hex')}`;
      const apiKeyPrefix = rawApiKey.slice(0, 16);
      const apiKeyHash = createHash('sha256').update(rawApiKey).digest('hex');
      const rotatedAt = new Date();

      await tx
        .update(tenants)
        .set({
          apiKeyPrefix,
          apiKeyHash,
          updatedAt: rotatedAt,
        })
        .where(eq(tenants.id, tenantId));

      await this.auditLogService.log(tx, {
        tenantId,
        actorUserId: req.user?.sub ?? null,
        actorEmail: req.user?.email ?? null,
        action: 'tenant.api_key.rotated',
        targetType: 'tenant',
        targetId: tenantId,
        metadata: {
          previousPrefix: existing.apiKeyPrefix,
          newPrefix: apiKeyPrefix,
        },
      });

      return {
        previousHash: existing.apiKeyHash,
        rawApiKey,
        apiKeyPrefix,
        rotatedAt: rotatedAt.toISOString(),
      };
    });

    if (this.redisService?.client) {
      if (rotated.previousHash) {
        await this.redisService.client
          .del(`ext_auth:ak:${rotated.previousHash}`)
          .catch(() => null);
      }
      try {
        let cursor = '0';
        const pattern = `dash:v2:summary:${tenantId}:*`;
        do {
          const [nextCursor, keys] = await this.redisService.client.scan(
            cursor,
            'MATCH',
            pattern,
            'COUNT',
            100,
          );
          cursor = nextCursor;
          if (keys.length > 0) {
            await this.redisService.client.del(...keys);
          }
        } while (cursor !== '0');
      } catch {
        // Non-fatal: cache Redis akan kedaluwarsa otomatis sesuai TTL
      }
    }

    return {
      ok: true,
      apiKey: rotated.rawApiKey,
      apiKeyPrefix: rotated.apiKeyPrefix,
      rotatedAt: rotated.rotatedAt,
    };
  }

  private validateTimezone(tz: string): string {
    const clean = tz.trim();
    try {
      Intl.DateTimeFormat(undefined, { timeZone: clean });
      return clean;
    } catch {
      throw new BadRequestException(`Zona waktu "${clean}" tidak valid.`);
    }
  }

  private normalizeOptionalWaPhone(raw: string, fieldLabel: string): string {
    const trimmed = raw.trim();
    if (!trimmed) return '';
    let digits = trimmed.replace(/[^0-9]/g, '');
    if (digits.startsWith('0')) {
      digits = `62${digits.slice(1)}`;
    }
    if (digits.length < 9 || digits.length > 16) {
      throw new BadRequestException(
        `${fieldLabel} harus berupa nomor WhatsApp yang valid (9–16 digit, misal 628123456789).`,
      );
    }
    return digits;
  }

  private validateWebsiteUrl(raw: string): string {
    const trimmed = raw.trim();
    if (!trimmed) return '';
    if (!/^https?:\/\/.+/i.test(trimmed)) {
      throw new BadRequestException('Website perusahaan harus diawali http:// atau https://.');
    }
    return trimmed;
  }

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

  private async loadPlatformBranding() {
    try {
      const res = await this.databaseService.db.execute<{
        app_name: string | null;
        app_logo_url: string | null;
        app_favicon_url: string | null;
        use_app_logo_as_favicon: boolean | null;
      }>(sql`SELECT * FROM get_platform_branding()`);
      const row = res.rows[0];
      const appLogoUrl = row?.app_logo_url ?? '';
      const appFaviconUrl = row?.app_favicon_url ?? '';
      const useAppLogoAsFavicon = Boolean(row?.use_app_logo_as_favicon);
      const effective = resolveEffectiveFavicon({
        appLogoUrl,
        appFaviconUrl,
        useAppLogoAsFavicon,
      });
      return {
        appName: row?.app_name || 'CRMChatEngineBroadcast',
        appLogoUrl,
        appFaviconUrl,
        useAppLogoAsFavicon,
        effectiveFaviconUrl: effective.faviconUrl,
        effectiveFaviconSource: effective.source,
      };
    } catch {
      return {
        appName: 'CRMChatEngineBroadcast',
        appLogoUrl: '',
        appFaviconUrl: '',
        useAppLogoAsFavicon: false,
        effectiveFaviconUrl: null,
        effectiveFaviconSource: 'default' as const,
      };
    }
  }

  private async loadTenantForUpdate(tx: TenantDb, tenantId: string): Promise<{
    name: string;
    shortId: string;
    timezone: string;
    businessHours: { startHour: number; endHour: number; followUpDelayHours: number };
    quotas: Record<string, unknown>;
    encryptedAiApiKey: string | null;
    aiApiKeys: TenantAiApiKeyItem[];
    logoUrl: string | null;
    faviconUrl: string | null;
    useLogoAsFavicon: boolean;
  }> {
    const [tenant] = await tx
      .select({
        name: tenants.name,
        shortId: tenants.shortId,
        timezone: tenants.timezone,
        businessHours: tenants.businessHours,
        quotas: tenants.quotas,
        encryptedAiApiKey: tenants.encryptedAiApiKey,
        aiApiKeys: tenants.aiApiKeys,
        logoUrl: tenants.logoUrl,
        faviconUrl: tenants.faviconUrl,
        useLogoAsFavicon: tenants.useLogoAsFavicon,
      })
      .from(tenants)
      .where(eq(tenants.id, tenantId))
      .for('update')
      .limit(1);

    if (!tenant) {
      throw new NotFoundException('Workspace perusahaan tidak ditemukan.');
    }

    let keys = tenant.aiApiKeys ?? [];
    if (keys.length === 0 && tenant.encryptedAiApiKey) {
      keys = [
        {
          id: randomUUID(),
          label: 'Gemini Utama',
          encryptedKey: tenant.encryptedAiApiKey,
          isActive: true,
          createdAt: new Date().toISOString(),
        },
      ];
      await tx
        .update(tenants)
        .set({ aiApiKeys: keys, updatedAt: new Date() })
        .where(eq(tenants.id, tenantId));
    }

    return {
      name: tenant.name ?? '',
      shortId: tenant.shortId ?? '',
      timezone: tenant.timezone ?? 'Asia/Jakarta',
      businessHours: tenant.businessHours ?? { startHour: 8, endHour: 20, followUpDelayHours: 4 },
      quotas: (tenant.quotas as unknown as Record<string, unknown>) ?? {},
      encryptedAiApiKey: tenant.encryptedAiApiKey ?? null,
      aiApiKeys: keys,
      logoUrl: tenant.logoUrl ?? null,
      faviconUrl: tenant.faviconUrl ?? null,
      useLogoAsFavicon: Boolean(tenant.useLogoAsFavicon),
    };
  }

  private async ensureMigratedAiKeys(tenantId: string) {
    return this.databaseService.runInTenantTransaction(tenantId, async (tx) =>
      this.loadTenantForUpdate(tx, tenantId),
    );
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

  private buildSettingsResponse(
    row: {
      name: string;
      shortId: string;
      timezone: string;
      businessHours: { startHour: number; endHour: number; followUpDelayHours: number };
      quotas: Record<string, unknown>;
      encryptedAiApiKey: string | null;
      aiApiKeys: TenantAiApiKeyItem[];
      logoUrl?: string | null;
      faviconUrl?: string | null;
      useLogoAsFavicon?: boolean;
    },
    platformBranding: {
      appName: string;
      appLogoUrl: string;
      appFaviconUrl: string;
      useAppLogoAsFavicon: boolean;
      effectiveFaviconUrl: string | null;
      effectiveFaviconSource: string;
    },
  ) {
    const activeKey = row.aiApiKeys.find((k) => k.isActive);
    const resolvedLogoUrl =
      row.logoUrl ?? (typeof row.quotas.logoUrl === 'string' ? row.quotas.logoUrl : '');
    const resolvedFaviconUrl = row.faviconUrl ?? '';
    const useLogoAsFavicon = Boolean(row.useLogoAsFavicon);
    const effectiveFavicon = resolveEffectiveFavicon({
      tenantLogoUrl: resolvedLogoUrl,
      tenantFaviconUrl: resolvedFaviconUrl,
      tenantUseLogoAsFavicon: useLogoAsFavicon,
      appLogoUrl: platformBranding.appLogoUrl,
      appFaviconUrl: platformBranding.appFaviconUrl,
      useAppLogoAsFavicon: platformBranding.useAppLogoAsFavicon,
    });

    return {
      timezone: row.timezone,
      businessHours: row.businessHours,
      companyProfile: {
        name: row.name,
        shortId: row.shortId,
        logoUrl: resolvedLogoUrl,
        faviconUrl: resolvedFaviconUrl,
        useLogoAsFavicon,
        phone: typeof row.quotas.companyPhone === 'string' ? row.quotas.companyPhone : '',
        address: typeof row.quotas.companyAddress === 'string' ? row.quotas.companyAddress : '',
        website: typeof row.quotas.companyWebsite === 'string' ? row.quotas.companyWebsite : '',
        escalationWaPhone:
          typeof row.quotas.escalationWaPhone === 'string' ? row.quotas.escalationWaPhone : '',
        salesWaPhone: typeof row.quotas.salesWaPhone === 'string' ? row.quotas.salesWaPhone : '',
      },
      platformBranding,
      effectiveFavicon: {
        url: effectiveFavicon.faviconUrl,
        source: effectiveFavicon.source,
      },
      hasAiApiKey: Boolean(activeKey || row.encryptedAiApiKey),
      aiApiKeyMasked: this.maskKey(activeKey?.encryptedKey ?? row.encryptedAiApiKey),
      aiKeys: this.formatKeysForResponse(row.aiApiKeys),
    };
  }

  @Get()
  async getSettings(@Req() req: AuthenticatedRequest) {
    const tenantId = this.requireTenantId(req);
    const [data, platformBranding] = await Promise.all([
      this.ensureMigratedAiKeys(tenantId),
      this.loadPlatformBranding(),
    ]);
    return this.buildSettingsResponse(data, platformBranding);
  }

  @Patch()
  async updateSettings(@Req() req: AuthenticatedRequest, @Body() dto: UpdateSettingsDto) {
    const tenantId = this.requireTenantId(req);

    if (dto.businessHours && dto.businessHours.endHour <= dto.businessHours.startHour) {
      throw new BadRequestException('Jam tutup operasional harus lebih besar dari jam buka.');
    }

    if (dto.companyName !== undefined && !dto.companyName.trim()) {
      throw new BadRequestException('Nama perusahaan wajib diisi.');
    }

    const validatedTimezone =
      dto.timezone !== undefined ? this.validateTimezone(dto.timezone) : undefined;
    const validatedLogoUrl =
      dto.logoUrl !== undefined ? validateBrandingImageUrl(dto.logoUrl, 'logo') : undefined;
    const validatedFaviconUrl =
      dto.faviconUrl !== undefined
        ? validateBrandingImageUrl(dto.faviconUrl, 'favicon')
        : undefined;
    const validatedWebsite =
      dto.companyWebsite !== undefined ? this.validateWebsiteUrl(dto.companyWebsite) : undefined;
    const validatedEscalationPhone =
      dto.escalationWaPhone !== undefined
        ? this.normalizeOptionalWaPhone(dto.escalationWaPhone, 'Nomor WA PIC Pengelola')
        : undefined;
    const validatedSalesPhone =
      dto.salesWaPhone !== undefined
        ? this.normalizeOptionalWaPhone(dto.salesWaPhone, 'Nomor WA Tim Sales / Admin')
        : undefined;

    const updated = await this.databaseService.runInTenantTransaction(tenantId, async (tx) => {
      const existing = await this.loadTenantForUpdate(tx, tenantId);

      const nextTimezone = validatedTimezone ?? existing.timezone;
      const nextCompanyName =
        dto.companyName !== undefined ? dto.companyName.trim() : existing.name;

      let nextEncryptedAiKey = existing.encryptedAiApiKey;
      let nextAiApiKeys = existing.aiApiKeys;
      if (dto.aiApiKey !== undefined) {
        const trimmed = dto.aiApiKey.trim();
        if (trimmed) {
          const enc = this.cryptoService.encrypt(trimmed);
          nextEncryptedAiKey = enc;
          const activeIdx = existing.aiApiKeys.findIndex((k) => k.isActive);
          if (activeIdx >= 0) {
            nextAiApiKeys = existing.aiApiKeys.map((k, idx) =>
              idx === activeIdx ? { ...k, encryptedKey: enc } : k,
            );
          } else {
            nextAiApiKeys = [
              {
                id: randomUUID(),
                label: 'Gemini Utama',
                encryptedKey: enc,
                isActive: true,
                createdAt: new Date().toISOString(),
              },
              ...existing.aiApiKeys.map((k) => ({ ...k, isActive: false })),
            ];
          }
        } else {
          nextEncryptedAiKey = null;
          nextAiApiKeys = existing.aiApiKeys.map((k) => ({ ...k, isActive: false }));
        }
      }

      const nextQuotas = {
        ...existing.quotas,
        ...(validatedLogoUrl !== undefined ? { logoUrl: validatedLogoUrl } : {}),
        ...(dto.companyPhone !== undefined ? { companyPhone: dto.companyPhone.trim() } : {}),
        ...(dto.companyAddress !== undefined ? { companyAddress: dto.companyAddress.trim() } : {}),
        ...(validatedWebsite !== undefined ? { companyWebsite: validatedWebsite } : {}),
        ...(validatedEscalationPhone !== undefined
          ? { escalationWaPhone: validatedEscalationPhone }
          : {}),
        ...(validatedSalesPhone !== undefined ? { salesWaPhone: validatedSalesPhone } : {}),
      } as typeof tenants.$inferInsert.quotas;

      const [row] = await tx
        .update(tenants)
        .set({
          name: nextCompanyName,
          timezone: nextTimezone,
          businessHours: dto.businessHours ?? existing.businessHours,
          quotas: nextQuotas,
          logoUrl: validatedLogoUrl !== undefined ? validatedLogoUrl || null : existing.logoUrl,
          faviconUrl:
            validatedFaviconUrl !== undefined ? validatedFaviconUrl || null : existing.faviconUrl,
          useLogoAsFavicon: dto.useLogoAsFavicon ?? existing.useLogoAsFavicon,
          encryptedAiApiKey: nextEncryptedAiKey,
          aiApiKeys: nextAiApiKeys,
          updatedAt: new Date(),
        })
        .where(eq(tenants.id, tenantId))
        .returning({
          name: tenants.name,
          shortId: tenants.shortId,
          timezone: tenants.timezone,
          businessHours: tenants.businessHours,
          quotas: tenants.quotas,
          logoUrl: tenants.logoUrl,
          faviconUrl: tenants.faviconUrl,
          useLogoAsFavicon: tenants.useLogoAsFavicon,
          encryptedAiApiKey: tenants.encryptedAiApiKey,
          aiApiKeys: tenants.aiApiKeys,
        });

      await this.auditLogService.log(tx, {
        tenantId,
        actorUserId: req.user?.sub,
        actorEmail: req.user?.email,
        action: 'settings.updated',
        targetType: 'tenant_settings',
        targetId: tenantId,
        metadata: {
          updatedCompanyProfile:
            dto.companyName !== undefined ||
            dto.logoUrl !== undefined ||
            dto.companyPhone !== undefined ||
            dto.companyAddress !== undefined ||
            dto.companyWebsite !== undefined ||
            dto.escalationWaPhone !== undefined ||
            dto.salesWaPhone !== undefined,
          updatedFavicon: dto.faviconUrl !== undefined || dto.useLogoAsFavicon !== undefined,
          updatedBusinessHours: Boolean(dto.businessHours || dto.timezone),
          updatedAiApiKey: dto.aiApiKey !== undefined,
        },
      });

      return row;
    });

    const platformBranding = await this.loadPlatformBranding();
    return this.buildSettingsResponse(
      {
        name: updated.name,
        shortId: updated.shortId,
        timezone: updated.timezone,
        businessHours: updated.businessHours,
        quotas: (updated.quotas as unknown as Record<string, unknown>) ?? {},
        logoUrl: updated.logoUrl,
        faviconUrl: updated.faviconUrl,
        useLogoAsFavicon: updated.useLogoAsFavicon,
        encryptedAiApiKey: updated.encryptedAiApiKey,
        aiApiKeys: updated.aiApiKeys ?? [],
      },
      platformBranding,
    );
  }

  @Post('ai-keys')
  async addAiKey(@Req() req: AuthenticatedRequest, @Body() dto: CreateAiKeyDto) {
    const tenantId = this.requireTenantId(req);
    const cleanSecret = dto.apiKey.trim();
    if (cleanSecret.length < 10) {
      throw new BadRequestException('API Key AI tidak valid atau terlalu pendek.');
    }

    const nextKeys = await this.databaseService.runInTenantTransaction(tenantId, async (tx) => {
      const data = await this.loadTenantForUpdate(tx, tenantId);
      const shouldActivate = dto.isActive ?? true;
      const baseKeys = shouldActivate
        ? data.aiApiKeys.map((k) => ({ ...k, isActive: false }))
        : [...data.aiApiKeys];

      const newItem: TenantAiApiKeyItem = {
        id: randomUUID(),
        label: dto.label.trim() || 'Gemini Key',
        encryptedKey: this.cryptoService.encrypt(cleanSecret),
        isActive: shouldActivate,
        createdAt: new Date().toISOString(),
      };
      const updatedKeys = [newItem, ...baseKeys];
      const activeKey = updatedKeys.find((k) => k.isActive);

      await tx
        .update(tenants)
        .set({
          aiApiKeys: updatedKeys,
          encryptedAiApiKey: activeKey?.encryptedKey ?? data.encryptedAiApiKey,
          updatedAt: new Date(),
        })
        .where(eq(tenants.id, tenantId));

      await this.auditLogService.log(tx, {
        tenantId,
        actorUserId: req.user?.sub,
        actorEmail: req.user?.email,
        action: 'settings.ai_key_created',
        targetType: 'ai_api_key',
        targetId: newItem.id,
        metadata: { label: newItem.label, isActive: newItem.isActive },
      });

      return updatedKeys;
    });

    return { aiKeys: this.formatKeysForResponse(nextKeys) };
  }

  @Patch('ai-keys/:keyId')
  async updateAiKey(
    @Req() req: AuthenticatedRequest,
    @Param('keyId') keyId: string,
    @Body() dto: UpdateAiKeyDto,
  ) {
    const tenantId = this.requireTenantId(req);
    if (dto.apiKey !== undefined && dto.apiKey.trim().length > 0 && dto.apiKey.trim().length < 10) {
      throw new BadRequestException('API Key AI tidak valid atau terlalu pendek.');
    }

    const nextKeys = await this.databaseService.runInTenantTransaction(tenantId, async (tx) => {
      const data = await this.loadTenantForUpdate(tx, tenantId);
      const target = data.aiApiKeys.find((k) => k.id === keyId);
      if (!target) {
        throw new NotFoundException('API Key tidak ditemukan.');
      }

      const updatedKeys = data.aiApiKeys.map((k) => {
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

      const activeKey = updatedKeys.find((k) => k.isActive);
      await tx
        .update(tenants)
        .set({
          aiApiKeys: updatedKeys,
          encryptedAiApiKey: activeKey?.encryptedKey ?? null,
          updatedAt: new Date(),
        })
        .where(eq(tenants.id, tenantId));

      await this.auditLogService.log(tx, {
        tenantId,
        actorUserId: req.user?.sub,
        actorEmail: req.user?.email,
        action: 'settings.ai_key_updated',
        targetType: 'ai_api_key',
        targetId: keyId,
        metadata: {
          label: dto.label?.trim() || target.label,
          rotatedSecret: Boolean(dto.apiKey?.trim()),
          isActive: dto.isActive,
        },
      });

      return updatedKeys;
    });

    return { aiKeys: this.formatKeysForResponse(nextKeys) };
  }

  @Delete('ai-keys/:keyId')
  async deleteAiKey(@Req() req: AuthenticatedRequest, @Param('keyId') keyId: string) {
    const tenantId = this.requireTenantId(req);

    const nextKeys = await this.databaseService.runInTenantTransaction(tenantId, async (tx) => {
      const data = await this.loadTenantForUpdate(tx, tenantId);
      const target = data.aiApiKeys.find((k) => k.id === keyId);
      if (!target) {
        throw new NotFoundException('API Key tidak ditemukan.');
      }

      const updatedKeys = data.aiApiKeys.filter((k) => k.id !== keyId);
      const activeKey = updatedKeys.find((k) => k.isActive);

      await tx
        .update(tenants)
        .set({
          aiApiKeys: updatedKeys,
          encryptedAiApiKey: activeKey?.encryptedKey ?? null,
          updatedAt: new Date(),
        })
        .where(eq(tenants.id, tenantId));

      await this.auditLogService.log(tx, {
        tenantId,
        actorUserId: req.user?.sub,
        actorEmail: req.user?.email,
        action: 'settings.ai_key_deleted',
        targetType: 'ai_api_key',
        targetId: keyId,
        metadata: { label: target.label },
      });

      return updatedKeys;
    });

    return { aiKeys: this.formatKeysForResponse(nextKeys) };
  }

  @Post('ai-keys/:keyId/test')
  async testAiKey(@Req() req: AuthenticatedRequest, @Param('keyId') keyId: string) {
    const tenantId = this.requireTenantId(req);
    const data = await this.ensureMigratedAiKeys(tenantId);
    const target = data.aiApiKeys.find((k) => k.id === keyId);
    if (!target) {
      throw new NotFoundException('API Key tidak ditemukan.');
    }

    let rawKey = '';
    try {
      rawKey = this.cryptoService.decrypt(target.encryptedKey);
    } catch {
      return {
        ok: false,
        message: 'API Key gagal didekripsi. Silakan perbarui kunci ini.',
      };
    }

    try {
      const url = `https://generativelanguage.googleapis.com/v1beta/models?pageSize=1&key=${encodeURIComponent(rawKey)}`;
      const res = await fetch(url, {
        method: 'GET',
        signal: AbortSignal.timeout(10_000),
      });

      if (res.ok) {
        return { ok: true, message: 'API Key Gemini valid dan terhubung.' };
      }
      if (res.status === 400 || res.status === 401 || res.status === 403) {
        return {
          ok: false,
          message: 'API Key ditolak oleh Google Gemini. Pastikan kunci benar dan aktif.',
        };
      }
      if (res.status === 429) {
        return {
          ok: false,
          message: 'API Key valid, namun kuota/rate limit Google Gemini sedang penuh (429).',
        };
      }
      return {
        ok: false,
        message: `Layanan Google Gemini merespons status ${res.status}. Coba lagi beberapa saat lagi.`,
      };
    } catch {
      return {
        ok: false,
        message:
          'Tidak dapat menjangkau server Google Gemini saat ini (koneksi terputus atau waktu habis).',
      };
    }
  }
}
