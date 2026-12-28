import { randomUUID } from 'crypto';
import * as fs from 'fs';
import * as path from 'path';
import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { sql } from 'drizzle-orm';
import { PinoLogger } from 'nestjs-pino';
import { CryptoService } from '../../common/crypto.service';
import { DatabaseService } from '../../database/database.service';
import { S3SigV4Client, validateStorageEndpoint } from './s3-sigv4.client';
import {
  STORAGE_PROVIDER_PRESETS,
  type MediaStorageConfig,
  type MediaStorageCredentials,
  type MediaStorageProvider,
  type MediaStoragePublicView,
  type MediaStorageTestResult,
  type UpdateMediaStorageInput,
} from './storage.types';

const CACHE_TTL_MS = 15_000;
const S3_URI_PREFIX = 's3://';

const VALID_PROVIDERS = new Set<MediaStorageProvider>([
  'local',
  'minio',
  'rustfs',
  'gcs',
  'aws_s3',
  'cloudflare_r2',
  's3_custom',
]);

interface LoadedStorageState {
  config: MediaStorageConfig;
  credentials: MediaStorageCredentials | null;
  encryptedCredentials: string | null;
  updatedAt: string | null;
}

function maskAccessKey(raw?: string | null): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (trimmed.length <= 6) return `${trimmed.slice(0, 2)}••••`;
  return `${trimmed.slice(0, 4)}••••${trimmed.slice(-2)}`;
}

function sanitizePrefix(raw?: string | null): string {
  if (!raw) return '';
  return raw
    .trim()
    .replace(/\\/g, '/')
    .replace(/^\/+|\/+$/g, '')
    .replace(/\.\./g, '');
}

function normalizeProvider(raw?: unknown): MediaStorageProvider {
  if (typeof raw === 'string' && VALID_PROVIDERS.has(raw as MediaStorageProvider)) {
    return raw as MediaStorageProvider;
  }
  return 'local';
}

function parseStoredConfig(raw: unknown): MediaStorageConfig {
  const obj = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  const provider = normalizeProvider(obj.provider);
  return {
    provider,
    endpoint: typeof obj.endpoint === 'string' ? obj.endpoint.trim() : '',
    region: typeof obj.region === 'string' ? obj.region.trim() : '',
    bucket: typeof obj.bucket === 'string' ? obj.bucket.trim() : '',
    forcePathStyle:
      typeof obj.forcePathStyle === 'boolean'
        ? obj.forcePathStyle
        : provider !== 'aws_s3',
    publicBaseUrl: typeof obj.publicBaseUrl === 'string' ? obj.publicBaseUrl.trim() : '',
    keyPrefix: sanitizePrefix(typeof obj.keyPrefix === 'string' ? obj.keyPrefix : ''),
    fallbackToLocal:
      typeof obj.fallbackToLocal === 'boolean' ? obj.fallbackToLocal : true,
    lastTestedAt: typeof obj.lastTestedAt === 'string' ? obj.lastTestedAt : null,
    lastTestStatus:
      obj.lastTestStatus === 'ok' || obj.lastTestStatus === 'error'
        ? obj.lastTestStatus
        : null,
    lastTestMessage:
      typeof obj.lastTestMessage === 'string' ? obj.lastTestMessage : null,
    lastTestLatencyMs:
      typeof obj.lastTestLatencyMs === 'number' ? obj.lastTestLatencyMs : null,
  };
}

@Injectable()
export class StorageService {
  private cache: { state: LoadedStorageState; expiresAt: number } | null = null;

  constructor(
    private readonly databaseService: DatabaseService,
    private readonly configService: ConfigService,
    private readonly cryptoService: CryptoService,
    private readonly logger: PinoLogger,
  ) {
    this.logger.setContext(StorageService.name);
  }

  invalidateCache(): void {
    this.cache = null;
  }

  private getEnvMinioInfo(): {
    detected: boolean;
    endpoint: string | null;
    bucket: string | null;
    accessKeyId: string | null;
    secretAccessKey: string | null;
  } {
    const accessKeyId = this.configService.get<string>('MINIO_ROOT_USER', '').trim();
    const secretAccessKey = this.configService.get<string>('MINIO_ROOT_PASSWORD', '').trim();
    const rawBase = this.configService.get<string>('MINIO_BASE_URL', '').trim();
    const port = this.configService.get<string>('MINIO_API_PORT', '9000').trim();
    const bucket = this.configService.get<string>('MINIO_BUCKET', 'crm-media').trim();
    const endpoint = rawBase || (accessKeyId && secretAccessKey ? `http://localhost:${port}` : '');
    return {
      detected: Boolean(accessKeyId && secretAccessKey),
      endpoint: endpoint ? endpoint.replace(/\/+$/, '') : null,
      bucket: bucket || 'crm-media',
      accessKeyId: accessKeyId || null,
      secretAccessKey: secretAccessKey || null,
    };
  }

