import { assertSafeDatabaseHost, safeOutboundFetch } from '../../common/ssrf-guard.util';
import { BadRequestException, Injectable } from '@nestjs/common';
import { and, eq, inArray } from 'drizzle-orm';
import mysql from 'mysql2/promise';
import { Pool } from 'pg';
import { CryptoService } from '../../common/crypto.service';
import { DatabaseService } from '../../database/database.service';
import { botDbSources } from '../../database/schema';

const TABLE_IDENTIFIER_REGEX = /^[a-zA-Z_][a-zA-Z0-9_]*(\.[a-zA-Z_][a-zA-Z0-9_]*)?$/;
const COLUMN_IDENTIFIER_REGEX = /^[a-zA-Z_][a-zA-Z0-9_]*$/;
const FORBIDDEN_SQL_REGEX =
  /\b(INSERT|UPDATE|DELETE|DROP|ALTER|TRUNCATE|CREATE|GRANT|REVOKE|COPY|EXECUTE|CALL|MERGE|REPLACE)\b/i;

export type SupportedDbType = 'postgresql' | 'mysql' | 'mariadb' | 'rest_api';

export interface RestApiConnectionConfig {
  url: string;
  method?: 'GET' | 'POST';
  authHeaderName?: string;
  authToken?: string;
  dataPath?: string;
  searchParam?: string;
}

export interface DbColumnMapping {
  column: string;
  label: string;
  isSearchable?: boolean;
  format?: 'text' | 'currency';
}

export interface QueryBuilderConfig {
  dbType?: SupportedDbType;
  connectionUrl: string;
  customSql?: string | null;
  columnMappings?: DbColumnMapping[] | null;
  tableName?: string | null;
  nameColumn?: string | null;
  priceColumn?: string | null;
  stockColumn?: string | null;
  descriptionColumn?: string | null;
}

export interface QueryExecutionResult {
  rows: Array<Record<string, unknown>>;
  columns: string[];
  executionMs: number;
}

@Injectable()
export class ProductDbConnectorService {
  constructor(
    private readonly databaseService: DatabaseService,
    private readonly cryptoService: CryptoService,
  ) {}

  validateReadOnlySql(rawSql: string): string {
    const cleaned = rawSql.trim().replace(/;+\s*$/, '');
    if (!cleaned) {
      throw new BadRequestException('SQL Query tidak boleh kosong.');
    }
    if (cleaned.includes(';')) {
      throw new BadRequestException('Hanya diperbolehkan 1 perintah SELECT (tanpa multi-statement).');
    }
    if (!/^(SELECT|WITH)\b/i.test(cleaned)) {
      throw new BadRequestException('Query wajib diawali dengan SELECT atau WITH.');
    }
    if (FORBIDDEN_SQL_REGEX.test(cleaned)) {
      throw new BadRequestException(
        'Query hanya boleh bersifat read-only (SELECT). Perintah ubah/hapus data dilarang.',
      );
    }
    return cleaned;
  }

  private quoteIdent(ident: string, dbType: SupportedDbType, isTable = false): string {
    const regex = isTable ? TABLE_IDENTIFIER_REGEX : COLUMN_IDENTIFIER_REGEX;
    if (!regex.test(ident)) {
      throw new BadRequestException(
        `Nama ${isTable ? 'tabel' : 'kolom'} "${ident}" tidak valid.`,
      );
    }
    const q = dbType === 'postgresql' ? '"' : '`';
    return ident
      .split('.')
      .map((part) => `${q}${part}${q}`)
      .join('.');
  }

