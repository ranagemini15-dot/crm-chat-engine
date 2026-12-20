import * as fs from 'node:fs';
import * as path from 'node:path';
import * as readline from 'node:readline';
import { Injectable, NotFoundException, OnModuleDestroy } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Queue } from 'bullmq';
import { and, desc, eq, ilike, isNull, or, sql, type SQL } from 'drizzle-orm';
import type { Response } from 'express';
import * as XLSX from 'xlsx';
import { QUEUE_CONTACT_JOBS } from '@crm/shared';
import { DatabaseService } from '../../database/database.service';
import {
  contactCustomFields,
  contactGroups,
  contactImportJobs,
  contacts,
  contactSegments,
} from '../../database/schema';
import {
  buildNoUserGroupSql,
  buildOptInFilterSql,
  buildSegmentWhereSql,
  decodeContactCursor,
  detectCsvDelimiter,
  encodeContactCursor,
  escapeCsvCell,
  parseCsvLine,
  type SegmentRule,
} from './contacts-query.helper';

export interface ContactJobQueuePayload {
  tenantId: string;
  jobId: string;
  jobType: 'import' | 'export';
}

export interface ContactExportFilters {
  search?: string;
  tag?: string;
  active?: string;
  optIn?: string;
  segmentId?: string;
}

export const CONTACT_JOBS_DIR = path.resolve(process.cwd(), 'uploads', 'contact-jobs');

@Injectable()
export class ContactJobsService implements OnModuleDestroy {
  private readonly jobsQueue: Queue<ContactJobQueuePayload>;

  constructor(
    private readonly databaseService: DatabaseService,
    private readonly configService: ConfigService,
  ) {
    fs.mkdirSync(CONTACT_JOBS_DIR, { recursive: true });
    this.jobsQueue = new Queue<ContactJobQueuePayload>(QUEUE_CONTACT_JOBS, {
      connection: {
        host: this.configService.get<string>('REDIS_HOST', 'localhost'),
        port: Number(this.configService.get<string>('REDIS_PORT', '6379')),
        db: Number(this.configService.get<string>('REDIS_BULLMQ_DB', '0')),
        ...(this.configService.get<string>('REDIS_PASSWORD')
          ? { password: this.configService.get<string>('REDIS_PASSWORD') }
          : {}),
      },
    });
  }

  getUploadsDir(): string {
    fs.mkdirSync(CONTACT_JOBS_DIR, { recursive: true });
    return CONTACT_JOBS_DIR;
  }

  resolveSafeFilePath(fileId: string): string {
    const safeName = path.basename(fileId);
    const full = path.resolve(this.getUploadsDir(), safeName);
    if (!full.startsWith(this.getUploadsDir())) {
      throw new NotFoundException('File import tidak valid.');
    }
    return full;
  }

  private autoDetectMapping(
    headers: string[],
    customFields: Array<{ fieldKey: string; label: string }>,
  ): Record<string, string> {
    const mapping: Record<string, string> = {};
    const fieldAliases: Record<string, string[]> = {
      phone: ['phone', 'telepon', 'no_hp', 'no hp', 'nomor', 'hp', 'wa', 'whatsapp', 'mobile', 'telp'],
      name: ['name', 'nama', 'pelanggan', 'customer', 'nama pelanggan', 'full_name', 'fullname'],
      email: ['email', 'e-mail', 'surel'],
      tags: ['tags', 'tag', 'grup', 'group', 'kategori', 'label', 'labels'],
      region: ['region', 'wilayah', 'kota', 'city', 'area', 'provinsi'],
      address: ['address', 'alamat', 'alamat lengkap'],
      customerType: ['customertype', 'customer_type', 'tipe', 'tipe kontak', 'jenis'],
    };

    for (const h of headers) {
      const normalized = h.trim().toLowerCase();
      if (!normalized) continue;

      let matched = false;
      for (const [target, aliases] of Object.entries(fieldAliases)) {
        if (!mapping[target] && aliases.includes(normalized)) {
          mapping[target] = h;
          matched = true;
          break;
        }
      }
      if (matched) continue;

      for (const cf of customFields) {
        const keyLower = cf.fieldKey.toLowerCase();
        const labelLower = cf.label.toLowerCase();
        if (normalized === keyLower || normalized === labelLower) {
          mapping[`customField:${cf.fieldKey}`] = h;
          break;
        }
      }
    }

    if (!mapping.phone && headers.length > 0) {
      mapping.phone = headers[0];
    }
    return mapping;
  }

