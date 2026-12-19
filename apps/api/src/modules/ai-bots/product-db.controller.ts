import {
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
import { IsArray, IsBoolean, IsIn, IsOptional, IsString } from 'class-validator';
import { and, desc, eq, isNull } from 'drizzle-orm';
import { CryptoService } from '../../common/crypto.service';
import { AuditLogService } from '../../database/audit-log.service';
import { DatabaseService } from '../../database/database.service';
import { botDbSources } from '../../database/schema';
import { type AuthenticatedRequest, JwtAuthGuard } from '../auth/jwt-auth.guard';
import { Roles, RolesGuard } from '../auth/roles.guard';
import {
  type DbColumnMapping,
  ProductDbConnectorService,
  type SupportedDbType,
} from './product-db-connector.service';

class TestConnectionDto {
  @IsIn(['postgresql', 'mysql', 'mariadb', 'rest_api'])
  dbType!: SupportedDbType;

  @IsOptional()
  @IsString()
  connectionUrl?: string;

  @IsOptional()
  @IsString()
  sourceId?: string;
}

class CreateDbSourceDto {
  @IsString()
  name!: string;

  @IsOptional()
  @IsIn(['postgresql', 'mysql', 'mariadb', 'rest_api'])
  dbType?: SupportedDbType;

  @IsString()
  connectionUrl!: string;

  @IsOptional()
  @IsString()
  customSql?: string;

  @IsOptional()
  @IsArray()
  columnMappings?: DbColumnMapping[];

  @IsOptional()
  @IsString()
  tableName?: string;

  @IsOptional()
  @IsString()
  nameColumn?: string;

  @IsOptional()
  @IsString()
  priceColumn?: string;

  @IsOptional()
  @IsString()
  stockColumn?: string;

  @IsOptional()
  @IsString()
  descriptionColumn?: string;

  @IsOptional()
  @IsString()
  botRole?: string;
}

class UpdateDbSourceDto {
  @IsOptional()
  @IsString()
  name?: string;

  @IsOptional()
  @IsIn(['postgresql', 'mysql', 'mariadb', 'rest_api'])
  dbType?: SupportedDbType;

  @IsOptional()
  @IsString()
  connectionUrl?: string;

  @IsOptional()
  @IsString()
  customSql?: string | null;

  @IsOptional()
  @IsArray()
  columnMappings?: DbColumnMapping[] | null;

  @IsOptional()
  @IsString()
  tableName?: string | null;

  @IsOptional()
  @IsString()
  nameColumn?: string | null;

  @IsOptional()
  @IsString()
  priceColumn?: string | null;

  @IsOptional()
  @IsString()
  stockColumn?: string | null;

  @IsOptional()
  @IsString()
  descriptionColumn?: string | null;

  @IsOptional()
  @IsString()
  botRole?: string;

  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}

class PreviewDbSourceDto {
  @IsOptional()
  @IsIn(['postgresql', 'mysql', 'mariadb', 'rest_api'])
  dbType?: SupportedDbType;

  @IsOptional()
  @IsString()
  connectionUrl?: string;

  @IsOptional()
  @IsString()
  sourceId?: string;

  @IsOptional()
  @IsString()
  customSql?: string;

  @IsOptional()
  @IsArray()
  columnMappings?: DbColumnMapping[];

  @IsOptional()
  @IsString()
  tableName?: string;

  @IsOptional()
  @IsString()
  nameColumn?: string;

  @IsOptional()
  @IsString()
  priceColumn?: string;

  @IsOptional()
  @IsString()
  stockColumn?: string;

  @IsOptional()
  @IsString()
  descriptionColumn?: string;

  @IsOptional()
  @IsString()
  searchKeyword?: string;
}

@Controller('bots/db-sources')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('owner', 'admin', 'supervisor')
export class ProductDbController {
  constructor(
    private readonly databaseService: DatabaseService,
    private readonly auditLogService: AuditLogService,
    private readonly cryptoService: CryptoService,
    private readonly connector: ProductDbConnectorService,
  ) {}

  private extractSafeMeta(encryptedUrl: string) {
    try {
      const raw = this.cryptoService.decrypt(encryptedUrl).trim();
      if (raw.startsWith('{') || /^https?:\/\//i.test(raw)) {
        const cfg = raw.startsWith('{')
          ? (JSON.parse(raw) as {
              url?: string;
              method?: string;
              authHeaderName?: string;
              authToken?: string;
              dataPath?: string;
              searchParam?: string;
            })
          : { url: raw, method: 'GET' };
        const parsed = new URL(cfg.url || 'http://localhost');
        return {
          host: parsed.host,
          port: parsed.port || '',
          username: '',
          database: parsed.pathname === '/' ? parsed.host : parsed.pathname,
          apiUrl: cfg.url || '',
          apiMethod: cfg.method === 'POST' ? 'POST' : 'GET',
          apiAuthHeaderName: cfg.authHeaderName || 'Authorization',
          apiDataPath: cfg.dataPath || '',
          apiSearchParam: cfg.searchParam || '',
          hasApiToken: Boolean(cfg.authToken),
        };
      }
      const url = new URL(raw);
      return {
        host: url.hostname,
        port: url.port || (url.protocol.startsWith('postgres') ? '5432' : '3306'),
        username: decodeURIComponent(url.username),
        database: decodeURIComponent(url.pathname.replace(/^\//, '')),
      };
    } catch {
      return { host: 'localhost', port: '5432', username: 'postgres', database: '' };
    }
  }

  private async resolveEffectiveConnectionUrl(
    tenantId: string,
    providedUrl?: string,
    sourceId?: string,
  ): Promise<string> {
    const decryptExisting = async () => {
      if (!sourceId) return '';
      const existing = await this.databaseService.runInTenantTransaction(tenantId, async (tx) => {
        const [row] = await tx
          .select({ encryptedConnectionUrl: botDbSources.encryptedConnectionUrl })
          .from(botDbSources)
          .where(eq(botDbSources.id, sourceId))
          .limit(1);
        return row;
      });
      return existing ? this.cryptoService.decrypt(existing.encryptedConnectionUrl) : '';
    };

    if (providedUrl && providedUrl.trim().startsWith('{')) {
      try {
        const parsed = JSON.parse(providedUrl) as Record<string, unknown>;
        if (!parsed.authToken && sourceId) {
          const oldRaw = await decryptExisting();
          if (oldRaw.trim().startsWith('{')) {
            const oldCfg = JSON.parse(oldRaw) as Record<string, unknown>;
            parsed.authToken = oldCfg.authToken ?? '';
          }
        }
        return JSON.stringify(parsed);
      } catch {
        return providedUrl;
      }
    }

    if (providedUrl && !providedUrl.includes('://:@') && !providedUrl.match(/:@/)) {
      return providedUrl;
    }
    const existingRaw = await decryptExisting();
    return existingRaw || providedUrl || '';
  }

  @Get()
  async list(@Req() req: AuthenticatedRequest) {
    const tenantId = req.tenantId!;
    const rows = await this.databaseService.runInTenantTransaction(tenantId, async (tx) => {
      return tx
        .select()
        .from(botDbSources)
        .where(isNull(botDbSources.deletedAt))
        .orderBy(desc(botDbSources.createdAt));
    });

    return rows.map((r) => ({
      id: r.id,
      name: r.name,
      dbType: r.dbType,
      customSql: r.customSql,
      columnMappings: r.columnMappings,
      tableName: r.tableName,
      nameColumn: r.nameColumn,
      priceColumn: r.priceColumn,
      stockColumn: r.stockColumn,
      descriptionColumn: r.descriptionColumn,
      botRole: r.botRole,
      isActive: r.isActive,
      createdAt: r.createdAt,
      connectionMeta: this.extractSafeMeta(r.encryptedConnectionUrl),
    }));
  }

  @Post('test-connection')
  async testConnection(@Req() req: AuthenticatedRequest, @Body() dto: TestConnectionDto) {
    const url = await this.resolveEffectiveConnectionUrl(
      req.tenantId!,
      dto.connectionUrl,
      dto.sourceId,
    );
    return this.connector.testConnectionOnly(dto.dbType, url);
  }

  @Post('preview')
  async preview(@Req() req: AuthenticatedRequest, @Body() dto: PreviewDbSourceDto) {
    const url = await this.resolveEffectiveConnectionUrl(
      req.tenantId!,
      dto.connectionUrl,
      dto.sourceId,
    );
    const result = await this.connector.executePreviewQuery(
      {
        dbType: dto.dbType ?? 'postgresql',
        connectionUrl: url,
        customSql: dto.customSql || null,
        columnMappings: dto.columnMappings || null,
        tableName: dto.tableName || null,
        nameColumn: dto.nameColumn || null,
        priceColumn: dto.priceColumn || null,
        stockColumn: dto.stockColumn || null,
        descriptionColumn: dto.descriptionColumn || null,
      },
      dto.searchKeyword,
    );
    return { ok: true, count: result.rows.length, ...result };
  }

  @Post()
  async create(@Req() req: AuthenticatedRequest, @Body() dto: CreateDbSourceDto) {
    const tenantId = req.tenantId!;
    const dbType: SupportedDbType = dto.dbType ?? 'postgresql';

    await this.connector.executePreviewQuery({
      dbType,
      connectionUrl: dto.connectionUrl,
      customSql: dto.customSql || null,
      columnMappings: dto.columnMappings || null,
      tableName: dto.tableName || null,
      nameColumn: dto.nameColumn || null,
      priceColumn: dto.priceColumn || null,
      stockColumn: dto.stockColumn || null,
      descriptionColumn: dto.descriptionColumn || null,
    });

    const encryptedConnectionUrl = this.cryptoService.encrypt(dto.connectionUrl);

    return this.databaseService.runInTenantTransaction(tenantId, async (tx) => {
      const [created] = await tx
        .insert(botDbSources)
        .values({
          tenantId,
          name: dto.name,
          dbType,
          encryptedConnectionUrl,
          customSql: dto.customSql || null,
          columnMappings: dto.columnMappings || null,
          tableName: dto.tableName || null,
          nameColumn: dto.nameColumn || null,
          priceColumn: dto.priceColumn || null,
          stockColumn: dto.stockColumn || null,
          descriptionColumn: dto.descriptionColumn || null,
          botRole: dto.botRole || 'bot_sales',
          isActive: true,
        })
        .returning({
          id: botDbSources.id,
          name: botDbSources.name,
          dbType: botDbSources.dbType,
          customSql: botDbSources.customSql,
          tableName: botDbSources.tableName,
          botRole: botDbSources.botRole,
          isActive: botDbSources.isActive,
        });
      return created;
    });
  }

  @Patch(':id')
  async update(
    @Req() req: AuthenticatedRequest,
    @Param('id') id: string,
    @Body() dto: UpdateDbSourceDto,
  ) {
    const tenantId = req.tenantId!;

    const existing = await this.databaseService.runInTenantTransaction(tenantId, async (tx) => {
      const [row] = await tx
        .select()
        .from(botDbSources)
        .where(eq(botDbSources.id, id))
        .limit(1);
      return row;
    });

    if (!existing) {
      throw new NotFoundException('Koneksi database tidak ditemukan.');
    }

    const dbType = (dto.dbType ?? existing.dbType) as SupportedDbType;
    const effectiveUrl = await this.resolveEffectiveConnectionUrl(
      tenantId,
      dto.connectionUrl,
      id,
    );

    const nextCustomSql = dto.customSql !== undefined ? dto.customSql : existing.customSql;
    const nextMappings =
      dto.columnMappings !== undefined ? dto.columnMappings : existing.columnMappings;
    const nextTable = dto.tableName !== undefined ? dto.tableName : existing.tableName;
    const nextNameCol = dto.nameColumn !== undefined ? dto.nameColumn : existing.nameColumn;
    const nextPriceCol = dto.priceColumn !== undefined ? dto.priceColumn : existing.priceColumn;
    const nextStockCol = dto.stockColumn !== undefined ? dto.stockColumn : existing.stockColumn;
    const nextDescCol =
      dto.descriptionColumn !== undefined ? dto.descriptionColumn : existing.descriptionColumn;

    // Verify query before persisting
    await this.connector.executePreviewQuery({
      dbType,
      connectionUrl: effectiveUrl,
      customSql: nextCustomSql,
      columnMappings: nextMappings,
      tableName: nextTable,
      nameColumn: nextNameCol,
      priceColumn: nextPriceCol,
      stockColumn: nextStockCol,
      descriptionColumn: nextDescCol,
    });

    const encryptedConnectionUrl = dto.connectionUrl
      ? this.cryptoService.encrypt(effectiveUrl)
      : existing.encryptedConnectionUrl;

    return this.databaseService.runInTenantTransaction(tenantId, async (tx) => {
      const [updated] = await tx
        .update(botDbSources)
        .set({
          name: dto.name ?? existing.name,
          dbType,
          encryptedConnectionUrl,
          customSql: nextCustomSql,
          columnMappings: nextMappings,
          tableName: nextTable,
          nameColumn: nextNameCol,
          priceColumn: nextPriceCol,
          stockColumn: nextStockCol,
          descriptionColumn: nextDescCol,
          botRole: dto.botRole ?? existing.botRole,
          isActive: dto.isActive ?? existing.isActive,
          updatedAt: new Date(),
        })
        .where(eq(botDbSources.id, id))
        .returning({
          id: botDbSources.id,
          name: botDbSources.name,
          dbType: botDbSources.dbType,
          customSql: botDbSources.customSql,
          tableName: botDbSources.tableName,
          botRole: botDbSources.botRole,
          isActive: botDbSources.isActive,
        });
      return updated;
    });
  }

  @Post(':id/test')
  async testSaved(@Req() req: AuthenticatedRequest, @Param('id') id: string) {
    const tenantId = req.tenantId!;
    const source = await this.databaseService.runInTenantTransaction(tenantId, async (tx) => {
      const [row] = await tx
        .select()
        .from(botDbSources)
        .where(eq(botDbSources.id, id))
        .limit(1);
      return row;
    });

    if (!source) {
      throw new NotFoundException('Koneksi database tidak ditemukan.');
    }

    const connectionUrl = this.cryptoService.decrypt(source.encryptedConnectionUrl);
    const result = await this.connector.executePreviewQuery({
      dbType: (source.dbType as SupportedDbType) ?? 'postgresql',
      connectionUrl,
      customSql: source.customSql,
      columnMappings: source.columnMappings,
      tableName: source.tableName,
      nameColumn: source.nameColumn,
      priceColumn: source.priceColumn,
      stockColumn: source.stockColumn,
      descriptionColumn: source.descriptionColumn,
    });

    return { ok: true, count: result.rows.length, ...result };
  }

  @Delete(':id')
  async remove(@Req() req: AuthenticatedRequest, @Param('id') id: string) {
    const tenantId = req.tenantId!;
    return this.databaseService.runInTenantTransaction(tenantId, async (tx) => {
      const deleted = await tx
        .update(botDbSources)
        .set({
          deletedAt: new Date(),
          deletedBy: req.user?.sub ?? null,
          isActive: false,
          updatedAt: new Date(),
        })
        .where(and(eq(botDbSources.id, id), isNull(botDbSources.deletedAt)))
        .returning({ id: botDbSources.id, name: botDbSources.name });
      if (deleted.length === 0) {
        throw new NotFoundException('Koneksi database tidak ditemukan.');
      }

      await this.auditLogService.log(tx, {
        tenantId,
        actorUserId: req.user?.sub,
        actorEmail: req.user?.email,
        action: 'bot_db_source.deleted',
        targetType: 'bot_db_source',
        targetId: id,
        metadata: { name: deleted[0].name },
      });

      return { deleted: true, id };
    });
  }
}
