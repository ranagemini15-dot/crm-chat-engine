import { lookup } from 'dns/promises';
import { isIP } from 'net';

const HARD_BLOCKED_HOSTS = new Set([
  'metadata.google.internal',
  'metadata.goog',
  '169.254.169.254',
  '100.100.100.200',
  'crm-postgres',
  'crm-redis',
  'crm-minio',
  'crm-minio-init',
  'crm-evolution-api',
  'postgres',
  'redis',
  'minio',
  'evolution-api',
  'crm-api',
  'crm-web',
  'api',
  'web',
  'worker',
  'crm-worker',
  'caddy',
  'nginx',
  'ollama',
  'n8n',
]);

const DEFAULT_PRIVATE_HOSTNAMES = new Set([
  'localhost',
  'localhost.localdomain',
  'host.docker.internal',
  'gateway.docker.internal',
]);

function getAllowedHostsFromEnv(): Set<string> {
  const raw = process.env.SSRF_ALLOWED_HOSTS ?? '';
  return new Set(
    raw
      .split(',')
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean),
  );
}

function normalizeIp(ip: string): string {
  const trimmed = ip.trim().toLowerCase();
  if (trimmed.startsWith('::ffff:')) {
    return trimmed.slice(7);
  }
  return trimmed;
}

function parseIpv4Octets(ip: string): [number, number, number, number] | null {
  const parts = ip.split('.');
  if (parts.length !== 4) return null;
  const nums = parts.map((p) => Number(p));
  if (nums.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) return null;
  return [nums[0], nums[1], nums[2], nums[3]];
}

function isHardBlockedIp(rawIp: string): boolean {
  const ip = normalizeIp(rawIp);
  const v4 = parseIpv4Octets(ip);
  if (v4) {
    const [a, b] = v4;
    // Link-local / Cloud Metadata (169.254.0.0/16) & unspecified (0.0.0.0/8)
    if (a === 169 && b === 254) return true;
    if (a === 0) return true;
    return false;
  }
  // IPv6 link-local (fe80::/10) or unspecified (::)
  if (ip === '::' || /^fe[89ab][0-9a-f]:/i.test(ip)) return true;
  return false;
}

function isPrivateOrLoopbackIp(rawIp: string): boolean {
  const ip = normalizeIp(rawIp);
  if (isHardBlockedIp(ip)) return true;

  const v4 = parseIpv4Octets(ip);
  if (v4) {
    const [a, b] = v4;
    if (a === 127) return true; // Loopback 127.0.0.0/8
    if (a === 10) return true; // RFC1918 10.0.0.0/8
    if (a === 172 && b >= 16 && b <= 31) return true; // RFC1918 172.16.0.0/12
    if (a === 192 && b === 168) return true; // RFC1918 192.168.0.0/16
    if (a === 100 && b >= 64 && b <= 127) return true; // CGNAT 100.64.0.0/10
    if (a >= 224) return true; // Multicast / Reserved
    return false;
  }

  // IPv6 loopback (::1) & ULA (fc00::/7) & multicast (ff00::/8)
  if (ip === '::1') return true;
  if (/^f[cd][0-9a-f]{2}:/i.test(ip)) return true;
  if (/^ff[0-9a-f]{2}:/i.test(ip)) return true;
  return false;
}

export interface SsrfValidationOptions {
  allowEnvWhitelist?: boolean;
}

export async function assertSafeOutboundUrl(
  rawUrl: string,
  options?: SsrfValidationOptions,
): Promise<URL> {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    throw new Error('URL tujuan tidak valid.');
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('Hanya protokol http:// dan https:// yang diizinkan.');
  }

  const host = parsed.hostname.replace(/^\[|\]$/g, '').toLowerCase();
  if (!host) {
    throw new Error('Hostname URL tidak boleh kosong.');
  }

  if (HARD_BLOCKED_HOSTS.has(host)) {
    throw new Error(`Akses ke host internal terlarang (${host}) diblokir.`);
  }

  const allowEnvWhitelist = options?.allowEnvWhitelist !== false;
  const allowedHosts = allowEnvWhitelist ? getAllowedHostsFromEnv() : new Set<string>();
  const isWhitelisted = allowedHosts.has(host);

  if (!isWhitelisted) {
    if (
      DEFAULT_PRIVATE_HOSTNAMES.has(host) ||
      host.endsWith('.local') ||
      host.endsWith('.internal') ||
      host.endsWith('.localhost')
    ) {
      throw new Error(`Akses ke host lokal/internal (${host}) diblokir oleh SSRF Guard.`);
    }
  }

  const resolvedIps: string[] = [];
  if (isIP(host)) {
    resolvedIps.push(host);
  } else {
    let records: Array<{ address: string }>;
    try {
      records = await lookup(host, { all: true, verbatim: true });
    } catch {
      throw new Error(`Gagal melakukan resolusi DNS untuk host: ${host}`);
    }
    if (!records.length) {
      throw new Error(`Host ${host} tidak memiliki alamat IP valid.`);
    }
    for (const r of records) {
      resolvedIps.push(r.address);
    }
  }

  for (const ip of resolvedIps) {
    if (isHardBlockedIp(ip)) {
      throw new Error(`Alamat IP metadata/link-local (${ip}) selalu diblokir.`);
    }
    if (!isWhitelisted && !allowedHosts.has(normalizeIp(ip)) && isPrivateOrLoopbackIp(ip)) {
      throw new Error(`Akses ke alamat IP privat/loopback (${ip}) diblokir oleh SSRF Guard.`);
    }
  }

  return parsed;
}