  buildSafeSelectQuery(
    config: QueryBuilderConfig,
    searchKeywords?: string[],
  ): { sql: string; params: unknown[] } {
    const dbType: SupportedDbType = config.dbType ?? 'postgresql';
    const keywords = (searchKeywords ?? []).filter((k) => k.trim().length > 0);

    if (config.customSql && config.customSql.trim().length > 0) {
      const cleanSql = this.validateReadOnlySql(config.customSql);
      if (keywords.length > 0) {
        const searchableCols = (config.columnMappings ?? [])
          .filter((m) => m.isSearchable && COLUMN_IDENTIFIER_REGEX.test(m.column))
          .map((m) => `_bot_q.${this.quoteIdent(m.column, dbType)}`);

        const fallbackCol =
          config.nameColumn && COLUMN_IDENTIFIER_REGEX.test(config.nameColumn)
            ? [`_bot_q.${this.quoteIdent(config.nameColumn, dbType)}`]
            : [];

        const targetExprs =
          searchableCols.length > 0
            ? searchableCols
            : fallbackCol.length > 0
              ? fallbackCol
              : dbType === 'postgresql'
                ? ['_bot_q::text']
                : [];

        if (targetExprs.length > 0) {
          if (dbType === 'postgresql') {
            const conditions = keywords.map((_, idx) => {
              const orParts = targetExprs.map((expr) => `${expr}::text ILIKE $${idx + 1}`);
              return `(${orParts.join(' OR ')})`;
            });
            return {
              sql: `SELECT * FROM (${cleanSql}) AS _bot_q WHERE ${conditions.join(' AND ')} LIMIT 15`,
              params: keywords.map((k) => `%${k}%`),
            };
          }
          const params: unknown[] = [];
          const conditions = keywords.map((k) => {
            const orParts = targetExprs.map((expr) => {
              params.push(`%${k}%`);
              return `${expr} LIKE ?`;
            });
            return `(${orParts.join(' OR ')})`;
          });
          return {
            sql: `SELECT * FROM (${cleanSql}) AS _bot_q WHERE ${conditions.join(' AND ')} LIMIT 15`,
            params,
          };
        }
      }
      return {
        sql: `SELECT * FROM (${cleanSql}) AS _bot_q LIMIT 20`,
        params: [],
      };
    }

    if (!config.tableName || !config.nameColumn || !config.priceColumn) {
      throw new BadRequestException('Isi Custom SQL atau lengkapi Nama Tabel, Kolom Nama, dan Kolom Harga.');
    }

    const tableSql = this.quoteIdent(config.tableName, dbType, true);
    const nameCol = this.quoteIdent(config.nameColumn, dbType);
    const priceCol = this.quoteIdent(config.priceColumn, dbType);
    const stockCol = config.stockColumn
      ? `${this.quoteIdent(config.stockColumn, dbType)} AS stock`
      : 'NULL AS stock';
    const descCol = config.descriptionColumn
      ? `${this.quoteIdent(config.descriptionColumn, dbType)} AS description`
      : 'NULL AS description';

    const selectClause = `SELECT ${nameCol} AS name, ${priceCol} AS price, ${stockCol}, ${descCol} FROM ${tableSql}`;

    if (keywords.length > 0) {
      const likePattern = `%${keywords[0]}%`;
      if (dbType === 'postgresql') {
        return {
          sql: `${selectClause} WHERE ${nameCol}::text ILIKE $1 LIMIT 10`,
          params: [likePattern],
        };
      }
      return {
        sql: `${selectClause} WHERE ${nameCol} LIKE ? LIMIT 10`,
        params: [likePattern],
      };
    }

    return { sql: `${selectClause} LIMIT 15`, params: [] };
  }

  private parseRestApiConfig(connectionUrl: string): RestApiConnectionConfig {
    const trimmed = connectionUrl.trim();
    let cfg: RestApiConnectionConfig;
    if (trimmed.startsWith('{')) {
      try {
        cfg = JSON.parse(trimmed) as RestApiConnectionConfig;
      } catch {
        throw new BadRequestException('Format konfigurasi Endpoint API tidak valid.');
      }
    } else {
      cfg = { url: trimmed, method: 'GET' };
    }

    if (!cfg.url || !/^https?:\/\//i.test(cfg.url)) {
      throw new BadRequestException('URL Endpoint API harus diawali dengan http:// atau https://.');
    }
    try {
      new URL(cfg.url);
    } catch {
      throw new BadRequestException('URL Endpoint API tidak valid.');
    }
    return {
      ...cfg,
      method: cfg.method === 'POST' ? 'POST' : 'GET',
    };
  }

  private buildRestApiHeaders(cfg: RestApiConnectionConfig): Record<string, string> {
    const headers: Record<string, string> = {
      Accept: 'application/json',
      'Content-Type': 'application/json',
    };
    if (cfg.authToken && cfg.authToken.trim()) {
      const headerName = cfg.authHeaderName?.trim() || 'Authorization';
      const token = cfg.authToken.trim();
      headers[headerName] =
        headerName.toLowerCase() === 'authorization' && !/^(Bearer|Basic)\s+/i.test(token)
          ? `Bearer ${token}`
          : token;
    }
    return headers;
  }

