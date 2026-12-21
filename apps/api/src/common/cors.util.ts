export function resolveAllowedCorsOrigins(env: NodeJS.ProcessEnv = process.env): string[] {
  const raw = env.CORS_ALLOWED_ORIGINS ?? '';
  const parsed = Array.from(
    new Set(
      raw
        .split(',')
        .map((item) => item.trim().replace(/\/+$/, ''))
        .filter((item) => item.length > 0),
    ),
  );

  if (parsed.length > 0) {
    return parsed;
  }

  if ((env.NODE_ENV ?? '').trim().toLowerCase() === 'production') {
    return [];
  }

  return ['http://localhost:3000'];
}

export function isCorsOriginAllowed(
  origin: string | undefined,
  env: NodeJS.ProcessEnv = process.env,
): boolean {
  if (!origin) {
    return true;
  }

  const normalized = origin.trim().replace(/\/+$/, '');
  const allowed = resolveAllowedCorsOrigins(env);
  return allowed.includes(normalized);
}

export function corsOriginDelegate(
  origin: string | undefined,
  callback: (err: Error | null, allow?: boolean) => void,
): void {
  if (isCorsOriginAllowed(origin)) {
    callback(null, true);
    return;
  }

  callback(new Error(`Origin tidak diizinkan oleh CORS: ${origin ?? 'unknown'}`), false);
}
