export interface ContactTemplateVariables {
  name?: string | null;
  phone?: string;
  company?: string | null;
  city?: string | null;
  email?: string | null;
  custom_attributes?: Record<string, unknown>;
}

/**
 * Resolves nested Spintax patterns like `{Halo|Hai|Selamat pagi}`.
 */
export function renderSpintax(template: string, rng: () => number = Math.random): string {
  let result = template;
  const pattern = /\{([^{}]*\|[^{}]*)\}/g;

  while (pattern.test(result)) {
    result = result.replace(pattern, (_match, group: string) => {
      const options = group.split('|');
      const idx = Math.floor(rng() * options.length);
      return options[idx] ?? options[0] ?? '';
    });
  }

  return result;
}

function resolveVariableValue(path: string, contact: ContactTemplateVariables): string {
  const attrs = contact.custom_attributes ?? {};
  const nestedCustom =
    attrs.customFields && typeof attrs.customFields === 'object'
      ? (attrs.customFields as Record<string, unknown>)
      : {};

  if (path === 'name') {
    return typeof contact.name === 'string' ? contact.name.trim() : '';
  }
  if (path === 'phone') {
    return typeof contact.phone === 'string' ? contact.phone.trim() : '';
  }
  if (path === 'company') {
    const val =
      contact.company ??
      attrs.company ??
      attrs.companyName ??
      attrs.perusahaan ??
      nestedCustom.company ??
      nestedCustom.perusahaan;
    return val !== undefined && val !== null ? String(val).trim() : '';
  }
  if (path === 'city') {
    const val =
      contact.city ??
      attrs.city ??
      attrs.kota ??
      attrs.region ??
      nestedCustom.city ??
      nestedCustom.kota;
    return val !== undefined && val !== null ? String(val).trim() : '';
  }
  if (path === 'region') {
    const val = attrs.region ?? nestedCustom.region ?? contact.city ?? attrs.city;
    return val !== undefined && val !== null ? String(val).trim() : '';
  }
  if (path === 'address') {
    const val = attrs.address ?? nestedCustom.address ?? attrs.alamat;
    return val !== undefined && val !== null ? String(val).trim() : '';
  }
  if (path === 'email') {
    const val = contact.email ?? attrs.email ?? nestedCustom.email;
    return val !== undefined && val !== null ? String(val).trim() : '';
  }
  if (path.startsWith('custom_attributes.')) {
    const key = path.slice('custom_attributes.'.length);
    const val = nestedCustom[key] ?? attrs[key];
    return val !== undefined && val !== null ? String(val).trim() : '';
  }
  if (path.startsWith('customFields.')) {
    const key = path.slice('customFields.'.length);
    const val = nestedCustom[key] ?? attrs[key];
    return val !== undefined && val !== null ? String(val).trim() : '';
  }

  const directVal = nestedCustom[path] ?? attrs[path];
  return directVal !== undefined && directVal !== null ? String(directVal).trim() : '';
}

/**
 * Interpolates variables with optional fallback syntax:
 * `{{name|Kak}}`, `{{company|Perusahaan Anda}}`, `{{custom_attributes.order_id|-}}`.
 */
export function interpolateVariables(
  template: string,
  contact: ContactTemplateVariables,
): string {
  return template.replace(
    /\{\{\s*([a-zA-Z0-9_.]+)(?:\s*\|\s*([^}]+?))?\s*\}\}/g,
    (_match, path: string, fallback?: string) => {
      const value = resolveVariableValue(path, contact);
      if (value.length > 0) {
        return value;
      }
      return fallback !== undefined ? fallback.trim() : '';
    },
  );
}

export function renderBroadcastMessage(
  template: string,
  contact: ContactTemplateVariables,
  rng: () => number = Math.random,
): string {
  return renderSpintax(interpolateVariables(template, contact), rng);
}