  private extractRowsFromApiJson(
    json: unknown,
    dataPath?: string,
  ): Array<Record<string, unknown>> {
    let target: unknown = json;
    if (dataPath && dataPath.trim()) {
      for (const segment of dataPath.trim().split('.')) {
        if (target && typeof target === 'object' && segment in (target as Record<string, unknown>)) {
          target = (target as Record<string, unknown>)[segment];
        } else {
          target = [];
          break;
        }
      }
    } else if (!Array.isArray(target) && target && typeof target === 'object') {
      const obj = target as Record<string, unknown>;
      for (const key of ['data', 'items', 'results', 'rows', 'products', 'records']) {
        if (Array.isArray(obj[key])) {
          target = obj[key];
          break;
        }
      }
      if (!Array.isArray(target)) {
        target = [obj];
      }
    }

    if (!Array.isArray(target)) {
      return [];
    }

    return target
      .filter((item): item is Record<string, unknown> => Boolean(item) && typeof item === 'object' && !Array.isArray(item));
  }

  async testConnectionOnly(
    dbType: SupportedDbType,
    connectionUrl: string,
  ): Promise<{ ok: boolean; dbType: SupportedDbType; latencyMs: number }> {
    const start = Date.now();
    if (dbType === 'rest_api') {
      const cfg = this.parseRestApiConfig(connectionUrl);
      try {
        const res = await safeOutboundFetch(cfg.url, {
          method: cfg.method,
          headers: this.buildRestApiHeaders(cfg),
          body: cfg.method === 'POST' ? JSON.stringify({}) : undefined,
          timeoutMs: 5000,
          maxRedirects: 2,
        });
        if (!res.ok) {
          throw new Error(`HTTP ${res.status} ${res.statusText}`);
        }
        return { ok: true, dbType, latencyMs: Date.now() - start };
      } catch (err) {
        throw new BadRequestException(
          `Koneksi Endpoint API gagal: ${err instanceof Error ? err.message : 'Tidak dapat terhubung'}`,
        );
      }
    }

    try {
      await assertSafeDatabaseHost(connectionUrl);
    } catch (err) {
      throw new BadRequestException(
        err instanceof Error ? err.message : 'Host database diblokir oleh kebijakan keamanan.',
      );
    }

    if (dbType === 'postgresql') {
      const pool = new Pool({
        connectionString: connectionUrl,
        connectionTimeoutMillis: 4000,
        max: 1,
      });
      try {
        await pool.query('SELECT 1');
        return { ok: true, dbType, latencyMs: Date.now() - start };
      } catch (err) {
        throw new BadRequestException(
          `Koneksi PostgreSQL gagal: ${err instanceof Error ? err.message : 'Tidak dapat terhubung'}`,
        );
      } finally {
        await pool.end();
      }
    }

    let conn: mysql.Connection | undefined;
    try {
      conn = await mysql.createConnection({ uri: connectionUrl, connectTimeout: 4000 });
      await conn.query('SELECT 1');
      return { ok: true, dbType, latencyMs: Date.now() - start };
    } catch (err) {
      throw new BadRequestException(
        `Koneksi ${dbType.toUpperCase()} gagal: ${err instanceof Error ? err.message : 'Tidak dapat terhubung'}`,
      );
    } finally {
      if (conn) await conn.end();
    }
  }