export interface SafeFetchOptions extends RequestInit {
  timeoutMs?: number;
  maxRedirects?: number;
  allowEnvWhitelist?: boolean;
}

export async function safeOutboundFetch(
  rawUrl: string,
  options: SafeFetchOptions = {},
): Promise<Response> {
  const {
    timeoutMs = 10_000,
    maxRedirects = 3,
    allowEnvWhitelist = true,
    ...fetchInit
  } = options;

  let currentUrl = rawUrl;
  let currentInit: RequestInit = { ...fetchInit };
  for (let hop = 0; hop <= maxRedirects; hop++) {
    const validated = await assertSafeOutboundUrl(currentUrl, { allowEnvWhitelist });
    const res = await fetch(validated.toString(), {
      ...currentInit,
      redirect: 'manual',
      signal: currentInit.signal ?? AbortSignal.timeout(timeoutMs),
    });

    if (res.status >= 300 && res.status < 400) {
      const location = res.headers.get('location');
      if (!location) return res;
      if (hop === maxRedirects) {
        throw new Error('Terlalu banyak redirect pada URL tujuan.');
      }
      const nextUrl = new URL(location, validated);
      if (nextUrl.origin !== validated.origin && currentInit.headers) {
        const sanitizedHeaders = new Headers(currentInit.headers);
        sanitizedHeaders.delete('authorization');
        sanitizedHeaders.delete('cookie');
        sanitizedHeaders.delete('x-api-key');
        sanitizedHeaders.delete('proxy-authorization');
        currentInit = { ...currentInit, headers: sanitizedHeaders };
      }
      currentUrl = nextUrl.toString();
      continue;
    }

    return res;
  }

  throw new Error('Gagal menyelesaikan permintaan outbound.');
}

export async function assertSafeDatabaseHost(connectionUrl: string): Promise<void> {
  let parsed: URL;
  try {
    parsed = new URL(connectionUrl.trim());
  } catch {
    throw new Error('Format URL koneksi database tidak valid.');
  }

  const host = parsed.hostname.replace(/^\[|\]$/g, '').toLowerCase();
  if (!host) {
    throw new Error('Host database tidak boleh kosong.');
  }

  // Selalu blokir nama container internal Docker & endpoint metadata cloud
  if (HARD_BLOCKED_HOSTS.has(host)) {
    throw new Error(`Koneksi ke host internal terlarang (${host}) diblokir oleh SSRF Guard.`);
  }

  const allowPrivateDb =
    process.env.ALLOW_LOCAL_DB_CONNECTORS === 'true' ||
    process.env.NODE_ENV !== 'production';
  const allowedHosts = getAllowedHostsFromEnv();
  const isWhitelisted = allowedHosts.has(host);

  if (!isWhitelisted && !allowPrivateDb) {
    if (
      DEFAULT_PRIVATE_HOSTNAMES.has(host) ||
      host.endsWith('.local') ||
      host.endsWith('.internal') ||
      host.endsWith('.localhost')
    ) {
      throw new Error(
        `Koneksi database ke host lokal/internal (${host}) diblokir. Gunakan host publik atau daftarkan di SSRF_ALLOWED_HOSTS.`,
      );
    }
  }

  const resolvedIps: string[] = [];
  if (isIP(host)) {
    resolvedIps.push(host);
  } else {
    try {
      const records = await lookup(host, { all: true, verbatim: true });
      for (const r of records) resolvedIps.push(r.address);
    } catch {
      // Biarkan driver DB melaporkan error DNS bila gagal resolve di jaringan dev
      return;
    }
  }

  for (const ip of resolvedIps) {
    if (isHardBlockedIp(ip)) {
      throw new Error(`Koneksi ke alamat IP metadata/link-local (${ip}) selalu diblokir.`);
    }
    if (
      !isWhitelisted &&
      !allowPrivateDb &&
      !allowedHosts.has(normalizeIp(ip)) &&
      isPrivateOrLoopbackIp(ip)
    ) {
      throw new Error(
        `Koneksi database ke IP privat/loopback (${ip}) diblokir oleh SSRF Guard.`,
      );
    }
  }
}