  private decryptCredentials(encrypted: string | null): MediaStorageCredentials | null {
    if (!encrypted) return null;
    try {
      const json = this.cryptoService.decrypt(encrypted);
      const parsed = JSON.parse(json) as Partial<MediaStorageCredentials>;
      if (parsed.accessKeyId && parsed.secretAccessKey) {
        return {
          accessKeyId: String(parsed.accessKeyId),
          secretAccessKey: String(parsed.secretAccessKey),
        };
      }
      return null;
    } catch (err) {
      this.logger.warn(
        { error: err instanceof Error ? err.message : String(err) },
        'Failed to decrypt media_storage_encrypted_credentials; falling back to local',
      );
      return null;
    }
  }

  private async loadState(bypassCache = false): Promise<LoadedStorageState> {
    if (!bypassCache && this.cache && Date.now() < this.cache.expiresAt) {
      return this.cache.state;
    }

    try {
      const res = await this.databaseService.db.execute<{
        media_storage_config: Record<string, unknown> | null;
        media_storage_encrypted_credentials: string | null;
        updated_at: string | null;
      }>(sql`SELECT * FROM get_platform_media_storage()`);

      const row = res.rows[0];
      const config = parseStoredConfig(row?.media_storage_config);
      const encryptedCredentials = row?.media_storage_encrypted_credentials ?? null;
      const credentials = this.decryptCredentials(encryptedCredentials);
      const state: LoadedStorageState = {
        config,
        credentials,
        encryptedCredentials,
        updatedAt: row?.updated_at ?? null,
      };
      this.cache = { state, expiresAt: Date.now() + CACHE_TTL_MS };
      return state;
    } catch (err) {
      this.logger.warn(
        { error: err instanceof Error ? err.message : String(err) },
        'get_platform_media_storage unavailable; using local storage fallback',
      );
      return {
        config: { provider: 'local', fallbackToLocal: true },
        credentials: null,
        encryptedCredentials: null,
        updatedAt: null,
      };
    }
  }

  private toPublicView(state: LoadedStorageState): MediaStoragePublicView {
    const envMinio = this.getEnvMinioInfo();
    const { config, credentials, updatedAt } = state;
    return {
      provider: config.provider,
      endpoint: config.endpoint ?? '',
      region: config.region ?? '',
      bucket: config.bucket ?? '',
      forcePathStyle: config.forcePathStyle ?? config.provider !== 'aws_s3',
      publicBaseUrl: config.publicBaseUrl ?? '',
      keyPrefix: config.keyPrefix ?? '',
      fallbackToLocal: config.fallbackToLocal ?? true,
      hasCredentials: Boolean(credentials?.accessKeyId && credentials?.secretAccessKey),
      accessKeyMasked: maskAccessKey(credentials?.accessKeyId),
      lastTestedAt: config.lastTestedAt ?? null,
      lastTestStatus: config.lastTestStatus ?? null,
      lastTestMessage: config.lastTestMessage ?? null,
      lastTestLatencyMs: config.lastTestLatencyMs ?? null,
      updatedAt,
      envMinioDetected: envMinio.detected,
      envMinioEndpoint: envMinio.endpoint,
      envMinioBucket: envMinio.bucket,
      presets: STORAGE_PROVIDER_PRESETS,
    };
  }

  async getPublicSettings(): Promise<MediaStoragePublicView> {
    const state = await this.loadState(true);
    return this.toPublicView(state);
  }