  async previewImportFile(tenantId: string, filePath: string, originalName: string) {
    const customFields = await this.databaseService.runInTenantTransaction(tenantId, async (tx) =>
      tx
        .select({ fieldKey: contactCustomFields.fieldKey, label: contactCustomFields.label })
        .from(contactCustomFields)
        .where(isNull(contactCustomFields.deletedAt)),
    );

    const ext = path.extname(originalName).toLowerCase();
    let headers: string[] = [];
    const sampleRows: Record<string, string>[] = [];
    let estimatedTotalRows = 0;

    if (ext === '.csv' || ext === '.txt') {
      const rl = readline.createInterface({
        input: fs.createReadStream(filePath, { encoding: 'utf8' }),
        crlfDelay: Infinity,
      });

      let delimiter = ',';
      let lineIndex = 0;
      for await (const rawLine of rl) {
        const cleanLine = lineIndex === 0 ? rawLine.replace(/^\uFEFF/, '') : rawLine;
        if (!cleanLine.trim()) continue;
        if (lineIndex === 0) {
          delimiter = detectCsvDelimiter(cleanLine);
          headers = parseCsvLine(cleanLine, delimiter).map((h, idx) => h || `kolom_${idx + 1}`);
        } else {
          estimatedTotalRows++;
          if (sampleRows.length < 10) {
            const cols = parseCsvLine(cleanLine, delimiter);
            const obj: Record<string, string> = {};
            headers.forEach((h, idx) => {
              obj[h] = cols[idx] ?? '';
            });
            sampleRows.push(obj);
          }
        }
        lineIndex++;
      }
    } else {
      const workbook = XLSX.readFile(filePath, { sheetRows: 15, dense: true });
      const firstSheet = workbook.SheetNames[0];
      if (firstSheet) {
        const sheet = workbook.Sheets[firstSheet];
        const rows = XLSX.utils.sheet_to_json<unknown[]>(sheet, { header: 1, defval: '' });
        if (rows.length > 0) {
          headers = (rows[0] ?? []).map((cell, idx) => String(cell ?? '').trim() || `kolom_${idx + 1}`);
          for (let i = 1; i < rows.length && sampleRows.length < 10; i++) {
            const rowArr = rows[i] ?? [];
            const obj: Record<string, string> = {};
            headers.forEach((h, idx) => {
              obj[h] = String(rowArr[idx] ?? '').trim();
            });
            sampleRows.push(obj);
          }
        }
        const ref = sheet['!ref'];
        if (ref) {
          const decoded = XLSX.utils.decode_range(ref);
          estimatedTotalRows = Math.max(0, decoded.e.r);
        } else {
          estimatedTotalRows = Math.max(0, rows.length - 1);
        }
      }
    }

    const suggestedMapping = this.autoDetectMapping(headers, customFields);
    return {
      uploadedFileId: path.basename(filePath),
      fileName: originalName,
      headers,
      sampleRows,
      suggestedMapping,
      estimatedTotalRows,
    };
  }

  async enqueueImportJob(params: {
    tenantId: string;
    userId?: string;
    fileName: string;
    filePath: string;
    duplicateStrategy: 'skip' | 'update';
    targetGroup?: string;
    columnMapping?: Record<string, string>;
  }) {
    const [job] = await this.databaseService.runInTenantTransaction(params.tenantId, async (tx) =>
      tx
        .insert(contactImportJobs)
        .values({
          tenantId: params.tenantId,
          jobType: 'import',
          status: 'queued',
          fileName: params.fileName,
          filePath: params.filePath,
          duplicateStrategy: params.duplicateStrategy,
          targetGroup: params.targetGroup?.trim() || null,
          columnMapping: params.columnMapping ?? {},
          createdBy: params.userId ?? null,
        })
        .returning(),
    );

    await this.jobsQueue.add(
      'import',
      { tenantId: params.tenantId, jobId: job.id, jobType: 'import' },
      {
        jobId: `contact-import-${job.id}`,
        removeOnComplete: 200,
        removeOnFail: 200,
        attempts: 2,
        backoff: { type: 'exponential', delay: 2000 },
      },
    );

    return job;
  }

