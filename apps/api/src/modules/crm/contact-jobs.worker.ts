import * as fs from 'node:fs';
import * as path from 'node:path';
import * as readline from 'node:readline';
import { Injectable, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Worker } from 'bullmq';
import { and, desc, eq, inArray, isNull, sql } from 'drizzle-orm';
import { PinoLogger } from 'nestjs-pino';
import * as XLSX from 'xlsx';
import { normalizePhoneE164, QUEUE_CONTACT_JOBS } from '@crm/shared';
import { AuditLogService } from '../../database/audit-log.service';
import { DatabaseService } from '../../database/database.service';
import {
  contactCustomFields,
  contactGroups,
  contactImportJobs,
  contacts,
  type ImportJobErrorSample,
} from '../../database/schema';
import {
  CONTACT_JOBS_DIR,
  ContactJobsService,
  type ContactExportFilters,
  type ContactJobQueuePayload,
} from './contact-jobs.service';
import {
  decodeContactCursor,
  detectCsvDelimiter,
  encodeContactCursor,
  escapeCsvCell,
  parseCsvLine,
} from './contacts-query.helper';

const CHUNK_SIZE = 500;
const MAX_ERROR_SAMPLES = 200;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

interface ParsedImportContact {
  rowNumber: number;
  phone: string;
  name?: string;
  email?: string;
  tags: string[];
  region?: string;
  address?: string;
  customerType?: 'institution' | 'person';
  customFields: Record<string, string | number | boolean>;
}

function detectCustomerType(name?: string | null): 'institution' | 'person' {
  if (!name) return 'person';
  const instRegex =
    /\b(cv|pt|ud|fa|tb|pd|koperasi|yayasan|toko|agen|reseller|distributor|firma|klinik|sekolah|pondok|pesantren|masjid|lembaga|perkumpulan|grup|group|corp|inc|ltd)\b/i;
  return instRegex.test(name) ? 'institution' : 'person';
}

@Injectable()
export class ContactJobsWorker implements OnModuleInit, OnModuleDestroy {
  private worker?: Worker<ContactJobQueuePayload>;

  constructor(
    private readonly configService: ConfigService,
    private readonly databaseService: DatabaseService,
    private readonly auditLogService: AuditLogService,
    private readonly contactJobsService: ContactJobsService,
    private readonly logger: PinoLogger,
  ) {
    this.logger.setContext(ContactJobsWorker.name);
  }

  onModuleInit(): void {
    this.worker = new Worker<ContactJobQueuePayload>(
      QUEUE_CONTACT_JOBS,
      async (job) => {
        if (job.data.jobType === 'export') {
          await this.processExportJob(job.data.tenantId, job.data.jobId);
        } else {
          await this.processImportJob(job.data.tenantId, job.data.jobId);
        }
      },
      {
        connection: {
          host: this.configService.get<string>('REDIS_HOST', 'localhost'),
          port: Number(this.configService.get<string>('REDIS_PORT', '6379')),
          db: Number(this.configService.get<string>('REDIS_BULLMQ_DB', '0')),
          ...(this.configService.get<string>('REDIS_PASSWORD')
            ? { password: this.configService.get<string>('REDIS_PASSWORD') }
            : {}),
        },
        concurrency: 2,
        lockDuration: 300000,
      },
    );
  }

