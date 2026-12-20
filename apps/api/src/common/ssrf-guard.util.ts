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

const BLOCKED_PORTS = new Set([
  22, 23, 25, 110, 143, 445, 2375, 2376, 3306, 5432, 6379, 9000, 9200, 11211, 27017,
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
    const rest = trimmed.slice(7);
    if (rest.includes('.')) {
      return rest;
    }
    // Convert hex IPv4-mapped IPv6 (e.g. ::ffff:7f00:1) to dotted IPv4
    const hexParts = rest.split(':');
    if (hexParts.length === 2 && hexParts.every((p) => /^[0-9a-f]{1,4}$/i.test(p))) {
      const hi = parseInt(hexParts[0], 16);
      const lo = parseInt(hexParts[1], 16);
      return `${(hi >> 8) & 0xff}.${hi & 0xff}.${(lo >> 8) & 0xff}.${lo & 0xff}`;
    }
    return rest;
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
  // IPv6 link-local (fe80::/10), unspecified (::), or NAT64 prefix (64:ff9b::/96)
  if (ip === '::' || /^fe[89ab][0-9a-f]:/i.test(ip)) return true;
  if (/^64:ff9b:/i.test(ip)) return true;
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

export async function resolveAndAssertSafeOutboundUrl(
  rawUrl: string,
  options?: SsrfValidationOptions,
): Promise<{ url: URL; resolvedIps: string[] }> {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    throw new Error('URL tujuan tidak valid.');
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('Hanya protokol http:// dan https:// yang diizinkan.');
  }

  if (parsed.username || parsed.password) {
    throw new Error('Kredensial di dalam URL tidak diizinkan.');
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

  if (parsed.port) {
    const portNum = Number(parsed.port);
    if (!isWhitelisted && Number.isInteger(portNum) && BLOCKED_PORTS.has(portNum)) {
      throw new Error(`Akses ke port infrastruktur sensitif (${portNum}) diblokir oleh SSRF Guard.`);
    }
  }

  if (!isWhitelisted) {
    if (
      DEFAULT_PRIVATE_HOSTNAMES.has(host) ||
      host.endsWith('.local') ||
      host.endsWith('.internal') ||
      host.endsWith('.localhost')
    ) {
      throw new Error(`Akses ke host lokal/internal (${host}) diblokir oleh SSRF Guard.`);
    }
    if (!isIP(host) && !host.includes('.')) {
      throw new Error(
        `Akses ke hostname internal tanpa domain (${host}) diblokir oleh SSRF Guard.`,
      );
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

  return { url: parsed, resolvedIps };
}

export async function assertSafeOutboundUrl(
  rawUrl: string,
  options?: SsrfValidationOptions,
): Promise<URL> {
  const { url } = await resolveAndAssertSafeOutboundUrl(rawUrl, options);
  return url;
}

export interface SafeFetchOptions extends RequestInit {
  timeoutMs?: number;
  maxRedirects?: number;
  allowEnvWhitelist?: boolean;
  maxResponseBytes?: number;
}

export async function readBoundedResponseText(
  res: Response,
  maxBytes = 65_536,
): Promise<string> {
  if (!res.body) return '';
  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (value) {
        total += value.byteLength;
        if (total > maxBytes) {
          const allowed = value.byteLength - (total - maxBytes);
          if (allowed > 0) chunks.push(value.subarray(0, allowed));
          await reader.cancel().catch(() => undefined);
          break;
        }
        chunks.push(value);
      }
    }
  } finally {
    reader.releaseLock();
  }
  return Buffer.concat(chunks.map((c) => Buffer.from(c))).toString('utf8');
}

export async function safeOutboundFetch(
  rawUrl: string,
  options: SafeFetchOptions = {},
): Promise<Response> {
  const {
    timeoutMs = 10_000,
    maxRedirects = 3,
    allowEnvWhitelist = true,
    maxResponseBytes: _maxResponseBytes,
    ...fetchInit
  } = options;

  let currentUrl = rawUrl;
  let currentInit: RequestInit = { ...fetchInit };
  for (let hop = 0; hop <= maxRedirects; hop++) {
    const { url: validated, resolvedIps } = await resolveAndAssertSafeOutboundUrl(currentUrl, {
      allowEnvWhitelist,
    });
    // Re-check DNS immediately before fetch to narrow DNS rebinding windows
    if (!isIP(validated.hostname.replace(/^\[|\]$/g, ''))) {
      const { resolvedIps: secondCheck } = await resolveAndAssertSafeOutboundUrl(currentUrl, {
        allowEnvWhitelist,
      });
      const initialSet = new Set(resolvedIps);
      const changedToUnknown = secondCheck.some((ip) => !initialSet.has(ip));
      if (changedToUnknown) {
        throw new Error('Resolusi DNS berubah secara tidak aman sebelum koneksi (anti-rebinding).');
      }
    }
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
