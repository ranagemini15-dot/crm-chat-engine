'use client';

import { useCallback, useEffect } from 'react';
import { usePathname } from 'next/navigation';
import { API_BASE_URL, getStoredUser } from '@/lib/api';
import { BRANDING_UPDATED_EVENT, detectImageMimeType } from '@/lib/favicon-utils';

const DEFAULT_FAVICON_HREF = '/icon.svg';
const DYNAMIC_ATTR = 'data-dynamic-favicon';

function applyFaviconToDocument(rawHref: string): void {
  if (typeof document === 'undefined') return;
  const href = rawHref.trim() || DEFAULT_FAVICON_HREF;
  const mimeType = detectImageMimeType(href);
  const head = document.head;

  const targets: Array<{ rel: string; includeType: boolean }> = [
    { rel: 'icon', includeType: true },
    { rel: 'shortcut icon', includeType: true },
    { rel: 'apple-touch-icon', includeType: false },
  ];

  for (const target of targets) {
    const existing = head.querySelectorAll<HTMLLinkElement>(
      `link[rel="${target.rel}"]`,
    );
    if (existing.length > 0) {
      existing.forEach((link) => {
        if (target.includeType) {
          link.type = mimeType;
        } else {
          link.removeAttribute('type');
        }
        if (mimeType !== 'image/svg+xml' && link.getAttribute('sizes') === 'any') {
          link.removeAttribute('sizes');
        }
        if (link.getAttribute('href') !== href) {
          link.setAttribute('href', href);
        }
      });
    } else {
      const link = document.createElement('link');
      link.rel = target.rel;
      link.setAttribute(DYNAMIC_ATTR, 'true');
      if (target.includeType) {
        link.type = mimeType;
      }
      link.setAttribute('href', href);
      head.appendChild(link);
    }
  }
}

export function DynamicFavicon() {
  const pathname = usePathname();

  const refreshFavicon = useCallback(async () => {
    try {
      const storedUser = getStoredUser();
      const tenantId = storedUser?.tenantId || '';
      const query = tenantId ? `?tenantId=${encodeURIComponent(tenantId)}` : '';
      const res = await fetch(`${API_BASE_URL}/branding/favicon${query}`, {
        cache: 'no-store',
      });
      if (!res.ok) return;
      const data = (await res.json()) as { faviconUrl?: string | null };
      applyFaviconToDocument(data?.faviconUrl || DEFAULT_FAVICON_HREF);
    } catch {
      // Ignore transient network errors so initial fallback favicon remains intact
    }
  }, []);

  useEffect(() => {
    void refreshFavicon();
  }, [pathname, refreshFavicon]);

  useEffect(() => {
    const handleRefresh = () => {
      void refreshFavicon();
    };
    const handleStorage = (e: StorageEvent) => {
      if (e.key === 'crm_user' || e.key === 'crm_tenant' || e.key === null) {
        void refreshFavicon();
      }
    };

    window.addEventListener(BRANDING_UPDATED_EVENT, handleRefresh);
    window.addEventListener('crm-tenant-updated', handleRefresh);
    window.addEventListener('storage', handleStorage);
    return () => {
      window.removeEventListener(BRANDING_UPDATED_EVENT, handleRefresh);
      window.removeEventListener('crm-tenant-updated', handleRefresh);
      window.removeEventListener('storage', handleStorage);
    };
  }, [refreshFavicon]);

  return null;
}