  async enqueueExportJob(params: {
    tenantId: string;
    userId?: string;
    filters: ContactExportFilters;
  }) {
    const [job] = await this.databaseService.runInTenantTransaction(params.tenantId, async (tx) =>
      tx
        .insert(contactImportJobs)
        .values({
          tenantId: params.tenantId,
          jobType: 'export',
          status: 'queued',
          fileName: `export-kontak-${new Date().toISOString().slice(0, 10)}.xlsx`,
          filterSnapshot: params.filters as Record<string, unknown>,
          createdBy: params.userId ?? null,
        })
        .returning(),
    );

    await this.jobsQueue.add(
      'export',
      { tenantId: params.tenantId, jobId: job.id, jobType: 'export' },
      {
        jobId: `contact-export-${job.id}`,
        removeOnComplete: 200,
        removeOnFail: 200,
        attempts: 2,
      },
    );

    return job;
  }

  async listJobs(tenantId: string, limit = 20) {
    const safeLimit = Math.min(Math.max(limit, 1), 50);
    return this.databaseService.runInTenantTransaction(tenantId, async (tx) =>
      tx
        .select({
          id: contactImportJobs.id,
          jobType: contactImportJobs.jobType,
          status: contactImportJobs.status,
          fileName: contactImportJobs.fileName,
          duplicateStrategy: contactImportJobs.duplicateStrategy,
          targetGroup: contactImportJobs.targetGroup,
          totalRows: contactImportJobs.totalRows,
          processedRows: contactImportJobs.processedRows,
          createdCount: contactImportJobs.createdCount,
          updatedCount: contactImportJobs.updatedCount,
          skippedCount: contactImportJobs.skippedCount,
          failedCount: contactImportJobs.failedCount,
          errorSamples: contactImportJobs.errorSamples,
          hasDownloadFile: sql<boolean>`${contactImportJobs.resultFilePath} IS NOT NULL`,
          errorMessage: contactImportJobs.errorMessage,
          startedAt: contactImportJobs.startedAt,
          completedAt: contactImportJobs.completedAt,
          createdAt: contactImportJobs.createdAt,
        })
        .from(contactImportJobs)
        .orderBy(desc(contactImportJobs.createdAt))
        .limit(safeLimit),
    );
  }

  async getJob(tenantId: string, jobId: string) {
    const [row] = await this.databaseService.runInTenantTransaction(tenantId, async (tx) =>
      tx
        .select()
        .from(contactImportJobs)
        .where(eq(contactImportJobs.id, jobId))
        .limit(1),
    );
    if (!row) {
      throw new NotFoundException('Job import/export tidak ditemukan.');
    }
    return row;
  }

  async buildFilterConditions(
    tx: Parameters<Parameters<DatabaseService['runInTenantTransaction']>[1]>[0],
    filters: ContactExportFilters,
  ): Promise<SQL[]> {
    const conditions: SQL[] = [isNull(contacts.deletedAt)];

    if (filters.active === 'true') {
      conditions.push(eq(contacts.isActive, true));
    } else if (filters.active === 'false') {
      conditions.push(eq(contacts.isActive, false));
    }

    const optInSql = buildOptInFilterSql(filters.optIn);
    if (optInSql) conditions.push(optInSql);

    if (filters.tag && filters.tag !== 'ALL') {
      if (filters.tag === '__NONE__') {
        conditions.push(buildNoUserGroupSql());
      } else {
        const allGroups = await tx
          .select({ id: contactGroups.id, name: contactGroups.name, parentId: contactGroups.parentId })
          .from(contactGroups)
          .where(isNull(contactGroups.deletedAt));

        const targetGroup = allGroups.find((g) => g.name === filters.tag);
        if (targetGroup) {
          const subtreeNames = new Set<string>([targetGroup.name]);
          const stack = [targetGroup.id];
          const visited = new Set<string>();
          while (stack.length > 0) {
            const curr = stack.pop()!;
            if (visited.has(curr)) continue;
            visited.add(curr);
            const grp = allGroups.find((g) => g.id === curr);
            if (grp) subtreeNames.add(grp.name);
            for (const child of allGroups) {
              if (child.parentId === curr) stack.push(child.id);
            }
          }
          const namesArray = Array.from(subtreeNames);
          conditions.push(
            sql`${contacts.tags} && ARRAY[${sql.join(
              namesArray.map((n) => sql`${n}`),
              sql`, `,
            )}]::text[]`,
          );
        } else {
          conditions.push(sql`${filters.tag} = ANY(${contacts.tags})`);
        }
      }
    }

    if (filters.search && filters.search.trim()) {
      const terms = filters.search
        .split(';')
        .map((t) => t.trim())
        .filter(Boolean)
        .slice(0, 10);
      if (terms.length > 0) {
        const termClauses = terms.map((term) => {
          const pattern = `%${term}%`;
          return or(
            ilike(contacts.name, pattern),
            ilike(contacts.phone, pattern),
            ilike(contacts.email, pattern),
            ilike(contacts.erpPartnerCode, pattern),
            sql`EXISTS (SELECT 1 FROM unnest(${contacts.tags}) AS _st WHERE _st ILIKE ${pattern})`,
          )!;
        });
        conditions.push(or(...termClauses)!);
      }
    }

    if (filters.segmentId && filters.segmentId !== 'NONE') {
      const [seg] = await tx
        .select()
        .from(contactSegments)
        .where(and(eq(contactSegments.id, filters.segmentId), isNull(contactSegments.deletedAt)))
        .limit(1);
      if (seg) {
        const segSql = buildSegmentWhereSql(
          seg.rules as SegmentRule[],
          seg.matchMode === 'any' ? 'any' : 'all',
        );
        if (segSql) conditions.push(segSql);
      }
    }

    return conditions;
  }

