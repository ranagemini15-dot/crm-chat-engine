import { createHash, createHmac, randomUUID } from 'crypto';
import type { MediaStorageTestResult, MediaStorageProvider } from './storage.types';

export interface S3ClientConfig {
  provider: MediaStorageProvider;
  endpoint: string;
  region: string;
  bucket: string;
  accessKeyId: string;
  secretAccessKey: string;
  forcePathStyle: boolean;
  timeoutMs?: number;
}

const EMPTY_SHA256 = 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855';

function sha256Hex(data: Buffer | string): string {
  return createHash('sha256').update(data).digest('hex');
}

function hmacSha256(key: Buffer | string, data: string): Buffer {
  return createHmac('sha256', key).update(data, 'utf8').digest();
}

function encodeRfc3986(value: string): string {
  return encodeURIComponent(value).replace(/[!'()*]/g, (c) =>
    `%${c.charCodeAt(0).toString(16).toUpperCase()}`,
  );
}

function encodePathSegments(key: string): string {
  return key
    .split('/')
    .filter((seg) => seg.length > 0)
    .map((seg) => encodeRfc3986(seg))
    .join('/');
}

function toAmzDate(now: Date): { amzDate: string; dateStamp: string } {
  const iso = now.toISOString().replace(/[:-]|\.\d{3}/g, '');
  return {
    amzDate: iso,
    dateStamp: iso.slice(0, 8),
  };
}

export function validateStorageEndpoint(rawEndpoint: string): URL {
  const trimmed = rawEndpoint.trim();
  if (!trimmed) {
    throw new Error('Alamat server penyimpanan (Endpoint URL) wajib diisi.');
  }
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new Error('Format Endpoint URL tidak valid. Gunakan awalan http:// atau https://.');
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('Endpoint URL hanya boleh menggunakan protokol http:// atau https://.');
  }
  const host = parsed.hostname.toLowerCase();
  if (host === '169.254.169.254' || host === 'metadata.google.internal' || host === 'metadata') {
    throw new Error('Endpoint URL tidak boleh mengarah ke layanan metadata cloud internal.');
  }
  return parsed;
}

export function translateS3Error(err: unknown, status?: number, body?: string): {
  message: string;
  detail: string;
} {
  const rawErr = err instanceof Error ? err.message : String(err ?? '');
  const combined = `${status ?? ''} ${body ?? ''} ${rawErr}`.toLowerCase();

  if (combined.includes('abort') || combined.includes('timeout')) {
    return {
      message: 'Server penyimpanan tidak merespons (timeout). Periksa alamat endpoint dan koneksi jaringan server.',
      detail: rawErr || 'Request timed out',
    };
  }
  if (combined.includes('enotfound') || combined.includes('econnrefused') || combined.includes('fetch failed')) {
    return {
      message: 'Tidak dapat terhubung ke alamat server penyimpanan. Pastikan service aktif dan endpoint dapat dijangkau.',
      detail: rawErr || 'Network unreachable',
    };
  }
  if (combined.includes('signaturedoesnotmatch')) {
    return {
      message: 'Access Key atau Secret Key tidak cocok. Periksa kembali kredensial penyimpanan Anda.',
      detail: 'SignatureDoesNotMatch',
    };
  }
  if (combined.includes('invalidaccesskeyid')) {
    return {
      message: 'Access Key tidak dikenali oleh server penyimpanan.',
      detail: 'InvalidAccessKeyId',
    };
  }
  if (status === 403 || combined.includes('accessdenied')) {
    return {
      message: 'Akses ditolak (403). Pastikan kunci memiliki izin baca, tulis, dan hapus ke bucket ini.',
      detail: 'AccessDenied (403)',
    };
  }
  if (status === 404 || combined.includes('nosuchbucket')) {
    return {
      message: 'Bucket tidak ditemukan (404). Pastikan nama bucket sudah dibuat terlebih dahulu di server penyimpanan.',
      detail: 'NoSuchBucket (404)',
    };
  }
  return {
    message: status
      ? `Gagal berkomunikasi dengan server penyimpanan (HTTP ${status}). Periksa endpoint, region, dan nama bucket.`
      : 'Gagal berkomunikasi dengan server penyimpanan. Periksa konfigurasi Anda.',
    detail: (body || rawErr).slice(0, 240),
  };
}