  private async processImportJob(tenantId: string, jobId: string): Promise<void> {
    const jobRow = await this.contactJobsService.getJob(tenantId, jobId);
    const filePath = jobRow.filePath;
    if (!filePath || !fs.existsSync(filePath)) {
      await this.markJobFailed(tenantId, jobId, 'File upload tidak ditemukan di server.');
      return;
    }

    await this.databaseService.runInTenantTransaction(tenantId, async (tx) =>
      tx
        .update(contactImportJobs)
        .set({ status: 'processing', startedAt: new Date(), updatedAt: new Date() })
        .where(eq(contactImportJobs.id, jobId)),
    );

    const customFieldDefs = await this.databaseService.runInTenantTransaction(tenantId, async (tx) =>
      tx
        .select()
        .from(contactCustomFields)
        .where(isNull(contactCustomFields.deletedAt)),
    );

    const mapping = (jobRow.columnMapping ?? {}) as Record<string, string>;
    const targetGroup = jobRow.targetGroup?.trim() || '';
    const strategy: 'skip' | 'update' = jobRow.duplicateStrategy === 'skip' ? 'skip' : 'update';
    const ext = path.extname(jobRow.fileName || filePath).toLowerCase();

    const errorCsvPath = path.join(CONTACT_JOBS_DIR, `errors-${jobId}.csv`);
    let errorStream: fs.WriteStream | null = null;
    const errorSamples: ImportJobErrorSample[] = [];

    let totalRows = 0;
    let processedRows = 0;
    let createdCount = 0;
    let updatedCount = 0;
    let skippedCount = 0;
    let failedCount = 0;
    let chunk: ParsedImportContact[] = [];

    const recordError = (rowNumber: number, rawPhone: string, reason: string) => {
      failedCount++;
      if (errorSamples.length < MAX_ERROR_SAMPLES) {
        errorSamples.push({ rowNumber, rawPhone: rawPhone || undefined, reason });
      }
      if (!errorStream) {
        errorStream = fs.createWriteStream(errorCsvPath, { encoding: 'utf8' });
        errorStream.write('\uFEFFrow_number,raw_phone,reason\r\n');
      }
      errorStream.write(
        `${rowNumber},${escapeCsvCell(rawPhone)},${escapeCsvCell(reason)}\r\n`,
      );
    };

    const getCell = (rowObj: Record<string, unknown>, targetKey: string, fallbacks: string[]): string => {
      const mappedCol = mapping[targetKey];
      if (mappedCol && mappedCol in rowObj) {
        return String(rowObj[mappedCol] ?? '').trim();
      }
      for (const key of Object.keys(rowObj)) {
        if (fallbacks.includes(key.trim().toLowerCase())) {
          return String(rowObj[key] ?? '').trim();
        }
      }
      return '';
    };

    const handleRow = async (rowNumber: number, rowObj: Record<string, unknown>) => {
      totalRows++;
      const rawPhone = getCell(rowObj, 'phone', ['phone', 'telepon', 'no_hp', 'no hp', 'nomor', 'hp', 'wa', 'whatsapp', 'mobile']);
      const phoneRes = normalizePhoneE164(rawPhone);
      if (!phoneRes.valid) {
        recordError(rowNumber, rawPhone, phoneRes.reason || 'Nomor WhatsApp tidak valid.');
        processedRows++;
        return;
      }

      const name = getCell(rowObj, 'name', ['name', 'nama', 'pelanggan', 'customer']) || undefined;
      const rawEmail = getCell(rowObj, 'email', ['email', 'e-mail']);
      if (rawEmail && !EMAIL_RE.test(rawEmail)) {
        recordError(rowNumber, rawPhone, `Format email tidak valid: ${rawEmail}`);
        processedRows++;
        return;
      }

      const rawTags = getCell(rowObj, 'tags', ['tags', 'tag', 'grup', 'group', 'label']);
      const parsedTags = rawTags
        ? rawTags.split(/[;|,]/).map((t) => t.trim()).filter(Boolean)
        : [];
      const mergedTags = Array.from(
        new Set([...parsedTags, ...(targetGroup ? [targetGroup] : [])]),
      );

      const region = getCell(rowObj, 'region', ['region', 'wilayah', 'kota', 'city']) || undefined;
      const address = getCell(rowObj, 'address', ['address', 'alamat']) || undefined;
      const rawType = getCell(rowObj, 'customerType', ['customertype', 'customer_type', 'tipe']).toLowerCase();
      const customerType: 'institution' | 'person' =
        rawType === 'institution' || rawType === 'institusi'
          ? 'institution'
          : rawType === 'person' || rawType === 'perorangan'
            ? 'person'
            : detectCustomerType(name);

      const customFields: Record<string, string | number | boolean> = {};
      for (const cf of customFieldDefs) {
        const valStr = getCell(rowObj, `customField:${cf.fieldKey}`, [
          cf.fieldKey.toLowerCase(),
          cf.label.toLowerCase(),
        ]);
        if (!valStr) continue;
        if (cf.fieldType === 'number') {
          const num = Number(valStr.replace(/,/g, ''));
          if (!Number.isFinite(num)) {
            recordError(rowNumber, rawPhone, `Nilai kolom "${cf.label}" harus berupa angka.`);
            processedRows++;
            return;
          }
          customFields[cf.fieldKey] = num;
        } else if (cf.fieldType === 'boolean') {
          customFields[cf.fieldKey] = /^(true|ya|yes|1|aktif)$/i.test(valStr);
        } else if (cf.fieldType === 'dropdown' && Array.isArray(cf.options) && cf.options.length > 0) {
          const found = cf.options.find((opt) => opt.toLowerCase() === valStr.toLowerCase());
          if (!found) {
            recordError(rowNumber, rawPhone, `Nilai "${valStr}" tidak ada di pilihan "${cf.label}".`);
            processedRows++;
            return;
          }
          customFields[cf.fieldKey] = found;
        } else {
          customFields[cf.fieldKey] = valStr;
        }
      }

      chunk.push({
        rowNumber,
        phone: phoneRes.normalized,
        name,
        email: rawEmail || undefined,
        tags: mergedTags,
        region,
        address,
        customerType,
        customFields,
      });

      if (chunk.length >= CHUNK_SIZE) {
        const stats = await this.flushImportChunk(tenantId, chunk, strategy);
        createdCount += stats.created;
        updatedCount += stats.updated;
        skippedCount += stats.skipped;
        processedRows += chunk.length;
        chunk = [];

        await this.databaseService.runInTenantTransaction(tenantId, async (tx) =>
          tx
            .update(contactImportJobs)
            .set({
              totalRows,
              processedRows,
              createdCount,
              updatedCount,
              skippedCount,
              failedCount,
              errorSamples,
              updatedAt: new Date(),
            })
            .where(eq(contactImportJobs.id, jobId)),
        );
      }
    };

    try {
      if (ext === '.csv' || ext === '.txt') {
        const rl = readline.createInterface({
          input: fs.createReadStream(filePath, { encoding: 'utf8' }),
          crlfDelay: Infinity,
        });
        let headers: string[] = [];
        let delimiter = ',';
        let fileLineNum = 0;

        for await (const rawLine of rl) {
          fileLineNum++;
          const line = fileLineNum === 1 ? rawLine.replace(/^\uFEFF/, '') : rawLine;
          if (!line.trim()) continue;
          if (headers.length === 0) {
            delimiter = detectCsvDelimiter(line);
            const firstCols = parseCsvLine(line, delimiter);
            const looksLikeHeader =
              /^(phone|telepon|no_hp|no hp|nomor|hp|wa|whatsapp|name|nama|email)/i.test(firstCols[0] ?? '') ||
              firstCols.some((c) => /^(phone|telepon|no_hp|nomor|whatsapp|name|nama|email|grup|tags)$/i.test(c));
            if (looksLikeHeader) {
              headers = firstCols.map((h, idx) => h || `kolom_${idx + 1}`);
              continue;
            }
            headers = ['phone', 'name', 'email', 'tags'];
          }
          const cols = parseCsvLine(line, delimiter);
          const rowObj: Record<string, unknown> = {};
          headers.forEach((h, idx) => {
            rowObj[h] = cols[idx] ?? '';
          });
          await handleRow(fileLineNum, rowObj);
        }
      } else {
        const workbook = XLSX.readFile(filePath, { dense: true });
        const firstSheet = workbook.SheetNames[0];
        if (!firstSheet) {
          throw new Error('File Excel tidak memiliki sheet yang dapat dibaca.');
        }
        const sheet = workbook.Sheets[firstSheet];
        const rows = XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet, { defval: '' });
        for (let i = 0; i < rows.length; i++) {
          await handleRow(i + 2, rows[i]);
        }
      }

      if (chunk.length > 0) {
        const stats = await this.flushImportChunk(tenantId, chunk, strategy);
        createdCount += stats.created;
        updatedCount += stats.updated;
        skippedCount += stats.skipped;
        processedRows += chunk.length;
        chunk = [];
      }

      if (errorStream) {
        await new Promise<void>((resolve) => (errorStream as fs.WriteStream).end(() => resolve()));
      }

      const resultFilePath = failedCount > 0 && fs.existsSync(errorCsvPath) ? errorCsvPath : null;

      await this.databaseService.runInTenantTransaction(tenantId, async (tx) => {
        await tx
          .update(contactImportJobs)
          .set({
            status: 'completed',
            totalRows,
            processedRows,
            createdCount,
            updatedCount,
            skippedCount,
            failedCount,
            errorSamples,
            resultFilePath,
            completedAt: new Date(),
            updatedAt: new Date(),
          })
          .where(eq(contactImportJobs.id, jobId));

        await this.auditLogService.log(tx, {
          tenantId,
          actorUserId: jobRow.createdBy ?? undefined,
          action: 'contacts.bulk_import_completed',
          targetType: 'contact_import_job',
          targetId: jobId,
          metadata: {
            fileName: jobRow.fileName,
            strategy,
            totalRows,
            createdCount,
            updatedCount,
            skippedCount,
            failedCount,
          },
        });
      });

      this.logger.info(
        { tenantId, jobId, totalRows, createdCount, updatedCount, skippedCount, failedCount },
        'Contact bulk import job completed',
      );
    } catch (err) {
      if (errorStream) {
        (errorStream as fs.WriteStream).end();
      }
      const message = err instanceof Error ? err.message : 'Gagal memproses file import kontak.';
      await this.markJobFailed(tenantId, jobId, message);
      this.logger.error({ tenantId, jobId, err: message }, 'Contact bulk import job failed');
    } finally {
      try {
        if (fs.existsSync(filePath)) fs.unlinkSync(filePath);
      } catch {
        // non-fatal cleanup
      }
    }
  }

  private async flushImportChunk(
    tenantId: string,
    chunk: ParsedImportContact[],
    strategy: 'skip' | 'update',
  ): Promise<{ created: number; updated: number; skipped: number }> {
    // Deduplicate within the same chunk by phone
    const dedupMap = new Map<string, ParsedImportContact>();
    let intraChunkSkipped = 0;

    for (const item of chunk) {
      const existingInChunk = dedupMap.get(item.phone);
      if (!existingInChunk) {
        dedupMap.set(item.phone, { ...item });
      } else if (strategy === 'skip') {
        intraChunkSkipped++;
      } else {
        dedupMap.set(item.phone, {
          ...existingInChunk,
          name: item.name || existingInChunk.name,
          email: item.email || existingInChunk.email,
          region: item.region || existingInChunk.region,
          address: item.address || existingInChunk.address,
          tags: Array.from(new Set([...existingInChunk.tags, ...item.tags])),
          customFields: { ...existingInChunk.customFields, ...item.customFields },
        });
      }
    }

    const items = Array.from(dedupMap.values());
    if (items.length === 0) {
      return { created: 0, updated: 0, skipped: intraChunkSkipped };
    }

    const phones = items.map((i) => i.phone);
    const allGroupTags = Array.from(
      new Set(items.flatMap((i) => i.tags).filter((t) => t && !t.startsWith('offer:'))),
    );

    return this.databaseService.runInTenantTransaction(tenantId, async (tx) => {
      const existingRows = await tx
        .select({
          phone: contacts.phone,
          deletedAt: contacts.deletedAt,
        })
        .from(contacts)
        .where(inArray(contacts.phone, phones));

      const existingActivePhones = new Set(
        existingRows.filter((r) => r.deletedAt === null).map((r) => r.phone),
      );
      const existingAnyPhones = new Set(existingRows.map((r) => r.phone));

      let created = 0;
      let updated = 0;
      let skipped = intraChunkSkipped;

      if (strategy === 'skip') {
        const toInsert = items.filter((i) => {
          if (existingAnyPhones.has(i.phone)) {
            skipped++;
            return false;
          }
          return true;
        });

        if (toInsert.length > 0) {
          await tx
            .insert(contacts)
            .values(
              toInsert.map((i) => ({
                tenantId,
                phone: i.phone,
                name: i.name ?? null,
                email: i.email ?? null,
                tags: i.tags,
                optInBroadcast: true,
                isActive: true,
                metadata: {
                  customerType: i.customerType ?? 'person',
                  ...(i.region ? { region: i.region } : {}),
                  ...(i.address ? { address: i.address } : {}),
                  ...(Object.keys(i.customFields).length > 0 ? { customFields: i.customFields } : {}),
                },
              })),
            )
            .onConflictDoNothing({ target: [contacts.tenantId, contacts.phone] });
          created = toInsert.length;
        }
      } else {
        for (const i of items) {
          if (existingActivePhones.has(i.phone)) updated++;
          else created++;
        }

        // Batch upsert preserving opt_in_broadcast = false (opt-out compliance!)
        await tx
          .insert(contacts)
          .values(
            items.map((i) => ({
              tenantId,
              phone: i.phone,
              name: i.name ?? null,
              email: i.email ?? null,
              tags: i.tags,
              optInBroadcast: true,
              isActive: true,
              metadata: {
                customerType: i.customerType ?? 'person',
                ...(i.region ? { region: i.region } : {}),
                ...(i.address ? { address: i.address } : {}),
                ...(Object.keys(i.customFields).length > 0 ? { customFields: i.customFields } : {}),
              },
            })),
          )
          .onConflictDoUpdate({
            target: [contacts.tenantId, contacts.phone],
            set: {
              name: sql`COALESCE(NULLIF(EXCLUDED.name, ''), ${contacts.name})`,
              email: sql`COALESCE(NULLIF(EXCLUDED.email, ''), ${contacts.email})`,
              tags: sql`(
                SELECT COALESCE(array_agg(DISTINCT t), '{}'::text[])
                FROM unnest(${contacts.tags} || EXCLUDED.tags) AS t
                WHERE trim(t) <> ''
              )`,
              metadata: sql`
                (${contacts.metadata} || EXCLUDED.metadata) ||
                jsonb_build_object(
                  'customFields',
                  COALESCE(${contacts.metadata}->'customFields', '{}'::jsonb) ||
                  COALESCE(EXCLUDED.metadata->'customFields', '{}'::jsonb)
                )
              `,
              // Never overwrite opt_in_broadcast = false back to true on bulk import!
              optInBroadcast: sql`CASE WHEN ${contacts.optInBroadcast} = FALSE THEN FALSE ELSE EXCLUDED.opt_in_broadcast END`,
              deletedAt: null,
              deletedBy: null,
              isActive: true,
              updatedAt: new Date(),
            },
          });
      }

      if (allGroupTags.length > 0) {
        await tx
          .insert(contactGroups)
          .values(allGroupTags.map((name) => ({ tenantId, name })))
          .onConflictDoNothing();
      }

      return { created, updated, skipped };
    });
  }

  private async processExportJob(tenantId: string, jobId: string): Promise<void> {
    const jobRow = await this.contactJobsService.getJob(tenantId, jobId);
    const filters = (jobRow.filterSnapshot ?? {}) as ContactExportFilters;

    await this.databaseService.runInTenantTransaction(tenantId, async (tx) =>
      tx
        .update(contactImportJobs)
        .set({ status: 'processing', startedAt: new Date(), updatedAt: new Date() })
        .where(eq(contactImportJobs.id, jobId)),
    );

    try {
      const customFields = await this.databaseService.runInTenantTransaction(tenantId, async (tx) =>
        tx
          .select({ fieldKey: contactCustomFields.fieldKey, label: contactCustomFields.label })
          .from(contactCustomFields)
          .where(isNull(contactCustomFields.deletedAt)),
      );

      const headerRow = [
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

      const aoa: unknown[][] = [headerRow];
      let cursor: string | undefined;
      let processedRows = 0;

      while (true) {
        const decodedCursor = decodeContactCursor(cursor);
        const batch = await this.databaseService.runInTenantTransaction(tenantId, async (tx) => {
          const conditions = await this.contactJobsService.buildFilterConditions(tx, filters);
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
            .limit(1000);
        });

        if (batch.length === 0) break;

        for (const row of batch) {
          const meta = (row.metadata ?? {}) as Record<string, unknown>;
          const customMap = (meta.customFields as Record<string, unknown> | undefined) ?? {};
          aoa.push([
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
          ]);
        }

        processedRows += batch.length;
        if (batch.length < 1000) break;
        const last = batch[batch.length - 1];
        const next = encodeContactCursor(last.updatedAt, last.id);
        if (!next || next === cursor) break;
        cursor = next;
      }

      const ws = XLSX.utils.aoa_to_sheet(aoa);
      const wb = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(wb, ws, 'Kontak_CRM');
      const outputPath = path.join(CONTACT_JOBS_DIR, `export-${jobId}.xlsx`);
      XLSX.writeFile(wb, outputPath);

      await this.databaseService.runInTenantTransaction(tenantId, async (tx) =>
        tx
          .update(contactImportJobs)
          .set({
            status: 'completed',
            totalRows: processedRows,
            processedRows,
            createdCount: processedRows,
            resultFilePath: outputPath,
            completedAt: new Date(),
            updatedAt: new Date(),
          })
          .where(eq(contactImportJobs.id, jobId)),
      );
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Gagal membuat file export Excel.';
      await this.markJobFailed(tenantId, jobId, message);
    }
  }

  private async markJobFailed(tenantId: string, jobId: string, message: string): Promise<void> {
    await this.databaseService.runInTenantTransaction(tenantId, async (tx) =>
      tx
        .update(contactImportJobs)
        .set({
          status: 'failed',
          errorMessage: message.slice(0, 500),
          completedAt: new Date(),
          updatedAt: new Date(),
        })
        .where(eq(contactImportJobs.id, jobId)),
    );
  }

  async onModuleDestroy(): Promise<void> {
    if (this.worker) {
      await this.worker.close();
    }
  }
}