  private resolveEffectiveCredentials(
    input: UpdateMediaStorageInput,
    existing: MediaStorageCredentials | null,
  ): {
    credentials: MediaStorageCredentials | null;
    shouldUpdateEncrypted: boolean;
    encryptedValue: string | null;
  } {
    if (input.provider === 'local' || input.clearCredentials) {
      return {
        credentials: null,
        shouldUpdateEncrypted: true,
        encryptedValue: null,
      };
    }

    if (input.useEnvMinioCredentials) {
      const envMinio = this.getEnvMinioInfo();
      if (!envMinio.detected || !envMinio.accessKeyId || !envMinio.secretAccessKey) {
        throw new Error('Kredensial MinIO bawaan server tidak ditemukan di environment.');
      }
      const creds: MediaStorageCredentials = {
        accessKeyId: envMinio.accessKeyId,
        secretAccessKey: envMinio.secretAccessKey,
      };
      return {
        credentials: creds,
        shouldUpdateEncrypted: true,
        encryptedValue: this.cryptoService.encrypt(JSON.stringify(creds)),
      };
    }

    const rawAccess = input.accessKeyId?.trim() ?? '';
    const rawSecret = input.secretAccessKey?.trim() ?? '';
    if (rawAccess || rawSecret) {
      const accessKeyId = rawAccess || existing?.accessKeyId || '';
      const secretAccessKey = rawSecret || existing?.secretAccessKey || '';
      if (!accessKeyId || !secretAccessKey) {
        throw new Error('Access Key dan Secret Key keduanya wajib diisi.');
      }
      const creds: MediaStorageCredentials = { accessKeyId, secretAccessKey };
      return {
        credentials: creds,
        shouldUpdateEncrypted: true,
        encryptedValue: this.cryptoService.encrypt(JSON.stringify(creds)),
      };
    }

    return {
      credentials: existing,
      shouldUpdateEncrypted: false,
      encryptedValue: null,
    };
  }

  private buildValidatedConfig(input: UpdateMediaStorageInput, prev: MediaStorageConfig): MediaStorageConfig {
    const provider = normalizeProvider(input.provider);
    if (provider === 'local') {
      return {
        provider: 'local',
        endpoint: '',
        region: '',
        bucket: '',
        forcePathStyle: true,
        publicBaseUrl: '',
        keyPrefix: sanitizePrefix(input.keyPrefix),
        fallbackToLocal: true,
        lastTestedAt: prev.provider === 'local' ? prev.lastTestedAt ?? null : null,
        lastTestStatus: prev.provider === 'local' ? prev.lastTestStatus ?? null : null,
        lastTestMessage: prev.provider === 'local' ? prev.lastTestMessage ?? null : null,
        lastTestLatencyMs: prev.provider === 'local' ? prev.lastTestLatencyMs ?? null : null,
      };
    }

    const preset = STORAGE_PROVIDER_PRESETS.find((p) => p.id === provider);
    const region = (input.region?.trim() || preset?.defaultRegion || 'us-east-1').trim();
    const rawEndpoint =
      input.endpoint?.trim() ||
      (provider === 'aws_s3'
        ? `https://s3.${region}.amazonaws.com`
        : provider === 'gcs'
          ? 'https://storage.googleapis.com'
          : '');
    const validatedUrl = validateStorageEndpoint(rawEndpoint);
    const endpoint = `${validatedUrl.protocol}//${validatedUrl.host}${validatedUrl.pathname.replace(/\/+$/, '')}`;
    const bucket = (input.bucket?.trim() || '').trim();
    if (!bucket) {
      throw new Error('Nama bucket wajib diisi untuk penyimpanan cloud / S3.');
    }

    const publicBaseUrl = (input.publicBaseUrl?.trim() || '').replace(/\/+$/, '');
    if (publicBaseUrl) {
      validateStorageEndpoint(publicBaseUrl);
    }

    return {
      provider,
      endpoint,
      region,
      bucket,
      forcePathStyle:
        typeof input.forcePathStyle === 'boolean'
          ? input.forcePathStyle
          : preset?.defaultForcePathStyle ?? true,
      publicBaseUrl,
      keyPrefix: sanitizePrefix(input.keyPrefix),
      fallbackToLocal:
        typeof input.fallbackToLocal === 'boolean' ? input.fallbackToLocal : true,
      lastTestedAt: prev.lastTestedAt ?? null,
      lastTestStatus: prev.lastTestStatus ?? null,
      lastTestMessage: prev.lastTestMessage ?? null,
      lastTestLatencyMs: prev.lastTestLatencyMs ?? null,
    };
  }

