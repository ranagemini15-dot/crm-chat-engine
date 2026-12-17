export interface ContactTemplateVariables {
  name?: string | null;
  phone?: string;
  custom_attributes?: Record<string, unknown>;
}

/**
 * Resolves nested Spintax patterns like `{Halo|Hai|Selamat pagi}`
 * and interpolates `{{name}}` and `{{custom_attributes.*}}`.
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

export function interpolateVariables(
  template: string,
  contact: ContactTemplateVariables,
): string {
  return template.replace(/\{\{\s*([a-zA-Z0-9_.]+)\s*\}\}/g, (_match, path: string) => {
    if (path === 'name') {
      return contact.name ?? '';
    }
    if (path === 'phone') {
      return contact.phone ?? '';
    }
    if (path.startsWith('custom_attributes.')) {
      const key = path.slice('custom_attributes.'.length);
      const val = contact.custom_attributes?.[key];
      return val !== undefined && val !== null ? String(val) : '';
    }
    return '';
  });
}

export function renderBroadcastMessage(
  template: string,
  contact: ContactTemplateVariables,
  rng: () => number = Math.random,
): string {
  return renderSpintax(interpolateVariables(template, contact), rng);
}
