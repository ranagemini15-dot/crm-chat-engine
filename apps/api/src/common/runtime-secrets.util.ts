import type { ConfigService } from '@nestjs/config';

const DEV_JWT_SECRET_FALLBACK = 'change_me_jwt_secret_dev_only';
const DEV_DATABASE_URL_FALLBACK =
  'postgresql://crm_app:crm_app_dev_password@localhost:5433/crm_saas_db';
const EXAMPLE_ENCRYPTION_KEY =
  '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';

function isProductionEnv(configService: ConfigService): boolean {
  const nodeEnv = configService.get<string>('NODE_ENV') ?? process.env.NODE_ENV ?? '';
  return nodeEnv.trim().toLowerCase() === 'production';
}

export function resolveJwtSecret(configService: ConfigService): string {
  const secret = (configService.get<string>('JWT_SECRET') ?? '').trim();

  if (isProductionEnv(configService)) {
    if (!secret || secret === DEV_JWT_SECRET_FALLBACK || secret.length < 32) {
      throw new Error(
        'JWT_SECRET must be set to a strong secret (min 32 chars) and must not use the dev fallback in production.',
      );
    }
    return secret;
  }

  return secret || DEV_JWT_SECRET_FALLBACK;
}

export function resolveDatabaseUrl(configService: ConfigService): string {
  const url = (configService.get<string>('DATABASE_URL') ?? '').trim();

  if (isProductionEnv(configService)) {
    if (!url || url.includes('crm_app_dev_password')) {
      throw new Error(
        'DATABASE_URL must be set and must not use the dev password placeholder in production.',
      );
    }
    return url;
  }

  return url || DEV_DATABASE_URL_FALLBACK;
}

export function resolveEncryptionKeyHex(configService: ConfigService): string {
  const hexKey = (configService.get<string>('APP_ENCRYPTION_KEY') ?? '').trim();

  if (!/^[0-9a-fA-F]{64}$/.test(hexKey)) {
    throw new Error(
      'APP_ENCRYPTION_KEY must be a 64-character hex string (32 bytes for AES-256-GCM).',
    );
  }

  if (isProductionEnv(configService) && hexKey.toLowerCase() === EXAMPLE_ENCRYPTION_KEY) {
    throw new Error('APP_ENCRYPTION_KEY must not use the example placeholder in production.');
  }

  return hexKey;
}
