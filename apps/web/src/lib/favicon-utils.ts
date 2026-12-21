export const BRANDING_UPDATED_EVENT = 'crm-branding-updated';

export type FaviconSource =
  | 'tenant_logo'
  | 'tenant_custom'
  | 'platform_logo'
  | 'platform_custom'
  | 'default';

export function dispatchBrandingUpdatedEvent(): void {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new Event(BRANDING_UPDATED_EVENT));
  }
}

export function detectImageMimeType(href: string): string {
  const lower = href.trim().toLowerCase();
  if (lower.startsWith('data:image/svg+xml') || lower.includes('.svg')) {
    return 'image/svg+xml';
  }
  if (
    lower.startsWith('data:image/x-icon') ||
    lower.startsWith('data:image/vnd.microsoft.icon') ||
    lower.includes('.ico')
  ) {
    return 'image/x-icon';
  }
  if (lower.startsWith('data:image/webp') || lower.includes('.webp')) {
    return 'image/webp';
  }
  if (
    lower.startsWith('data:image/jpeg') ||
    lower.startsWith('data:image/jpg') ||
    lower.includes('.jpg') ||
    lower.includes('.jpeg')
  ) {
    return 'image/jpeg';
  }
  return 'image/png';
}

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string' && reader.result) {
        resolve(reader.result);
      } else {
        reject(new Error('Gagal membaca file gambar.'));
      }
    };
    reader.onerror = () => reject(new Error('Gagal membaca file gambar.'));
    reader.readAsDataURL(file);
  });
}

function drawImageContainedToPng(src: string, size: number, paddingRatio = 0.08): Promise<string> {
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      try {
        const canvas = document.createElement('canvas');
        canvas.width = size;
        canvas.height = size;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(src);
          return;
        }
        ctx.clearRect(0, 0, size, size);
        const usable = Math.max(1, size * (1 - paddingRatio * 2));
        const ratio = Math.min(usable / Math.max(1, img.width), usable / Math.max(1, img.height));
        const drawW = img.width * ratio;
        const drawH = img.height * ratio;
        const dx = (size - drawW) / 2;
        const dy = (size - drawH) / 2;
        ctx.drawImage(img, dx, dy, drawW, drawH);
        resolve(canvas.toDataURL('image/png'));
      } catch {
        resolve(src);
      }
    };
    img.onerror = () => resolve(src);
    img.src = src;
  });
}

export async function generateFaviconPreviewFromLogo(
  logoSrc: string,
  size = 64,
): Promise<string> {
  const trimmed = logoSrc.trim();
  if (!trimmed) return '';
  return drawImageContainedToPng(trimmed, size, 0.06);
}

export async function readLogoFileAsDataUrl(file: File): Promise<string> {
  const isSvg =
    file.type === 'image/svg+xml' || file.name.toLowerCase().endsWith('.svg');
  if (isSvg) {
    if (file.size > 400 * 1024) {
      throw new Error('Ukuran file SVG logo maksimal 400KB.');
    }
    return readFileAsDataUrl(file);
  }

  if (file.size > 2 * 1024 * 1024) {
    throw new Error('Ukuran file logo maksimal 2MB.');
  }

  const dataUrl = await readFileAsDataUrl(file);
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      try {
        const maxDim = 256;
        const scale = Math.min(1, maxDim / Math.max(img.width, img.height));
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.round(img.width * scale));
        canvas.height = Math.max(1, Math.round(img.height * scale));
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(dataUrl);
          return;
        }
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        resolve(canvas.toDataURL('image/webp', 0.88));
      } catch {
        resolve(dataUrl);
      }
    };
    img.onerror = () => resolve(dataUrl);
    img.src = dataUrl;
  });
}

export async function readFaviconFileAsDataUrl(file: File): Promise<string> {
  const lowerName = file.name.toLowerCase();
  const isSvg = file.type === 'image/svg+xml' || lowerName.endsWith('.svg');
  const isIco =
    file.type === 'image/x-icon' ||
    file.type === 'image/vnd.microsoft.icon' ||
    lowerName.endsWith('.ico');

  if (isSvg) {
    if (file.size > 200 * 1024) {
      throw new Error('Ukuran file SVG favicon maksimal 200KB.');
    }
    const dataUrl = await readFileAsDataUrl(file);
    if (dataUrl.length > 260_000) {
      throw new Error('Ukuran favicon setelah diproses melebihi batas 200KB.');
    }
    return dataUrl;
  }

  if (isIco) {
    if (file.size > 200 * 1024) {
      throw new Error('Ukuran file ICO favicon maksimal 200KB.');
    }
    const raw = await readFileAsDataUrl(file);
    const commaIdx = raw.indexOf(',');
    const base64Part = commaIdx >= 0 ? raw.slice(commaIdx + 1) : '';
    const normalized = raw.startsWith('data:image/x-icon;base64,') ||
      raw.startsWith('data:image/vnd.microsoft.icon;base64,')
      ? raw
      : `data:image/x-icon;base64,${base64Part}`;
    if (normalized.length > 260_000) {
      throw new Error('Ukuran favicon setelah diproses melebihi batas 200KB.');
    }
    return normalized;
  }

  const isRaster =
    file.type === 'image/png' ||
    file.type === 'image/jpeg' ||
    file.type === 'image/jpg' ||
    file.type === 'image/webp' ||
    /\.(png|jpe?g|webp)$/i.test(lowerName);

  if (!isRaster) {
    throw new Error('Format favicon tidak didukung. Gunakan file ICO, PNG, JPG, WebP, atau SVG.');
  }

  if (file.size > 2 * 1024 * 1024) {
    throw new Error('Ukuran file gambar favicon maksimal 2MB.');
  }

  const rawDataUrl = await readFileAsDataUrl(file);
  const resized = await drawImageContainedToPng(rawDataUrl, 64, 0.04);
  if (resized.length > 260_000) {
    throw new Error('Ukuran favicon setelah diproses melebihi batas 200KB.');
  }
  return resized;
}