export class S3SigV4Client {
  private readonly endpointUrl: URL;
  private readonly region: string;
  private readonly bucket: string;
  private readonly accessKeyId: string;
  private readonly secretAccessKey: string;
  private readonly forcePathStyle: boolean;
  private readonly timeoutMs: number;
  private readonly provider: MediaStorageProvider;

  constructor(config: S3ClientConfig) {
    const resolvedEndpoint =
      config.endpoint?.trim() ||
      (config.provider === 'aws_s3'
        ? `https://s3.${config.region || 'ap-southeast-1'}.amazonaws.com`
        : config.provider === 'gcs'
          ? 'https://storage.googleapis.com'
          : '');
    this.endpointUrl = validateStorageEndpoint(resolvedEndpoint);
    this.region = (config.region || 'us-east-1').trim() || 'us-east-1';
    this.bucket = (config.bucket || '').trim();
    if (!this.bucket) {
      throw new Error('Nama bucket wajib diisi.');
    }
    this.accessKeyId = (config.accessKeyId || '').trim();
    this.secretAccessKey = config.secretAccessKey || '';
    if (!this.accessKeyId || !this.secretAccessKey) {
      throw new Error('Access Key dan Secret Key wajib diisi.');
    }
    this.forcePathStyle = config.forcePathStyle;
    this.timeoutMs = config.timeoutMs ?? 15000;
    this.provider = config.provider;
  }

  private buildTarget(objectKey?: string): { url: string; host: string; canonicalUri: string } {
    const basePath = this.endpointUrl.pathname.replace(/\/+$/, '');
    const encodedKey = objectKey ? encodePathSegments(objectKey) : '';

    if (this.forcePathStyle) {
      const segments = [basePath, encodeRfc3986(this.bucket), encodedKey]
        .filter((s) => s.length > 0)
        .join('/');
      const canonicalUri = segments.startsWith('/') ? segments : `/${segments}`;
      const host = this.endpointUrl.host;
      return {
        url: `${this.endpointUrl.protocol}//${host}${canonicalUri}`,
        host,
        canonicalUri,
      };
    }

    const host = `${this.bucket}.${this.endpointUrl.host}`;
    const segments = [basePath, encodedKey].filter((s) => s.length > 0).join('/');
    const canonicalUri = segments ? (segments.startsWith('/') ? segments : `/${segments}`) : '/';
    return {
      url: `${this.endpointUrl.protocol}//${host}${canonicalUri}`,
      host,
      canonicalUri,
    };
  }

  private signHeaders(params: {
    method: 'PUT' | 'GET' | 'DELETE' | 'HEAD';
    host: string;
    canonicalUri: string;
    payloadHash: string;
    contentType?: string;
    contentLength?: number;
  }): Record<string, string> {
    const { amzDate, dateStamp } = toAmzDate(new Date());
    const signable: Array<[string, string]> = [
      ['host', params.host],
      ['x-amz-content-sha256', params.payloadHash],
      ['x-amz-date', amzDate],
    ];
    if (params.contentType) {
      signable.push(['content-type', params.contentType]);
    }
    signable.sort((a, b) => a[0].localeCompare(b[0]));

    const canonicalHeaders = signable.map(([k, v]) => `${k}:${v}\n`).join('');
    const signedHeaders = signable.map(([k]) => k).join(';');
    const canonicalRequest = [
      params.method,
      params.canonicalUri,
      '',
      canonicalHeaders,
      signedHeaders,
      params.payloadHash,
    ].join('\n');

    const credentialScope = `${dateStamp}/${this.region}/s3/aws4_request`;
    const stringToSign = [
      'AWS4-HMAC-SHA256',
      amzDate,
      credentialScope,
      sha256Hex(canonicalRequest),
    ].join('\n');

    const kDate = hmacSha256(`AWS4${this.secretAccessKey}`, dateStamp);
    const kRegion = hmacSha256(kDate, this.region);
    const kService = hmacSha256(kRegion, 's3');
    const kSigning = hmacSha256(kService, 'aws4_request');
    const signature = createHmac('sha256', kSigning).update(stringToSign, 'utf8').digest('hex');

    const headers: Record<string, string> = {
      'x-amz-date': amzDate,
      'x-amz-content-sha256': params.payloadHash,
      Authorization: `AWS4-HMAC-SHA256 Credential=${this.accessKeyId}/${credentialScope}, SignedHeaders=${signedHeaders}, Signature=${signature}`,
    };
    if (params.contentType) {
      headers['content-type'] = params.contentType;
    }
    if (params.contentLength !== undefined) {
      headers['content-length'] = String(params.contentLength);
    }
    return headers;
  }

