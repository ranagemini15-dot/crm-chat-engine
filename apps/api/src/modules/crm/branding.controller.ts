import { Controller, Get, Query, Req, Res } from '@nestjs/common';
import type { Response } from 'express';
import { sql } from 'drizzle-orm';
import { z } from 'zod';
import { resolveEffectiveFavicon } from '../../common/branding-image.util';
import type { RequestWithTenant } from '../../common/tenant-context.middleware';
import { DatabaseService } from '../../database/database.service';

const uuidSchema = z.string().uuid();

interface PublicBrandingRow extends Record<string, unknown> {
  app_name: string | null;
  app_logo_url: string | null;
  app_favicon_url: string | null;
  use_app_logo_as_favicon: boolean | null;
  tenant_name: string | null;
  tenant_logo_url: string | null;
  tenant_favicon_url: string | null;
  tenant_use_logo_as_favicon: boolean | null;
  platform_updated_at: string | null;
  tenant_updated_at: string | null;
}

@Controller('branding')
export class BrandingController {
  constructor(private readonly databaseService: DatabaseService) {}

  @Get('favicon')
  async getFavicon(
    @Req() req: RequestWithTenant,
    @Res({ passthrough: true }) res: Response,
    @Query('tenantId') tenantIdQuery?: string,
    @Query('tenantShortId') tenantShortIdQuery?: string,
  ) {
    res.setHeader('Cache-Control', 'no-store');

    const candidateTenantId = tenantIdQuery?.trim() || req.tenantId || '';
    const parsedUuid = uuidSchema.safeParse(candidateTenantId);
    const resolvedTenantId = parsedUuid.success ? parsedUuid.data : null;

    const rawShortId = tenantShortIdQuery?.trim().slice(0, 32) || '';
    const resolvedShortId = resolvedTenantId ? null : rawShortId || null;

    const result = await this.databaseService.db.execute<PublicBrandingRow>(
      sql`SELECT * FROM resolve_public_branding(${resolvedTenantId}::uuid, ${resolvedShortId})`,
    );

    const row = result.rows[0];
    const effective = resolveEffectiveFavicon({
      tenantLogoUrl: row?.tenant_logo_url,
      tenantFaviconUrl: row?.tenant_favicon_url,
      tenantUseLogoAsFavicon: row?.tenant_use_logo_as_favicon,
      appLogoUrl: row?.app_logo_url,
      appFaviconUrl: row?.app_favicon_url,
      useAppLogoAsFavicon: row?.use_app_logo_as_favicon,
    });

    return {
      faviconUrl: effective.faviconUrl,
      source: effective.source,
      appName: row?.app_name || 'CRMChatEngineBroadcast',
      appLogoUrl: row?.app_logo_url || null,
      tenantName: row?.tenant_name || null,
    };
  }
}