  async updateSettings(input: UpdateMediaStorageInput): Promise<MediaStoragePublicView> {
    const current = await this.loadState(true);
    const nextConfig = this.buildValidatedConfig(input, current.config);
    const { credentials, shouldUpdateEncrypted, encryptedValue } =
      this.resolveEffectiveCredentials(input, current.credentials);

    if (nextConfig.provider !== 'local' && !credentials) {
      throw new Error('Access Key dan Secret Key wajib diisi saat mengaktifkan penyimpanan S3/Cloud.');
    }

    const res = await this.databaseService.db.execute<{
      media_storage_config: Record<string, unknown>;
      media_storage_encrypted_credentials: string | null;
      updated_at: string;
    }>(
      sql`SELECT * FROM super_admin_update_platform_media_storage(
        ${JSON.stringify(nextConfig)}::jsonb,
        ${shouldUpdateEncrypted}::boolean,
        ${shouldUpdateEncrypted ? encryptedValue : null}::text
      )`,
    );

    this.invalidateCache();
    const row = res.rows[0];
    const updatedState: LoadedStorageState = {
      config: parseStoredConfig(row?.media_storage_config ?? nextConfig),
      encryptedCredentials: row?.media_storage_encrypted_credentials ?? null,
      credentials: this.decryptCredentials(row?.media_storage_encrypted_credentials ?? null),
      updatedAt: row?.updated_at ?? new Date().toISOString(),
    };
    this.cache = { state: updatedState, expiresAt: Date.now() + CACHE_TTL_MS };
    return this.toPublicView(updatedState);
  }

  async testConnection(input?: Partial<UpdateMediaStorageInput>): Promise<MediaStorageTestResult> {
    const current = await this.loadState(true);
    const isTestingSavedOnly = !input || Object.keys(input).length === 0;
    const merged: UpdateMediaStorageInput = isTestingSavedOnly
      ? {
          provider: current.config.provider,
          endpoint: current.config.endpoint,
          region: current.config.region,
          bucket: current.config.bucket,
          forcePathStyle: current.config.forcePathStyle,
          publicBaseUrl: current.config.publicBaseUrl,
          keyPrefix: current.config.keyPrefix,
          fallbackToLocal: current.config.fallbackToLocal,
        }
      : {
          provider: input.provider ?? current.config.provider,
          endpoint: input.endpoint ?? current.config.endpoint,
          region: input.region ?? current.config.region,
          bucket: input.bucket ?? current.config.bucket,
          forcePathStyle: input.forcePathStyle ?? current.config.forcePathStyle,
          publicBaseUrl: input.publicBaseUrl ?? current.config.publicBaseUrl,
          keyPrefix: input.keyPrefix ?? current.config.keyPrefix,
          fallbackToLocal: input.fallbackToLocal ?? current.config.fallbackToLocal,
          accessKeyId: input.accessKeyId,
          secretAccessKey: input.secretAccessKey,
          useEnvMinioCredentials: input.useEnvMinioCredentials,
        };

    let result: MediaStorageTestResult;
    if (merged.provider === 'local') {
      const start = Date.now();
      const probeDir = path.resolve(process.cwd(), 'uploads', '.probe');
      const probeFile = path.join(probeDir, `probe-${randomUUID()}.txt`);
      const probeText = `local-ok-${Date.now()}`;
      try {
        fs.mkdirSync(probeDir, { recursive: true });
        fs.writeFileSync(probeFile, probeText, 'utf8');
        const readBack = fs.readFileSync(probeFile, 'utf8');
        fs.unlinkSync(probeFile);
        result =
          readBack === probeText
            ? {
                ok: true,
                provider: 'local',
                latencyMs: Date.now() - start,
                message: 'Disk lokal server siap digunakan (uji tulis, baca, dan hapus berhasil).',
              }
            : {
                ok: false,
                provider: 'local',
                latencyMs: Date.now() - start,
                message: 'Isi file uji di disk lokal tidak sesuai saat dibaca ulang.',
              };
      } catch (err) {
        result = {
          ok: false,
          provider: 'local',
          latencyMs: Date.now() - start,
          message: 'Tidak dapat menulis ke folder uploads/ di server.',
          detail: err instanceof Error ? err.message : String(err),
        };
      }
    } else {
      try {
        const cfg = this.buildValidatedConfig(merged, current.config);
        const { credentials } = this.resolveEffectiveCredentials(merged, current.credentials);
        if (!credentials) {
          return {
            ok: false,
            provider: cfg.provider,
            latencyMs: 0,
            message: 'Access Key dan Secret Key wajib diisi sebelum menguji koneksi.',
          };
        }
        const client = new S3SigV4Client({
          provider: cfg.provider,
          endpoint: cfg.endpoint || '',
          region: cfg.region || 'us-east-1',
          bucket: cfg.bucket || '',
          accessKeyId: credentials.accessKeyId,
          secretAccessKey: credentials.secretAccessKey,
          forcePathStyle: cfg.forcePathStyle ?? true,
          timeoutMs: 12000,
        });
        result = await client.testRoundTrip(cfg.keyPrefix ?? '');
      } catch (err) {
        return {
          ok: false,
          provider: normalizeProvider(merged.provider),
          latencyMs: 0,
          message: err instanceof Error ? err.message : 'Konfigurasi penyimpanan tidak valid.',
        };
      }
    }

    if (isTestingSavedOnly || merged.provider === current.config.provider) {
      const nextCfg: MediaStorageConfig = {
        ...current.config,
        lastTestedAt: new Date().toISOString(),
        lastTestStatus: result.ok ? 'ok' : 'error',
        lastTestMessage: result.message,
        lastTestLatencyMs: result.latencyMs,
      };
      await this.databaseService.db
        .execute(
          sql`SELECT * FROM super_admin_update_platform_media_storage(
            ${JSON.stringify(nextCfg)}::jsonb,
            false::boolean,
            NULL::text
          )`,
        )
        .catch(() => null);
      this.invalidateCache();
    }

    return result;
  }

