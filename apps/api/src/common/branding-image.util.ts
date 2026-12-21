import { BadRequestException } from '@nestjs/common';

export type BrandingImageKind = 'logo' | 'favicon';

export type FaviconSource =
  | 'tenant_logo'
  | 'tenant_custom'
  | 'platform_logo'
  | 'platform_custom'
  | 'default';

const LOGO_DATA_URI_RE = /^data:image\/(png|jpeg|jpg|webp|svg\+xml);base64,[A-Za-z0-9+/=]+$/i;
const FAVICON_DATA_URI_RE =
  /^data:image\/(png|jpeg|jpg|webp|svg\+xml|x-icon|vnd\.microsoft\.icon);base64,[A-Za-z0-9+/=]+$/i;
const SVG_DATA_URI_RE = /^data:image\/svg\+xml;base64,/i;
const DANGEROUS_SVG_RE = /<script\b|<foreignObject\b|javascript:|on[a-z]+\s*=/i;

export function validateBrandingImageUrl(raw: string, kind: BrandingImageKind): string {
  const trimmed = raw.trim();
  if (!trimmed) return '';

  if (/^https?:\/\/.+/i.test(trimmed)) {
    if (trimmed.length > 2048) {
      throw new BadRequestException(
        kind === 'logo'
          ? 'URL logo terlalu panjang (maksimal 2048 karakter).'
          : 'URL favicon terlalu panjang (maksimal 2048 karakter).',
      );
    }
    return trimmed;
  }

  const re = kind === 'logo' ? LOGO_DATA_URI_RE : FAVICON_DATA_URI_RE;
  if (re.test(trimmed)) {
    const maxLen = kind === 'logo' ? 600_000 : 280_000;
    if (trimmed.length > maxLen) {
      throw new BadRequestException(
        kind === 'logo' ? 'Ukuran logo maksimal 400KB.' : 'Ukuran favicon maksimal 200KB.',
      );
    }
    if (SVG_DATA_URI_RE.test(trimmed)) {
      const base64Part = trimmed.slice(trimmed.indexOf(',') + 1);
      const decodedSvg = Buffer.from(base64Part, 'base64').toString('utf8');
      if (DANGEROUS_SVG_RE.test(decodedSvg)) {
        throw new BadRequestException('File SVG mengandung skrip atau elemen tidak aman.');
      }
    }
    return trimmed;
  }

  throw new BadRequestException(
    kind === 'logo'
      ? 'Format URL logo tidak valid. Gunakan URL http(s) atau unggah gambar PNG/JPG/WebP/SVG.'
      : 'Format favicon tidak valid. Gunakan URL http(s) atau unggah file ICO/PNG/JPG/WebP/SVG.',
  );
}

function cleanOrNull(value: string | null | undefined): string | null {
  if (!value) return null;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

export function resolveEffectiveFavicon(input: {
  tenantLogoUrl?: string | null;
  tenantFaviconUrl?: string | null;
  tenantUseLogoAsFavicon?: boolean | null;
  appLogoUrl?: string | null;
  appFaviconUrl?: string | null;
  useAppLogoAsFavicon?: boolean | null;
}): { faviconUrl: string | null; source: FaviconSource } {
  const tenantLogo = cleanOrNull(input.tenantLogoUrl);
  const tenantFavicon = cleanOrNull(input.tenantFaviconUrl);
  const appLogo = cleanOrNull(input.appLogoUrl);
  const appFavicon = cleanOrNull(input.appFaviconUrl);

  if (input.tenantUseLogoAsFavicon === true && tenantLogo) {
    return { faviconUrl: tenantLogo, source: 'tenant_logo' };
  }
  if (tenantFavicon) {
    return { faviconUrl: tenantFavicon, source: 'tenant_custom' };
  }
  if (input.useAppLogoAsFavicon === true && appLogo) {
    return { faviconUrl: appLogo, source: 'platform_logo' };
  }
  if (appFavicon) {
    return { faviconUrl: appFavicon, source: 'platform_custom' };
  }
  return { faviconUrl: null, source: 'default' };
}