  async executePreviewQuery(
    config: QueryBuilderConfig,
    searchKeyword?: string | string[],
  ): Promise<QueryExecutionResult> {
    const dbType: SupportedDbType = config.dbType ?? 'postgresql';
    const keywords = Array.isArray(searchKeyword)
      ? searchKeyword
      : searchKeyword
        ? [searchKeyword]
        : [];

    if (dbType === 'rest_api') {
      const cfg = this.parseRestApiConfig(config.connectionUrl);
      const start = Date.now();
      let requestUrl = cfg.url;
      let requestBody: string | undefined = cfg.method === 'POST' ? JSON.stringify({}) : undefined;

      if (keywords.length > 0 && cfg.searchParam?.trim()) {
        const queryVal = keywords.join(' ');
        if (cfg.method === 'GET') {
          const parsed = new URL(cfg.url);
          parsed.searchParams.set(cfg.searchParam.trim(), queryVal);
          requestUrl = parsed.toString();
        } else {
          requestBody = JSON.stringify({ [cfg.searchParam.trim()]: queryVal });
        }
      }

      try {
        const res = await safeOutboundFetch(requestUrl, {
          method: cfg.method,
          headers: this.buildRestApiHeaders(cfg),
          body: requestBody,
          timeoutMs: 5000,
          maxRedirects: 2,
        });
        if (!res.ok) {
          throw new Error(`HTTP ${res.status} ${res.statusText}`);
        }
        const json = (await res.json()) as unknown;
        let rows = this.extractRowsFromApiJson(json, cfg.dataPath);

        if (keywords.length > 0 && rows.length > 0) {
          const searchableCols = (config.columnMappings ?? [])
            .filter((m) => m.isSearchable)
            .map((m) => m.column);
          if (searchableCols.length === 0 && config.nameColumn) {
            searchableCols.push(config.nameColumn);
          }

          const filtered = rows.filter((row) => {
            const haystackValues =
              searchableCols.length > 0
                ? searchableCols.map((c) => String(row[c] ?? ''))
                : Object.values(row).map((v) => String(v ?? ''));
            const haystack = haystackValues.join(' ').toLowerCase();
            return keywords.every((kw) => haystack.includes(kw.toLowerCase()));
          });
          if (filtered.length > 0 || !cfg.searchParam?.trim()) {
            rows = filtered;
          }
        }

        const limitedRows = rows.slice(0, 15);
        const columns = limitedRows[0] ? Object.keys(limitedRows[0]) : [];
        return { rows: limitedRows, columns, executionMs: Date.now() - start };
      } catch (err) {
        throw new BadRequestException(
          `Endpoint API Error: ${err instanceof Error ? err.message : 'Gagal mengambil data API'}`,
        );
      }
    }

    try {
      await assertSafeDatabaseHost(config.connectionUrl);
    } catch (err) {
      throw new BadRequestException(
        err instanceof Error ? err.message : 'Host database diblokir oleh kebijakan keamanan.',
      );
    }

    const { sql, params } = this.buildSafeSelectQuery(config, keywords);
    const start = Date.now();

    if (dbType === 'postgresql') {
      const pool = new Pool({
        connectionString: config.connectionUrl,
        connectionTimeoutMillis: 4000,
        max: 2,
      });
      const client = await pool.connect();
      try {
        await client.query('BEGIN READ ONLY');
        await client.query('SET LOCAL statement_timeout = 3000');
        const result = await client.query<Record<string, unknown>>(sql, params);
        await client.query('COMMIT');
        const columns = result.fields.map((f) => f.name);
        return { rows: result.rows, columns, executionMs: Date.now() - start };
      } catch (err) {
        await client.query('ROLLBACK').catch(() => undefined);
        throw new BadRequestException(
          `Query Error (PostgreSQL): ${err instanceof Error ? err.message : 'Koneksi gagal'}`,
        );
      } finally {
        client.release();
        await pool.end();
      }
    }

    let conn: mysql.Connection | undefined;
    try {
      conn = await mysql.createConnection({ uri: config.connectionUrl, connectTimeout: 4000 });
      await conn.query('SET SESSION TRANSACTION READ ONLY');
      const [rows, fields] = await conn.query(sql, params);
      const rowArray = rows as Array<Record<string, unknown>>;
      const columns = Array.isArray(fields)
        ? fields.map((f) => f.name)
        : rowArray[0]
          ? Object.keys(rowArray[0])
          : [];
      return { rows: rowArray, columns, executionMs: Date.now() - start };
    } catch (err) {
      throw new BadRequestException(
        `Query Error (${dbType.toUpperCase()}): ${err instanceof Error ? err.message : 'Koneksi gagal'}`,
      );
    } finally {
      if (conn) await conn.end();
    }
  }