  private getActiveS3Client(state: LoadedStorageState): S3SigV4Client | null {
    if (state.config.provider === 'local') return null;
    if (!state.credentials || !state.config.bucket || !state.config.endpoint) return null;
    try {
      return new S3SigV4Client({
        provider: state.config.provider,
        endpoint: state.config.endpoint,
        region: state.config.region || 'us-east-1',
        bucket: state.config.bucket,
        accessKeyId: state.credentials.accessKeyId,
        secretAccessKey: state.credentials.secretAccessKey,
        forcePathStyle: state.config.forcePathStyle ?? state.config.provider !== 'aws_s3',
        timeoutMs: 60000,
      });
    } catch {
      return null;
    }
  }

  private buildObjectKey(prefix: string | undefined, tenantId: string, folder: string, fileName: string): string {
    const cleanPrefix = sanitizePrefix(prefix);
    const parts = [cleanPrefix, tenantId, folder, fileName].filter((p) => p.length > 0);
    return parts.join('/');
  }

  private buildLocalPath(tenantId: string, folder: string, fileName: string): string {
    const dir = path.resolve(process.cwd(), 'uploads', folder, tenantId);
    return path.join(dir, fileName);
  }

  async putMedia(params: {
    tenantId: string;
    folder: 'bot-media' | 'inbox-media' | 'knowledge-docs';
    fileName: string;
    buffer: Buffer;
    contentType: string;
  }): Promise<{ storageRef: string; provider: MediaStorageProvider; objectKey?: string }> {
    const state = await this.loadState();
    const s3 = this.getActiveS3Client(state);

    if (s3 && state.config.bucket) {
      const key = this.buildObjectKey(
        state.config.keyPrefix,
        params.tenantId,
        params.folder,
        params.fileName,
      );
      try {
        await s3.putObject(key, params.buffer, params.contentType);
        return {
          storageRef: `${S3_URI_PREFIX}${state.config.bucket}/${key}`,
          provider: state.config.provider,
          objectKey: key,
        };
      } catch (err) {
        this.logger.warn(
          {
            tenantId: params.tenantId,
            provider: state.config.provider,
            key,
            error: err instanceof Error ? err.message : String(err),
          },
          'Upload to S3 media storage failed',
        );
        if (!state.config.fallbackToLocal) {
          throw err;
        }
      }
    }

    const fullPath = this.buildLocalPath(params.tenantId, params.folder, params.fileName);
    fs.mkdirSync(path.dirname(fullPath), { recursive: true });
    fs.writeFileSync(fullPath, params.buffer);
    return { storageRef: fullPath, provider: 'local' };
  }

