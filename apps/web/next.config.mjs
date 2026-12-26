import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const apiPort = process.env.API_PORT || '3001';
const defaultApiV1Target = `http://localhost:${apiPort}/api/v1`;
const rawApiTarget = (
  process.env.INTERNAL_API_URL ||
  process.env.NEXT_PUBLIC_API_URL ||
  defaultApiV1Target
).trim();
const isSafeHttpUrl =
  /^https?:\/\//i.test(rawApiTarget) &&
  !/^https?:\/\/(localhost|127\.0\.0\.1):3000(\/|$)/i.test(rawApiTarget);
const normalizedTarget = isSafeHttpUrl
  ? rawApiTarget.replace(/\/+$/, '')
  : defaultApiV1Target;
const apiV1Target = normalizedTarget.endsWith('/api/v1')
  ? normalizedTarget
  : `${normalizedTarget}/api/v1`;

const nextConfig = {
  transpilePackages: ['@crm/shared'],
  outputFileTracingRoot: path.join(__dirname, '../../'),
  async rewrites() {
    return [
      {
        source: '/api/v1/:path*',
        destination: `${apiV1Target}/:path*`,
      },
    ];
  },
};

export default nextConfig;