  async queryCatalogForBot(
    tenantId: string,
    botRole: string,
    userMessage: string,
  ): Promise<string[]> {
    const sources = await this.databaseService.runInTenantTransaction(tenantId, async (tx) => {
      return tx
        .select()
        .from(botDbSources)
        .where(
          and(
            inArray(botDbSources.botRole, [botRole, 'all']),
            eq(botDbSources.isActive, true),
          ),
        );
    });

    if (sources.length === 0) {
      return [];
    }

    const stopWords = new Set([
      'harga',
      'berapa',
      'beli',
      'produk',
      'stok',
      'ada',
      'gak',
      'nggak',
      'enggak',
      'tidak',
      'ya',
      'dong',
      'kak',
      'min',
      'mau',
      'tanya',
      'jual',
      'ready',
      'yang',
      'ini',
      'itu',
      'apa',
      'kalau',
      'untuk',
    ]);

    const keywords = userMessage
      .toLowerCase()
      .replace(/[^a-z0-9\s]/gi, ' ')
      .split(/\s+/)
      .filter((w) => w.length >= 2 && !stopWords.has(w))
      .slice(0, 4);

    const chunks: string[] = [];

    for (const src of sources) {
      try {
        const connectionUrl = this.cryptoService.decrypt(src.encryptedConnectionUrl);
        const dbType = (src.dbType as SupportedDbType) || 'postgresql';
        const cfg: QueryBuilderConfig = {
          dbType,
          connectionUrl,
          customSql: src.customSql,
          columnMappings: src.columnMappings,
          tableName: src.tableName,
          nameColumn: src.nameColumn,
          priceColumn: src.priceColumn,
          stockColumn: src.stockColumn,
          descriptionColumn: src.descriptionColumn,
        };

        const isBrowseCatalogRequest = ['katalog', 'daftar', 'menu', 'list', 'semua'].some((w) =>
          userMessage.toLowerCase().includes(w),
        );

        // Try matching all keywords (AND), then fallback to individual keywords;
        // Never dump unrelated rows if the user asked an off-topic question.
        let result =
          keywords.length > 0
            ? await this.executePreviewQuery(cfg, keywords)
            : isBrowseCatalogRequest
              ? await this.executePreviewQuery(cfg)
              : { rows: [], columns: [], executionMs: 0 };

        if (result.rows.length === 0 && keywords.length > 1) {
          result = await this.executePreviewQuery(cfg, [keywords[0]]);
        }

        if (result.rows.length > 0) {
          const mappings = src.columnMappings ?? [];
          const formatted = result.rows
            .slice(0, 10)
            .map((row) => {
              if (mappings.length > 0) {
                const titleParts: string[] = [];
                const detailParts: string[] = [];

                for (const m of mappings) {
                  const val = row[m.column];
                  if (val === null || val === undefined) continue;
                  const strVal = String(val).trim();
                  if (!strVal) continue;

                  const lowerLabel = m.label.toLowerCase();

                  // Hide internal active/flag values like Y / N / true / false
                  if (
                    (lowerLabel.includes('aktif') || lowerLabel.includes('active')) &&
                    ['y', 'n', 'yes', 'no', 'true', 'false', '1', '0'].includes(strVal.toLowerCase())
                  ) {
                    continue;
                  }

                  if (m.format === 'currency') {
                    const num = Number(val);
                    if (!Number.isFinite(num) || num <= 0) {
                      continue; // Do not show Rp 0
                    }
                    detailParts.push(`Rp ${num.toLocaleString('id-ID')}`);
                  } else if (m.isSearchable || lowerLabel.includes('nama')) {
                    titleParts.push(`*${strVal}*`);
                  } else {
                    detailParts.push(`${m.label}: ${strVal}`);
                  }
                }

                const head = titleParts.join(' ');
                const tail = detailParts.join(' • ');
                if (head && tail) return `• ${head} — ${tail}`;
                if (head) return `• ${head}`;
                if (tail) return `• ${tail}`;
                return null;
              }

              const itemName = src.nameColumn ? row[src.nameColumn] ?? row.name : row.name;
              const itemPrice = src.priceColumn ? row[src.priceColumn] ?? row.price : row.price;

              if (itemName !== undefined) {
                const priceNum = itemPrice !== undefined ? Number(itemPrice) : 0;
                const pricePart =
                  Number.isFinite(priceNum) && priceNum > 0
                    ? ` — Rp ${priceNum.toLocaleString('id-ID')}`
                    : '';
                return `• *${String(itemName).trim()}*${pricePart}`;
              }

              return (
                '• ' +
                Object.entries(row)
                  .filter(([, v]) => v !== null && v !== undefined && String(v).trim() !== '')
                  .map(([k, v]) => `${k}: ${v}`)
                  .join(' • ')
              );
            })
            .filter(Boolean)
            .join('\n');

          if (formatted) {
            chunks.push(`Data Katalog Live (${src.name}):\n${formatted}`);
          }
        }
      } catch {
        // Non-blocking fallback
      }
    }

    return chunks;
  }
}
