export type AppRole = 'all' | 'api' | 'worker';

export function resolveAppRole(raw?: string): AppRole {
  const value = (raw ?? process.env.APP_ROLE ?? 'all').trim().toLowerCase();
  if (value === 'all' || value === 'api' || value === 'worker') {
    return value;
  }
  throw new Error(`Invalid APP_ROLE "${value}". Allowed values: all, api, worker.`);
}

export function shouldRunHttp(role: AppRole = resolveAppRole()): boolean {
  return role === 'all' || role === 'api';
}

export function shouldRunWorkers(role: AppRole = resolveAppRole()): boolean {
  return role === 'all' || role === 'worker';
}