  async readMedia(storedRef: string): Promise<{ buffer: Buffer; contentType?: string } | null> {
    if (!storedRef) return null;

    if (storedRef.startsWith(S3_URI_PREFIX)) {
      const rest = storedRef.slice(S3_URI_PREFIX.length);
      const slashIdx = rest.indexOf('/');
      if (slashIdx <= 0) return null;
      const bucketFromRef = rest.slice(0, slashIdx);
      const key = rest.slice(slashIdx + 1);
      const state = await this.loadState();
      if (!state.credentials || !state.config.endpoint) return null;
      try {
        const s3 = new S3SigV4Client({
          provider: state.config.provider === 'local' ? 's3_custom' : state.config.provider,
          endpoint: state.config.endpoint,
          region: state.config.region || 'us-east-1',
          bucket: bucketFromRef,
          accessKeyId: state.credentials.accessKeyId,
          secretAccessKey: state.credentials.secretAccessKey,
          forcePathStyle: state.config.forcePathStyle ?? true,
          timeoutMs: 60000,
        });
        return await s3.getObject(key);
      } catch (err) {
        this.logger.warn(
          { storedRef, error: err instanceof Error ? err.message : String(err) },
          'Failed reading object from S3 media storage',
        );
        return null;
      }
    }

    const uploadsRoot = path.resolve(process.cwd(), 'uploads');
    const resolved = path.resolve(storedRef);
    if (!resolved.startsWith(uploadsRoot + path.sep) || !fs.existsSync(resolved)) {
      return null;
    }
    return { buffer: fs.readFileSync(resolved) };
  }

  async readInboxMedia(
    tenantId: string,
    safeName: string,
  ): Promise<{ buffer: Buffer; contentType?: string } | null> {
    const state = await this.loadState();
    const s3 = this.getActiveS3Client(state);

    if (s3) {
      const key = this.buildObjectKey(state.config.keyPrefix, tenantId, 'inbox-media', safeName);
      try {
        const obj = await s3.getObject(key);
        if (obj) return obj;
      } catch (err) {
        this.logger.warn(
          { tenantId, key, error: err instanceof Error ? err.message : String(err) },
          'S3 inbox media lookup failed; checking local disk fallback',
        );
      }
    }

    const baseDir = path.resolve(process.cwd(), 'uploads', 'inbox-media', tenantId);
    const fullPath = path.resolve(baseDir, safeName);
    if (!fullPath.startsWith(baseDir + path.sep) || !fs.existsSync(fullPath)) {
      return null;
    }
    return { buffer: fs.readFileSync(fullPath) };
  }

  async deleteMedia(storedRef: string): Promise<void> {
    if (!storedRef) return;

    if (storedRef.startsWith(S3_URI_PREFIX)) {
      const rest = storedRef.slice(S3_URI_PREFIX.length);
      const slashIdx = rest.indexOf('/');
      if (slashIdx <= 0) return;
      const bucketFromRef = rest.slice(0, slashIdx);
      const key = rest.slice(slashIdx + 1);
      const state = await this.loadState();
      if (!state.credentials || !state.config.endpoint) return;
      try {
        const s3 = new S3SigV4Client({
          provider: state.config.provider === 'local' ? 's3_custom' : state.config.provider,
          endpoint: state.config.endpoint,
          region: state.config.region || 'us-east-1',
          bucket: bucketFromRef,
          accessKeyId: state.credentials.accessKeyId,
          secretAccessKey: state.credentials.secretAccessKey,
          forcePathStyle: state.config.forcePathStyle ?? true,
          timeoutMs: 10000,
        });
        await s3.deleteObject(key);
      } catch {
        // best-effort cleanup
      }
      return;
    }

    try {
      const uploadsRoot = path.resolve(process.cwd(), 'uploads');
      const resolved = path.resolve(storedRef);
      if (resolved.startsWith(uploadsRoot + path.sep) && fs.existsSync(resolved)) {
        fs.unlinkSync(resolved);
      }
    } catch {
      // best-effort cleanup
    }
  }

  async checkHealth(): Promise<'up' | 'down'> {
    const state = await this.loadState();
    if (state.config.provider === 'local') {
      try {
        const minioPort = this.configService.get<string>('MINIO_API_PORT', '9000');
        const rawMinioBase = this.configService.get<string>('MINIO_BASE_URL', '').trim();
        const minioBase = (rawMinioBase || `http://localhost:${minioPort}`).replace(/\/+$/, '');
        const res = await fetch(`${minioBase}/minio/health/live`, {
          signal: AbortSignal.timeout(4000),
        });
        if (res.ok) return 'up';
      } catch {
        // If MinIO isn't running while on local mode, disk itself is healthy
      }
      return 'up';
    }

    const s3 = this.getActiveS3Client(state);
    if (!s3) return 'down';
    try {
      const head = await s3.headBucket();
      return head.ok ? 'up' : 'down';
    } catch {
      return 'down';
    }
  }
}