  private async execute(
    method: 'PUT' | 'GET' | 'DELETE' | 'HEAD',
    objectKey?: string,
    body?: Buffer,
    contentType?: string,
  ): Promise<Response> {
    const target = this.buildTarget(objectKey);
    const payloadHash = body ? sha256Hex(body) : EMPTY_SHA256;
    const headers = this.signHeaders({
      method,
      host: target.host,
      canonicalUri: target.canonicalUri,
      payloadHash,
      contentType,
      contentLength: body ? body.length : undefined,
    });

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);
    try {
      return await fetch(target.url, {
        method,
        headers,
        body: body ? new Uint8Array(body) : undefined,
        signal: controller.signal,
      });
    } finally {
      clearTimeout(timer);
    }
  }

  async putObject(key: string, buffer: Buffer, contentType: string): Promise<void> {
    const res = await this.execute('PUT', key, buffer, contentType || 'application/octet-stream');
    if (!res.ok) {
      const text = await res.text().catch(() => '');
      const translated = translateS3Error(null, res.status, text);
      throw new Error(translated.message);
    }
  }

  async getObject(key: string): Promise<{ buffer: Buffer; contentType: string } | null> {
    const res = await this.execute('GET', key);
    if (res.status === 404) {
      return null;
    }
    if (!res.ok) {
      const text = await res.text().catch(() => '');
      const translated = translateS3Error(null, res.status, text);
      throw new Error(translated.message);
    }
    const arr = await res.arrayBuffer();
    return {
      buffer: Buffer.from(arr),
      contentType: res.headers.get('content-type') || 'application/octet-stream',
    };
  }

  async deleteObject(key: string): Promise<void> {
    const res = await this.execute('DELETE', key);
    if (!res.ok && res.status !== 404) {
      const text = await res.text().catch(() => '');
      const translated = translateS3Error(null, res.status, text);
      throw new Error(translated.message);
    }
  }

  async headBucket(): Promise<{ ok: boolean; status: number }> {
    const res = await this.execute('HEAD');
    return { ok: res.ok, status: res.status };
  }

  async testRoundTrip(prefix = ''): Promise<MediaStorageTestResult> {
    const start = Date.now();
    const cleanPrefix = prefix.replace(/^\/+|\/+$/g, '');
    const probeKey = `${cleanPrefix ? `${cleanPrefix}/` : ''}.crm-storage-probe-${randomUUID()}.txt`;
    const probeText = `crm-storage-ok-${Date.now()}`;
    const probeBuf = Buffer.from(probeText, 'utf8');

    try {
      await this.putObject(probeKey, probeBuf, 'text/plain; charset=utf-8');
      const fetched = await this.getObject(probeKey);
      if (!fetched || fetched.buffer.toString('utf8') !== probeText) {
        await this.deleteObject(probeKey).catch(() => null);
        return {
          ok: false,
          provider: this.provider,
          latencyMs: Date.now() - start,
          message: 'File uji berhasil ditulis, tetapi gagal dibaca ulang dengan isi yang sesuai.',
        };
      }
      await this.deleteObject(probeKey).catch(() => null);
      return {
        ok: true,
        provider: this.provider,
        latencyMs: Date.now() - start,
        message: 'Koneksi berhasil! Uji tulis, baca, dan hapus file ke bucket berjalan normal.',
      };
    } catch (err) {
      const translated = translateS3Error(err);
      return {
        ok: false,
        provider: this.provider,
        latencyMs: Date.now() - start,
        message: err instanceof Error ? err.message : translated.message,
        detail: translated.detail,
      };
    }
  }
}