  async streamCsvExport(tenantId: string, filters: ContactExportFilters, res: Response): Promise<void> {
    const customFields = await this.databaseService.runInTenantTransaction(tenantId, async (tx) =>
      tx
        .select({ fieldKey: contactCustomFields.fieldKey, label: contactCustomFields.label })
        .from(contactCustomFields)
        .where(isNull(contactCustomFields.deletedAt)),
    );

    const fileName = `kontak-crm-${new Date().toISOString().slice(0, 10)}.csv`;
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${fileName}"`);
    res.setHeader('X-Content-Type-Options', 'nosniff');

    // UTF-8 BOM so Microsoft Excel renders Indonesian characters properly
    const headerCols = [
      'phone',
      'name',
      'email',
      'tags',
      'customer_type',
      'region',
      'address',
      'lead_score',
      'opt_in_broadcast',
      'is_active',
      ...customFields.map((cf) => cf.fieldKey),
    ];
    res.write(`\uFEFF${headerCols.map(escapeCsvCell).join(',')}\r\n`);

    let cursor: string | undefined;
    const batchSize = 1000;

    while (true) {
      const decodedCursor = decodeContactCursor(cursor);
      const batch = await this.databaseService.runInTenantTransaction(tenantId, async (tx) => {
        const conditions = await this.buildFilterConditions(tx, filters);
        if (decodedCursor) {
          conditions.push(
            sql`(${contacts.updatedAt}, ${contacts.id}) < (${decodedCursor.ts}::timestamptz, ${decodedCursor.id}::uuid)`,
          );
        }
        return tx
          .select({
            id: contacts.id,
            phone: contacts.phone,
            name: contacts.name,
            email: contacts.email,
            tags: contacts.tags,
            metadata: contacts.metadata,
            leadScore: contacts.leadScore,
            optInBroadcast: contacts.optInBroadcast,
            isActive: contacts.isActive,
            updatedAt: contacts.updatedAt,
          })
          .from(contacts)
          .where(and(...conditions))
          .orderBy(desc(contacts.updatedAt), desc(contacts.id))
          .limit(batchSize);
      });

      if (batch.length === 0) break;

      const lines: string[] = [];
      for (const row of batch) {
        const meta = (row.metadata ?? {}) as Record<string, unknown>;
        const customMap = (meta.customFields as Record<string, unknown> | undefined) ?? {};
        const cols = [
          row.phone,
          row.name ?? '',
          row.email ?? '',
          (row.tags ?? []).filter((t) => !t.startsWith('offer:')).join(';'),
          meta.customerType ?? '',
          meta.region ?? '',
          meta.address ?? '',
          row.leadScore,
          row.optInBroadcast ? 'YA' : 'TIDAK',
          row.isActive ? 'AKTIF' : 'NONAKTIF',
          ...customFields.map((cf) => customMap[cf.fieldKey] ?? ''),
        ];
        lines.push(cols.map(escapeCsvCell).join(','));
      }
      res.write(`${lines.join('\r\n')}\r\n`);

      if (batch.length < batchSize) break;
      const last = batch[batch.length - 1];
      const next = encodeContactCursor(last.updatedAt, last.id);
      if (!next || next === cursor) break;
      cursor = next;
    }

    res.end();
  }

  async onModuleDestroy(): Promise<void> {
    await this.jobsQueue.close();
  }
}
